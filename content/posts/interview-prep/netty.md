---
title: "Netty 面试题库：原理 + 环境搭建 + 场景设计 + Java 实现"
date: 2026-12-03
order: 330
summary: "epoll、Reactor、EventLoop、Pipeline、粘包半包、ByteBuf，自定义 RPC 与 IM 网关"
kind: qa
---

> 结构：主问 → 追问 → 答案。以 Netty 4.1 为准。

---

## 一、IO 模型

### 1. BIO、NIO、AIO 区别？（初级）

**主问：** BIO、NIO、AIO 区别？
| 模型 | 说明 | 问题 |
|---|---|---|
| BIO | 一个连接一个线程，`accept`、`read` 阻塞 | 连接多时线程爆炸 |
| NIO | 非阻塞 + Selector 多路复用，一个线程管理多个连接 | API 复杂、有空轮询 bug |
| AIO | 异步 IO，操作系统完成后回调 | Linux 上 AIO 不成熟（底层仍是 epoll 模拟），Netty 不用 |
- **追问：五种 IO 模型？** 阻塞 IO、非阻塞 IO、IO 多路复用、信号驱动 IO、异步 IO。前四种都是同步 IO（数据从内核拷贝到用户空间时用户线程要等）。

### 2. select、poll、epoll 区别？（必问）（中级）

**主问：** select、poll、epoll 区别？（必问）
| | select | poll | epoll |
|---|---|---|---|
| 连接数上限 | 1024（FD_SETSIZE） | 无 | 无 |
| 每次调用 | 把整个 fd 集合拷贝到内核 | 同 select | fd 只在 `epoll_ctl` 时注册一次 |
| 就绪检测 | 内核遍历所有 fd，O(n) | O(n) | 回调把就绪 fd 放入就绪链表，O(1) |
| 返回 | 用户再遍历找哪些就绪 | 同 | 直接返回就绪列表 |
- **epoll 结构**：红黑树存所有监听的 fd，就绪链表存就绪的 fd。
- **追问：LT 和 ET？** 水平触发（LT，默认）：只要有数据可读就一直通知；边缘触发（ET）：只在状态变化时通知一次，必须一次读完（循环读到 EAGAIN），效率更高。JDK NIO 用 LT，Netty 的 `EpollEventLoop`（native transport）支持 ET。
- **追问：JDK NIO 空轮询 bug？** Linux 下 Selector 在某些情况下 `select()` 没有就绪事件也立即返回，导致 CPU 100%。Netty 的解决：统计空轮询次数，超过 512 次就重建 Selector，把 Channel 迁移过去。

---

## 二、Netty 核心

### 3. 为什么用 Netty 而不直接用 JDK NIO？（初级）

**主问：** 为什么用 Netty 而不直接用 JDK NIO？
JDK NIO API 复杂（ByteBuffer flip、Selector 管理）、要自己处理断线重连、半包粘包、网络闪断、空轮询 bug。Netty 提供：统一的 API、Reactor 线程模型、Pipeline 责任链、丰富的编解码器、内存池化的 ByteBuf、零拷贝、成熟的稳定性（Dubbo、gRPC-Java、RocketMQ、ES、Spring WebFlux、Lettuce 底层都是 Netty）。

### 4. Reactor 线程模型？（中级）

**主问：** Reactor 线程模型？
| 模型 | 说明 |
|---|---|
| 单 Reactor 单线程 | 一个线程负责 accept、读写、业务（Redis 6 之前） |
| 单 Reactor 多线程 | 一个线程 accept 和 IO，业务交给线程池 |
| **主从 Reactor 多线程** | MainReactor（Boss）负责 accept，SubReactor（Worker）负责 IO 读写，业务线程池处理耗时业务 |

Netty 默认主从模型：`bossGroup` 处理连接，`workerGroup`（默认 CPU 核数 × 2 个 EventLoop）处理读写。
- **追问：bossGroup 设置多个线程有用吗？** 只监听一个端口时只会用到一个线程。

### 5. EventLoop 和 Channel 的关系？（高级）

