---
title: "Dubbo 面试题库：原理 + 集群搭建 + 场景设计 + Java 实现"
date: 2026-12-03
order: 240
summary: "调用全流程、SPI、负载均衡与容错、超时重试、灰度路由、Dubbo 3，Filter 与泛化调用"
kind: qa
---

> 结构：主问 → 追问 → 答案。以 Dubbo 3.x（3.2 / 3.3）为准，兼顾 2.7 常考点。

---

## 一、基础与架构

### 1. Dubbo 的整体架构？（初级）

**主问：** Dubbo 的整体架构？
**答**：
- **Provider**：服务提供者，启动时向注册中心注册地址。
- **Consumer**：服务消费者，启动时订阅服务，拿到地址列表后**直接调用 Provider**（注册中心不参与调用链路）。
- **Registry**：注册中心（ZooKeeper、Nacos），负责地址注册和变更推送。
- **Monitor**：统计调用次数和耗时。
- **Config Center / Metadata Center**（2.7+）：动态配置（路由规则、权重）和元数据（接口方法、参数）。
- **追问：注册中心挂了还能调用吗？** 能。消费者本地缓存了地址列表（内存 + 本地文件 `~/.dubbo/dubbo-registry-xxx.cache`），可以继续调用已知的 Provider，只是感知不到新上下线。
- **追问：和 Spring Cloud（HTTP + Feign）比？** Dubbo 是 RPC：长连接、二进制协议、性能更高，服务治理能力强（路由、负载均衡、权重、标签）；Spring Cloud 基于 HTTP REST，通用性和跨语言更好，生态全。Dubbo 3 的 Triple 协议兼容 gRPC，Spring Cloud Alibaba 也可以混用两者。

### 2. 一次 Dubbo 调用的完整流程？（必问）（高级）

**主问：** 一次 Dubbo 调用的完整流程？（必问）
1. 消费者调用接口方法 → 实际调用的是 **Proxy**（Javassist 或 JDK 动态代理生成）。
2. Proxy 把调用封装成 `Invocation`（接口、方法、参数），交给 **Invoker** 链：
   - **Filter 链**（上下文传递、监控、限流等）；
   - **Cluster**（集群容错，把多个 Invoker 伪装成一个）；
   - **Directory**（获取当前可用的 Invoker 列表，订阅注册中心变化）；
   - **Router**（路由规则过滤：条件路由、标签路由）；
   - **LoadBalance**（负载均衡选一个）。
3. 选中的 Invoker 通过 **Protocol** 层编码（序列化），经 **Exchange** 层（请求-响应模型，requestId + Future）、**Transport** 层（Netty）发送。
4. 提供者 Netty 收到请求 → 解码 → 线程池派发（Dispatcher）→ Filter 链 → 反射或 Wrapper 调用真实实现 → 写回响应。
5. 消费者根据 requestId 找到对应 Future（`DefaultFuture`），唤醒调用线程，返回结果。
- **追问：Dubbo 的十层架构？** Service、Config、Proxy、Registry、Cluster、Monitor、Protocol、Exchange、Transport、Serialize。面试能讲清 Proxy → Cluster → Protocol → Exchange → Transport 主链路就够了。
- **追问：为什么提供端用 Wrapper 而不是反射？** Dubbo 用 Javassist 为每个实现类生成 Wrapper 类，内部用 `if (methodName.equals("xxx")) return impl.xxx(args)` 直接调用，比反射快。

### 3. Dubbo SPI 和 JDK SPI 区别？（必问）（高级）