**主问：** EventLoop 和 Channel 的关系？
- 一个 EventLoopGroup 有多个 EventLoop；一个 EventLoop 绑定一个线程，处理多个 Channel 的 IO 事件和任务；**一个 Channel 一生只绑定一个 EventLoop**。
- 因此同一个 Channel 的所有事件都在同一个线程串行执行，Handler 不需要加锁（无锁串行化）。
- EventLoop 的 run 循环：`select` 等待 IO 事件 → `processSelectedKeys` 处理 IO → `runAllTasks` 处理任务队列（普通任务、定时任务）。`ioRatio`（默认 50）控制 IO 和任务的时间比例。
- **追问：在 Handler 里做耗时操作（查数据库）会怎样？** 阻塞 EventLoop 线程，这个线程上的所有 Channel 都卡住。解决：耗时业务提交到业务线程池，或者 `pipeline.addLast(businessGroup, handler)` 给 Handler 指定独立的 EventExecutorGroup。
- **追问：非 IO 线程调用 `channel.writeAndFlush` 安全吗？** 安全。Netty 判断当前线程不是该 Channel 的 EventLoop 线程时，会把写操作包装成任务放入 EventLoop 的任务队列。

### 6. ChannelPipeline 和 ChannelHandler？（中级）

**主问：** ChannelPipeline 和 ChannelHandler？
- Pipeline 是 ChannelHandlerContext 组成的双向链表（head ↔ ... ↔ tail）。
- 入站事件（读、连接激活）从 head 到 tail 经过 `ChannelInboundHandler`；出站操作（写、连接、关闭）从 tail 到 head 经过 `ChannelOutboundHandler`。
- **追问：`ctx.writeAndFlush` 和 `ctx.channel().writeAndFlush` 区别？** 前者从当前 Handler 往前（head 方向）找出站 Handler；后者从 tail 开始走完整个出站链。在中间 Handler 里用 `channel().write` 可能经过自己后面的出站 Handler。
- **追问：`@Sharable`？** 默认每个 Channel 要新建 Handler 实例；无状态的 Handler 加 `@Sharable` 可以多个 Channel 共享一个实例。
- **追问：`SimpleChannelInboundHandler` 和 `ChannelInboundHandlerAdapter`？** 前者会在 `channelRead0` 执行后自动 `release` 消息；后者要自己释放或往后传。

### 7. TCP 粘包半包？怎么解决？（必问）（中级）

**主问：** TCP 粘包半包？怎么解决？（必问）
- **原因**：TCP 是字节流，没有消息边界。发送方 Nagle 算法合并小包、接收方缓冲区一次读到多个包（粘包）；消息大于缓冲区或 MSS 被拆开（半包）。
- **解决：定义消息边界**
| 解码器 | 方式 |
|---|---|
| `FixedLengthFrameDecoder` | 固定长度 |
| `LineBasedFrameDecoder` | 换行符分隔 |
| `DelimiterBasedFrameDecoder` | 自定义分隔符 |
| `LengthFieldBasedFrameDecoder` | **长度字段 + 内容**（最常用，自定义协议） |
- **追问：`LengthFieldBasedFrameDecoder` 的参数？** `maxFrameLength`（防恶意大包）、`lengthFieldOffset`（长度字段偏移）、`lengthFieldLength`（长度字段字节数）、`lengthAdjustment`（长度字段值和实际内容长度的差）、`initialBytesToStrip`（解码后跳过的字节数）。
- **追问：UDP 有粘包吗？** 没有，UDP 是面向报文的，有边界。

### 8. ByteBuf 比 ByteBuffer 好在哪？（高级）

**主问：** ByteBuf 比 ByteBuffer 好在哪？
- 读写两个指针（`readerIndex`、`writerIndex`），不用 flip。
- 自动扩容。
- **池化**（`PooledByteBufAllocator`，jemalloc 思想：Arena → Chunk（16MB）→ Page（8KB）→ Subpage），减少频繁申请和 GC。
- **直接内存**（堆外）：IO 时不用从堆拷贝到堆外，但申请释放成本高，所以配合池化。
- **引用计数**：`retain()` / `release()`，计数为 0 时归还内存池。
- **追问：内存泄漏怎么排查？** 忘记 release 会导致池化内存泄漏，最终 `OutOfDirectMemoryError`。`-Dio.netty.leakDetection.level=PARANOID`（测试环境）会打印 `LEAK: ByteBuf.release() was not called` 和最近访问记录。原则：谁最后使用谁释放；`SimpleChannelInboundHandler` 自动释放；写出去的 ByteBuf 由 Netty 在写完后释放。

### 9. Netty 的零拷贝？（高级）

**主问：** Netty 的零拷贝？
1. **直接内存**：Socket 读写直接用堆外内存，避免 JVM 堆和堆外之间拷贝。
2. **CompositeByteBuf**：把多个 ByteBuf 逻辑组合成一个，不实际拷贝（比如协议头 + 消息体）。
3. **slice / duplicate**：切片共享底层内存。
4. **`wrappedBuffer`**：包装 byte 数组不拷贝。
5. **FileRegion**：文件传输用 `transferTo`（操作系统 sendfile）。
- **追问：和操作系统零拷贝的关系？** 只有 FileRegion 是操作系统层面的零拷贝；其他是用户态避免内存拷贝。

### 10. 心跳和空闲检测？（中级）

**主问：** 心跳和空闲检测？
- `IdleStateHandler(readerIdle, writerIdle, allIdle)`：超时触发 `IdleStateEvent`，在 `userEventTriggered` 处理。
- 客户端：写空闲（比如 30 秒没发数据）时发心跳包；服务端：读空闲（比如 90 秒没收到任何数据，约 3 次心跳）时关闭连接。
- **追问：TCP 有 keepalive 为什么还要应用层心跳？** TCP keepalive 默认 2 小时才探测，太慢；而且只能检测连接是否存在，不能检测应用是否卡死（进程活着但不处理消息）。

### 11. Netty 的高性能总结？（高级）

**主问：** Netty 的高性能总结？
主从 Reactor、无锁串行化、epoll（native transport）、零拷贝、内存池、高效的 FastThreadLocal（数组下标代替哈希）、MpscQueue 无锁任务队列、对象池（Recycler）、时间轮 HashedWheelTimer。
- **追问：FastThreadLocal 为什么快？** JDK ThreadLocal 用哈希 + 线性探测；FastThreadLocal 每个实例有全局唯一的 index，在 `InternalThreadLocalMap` 的数组里直接按下标取，前提是线程是 `FastThreadLocalThread`（Netty 的 EventLoop 线程）。

---

## 三、docker-compose：Netty 服务 + 压测客户端

```yaml
# docker-compose.yml
services:
  netty-server:
    image: eclipse-temurin:21-jre
    working_dir: /app
    volumes: ["./server/target/netty-server.jar:/app/app.jar"]
    command: >
      java -Xmx512m -XX:MaxDirectMemorySize=256m
      -Dio.netty.leakDetection.level=ADVANCED
      -jar app.jar
    ports: ["9000:9000", "8081:8081"]   # 9000 自定义 TCP 协议，8081 WebSocket
    ulimits:
      nofile: { soft: 1000000, hard: 1000000 }   # 长连接服务需要大量文件句柄
    sysctls:
      net.core.somaxconn: 4096                    # accept 队列
  netty-client:
    image: eclipse-temurin:21-jre
    working_dir: /app
    volumes: ["./client/target/netty-client.jar:/app/app.jar"]
    command: java -jar app.jar --host=netty-server --port=9000 --connections=10000
    depends_on: [netty-server]
    deploy: { replicas: 2 }
```
- **追问：单机能支撑多少长连接？** 受文件句柄（`ulimit -n`）、端口（客户端单 IP 到单服务端口最多约 6 万）、内存（每个连接缓冲区）限制。调优后单机百万连接是可行的，前提是每个连接活跃度低。
- **追问：要调哪些内核参数？** `fs.file-max`、`ulimit -n`、`net.core.somaxconn`、`net.ipv4.tcp_max_syn_backlog`、`net.ipv4.ip_local_port_range`、`tcp_tw_reuse`。

---

## 四、场景设计题