**主问：** Dubbo SPI 和 JDK SPI 区别？（必问）
| | JDK SPI | Dubbo SPI |
|---|---|---|
| 配置 | `META-INF/services/接口名`，只写实现类 | `META-INF/dubbo/接口名`，`key=实现类` |
| 加载 | 一次性加载并实例化所有实现 | 按 key 按需加载，懒加载 |
| 依赖注入 | 无 | 支持（setter 注入其他扩展） |
| AOP | 无 | **Wrapper 类**自动包装（构造器参数是接口类型的实现类） |
| 自适应 | 无 | **`@Adaptive`**：运行时根据 URL 参数选择实现 |
| 自动激活 | 无 | **`@Activate`**：按条件（group、value）自动激活，Filter 链就靠它 |
- **追问：`@Adaptive` 原理？** 为接口动态生成一个 `Xxx$Adaptive` 类，方法里从 URL 中读取参数（比如 `protocol=dubbo`、`loadbalance=random`），再调用 `ExtensionLoader.getExtension(name)` 获取真正的实现。所以 Dubbo 的配置全部汇聚在 URL 里，URL 是贯穿全框架的配置总线。
- **追问：怎么扩展一个 Filter？** 实现 `org.apache.dubbo.rpc.Filter`，加 `@Activate(group = {CONSUMER, PROVIDER})`，在 `META-INF/dubbo/org.apache.dubbo.rpc.Filter` 里写 `myFilter=com.xxx.MyFilter`。（代码见第五部分）

---

## 二、服务治理

### 4. 负载均衡策略？（初级）

**主问：** 负载均衡策略？
| 策略 | 说明 |
|---|---|
| Random（默认） | 按权重随机 |
| RoundRobin | 平滑加权轮询（类似 Nginx） |
| LeastActive | 最少活跃调用数，慢的机器收到的请求少 |
| ShortestResponse（2.7.7+） | 最短响应时间 × 活跃数 |
| ConsistentHash | 一致性哈希，相同参数到同一台（虚拟节点默认 160 个） |
| P2C / Adaptive（3.x） | 随机选两个，比较负载选一个；自适应根据 CPU 和延迟 |
- **追问：LeastActive 怎么统计活跃数？** 消费端 `ActiveLimitFilter` / `RpcStatus` 记录每个 Invoker 正在进行的调用数，调用前 +1，结束 -1。
- **追问：新启动的机器为什么不立刻收到全量流量？** **预热（warmup）**：默认 10 分钟内按启动时长线性增加权重，避免 JIT 未编译、缓存未加载时被打垮。
- **追问：一致性哈希的用处？** 有状态的场景（本地缓存命中率、同一用户请求到同一台），只对第一个参数哈希（`hash.arguments` 可改）。

### 5. 集群容错策略？（必问）（中级）

**主问：** 集群容错策略？（必问）
| 策略 | 说明 | 适用 |
|---|---|---|
| **Failover**（默认） | 失败自动重试其他机器，默认重试 2 次（共 3 次） | 读操作、幂等操作 |
| Failfast | 失败立即报错 | 非幂等写操作（新增订单） |
| Failsafe | 失败忽略，返回空 | 写审计日志 |
| Failback | 失败后台定时重发 | 消息通知 |
| Forking | 并行调用多个，一个成功即返回 | 实时性要求高的读 |
| Broadcast | 逐个调用所有提供者，任一失败则失败 | 通知所有节点刷新缓存 |
| Available | 调用第一个可用的 | |
| ZoneAware（3.x） | 优先同区域 | 多机房 |
- **追问：Failover 重试有什么风险？** 非幂等接口重复执行（重复下单、重复扣款）；超时后重试会把压力放大 3 倍（下游已经慢了还要多打两次），造成雪崩。写接口配 `retries=0` 或 Failfast，读接口重试也要配合合理超时。
- **追问：超时后提供者还在执行吗？** 是的。超时只是消费者不等了，提供者的线程还在跑，可能执行成功。所以"超时"不等于"失败"，写接口必须幂等或通过查询确认结果。

### 6. 超时、重试怎么配置？优先级？（中级）

**主问：** 超时、重试怎么配置？优先级？
- 方法级 > 接口级 > 全局；同级别时**消费者 > 提供者**。推荐提供者配置默认超时（提供者最清楚自己的耗时），消费者按需覆盖。
- 超时要按调用链逐层递减：网关 3s → 服务 A 2s → 服务 B 1s，否则上游已超时、下游还在执行，浪费资源。
- **追问：怎么实现超时控制？** 消费端 `DefaultFuture` 由时间轮（`HashedWheelTimer`）检查超时，超时后返回 `TimeoutException` 并移除 Future。3.x 支持 `timeout-countdown`：把剩余超时时间通过上下文传给下游，下游超时自动缩短（deadline 传递）。