### 场景1：设计一个自定义 RPC 协议
**协议格式**
```
+--------+---------+-----------+--------+----------+-----------+-----------+
| 魔数 4B | 版本 1B | 序列化 1B | 类型 1B | 请求ID 8B | 长度 4B   | 消息体     |
+--------+---------+-----------+--------+----------+-----------+-----------+
```
- 魔数：快速识别非法连接；版本：协议升级兼容；序列化方式：JSON / Protobuf / Hessian；消息类型：请求、响应、心跳；请求 ID：异步调用时把响应和请求对应上。
- **追问：异步调用怎么拿到响应？** 客户端发送前生成 requestId，`ConcurrentHashMap<Long, CompletableFuture>` 存起来；收到响应按 requestId 取出 Future `complete`；超时用定时任务（时间轮）清理并 `completeExceptionally`。
- **追问：序列化怎么选？** JSON 可读、体积大；Protobuf 体积小、速度快、跨语言、需要 IDL；Hessian 跨语言、Dubbo 默认；Kryo 快但只适合 Java。
- **追问：连接管理？** 客户端对每个服务端节点维护连接池或单个长连接（Netty 一个连接可以多路复用，靠 requestId 区分），断线重连用指数退避。

### 场景2：IM 即时通讯长连接网关
**架构**
```
客户端 ──TCP/WebSocket──> 接入层（Netty 长连接网关，多台）──MQ / RPC──> 逻辑层（消息、群组服务）
                                │                                         │
                          连接路由：Redis 存 uid → 网关节点                  存储：MySQL / HBase
```
- 用户登录时，网关把 `uid → 网关节点 ID + channelId` 写入 Redis；发消息时逻辑层查路由，通过 MQ 或 RPC 投递到目标网关，网关找到本地 Channel 写出。
- **追问：消息可靠送达？** 客户端 ACK：服务端发送后放入待确认列表，超时重发；客户端按消息 ID 去重；离线消息存储，上线后拉取。
- **追问：消息顺序？** 会话内单调递增的序号（Redis INCR 或会话级 ID 生成器），客户端按序号排序，发现空洞主动拉取。
- **追问：网关重启连接全断？** 客户端自动重连（随机退避防止重连风暴），连接到其他网关节点重新注册路由；网关发版前先摘流量、通知客户端迁移。
- **追问：多端登录？** 路由存 `uid → [设备1, 设备2]`，同一消息推送到所有在线设备。

### 场景3：WebSocket 实时推送（行情、弹幕、通知）
- `HttpServerCodec` + `HttpObjectAggregator` + `WebSocketServerProtocolHandler`，握手时从 URL 参数或 Header 校验 Token。
- 用 `ChannelGroup` 管理一个房间的所有连接，`group.writeAndFlush` 广播。
- **追问：一个房间 10 万人广播？** 一条消息给 10 万个 Channel 写；合并推送（100ms 批量）、消息采样；`writeAndFlush` 改 `write` + 定时 `flush` 减少系统调用；同一消息只编码一次（`retainedDuplicate()` 共享 ByteBuf）。
- **追问：客户端消费慢导致服务端内存暴涨？** 设置写缓冲区水位 `WRITE_BUFFER_WATER_MARK`，`channel.isWritable()` 为 false 时丢弃低优先级消息或断开慢连接。

### 场景4：物联网设备接入（百万设备上报）
- 长连接 + 自定义二进制协议（省流量）；心跳 + 读空闲断开；设备鉴权在握手阶段。
- 上报数据进 Kafka 削峰，后端批量入库（时序数据库）。
- 下发指令：按设备路由找到网关节点；设备离线时指令缓存，上线后推送。

### 场景5：HTTP 文件服务器 / 大文件传输
- `ChunkedWriteHandler` + `ChunkedFile` 分块传输，或 `DefaultFileRegion` 零拷贝（不能用于 SSL）。
- 上传大文件不要用 `HttpObjectAggregator`（会把整个请求聚合到内存），用 `HttpPostRequestDecoder` 流式处理、边收边写磁盘。

### 场景6：服务端优雅停机
1. 先从注册中心 / 负载均衡摘除。
2. 停止接受新连接（关闭 bossGroup 的 ServerChannel）。
3. 通知客户端迁移（发送下线消息），等待在途请求处理完。
4. `workerGroup.shutdownGracefully(quietPeriod, timeout)`。

---

## 五、Java 实现

### 5.1 自定义协议：消息、编解码器
```java
public enum MsgType { REQUEST, RESPONSE, HEARTBEAT_PING, HEARTBEAT_PONG }

public record RpcMessage(MsgType type, long requestId, byte serializer, byte[] body) {}

/** 编码：魔数 + 版本 + 序列化 + 类型 + 请求ID + 长度 + 内容 */
public class RpcEncoder extends MessageToByteEncoder<RpcMessage> {
    public static final int MAGIC = 0xCAFEBABE;
    @Override
    protected void encode(ChannelHandlerContext ctx, RpcMessage m, ByteBuf out) {
        out.writeInt(MAGIC);
        out.writeByte(1);                       // version
        out.writeByte(m.serializer());
        out.writeByte(m.type().ordinal());
        out.writeLong(m.requestId());
        byte[] body = m.body() == null ? new byte[0] : m.body();
        out.writeInt(body.length);
        out.writeBytes(body);
    }
}

/** 解码：先用 LengthFieldBasedFrameDecoder 切出完整帧，解决粘包半包 */
public class RpcFrameDecoder extends LengthFieldBasedFrameDecoder {
    public RpcFrameDecoder() {
        // maxFrameLength=1MB，长度字段偏移 = 4+1+1+1+8 = 15，长度字段 4 字节，不调整，不跳过
        super(1024 * 1024, 15, 4, 0, 0);
    }
}

public class RpcDecoder extends ByteToMessageDecoder {
    @Override
    protected void decode(ChannelHandlerContext ctx, ByteBuf in, List<Object> out) {
        if (in.readInt() != RpcEncoder.MAGIC) {     // 非法连接直接关闭
            ctx.close();
            return;
        }
        in.readByte();                              // version
        byte serializer = in.readByte();
        MsgType type = MsgType.values()[in.readByte()];
        long requestId = in.readLong();
        int len = in.readInt();
        byte[] body = new byte[len];
        in.readBytes(body);
        out.add(new RpcMessage(type, requestId, serializer, body));
    }
}
```