### 7. 路由规则？（中级）

**主问：** 路由规则？
- **条件路由**：`host = 10.0.0.1 => host = 10.0.0.2`（来自某个 IP 的请求只路由到某台）；读写分离、黑名单。
- **标签路由**：给 Provider 打标签（`dubbo.provider.tag=gray`），消费端 `RpcContext.setAttachment("dubbo.tag", "gray")`，请求优先路由到对应标签的实例 → 实现**灰度发布 / 全链路灰度**。
- **脚本路由**、**Mesh 路由**（3.x，兼容 Istio VirtualService）。
- 规则存在配置中心，动态生效。

### 8. 服务降级和 Mock？（中级）

**主问：** 服务降级和 Mock？
- `mock="return null"`：调用失败时返回 null；`mock="force:return null"`：不发起调用直接返回（大促时屏蔽非核心服务）。
- `mock="true"`：调用失败时使用 `接口名Mock` 类的实现（本地伪装）。
- 生产更常用 Sentinel 的 Dubbo 适配（`sentinel-apache-dubbo3-adapter`）做限流和熔断。

### 9. Dubbo 线程模型？（高级）

**主问：** Dubbo 线程模型？
- **IO 线程**：Netty 的 EventLoop，负责读写和编解码。
- **业务线程池**：默认 fixed 200 线程，队列 0（SynchronousQueue），满了直接拒绝（`Thread pool is EXHAUSTED`）。
- **Dispatcher 派发策略**：`all`（默认，所有消息都派发到业务线程池）、`direct`（全在 IO 线程，适合极快的逻辑）、`message`（只派发请求和响应）、`execution`、`connection`。
- 3.x 消费端默认用 **ThreadlessExecutor**：同步调用时响应在调用线程本身处理，减少线程切换（2.7.5+）。
- **追问：`Thread pool is EXHAUSTED` 怎么排查？** jstack 看业务线程卡在哪（慢 SQL、下游慢、锁）；临时扩大线程数或扩容实例；根本是治理慢调用，配合限流。

### 10. Dubbo 支持哪些协议和序列化？（中级）

**主问：** Dubbo 支持哪些协议和序列化？
| 协议 | 特点 |
|---|---|
| **dubbo**（2.x 默认） | 单一长连接 + NIO + Hessian2，适合小数据量高并发 |
| **tri（Triple，3.x 推荐）** | 基于 HTTP/2，兼容 gRPC，支持 Stream 流式调用、跨语言、网关友好 |
| rest | HTTP + JSON |
| grpc / http / rmi / hessian | 兼容 |
- 序列化：Hessian2（默认）、**Protobuf**（Triple 推荐）、FastJson2（3.2+）、Kryo、FST。
- **追问：dubbo 协议为什么不适合传大文件？** 单一长连接，大包会阻塞其他请求，且带宽有限；大文件用其他通道（对象存储）。
- **追问：Dubbo 协议头？** 16 字节：魔数 `0xdabb`（2B）+ 标志位（请求/响应、双向、事件、序列化类型）+ 状态（1B）+ 请求 ID（8B）+ 消息体长度（4B）。解决粘包半包的思路和 Netty 题库里的自定义协议一样。

### 11. Dubbo 3 有什么变化？（新热点）（高级）

**主问：** Dubbo 3 有什么变化？（新热点）
1. **应用级服务发现**：2.x 是接口级注册（每个接口一条注册数据，一个应用 100 个接口 × 100 个实例 = 1 万条），注册中心压力大；3.x 默认按应用注册（一个实例一条，接口元数据放元数据中心），和 Spring Cloud / K8s 服务模型对齐，支持百万实例。
2. **Triple 协议**：HTTP/2，兼容 gRPC，跨语言、支持流式调用，可以直接被浏览器 / 网关调用。
3. **云原生 / Mesh**：Proxyless Mesh（直接对接 Istio 控制面）、K8s 原生服务发现。
4. 性能：更少的内存占用，消费端 ThreadlessExecutor 等。
- **追问：2.x 升级到 3.x 怎么迁移？** 双注册（`register-mode=all`），消费端 `migration` 规则按比例逐步切换到应用级发现（`APPLICATION_FIRST`），全部升级后改为 `instance`。