### 5.2 服务端：主从 Reactor + 业务线程池 + 心跳
```java
@Slf4j
public class RpcServer {

    private final EventLoopGroup boss = Epoll.isAvailable() ? new EpollEventLoopGroup(1) : new NioEventLoopGroup(1);
    private final EventLoopGroup worker = Epoll.isAvailable() ? new EpollEventLoopGroup() : new NioEventLoopGroup();
    // 耗时业务放到独立的线程组，不阻塞 IO 线程
    private final EventExecutorGroup business = new DefaultEventExecutorGroup(32);

    public void start(int port) throws InterruptedException {
        ServerBootstrap b = new ServerBootstrap()
                .group(boss, worker)
                .channel(Epoll.isAvailable() ? EpollServerSocketChannel.class : NioServerSocketChannel.class)
                .option(ChannelOption.SO_BACKLOG, 1024)
                .childOption(ChannelOption.TCP_NODELAY, true)          // 关闭 Nagle，降低延迟
                .childOption(ChannelOption.SO_KEEPALIVE, true)
                .childOption(ChannelOption.ALLOCATOR, PooledByteBufAllocator.DEFAULT)
                .childOption(ChannelOption.WRITE_BUFFER_WATER_MARK, new WriteBufferWaterMark(32 * 1024, 64 * 1024))
                .childHandler(new ChannelInitializer<SocketChannel>() {
                    @Override
                    protected void initChannel(SocketChannel ch) {
                        ch.pipeline()
                          .addLast(new IdleStateHandler(90, 0, 0, TimeUnit.SECONDS))   // 90 秒没读到数据
                          .addLast(new RpcFrameDecoder())
                          .addLast(new RpcDecoder())
                          .addLast(new RpcEncoder())
                          .addLast(new ServerHeartbeatHandler())
                          .addLast(business, new ServerBizHandler());                // 业务 Handler 在业务线程组执行
                    }
                });
        ChannelFuture f = b.bind(port).sync();
        log.info("rpc server started on {}", port);
        Runtime.getRuntime().addShutdownHook(new Thread(this::shutdown));
        f.channel().closeFuture().sync();
    }

    public void shutdown() {
        boss.shutdownGracefully();                                   // 先停 accept
        worker.shutdownGracefully(2, 15, TimeUnit.SECONDS);          // 静默 2 秒，最多等 15 秒
        business.shutdownGracefully();
    }
}

@Slf4j
public class ServerHeartbeatHandler extends ChannelInboundHandlerAdapter {
    @Override
    public void userEventTriggered(ChannelHandlerContext ctx, Object evt) throws Exception {
        if (evt instanceof IdleStateEvent e && e.state() == IdleState.READER_IDLE) {
            log.info("reader idle, close {}", ctx.channel().remoteAddress());
            ctx.close();                                              // 3 次心跳没收到，断开
            return;
        }
        super.userEventTriggered(ctx, evt);
    }

    @Override
    public void channelRead(ChannelHandlerContext ctx, Object msg) {
        if (msg instanceof RpcMessage m && m.type() == MsgType.HEARTBEAT_PING) {
            ctx.writeAndFlush(new RpcMessage(MsgType.HEARTBEAT_PONG, m.requestId(), m.serializer(), null));
            return;                                                    // 心跳不往后传
        }
        ctx.fireChannelRead(msg);
    }
}

public class ServerBizHandler extends SimpleChannelInboundHandler<RpcMessage> {
    @Override
    protected void channelRead0(ChannelHandlerContext ctx, RpcMessage m) {
        byte[] result = invoke(m.body());                              // 可能查数据库，已在业务线程
        ctx.writeAndFlush(new RpcMessage(MsgType.RESPONSE, m.requestId(), m.serializer(), result));
    }

    @Override
    public void exceptionCaught(ChannelHandlerContext ctx, Throwable cause) {
        LoggerFactory.getLogger(getClass()).error("biz error", cause);
        ctx.close();
    }

    private byte[] invoke(byte[] req) { return ("echo:" + new String(req, StandardCharsets.UTF_8)).getBytes(StandardCharsets.UTF_8); }
}
```

### 5.3 客户端：异步调用 + requestId 映射 + 超时 + 断线重连
```java
@Slf4j
public class RpcClient {

    private final EventLoopGroup group = new NioEventLoopGroup(4);
    private final Map<Long, CompletableFuture<byte[]>> pending = new ConcurrentHashMap<>();
    private final AtomicLong idGen = new AtomicLong();
    private final HashedWheelTimer timer = new HashedWheelTimer();     // 时间轮处理大量超时
    private final String host;
    private final int port;
    private volatile Channel channel;
    private final Bootstrap bootstrap;

    public RpcClient(String host, int port) {
        this.host = host;
        this.port = port;
        this.bootstrap = new Bootstrap().group(group).channel(NioSocketChannel.class)
                .option(ChannelOption.TCP_NODELAY, true)
                .option(ChannelOption.CONNECT_TIMEOUT_MILLIS, 3000)
                .handler(new ChannelInitializer<SocketChannel>() {
                    @Override
                    protected void initChannel(SocketChannel ch) {
                        ch.pipeline()
                          .addLast(new IdleStateHandler(0, 30, 0, TimeUnit.SECONDS))   // 30 秒没写就发心跳
                          .addLast(new RpcFrameDecoder())
                          .addLast(new RpcDecoder())
                          .addLast(new RpcEncoder())
                          .addLast(new ClientHandler());
                    }
                });
    }

    public void connect() { doConnect(0); }

    private void doConnect(int attempt) {
        bootstrap.connect(host, port).addListener((ChannelFuture f) -> {
            if (f.isSuccess()) {
                channel = f.channel();
                log.info("connected {}:{}", host, port);
                channel.closeFuture().addListener(cf -> doConnect(0));    // 断开后自动重连
            } else {
                long delay = Math.min(30, 1L << Math.min(attempt, 5));      // 指数退避 1,2,4...30 秒
                log.warn("connect fail, retry in {}s", delay);
                group.schedule(() -> doConnect(attempt + 1), delay, TimeUnit.SECONDS);
            }
        });
    }

    public CompletableFuture<byte[]> call(byte[] body, long timeoutMs) {
        Channel ch = channel;
        if (ch == null || !ch.isActive()) return CompletableFuture.failedFuture(new IllegalStateException("not connected"));
        long id = idGen.incrementAndGet();
        CompletableFuture<byte[]> f = new CompletableFuture<>();
        pending.put(id, f);
        Timeout t = timer.newTimeout(x -> {
            CompletableFuture<byte[]> p = pending.remove(id);
            if (p != null) p.completeExceptionally(new TimeoutException("rpc timeout " + id));
        }, timeoutMs, TimeUnit.MILLISECONDS);
        f.whenComplete((r, e) -> t.cancel());
        ch.writeAndFlush(new RpcMessage(MsgType.REQUEST, id, (byte) 1, body)).addListener((ChannelFuture wf) -> {
            if (!wf.isSuccess()) {
                CompletableFuture<byte[]> p = pending.remove(id);
                if (p != null) p.completeExceptionally(wf.cause());
            }
        });
        return f;
    }

    class ClientHandler extends SimpleChannelInboundHandler<RpcMessage> {
        @Override
        protected void channelRead0(ChannelHandlerContext ctx, RpcMessage m) {
            if (m.type() == MsgType.RESPONSE) {
                CompletableFuture<byte[]> f = pending.remove(m.requestId());
                if (f != null) f.complete(m.body());                   // 按 requestId 找到对应请求
            }
        }

        @Override
        public void userEventTriggered(ChannelHandlerContext ctx, Object evt) {
            if (evt instanceof IdleStateEvent e && e.state() == IdleState.WRITER_IDLE) {
                ctx.writeAndFlush(new RpcMessage(MsgType.HEARTBEAT_PING, 0, (byte) 1, null));
            }
        }

        @Override
        public void channelInactive(ChannelHandlerContext ctx) {
            // 连接断开：所有未完成的请求立刻失败，不要等超时
            pending.forEach((id, f) -> f.completeExceptionally(new IllegalStateException("connection closed")));
            pending.clear();
        }
    }
}
```