### 12. 优雅上下线？（高级）

**主问：** 优雅上下线？
- **上线**：延迟暴露（`delay`）、预热权重；K8s 下配合 readiness 探针（Dubbo 3 提供 qos `/ready`）。
- **下线**：先从注册中心注销 → 消费者收到推送摘除该节点 → 等待在途请求完成（`dubbo.service.shutdown.wait`，默认 10 秒）→ 关闭连接和线程池。Provider 还会主动发 readonly 事件通知消费者不要再发新请求。
- **追问：为什么 kill -9 会有调用失败？** 不会执行 ShutdownHook，注册中心要等会话超时才删除节点（ZK 默认几十秒），期间消费者还在调用。

---

## 三、docker-compose 搭建环境（ZooKeeper 集群 + Nacos + Dubbo Admin）

```yaml
# docker-compose.yml
x-zk: &zk
  image: zookeeper:3.9
  restart: always
  networks: [dubbo]

services:
  zk1:
    <<: *zk
    hostname: zk1
    ports: ["2181:2181"]
    environment:
      ZOO_MY_ID: 1
      ZOO_SERVERS: server.1=zk1:2888:3888;2181 server.2=zk2:2888:3888;2181 server.3=zk3:2888:3888;2181
  zk2:
    <<: *zk
    hostname: zk2
    ports: ["2182:2181"]
    environment:
      ZOO_MY_ID: 2
      ZOO_SERVERS: server.1=zk1:2888:3888;2181 server.2=zk2:2888:3888;2181 server.3=zk3:2888:3888;2181
  zk3:
    <<: *zk
    hostname: zk3
    ports: ["2183:2181"]
    environment:
      ZOO_MY_ID: 3
      ZOO_SERVERS: server.1=zk1:2888:3888;2181 server.2=zk2:2888:3888;2181 server.3=zk3:2888:3888;2181

  nacos:                                   # 可选：用 Nacos 做注册中心 / 配置中心
    image: nacos/nacos-server:v2.3.2
    environment: { MODE: standalone, NACOS_AUTH_ENABLE: "false" }
    ports: ["8848:8848", "9848:9848"]
    networks: [dubbo]

  dubbo-admin:                             # 控制台：服务查询、路由规则、权重、Mock
    image: apache/dubbo-admin:0.6.0
    environment:
      admin.registry.address: zookeeper://zk1:2181
      admin.config-center: zookeeper://zk1:2181
      admin.metadata-report.address: zookeeper://zk1:2181
    ports: ["38080:38080"]
    depends_on: [zk1, zk2, zk3]
    networks: [dubbo]

networks:
  dubbo: {}
```

```bash
docker compose up -d
docker exec -it $(docker ps -qf name=zk1) zkServer.sh status   # Mode: follower / leader
docker exec -it $(docker ps -qf name=zk1) zkCli.sh ls /dubbo    # 启动 Provider 后能看到注册的服务
# Dubbo Admin: http://localhost:38080 （默认 root/root）
```
> Dubbo Admin 镜像的版本号和环境变量名以官方仓库为准，旧版本也可以用 `apache/dubbo-admin` 的 latest。

- **追问：演示故障转移？** 启动两个 Provider，消费者循环调用；停掉一个 Provider，ZK 临时节点删除后消费者自动摘除，Failover 期间失败的请求会重试到另一台。
- **追问：演示灰度？** 在 Dubbo Admin 配置标签路由，把一个实例打上 `gray` 标签，带灰度标记的请求只打到它。

---

## 四、场景设计题

### 场景1：调用超时了，订单到底创建没有？
**问题**：下单接口调用订单服务超时，消费端 Failover 重试，结果创建了两个订单。
**方案**：
1. 写接口 `retries=0`（或 Failfast），不自动重试。
2. 接口幂等：调用方生成 `requestId`（或业务唯一单号），提供者用唯一索引 / Redis `SET NX` 去重。
3. 超时后不确定结果：调用方通过查询接口确认，或者让提供者返回"处理中"状态，异步回调结果。
4. 超时时间按调用链递减，提供者内部也要设置数据库、下游超时。
- **追问：为什么不能只靠"不重试"？** 网关、前端、MQ 都可能重试，幂等必须在提供者实现。

### 场景2：服务雪崩（一个下游慢拖垮整条链路）
- 现象：B 服务慢 → A 的 Dubbo 业务线程全部阻塞等待 B → A 的线程池满 `EXHAUSTED` → A 的调用方也开始超时。
- 治理：
  1. 合理超时 + 禁止对慢接口重试；
  2. Sentinel 熔断（慢调用比例、异常比例），熔断后返回降级数据；
  3. 限流（提供者 `executes` 限制方法并发，消费者 `actives` 限制并发调用数）；
  4. 线程池隔离：核心和非核心接口用不同的服务分组或不同线程池（3.x 支持服务级线程池 `executor`）；
  5. 大促时 `mock=force` 屏蔽非核心服务。

### 场景3：全链路灰度发布
- 网关根据用户 ID 白名单或 Header 打灰度标记，放入 `RpcContext` attachment（`dubbo.tag=gray`）。
- 灰度实例启动参数 `-Ddubbo.provider.tag=gray`；标签路由让带标记的请求只访问灰度实例，没有灰度实例时降级到正常实例（`dubbo.force.tag=false`）。
- attachment 在 Dubbo 调用链中自动透传（隐式参数），但**跨线程、跨 MQ 会丢**：线程池用 TTL，MQ 消息头里带上标记。

### 场景4：链路追踪 / 上下文透传（traceId、用户信息、租户）
- 消费端 Filter 把 MDC 里的 traceId 放入 attachment；提供端 Filter 取出放入 MDC，调用结束清理。（代码见第五部分）
- 生产上用 SkyWalking / OpenTelemetry 的 Dubbo 插件自动完成。
- **追问：attachment 和 RpcContext 的作用域？** 3.x 分为 `ServerAttachment`、`ClientAttachment`、`ServerContext`，`ClientAttachment` 只对下一次调用有效，`RpcContext.getServiceContext()` 是当前调用上下文。

### 场景5：大促前流量预估和容量规划
- 压测得到单实例 QPS（比如 2000），预估峰值 6 万 QPS → 需要 30 台，再加 30% 冗余；
- 预热：新扩容机器提前启动，Dubbo warmup 权重逐步上升；
- 预案：非核心服务降级开关、限流阈值、路由隔离（把大客户流量隔离到独立实例组）。

### 场景6：跨语言调用（Go / Python 调 Java Dubbo 服务）
- Dubbo 3 Triple 协议 + Protobuf IDL，Go 用 dubbo-go 或标准 gRPC 客户端直接调用。
- 前端 / 网关可以直接通过 HTTP/2 或 HTTP/1（Triple 支持 `application/json` POST）调用，不需要再写一层 REST 适配。

### 场景7：泛化调用（网关、测试平台不依赖 API jar）
- `GenericService.$invoke(method, paramTypes, args)`，参数用 Map 表示 POJO；用于 API 网关把 HTTP 转换为 Dubbo 调用、测试平台调用任意接口。（代码见第五部分）

---

## 五、Java 实现（Spring Boot 3 + Dubbo 3）

### 5.1 依赖与模块划分
```
dubbo-demo/
├── order-api/        # 接口 + DTO（provider 和 consumer 都依赖）
├── order-provider/
└── order-consumer/
```

```xml
<dependency>
  <groupId>org.apache.dubbo</groupId>
  <artifactId>dubbo-spring-boot-starter</artifactId>
  <version>3.3.1</version>
</dependency>
<dependency>
  <groupId>org.apache.dubbo</groupId>
  <artifactId>dubbo-zookeeper-curator5-spring-boot-starter</artifactId>
  <version>3.3.1</version>
</dependency>
```