### 5.4 WebSocket 推送服务（房间广播 + Token 鉴权 + 慢连接保护）
```java
public class WsServerInitializer extends ChannelInitializer<SocketChannel> {
    @Override
    protected void initChannel(SocketChannel ch) {
        ch.pipeline()
          .addLast(new HttpServerCodec())
          .addLast(new HttpObjectAggregator(64 * 1024))
          .addLast(new WsAuthHandler())                                         // 握手前鉴权
          .addLast(new WebSocketServerProtocolHandler("/ws", null, true, 64 * 1024))
          .addLast(new IdleStateHandler(60, 0, 0, TimeUnit.SECONDS))
          .addLast(new WsRoomHandler());
    }
}

/** 从 /ws?token=xxx&room=1 中取参数鉴权，成功后把 uid、room 存入 Channel 属性 */
public class WsAuthHandler extends ChannelInboundHandlerAdapter {
    static final AttributeKey<String> UID = AttributeKey.valueOf("uid");
    static final AttributeKey<String> ROOM = AttributeKey.valueOf("room");

    @Override
    public void channelRead(ChannelHandlerContext ctx, Object msg) {
        if (msg instanceof FullHttpRequest req) {
            QueryStringDecoder q = new QueryStringDecoder(req.uri());
            String uid = verify(q.parameters().getOrDefault("token", List.of("")).get(0));
            if (uid == null) {
                ctx.writeAndFlush(new DefaultFullHttpResponse(HttpVersion.HTTP_1_1, HttpResponseStatus.UNAUTHORIZED))
                   .addListener(ChannelFutureListener.CLOSE);
                ReferenceCountUtil.release(req);
                return;
            }
            ctx.channel().attr(UID).set(uid);
            ctx.channel().attr(ROOM).set(q.parameters().getOrDefault("room", List.of("lobby")).get(0));
            req.setUri("/ws");                                                   // 去掉参数，交给握手 Handler
            ctx.pipeline().remove(this);                                         // 只鉴权一次
        }
        ctx.fireChannelRead(msg);
    }

    private String verify(String token) { return token.isBlank() ? null : "u-" + token; }
}

public class WsRoomHandler extends SimpleChannelInboundHandler<TextWebSocketFrame> {
    static final Map<String, ChannelGroup> ROOMS = new ConcurrentHashMap<>();

    @Override
    public void userEventTriggered(ChannelHandlerContext ctx, Object evt) throws Exception {
        if (evt instanceof WebSocketServerProtocolHandler.HandshakeComplete) {
            String room = ctx.channel().attr(WsAuthHandler.ROOM).get();
            ROOMS.computeIfAbsent(room, r -> new DefaultChannelGroup(GlobalEventExecutor.INSTANCE))
                 .add(ctx.channel());                                            // Channel 关闭时自动移除
        } else if (evt instanceof IdleStateEvent) {
            ctx.close();
        } else {
            super.userEventTriggered(ctx, evt);
        }
    }

    @Override
    protected void channelRead0(ChannelHandlerContext ctx, TextWebSocketFrame frame) {
        String room = ctx.channel().attr(WsAuthHandler.ROOM).get();
        String uid = ctx.channel().attr(WsAuthHandler.UID).get();
        broadcast(room, uid + ": " + frame.text());
    }

    /** 广播：只编码一次，跳过不可写（慢）的连接 */
    public static void broadcast(String room, String text) {
        ChannelGroup g = ROOMS.get(room);
        if (g == null) return;
        TextWebSocketFrame frame = new TextWebSocketFrame(text);
        g.writeAndFlush(frame.retain(), ch -> ch.isWritable());                 // 写缓冲超过高水位的连接跳过
        frame.release();
    }
}
```