### 5.2 API 模块
```java
public record CreateOrderReq(String requestId, long userId, long skuId, int count) implements Serializable {}
public record OrderDTO(String orderNo, long userId, long amount, String status) implements Serializable {}

public interface OrderService {
    OrderDTO create(CreateOrderReq req);       // 写接口：不重试、幂等
    OrderDTO get(String orderNo);              // 读接口：可重试
    List<OrderDTO> listByUser(long userId, int page, int size);
}
```
> DTO 必须实现 `Serializable`（Hessian2）。Dubbo 3.2+ 默认开启序列化类检查，非白名单的类会被拒绝，可通过 `dubbo.application.serialize-check-status` 和 `security/serialize.allowlist` 配置。

### 5.3 Provider
```yaml
# order-provider application.yml
dubbo:
  application:
    name: order-provider
    qos-port: 22222
    register-mode: instance          # 3.x 应用级注册
  registry:
    address: zookeeper://localhost:2181?backup=localhost:2182,localhost:2183
  config-center:
    address: zookeeper://localhost:2181
  metadata-report:
    address: zookeeper://localhost:2181
  protocol:
    name: tri                        # Triple；用 dubbo 协议改成 dubbo，端口 20880
    port: 50051
    threads: 200
    threadpool: fixed
  provider:
    timeout: 1000                    # 提供者设置默认超时
    retries: 0
    filter: traceFilter
```

```java
@DubboService(
        version = "1.0.0",
        group = "order",
        timeout = 1000,
        warmup = 120000,                                     // 2 分钟预热
        methods = {
            @Method(name = "create", retries = 0),           // 写接口不重试
            @Method(name = "get", retries = 2, timeout = 300)
        },
        executes = 100)                                       // 每个方法最大并发执行数（限流）
@RequiredArgsConstructor
@Slf4j
public class OrderServiceImpl implements OrderService {

    private final OrderMapper orderMapper;
    private final StringRedisTemplate redis;

    @Override
    @Transactional(rollbackFor = Exception.class)
    public OrderDTO create(CreateOrderReq req) {
        // 幂等：同一个 requestId 只创建一次
        Boolean first = redis.opsForValue().setIfAbsent("order:req:" + req.requestId(), "1", Duration.ofHours(24));
        if (Boolean.FALSE.equals(first)) {
            return orderMapper.findByRequestId(req.requestId());   // 返回第一次的结果
        }
        String orderNo = "O" + System.currentTimeMillis() + req.userId() % 1000;
        // order 表 request_id 唯一索引，Redis 失效时兜底
        orderMapper.insert(orderNo, req.requestId(), req.userId(), req.skuId(), req.count());
        log.info("order created {}", orderNo);
        return new OrderDTO(orderNo, req.userId(), 0, "CREATED");
    }

    @Override
    public OrderDTO get(String orderNo) { return orderMapper.findByOrderNo(orderNo); }

    @Override
    public List<OrderDTO> listByUser(long userId, int page, int size) {
        return orderMapper.listByUser(userId, page * size, Math.min(size, 100));
    }
}
```

```java
@SpringBootApplication
@EnableDubbo
public class ProviderApp {
    public static void main(String[] args) { SpringApplication.run(ProviderApp.class, args); }
}
```

### 5.4 Consumer
```yaml
dubbo:
  application:
    name: order-consumer
    qos-port: 22223
  registry:
    address: zookeeper://localhost:2181?backup=localhost:2182,localhost:2183
  consumer:
    check: false                     # 启动时不检查提供者是否存在（避免启动顺序依赖）
    timeout: 1500
    loadbalance: leastactive
    filter: traceFilter
```

```java
@Service
@Slf4j
public class CheckoutService {

    @DubboReference(version = "1.0.0", group = "order", cluster = "failfast",
            methods = @Method(name = "create", timeout = 2000, retries = 0),
            mock = "com.demo.order.OrderServiceMock")              // 失败时本地伪装
    private OrderService orderService;

    public OrderDTO checkout(long uid, long skuId) {
        String requestId = UUID.randomUUID().toString();           // 由调用方生成，重试时复用
        try {
            return orderService.create(new CreateOrderReq(requestId, uid, skuId, 1));
        } catch (RpcException e) {
            if (e.isTimeout()) {
                // 超时 ≠ 失败：用同一个 requestId 查询或重发确认结果
                log.warn("create order timeout, requestId={}", requestId);
                return orderService.create(new CreateOrderReq(requestId, uid, skuId, 1));   // 幂等，安全
            }
            throw e;
        }
    }
}

/** 降级实现：类名 = 接口名 + Mock，或在 mock 属性里写全限定名 */
public class OrderServiceMock implements OrderService {
    public OrderDTO create(CreateOrderReq req) { throw new RpcException("订单服务繁忙，请稍后重试"); }
    public OrderDTO get(String orderNo) { return new OrderDTO(orderNo, 0, 0, "UNKNOWN"); }
    public List<OrderDTO> listByUser(long userId, int page, int size) { return List.of(); }
}
```

### 5.5 异步调用（CompletableFuture）
```java
public interface PriceService {
    CompletableFuture<Long> priceAsync(long skuId);   // 接口直接定义异步方法
}

@DubboService
public class PriceServiceImpl implements PriceService {
    private final Executor bizPool = Executors.newFixedThreadPool(32);
    @Override
    public CompletableFuture<Long> priceAsync(long skuId) {
        // 提供端异步：释放 Dubbo 业务线程，用自己的线程池执行
        return CompletableFuture.supplyAsync(() -> queryPrice(skuId), bizPool);
    }
    private long queryPrice(long skuId) { return 9900; }
}

// 消费端：并行调用多个服务
@DubboReference private PriceService priceService;
@DubboReference private StockServiceAsync stockService;

public Detail detail(long skuId) {
    CompletableFuture<Long> p = priceService.priceAsync(skuId);
    CompletableFuture<Integer> s = stockService.stockAsync(skuId);
    return p.thenCombine(s, Detail::new).orTimeout(500, TimeUnit.MILLISECONDS).join();
}
```

### 5.6 自定义 Filter：traceId 透传
```java
@Activate(group = {CommonConstants.CONSUMER, CommonConstants.PROVIDER}, order = -10000)
public class TraceFilter implements Filter {

    private static final String KEY = "traceId";

    @Override
    public Result invoke(Invoker<?> invoker, Invocation inv) throws RpcException {
        boolean provider = RpcContext.getServiceContext().isProviderSide();
        if (provider) {
            String traceId = inv.getAttachment(KEY);                      // 从请求里取
            MDC.put(KEY, traceId != null ? traceId : UUID.randomUUID().toString().replace("-", ""));
            try {
                return invoker.invoke(inv);
            } finally {
                MDC.remove(KEY);                                          // 业务线程复用，必须清理
            }
        } else {
            String traceId = MDC.get(KEY);
            if (traceId != null) RpcContext.getClientAttachment().setAttachment(KEY, traceId);   // 放入请求
            long start = System.nanoTime();
            try {
                return invoker.invoke(inv);
            } finally {
                long ms = (System.nanoTime() - start) / 1_000_000;
                if (ms > 500) LoggerFactory.getLogger(TraceFilter.class)
                        .warn("slow rpc {}.{} {}ms", invoker.getInterface().getSimpleName(), inv.getMethodName(), ms);
            }
        }
    }
}
```
```
# src/main/resources/META-INF/dubbo/org.apache.dubbo.rpc.Filter
traceFilter=com.demo.dubbo.TraceFilter
```