### 5.5 IM 网关：连接注册到 Redis（跨节点路由）
```java
@Component
@RequiredArgsConstructor
public class SessionRegistry {
    private final StringRedisTemplate redis;
    private final Map<String, Channel> local = new ConcurrentHashMap<>();
    @Value("${gateway.node-id}") private String nodeId;

    public void online(String uid, Channel ch) {
        local.put(uid, ch);
        redis.opsForValue().set("im:route:" + uid, nodeId, Duration.ofMinutes(5));   // 心跳时续期
        ch.closeFuture().addListener(f -> offline(uid, ch));
    }

    public void offline(String uid, Channel ch) {
        local.remove(uid, ch);
        // 只删自己写的路由，防止用户已重连到别的节点却被误删
        redis.execute(new DefaultRedisScript<>(
                "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0", Long.class),
                List.of("im:route:" + uid), nodeId);
    }

    /** 逻辑层投递：本节点直接写，其他节点通过 MQ 转发（topic: im-node-{nodeId}） */
    public boolean deliverLocal(String uid, String json) {
        Channel ch = local.get(uid);
        if (ch == null || !ch.isActive()) return false;
        ch.writeAndFlush(new TextWebSocketFrame(json));
        return true;
    }
}
```

### 5.6 代码亮点
| 代码点 | 能讲什么 |
|---|---|
| `LengthFieldBasedFrameDecoder` + 魔数 | 粘包半包、非法连接 |
| `addLast(business, handler)` | 不阻塞 IO 线程 |
| Epoll 优先 | native transport、ET 模式 |
| `IdleStateHandler` 读写空闲 | 应用层心跳 |
| requestId + Future + 时间轮 | 异步 RPC、超时管理 |
| `channelInactive` 里失败所有请求 | 断线快速失败 |
| 指数退避重连 | 防重连风暴 |
| `WRITE_BUFFER_WATER_MARK` + `isWritable` | 慢连接保护、背压 |
| `frame.retain()` 广播 | 只编码一次、引用计数 |
| Lua 删除自己的路由 | 重连到别的节点时不误删 |

---

## 六、答题模板
1. **IO 模型**：BIO / NIO / epoll，LT / ET。
2. **线程模型**：主从 Reactor、EventLoop 与 Channel 绑定、无锁串行化、耗时业务隔离。
3. **Pipeline**：入站出站、Handler 共享、ByteBuf 释放。
4. **协议**：粘包半包、自定义协议设计、心跳。
5. **性能**：零拷贝、内存池、FastThreadLocal、时间轮、背压。