### 5.7 自定义负载均衡（SPI 扩展）：同机房优先
```java
public class ZoneFirstLoadBalance extends AbstractLoadBalance {
    public static final String NAME = "zonefirst";
    private final String myZone = System.getenv().getOrDefault("ZONE", "default");
    private final RandomLoadBalance fallback = new RandomLoadBalance();

    @Override
    protected <T> Invoker<T> doSelect(List<Invoker<T>> invokers, URL url, Invocation inv) {
        List<Invoker<T>> sameZone = invokers.stream()
                .filter(i -> myZone.equals(i.getUrl().getParameter("zone")))   // 提供者 URL 参数：dubbo.provider.parameters.zone
                .toList();
        // 有同机房实例就只在同机房里选，否则跨机房
        return fallback.select(sameZone.isEmpty() ? invokers : sameZone, url, inv);
    }
}
```
```
# META-INF/dubbo/org.apache.dubbo.rpc.cluster.LoadBalance
zonefirst=com.demo.dubbo.ZoneFirstLoadBalance
```
```java
@DubboReference(loadbalance = "zonefirst") private OrderService orderService;
```

### 5.8 泛化调用（网关 / 测试平台）
```java
public Object genericInvoke(String iface, String method, String[] types, Object[] args) {
    ReferenceConfig<GenericService> ref = new ReferenceConfig<>();
    ref.setInterface(iface);
    ref.setVersion("1.0.0");
    ref.setGroup("order");
    ref.setGeneric("true");
    ref.setTimeout(2000);
    // ReferenceConfig 很重，生产上用 SimpleReferenceCache 缓存，不要每次 new
    GenericService svc = SimpleReferenceCache.getCache().get(ref);
    return svc.$invoke(method, types, args);   // POJO 参数用 Map 表示，结果也是 Map
}

// 调用：genericInvoke("com.demo.order.OrderService", "get", new String[]{"java.lang.String"}, new Object[]{"O123"})
```

### 5.9 Sentinel 限流熔断（Dubbo 适配）
```xml
<dependency>
  <groupId>com.alibaba.csp</groupId>
  <artifactId>sentinel-apache-dubbo3-adapter</artifactId>
  <version>1.8.8</version>
</dependency>
```
```java
@PostConstruct
public void initRules() {
    // 资源名格式：接口全名:方法名(参数类型)
    String res = "com.demo.order.OrderService:create(com.demo.order.CreateOrderReq)";
    FlowRuleManager.loadRules(List.of(new FlowRule(res).setCount(500).setGrade(RuleConstant.FLOW_GRADE_QPS)));
    DegradeRuleManager.loadRules(List.of(new DegradeRule(res)
            .setGrade(RuleConstant.DEGRADE_GRADE_RT).setCount(800)        // 超过 800ms 算慢
            .setSlowRatioThreshold(0.5).setMinRequestAmount(20)
            .setStatIntervalMs(10000).setTimeWindow(10)));
    // 被限流或熔断时的返回
    DubboAdapterGlobalConfig.setConsumerFallback((invoker, inv, ex) ->
            AsyncRpcResult.newDefaultAsyncResult(new RpcException("服务繁忙"), inv));
}
```

### 5.10 代码亮点
| 代码点 | 能讲什么 |
|---|---|
| 写接口 `retries=0` + requestId 幂等 | Failover 重复执行、超时 ≠ 失败 |
| 提供者设默认超时、方法级覆盖 | 配置优先级 |
| `warmup` | 预热权重 |
| `executes` / `actives` | 提供者、消费者并发限流 |
| `mock` 本地伪装 | 降级 |
| 异步接口 + 自定义线程池 | 释放 Dubbo 业务线程 |
| Filter + attachment | SPI 自动激活、隐式参数透传、MDC 清理 |
| 自定义 LoadBalance | SPI 扩展机制、同机房优先 |
| 泛化调用 + ReferenceCache | 网关场景、ReferenceConfig 很重要缓存 |

---

## 六、答题模板
1. **架构**：Provider / Consumer / Registry，注册中心不在调用链路上。
2. **调用流程**：Proxy → Filter → Cluster → Directory → Router → LoadBalance → Protocol → Netty。
3. **SPI**：和 JDK SPI 对比，@Adaptive、@Activate、Wrapper，URL 是配置总线。
4. **治理**：负载均衡、容错（Failover 的风险）、超时重试、路由灰度、降级。
5. **Dubbo 3**：应用级服务发现、Triple、云原生。
