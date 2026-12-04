---
title: "ZooKeeper 面试题库：原理 + 集群搭建 + 场景设计 + Java 实现"
date: 2026-12-03
order: 230
summary: "ZNode 与 Watcher、会话、ZAB 与选举、分布式锁与 Leader 选举，Curator 实现"
kind: qa
---

> 结构：主问 → 追问 → 答案。以 ZooKeeper 3.8 / 3.9 + Curator 5.x 为准。

---

## 一、基础与数据模型

### 1. ZooKeeper 是什么？能做什么？（初级）

**主问：** ZooKeeper 是什么？能做什么？
**答**：分布式协调服务，提供一个类文件系统的树形数据结构（ZNode），保证**顺序一致性**和高可用。典型用途：
- 注册中心（Dubbo、早期 Kafka）、配置中心；
- 分布式锁、Leader 选举（Master 选举）；
- 集群成员管理、分布式队列、分布式屏障、命名服务。
- **追问：ZK 适合存大量数据吗？** 不适合。每个节点数据默认上限 1MB（`jute.maxbuffer`），且全部数据在内存中，所有写都要经过 Leader 广播。它适合存少量关键的协调元数据（KB 级）。

### 2. ZNode 有哪些类型？（必问）（初级）

**主问：** ZNode 有哪些类型？（必问）
| 类型 | 特点 | 用途 |
|---|---|---|
| 持久节点（PERSISTENT） | 客户端断开后仍存在 | 配置、服务根目录 |
| 持久顺序节点 | 自动在名字后追加 10 位递增序号 | 分布式队列、全局序号 |
| **临时节点（EPHEMERAL）** | 会话结束自动删除，不能有子节点 | 服务实例注册、在线状态 |
| **临时顺序节点** | 临时 + 递增序号 | **分布式锁、Leader 选举** |
| 容器节点（CONTAINER，3.5+） | 最后一个子节点删除后自动删除 | 锁的父目录 |
| TTL 节点（3.5+） | 一段时间没有修改且无子节点就删除（需开启 `extendedTypesEnabled`） | |
- **追问：ZNode 的 Stat 结构有哪些重要字段？** `czxid`（创建事务 ID）、`mzxid`（最后修改事务 ID）、`version`（数据版本，用于乐观锁 CAS）、`cversion`（子节点版本）、`ephemeralOwner`（临时节点所属会话 ID，持久节点为 0）、`numChildren`。
- **追问：怎么用 version 实现乐观锁？** `setData(path, data, expectedVersion)`，版本不一致抛 `BadVersionException`，`-1` 表示不检查版本。

### 3. Watcher 机制？（中级）

**主问：** Watcher 机制？
- 客户端在 `getData` / `exists` / `getChildren` 时注册 Watcher，节点发生变化（创建、删除、数据变化、子节点变化）时服务端推送通知，客户端回调。
- **特点**：
  1. **一次性触发**（3.6 之前）：触发一次后失效，要重新注册；3.6+ 支持 `addWatch` 持久监听（`PERSISTENT` / `PERSISTENT_RECURSIVE` 递归监听子树）。
  2. **轻量**：通知只告诉"哪个节点发生了什么事件"，不带数据，客户端要自己再去读。
  3. **有序**：客户端先收到 Watcher 通知，才能看到变化后的数据。
  4. 回调在客户端单个 EventThread 中串行执行，回调里不要做耗时操作。
- **追问：一次性触发会丢事件吗？** 会。从收到通知到重新注册 Watcher 之间的变化会漏掉（但重新读取数据时能读到最新状态）。所以 ZK 适合"感知最新状态"，不适合"捕获每一次变化"。Curator 的 `CuratorCache` 帮你自动重新注册并维护本地缓存。
- **追问：大量客户端 watch 同一个节点有什么问题？** 节点变化时服务端要推送给所有客户端，所有客户端再同时来读——**羊群效应**。分布式锁要避免所有等待者 watch 同一个节点。

### 4. 会话（Session）机制？（高级）

**主问：** 会话（Session）机制？
- 客户端和某个服务器建立 TCP 长连接，形成会话，有 `sessionId` 和 `sessionTimeout`（客户端申请，服务端限制在 `2 × tickTime` ~ `20 × tickTime` 之间）。
- 客户端定期发心跳（PING）；连接断开后，客户端可以在超时时间内连到集群里的其他服务器**恢复同一个会话**（临时节点不丢）。
- 超过 sessionTimeout 没有恢复 → 服务端判定会话过期，删除该会话所有临时节点，触发 Watcher。
- **客户端状态**：CONNECTING → CONNECTED → （断开）SUSPENDED / Disconnected → 重连成功 RECONNECTED，或超时 **EXPIRED**。
- **追问：会话过期了客户端要做什么？** 原来的 ZooKeeper 对象不能再用，必须新建连接，重新创建临时节点（重新注册服务、重新抢锁）、重新注册 Watcher。Curator 的 `ConnectionStateListener` 处理 `LOST` / `RECONNECTED`。
- **追问：服务端怎么检测会话超时？** 分桶策略：按过期时间点把会话放进不同的桶（以 tickTime 为间隔），每个 tick 检查一个桶，避免逐个扫描。

---

## 二、集群与一致性

### 5. 集群角色？（初级）

**主问：** 集群角色？
| 角色 | 职责 |
|---|---|
| Leader | 处理所有写请求（事务请求），发起提案，维护和 Follower 的心跳 |
| Follower | 处理读请求，转发写请求给 Leader，**参与投票**（选举和写提案） |
| Observer（3.3+） | 处理读请求，转发写请求，**不参与投票** |
- **追问：Observer 有什么用？** 扩展读能力而不影响写性能（投票人数越多，写入需要等待的 ACK 越多）；跨机房部署时，远端机房放 Observer，避免跨机房投票延迟。
- **追问：为什么集群节点数推荐奇数？** 过半机制：3 台容忍 1 台故障，4 台也只能容忍 1 台（需要 3 票），多出来的一台不增加容错能力反而增加写延迟。

### 6. ZAB 协议？（必问）（高级）

**主问：** ZAB 协议？（必问）
**ZAB（ZooKeeper Atomic Broadcast）** 是为 ZK 设计的崩溃可恢复的原子广播协议，有两种模式：

**1）消息广播（正常运行）**——类似简化的两阶段提交：
1. Leader 收到写请求，生成事务 Proposal，分配全局递增的 **ZXID**；
2. Leader 把 Proposal 放入每个 Follower 对应的 FIFO 队列发送；
3. Follower 把事务写入磁盘日志，返回 ACK；
4. Leader 收到**过半** ACK（包括自己）后提交，发送 COMMIT 给所有 Follower，同时 INFORM 给 Observer；
5. Follower 收到 COMMIT 后应用到内存数据库。

**2）崩溃恢复（Leader 挂了或失去过半 Follower）**：
1. **选举**新 Leader（ZXID 最大的优先）；
2. **数据同步**：新 Leader 确保所有已经在过半机器上提交的事务都被保留，所有只在旧 Leader 上提出、没有被过半确认的事务被丢弃；Follower 根据和 Leader 的差异做 DIFF（差量同步）、TRUNC（回滚）、SNAP（全量快照）同步；
3. 过半 Follower 同步完成后，进入消息广播模式对外服务。

- **追问：ZXID 结构？** 64 位：高 32 位是 **epoch**（Leader 纪元，每次选出新 Leader +1），低 32 位是该纪元内的递增计数。epoch 保证旧 Leader 恢复后发出的提案会被拒绝（因为 epoch 更小）。
- **追问：为什么不是严格的 2PC？** 不需要所有节点都 ACK，过半即可；没有事务回滚阶段（失败的 Follower 后续同步数据）。
- **追问：ZAB 和 Raft 区别？** 思想非常相似（单 Leader、过半提交、任期号 epoch / term）。差异：ZAB 选举后有专门的数据同步阶段，Raft 靠日志复制过程中逐条修复；Raft 只有日志最新的节点能当选，ZAB 选 ZXID 最大的；ZAB 心跳方向是 Follower → Leader 也有检测；Raft 论文更易理解、实现（etcd）更多。

### 7. Leader 选举过程？（必问）（高级）

**主问：** Leader 选举过程？（必问）
**服务器状态**：LOOKING（选举中）、FOLLOWING、LEADING、OBSERVING。

**投票内容**：`(myid, ZXID, epoch)`。

**比较规则（PK）**：
1. 先比 **epoch**，大的胜；
2. epoch 相同比 **ZXID**，大的胜（数据最新）；
3. ZXID 相同比 **myid**，大的胜。

**启动时选举（3 台）**：
1. 每台先投自己，广播投票；
2. 收到别人的投票后按规则比较，如果对方更优就改投对方并重新广播；
3. 某台获得**过半**投票即成为 Leader，其他变为 Follower。
- 例子：三台 myid 1、2、3 依次启动，数据都为空。1 启动投自己，没过半；2 启动，1 和 2 比较 myid，都投 2，2 得 2 票过半成为 Leader；3 启动时发现已有 Leader，直接成为 Follower。所以 Leader 不一定是 myid 最大的。

**运行时选举**：Leader 宕机，剩余节点进入 LOOKING，重复上面的过程，ZXID 最大（数据最新）的胜出。
- **追问：选举期间集群可用吗？** 不可用（不能读写，客户端会断开连接重试），选举一般在 200ms ~ 几秒内完成。这就是 ZK 是 CP 的体现。
- **追问：脑裂怎么避免？** 过半机制：只有获得过半投票才能成为 Leader，网络分区后最多只有一个分区满足过半；epoch 让旧 Leader 恢复后发出的请求被拒绝。

### 8. ZK 是 CP 还是 AP？一致性是强一致吗？（高级）

**主问：** ZK 是 CP 还是 AP？一致性是强一致吗？
- **CP**：选举期间不可用、少于过半节点存活时不可用。
- 一致性：**顺序一致性**（同一客户端的请求按顺序执行，所有服务器看到相同的事务顺序），**写是线性一致的**，但**读不是**：读请求由连接的那台服务器本地处理，那台 Follower 可能还没同步最新提交 → 读到旧数据。
- **追问：怎么读到最新数据？** 读之前调用 `sync()`，让这台服务器先和 Leader 同步，再读。
- **追问：为什么注册中心更推荐 AP（Nacos / Eureka）？** 服务发现场景宁可读到稍旧的地址列表，也不能因为注册中心选举或网络分区导致所有服务无法发现；ZK 在大规模实例下的写压力（所有注册和心跳）和 Watcher 推送也是瓶颈。

### 9. 读写请求的处理流程？（高级）

**主问：** 读写请求的处理流程？
- **读**：任意服务器直接从内存数据库返回，所以读性能随节点数线性扩展。
- **写**：Follower 转发给 Leader → ZAB 广播 → 过半 ACK → COMMIT → 连接的那台服务器返回客户端。
- **追问：ZK 的写性能瓶颈？** 单 Leader 串行处理所有写 + 每次写都要磁盘 fsync 事务日志 + 过半网络往返。单集群一般几千到一两万写 TPS。事务日志（dataLogDir）应该放在独立的高速磁盘上。

### 10. 数据持久化？（高级）

**主问：** 数据持久化？
- **事务日志**（transaction log）：每个写事务追加写入，预分配文件（64MB）减少磁盘寻道，组提交 fsync。
- **快照**（snapshot）：定期（`snapCount`，默认 10 万次事务左右，加随机偏移避免所有节点同时快照）把内存数据库序列化到磁盘。快照是**模糊快照**（fuzzy snapshot，生成期间数据还在变），恢复时用快照 + 之后的事务日志重放保证正确。
- 需要定期清理（`autopurge.snapRetainCount`、`autopurge.purgeInterval`）。

---

## 三、docker-compose 搭建 3 节点 + 1 Observer 集群

```yaml
# docker-compose.yml
x-zk: &zk
  image: zookeeper:3.9
  restart: always
  networks: [zk]

x-servers: &servers
  ZOO_SERVERS: >-
    server.1=zk1:2888:3888;2181
    server.2=zk2:2888:3888;2181
    server.3=zk3:2888:3888;2181
    server.4=zk4:2888:3888:observer;2181

services:
  zk1:
    <<: *zk
    hostname: zk1
    ports: ["2181:2181", "8081:8080"]          # 8080 是 AdminServer（HTTP 管理接口）
    environment:
      <<: *servers
      ZOO_MY_ID: 1
      ZOO_4LW_COMMANDS_WHITELIST: "srvr,stat,ruok,mntr,conf,cons"
      ZOO_AUTOPURGE_PURGEINTERVAL: 24
      ZOO_AUTOPURGE_SNAPRETAINCOUNT: 5
    volumes: ["./data/zk1/data:/data", "./data/zk1/log:/datalog"]
  zk2:
    <<: *zk
    hostname: zk2
    ports: ["2182:2181"]
    environment: { <<: *servers, ZOO_MY_ID: 2, ZOO_4LW_COMMANDS_WHITELIST: "srvr,stat,ruok,mntr" }
    volumes: ["./data/zk2/data:/data", "./data/zk2/log:/datalog"]
  zk3:
    <<: *zk
    hostname: zk3
    ports: ["2183:2181"]
    environment: { <<: *servers, ZOO_MY_ID: 3, ZOO_4LW_COMMANDS_WHITELIST: "srvr,stat,ruok,mntr" }
    volumes: ["./data/zk3/data:/data", "./data/zk3/log:/datalog"]
  zk4:                                        # Observer：只读扩展，不参与投票
    <<: *zk
    hostname: zk4
    ports: ["2184:2181"]
    environment:
      <<: *servers
      ZOO_MY_ID: 4
      ZOO_CFG_EXTRA: "peerType=observer"
      ZOO_4LW_COMMANDS_WHITELIST: "srvr,stat,ruok,mntr"
    volumes: ["./data/zk4/data:/data", "./data/zk4/log:/datalog"]

networks:
  zk: {}
```

```bash
docker compose up -d
for i in 1 2 3 4; do docker exec $(docker ps -qf name=zk$i) zkServer.sh status 2>/dev/null | grep Mode; done
# Mode: follower / leader / follower / observer

echo srvr | nc localhost 2181          # 四字命令：Zxid、Mode、连接数、延迟
curl localhost:8081/commands/leader    # AdminServer

# 演示 Leader 选举：停掉 Leader 后看谁成为新 Leader
docker stop <leader 容器>
# 演示临时节点：
docker exec -it $(docker ps -qf name=zk1) zkCli.sh
  create -e /demo/ephemeral "hello"     # 退出 zkCli 后节点消失
  create -s /demo/seq- ""                # /demo/seq-0000000000
  get -w /demo/config                    # 注册 watcher，另一个窗口 set 后收到通知
```
- **追问：zoo.cfg 关键参数？** `tickTime=2000`（基本时间单位）、`initLimit=10`（Follower 初始连接 Leader 的最大 tick 数）、`syncLimit=5`（Follower 和 Leader 心跳最大延迟）、`dataDir`、`dataLogDir`（事务日志单独磁盘）、`maxClientCnxns`（单 IP 最大连接数）。
- **追问：怎么动态扩缩容？** 3.5+ 支持动态配置（`reconfigEnabled=true`），`reconfig -add server.5=...` 不用重启集群；老版本需要滚动重启。

---

## 四、场景设计题

### 场景1：分布式锁（必问）
**方案一：临时节点（非公平，有羊群效应）**
- 所有客户端 `create -e /lock`，成功的获得锁，失败的 watch `/lock`；删除后所有等待者被唤醒一起抢。

**方案二：临时顺序节点（公平锁，推荐，Curator 就是这样）**
1. 在 `/locks/order-1` 下创建临时顺序节点 `lock-0000000005`；
2. 获取所有子节点并排序，如果自己是最小的，获得锁；
3. 否则**只 watch 比自己小的前一个节点**（不是 watch 最小的），前一个节点删除时再检查；
4. 释放锁：删除自己的节点；客户端宕机：会话过期，临时节点自动删除，锁自动释放（不会死锁）。

- **追问：为什么只 watch 前一个节点？** 避免羊群效应：每个节点删除只唤醒一个等待者。
- **追问：前一个节点不是因为释放锁、而是它的客户端宕机删除了？** 被唤醒后重新获取子节点列表判断自己是否最小，不是就继续 watch 新的前一个节点。
- **追问：可重入怎么实现？** 客户端本地记录"当前线程 → 锁节点 + 重入次数"（Curator `InterProcessMutex` 用 ConcurrentMap 记录 LockData）。
- **追问：读写锁？** 读锁节点 `read-` 前缀、写锁 `write-` 前缀：读锁只需要前面没有写锁；写锁需要自己是最小的（`InterProcessReadWriteLock`）。
- **追问：ZK 锁和 Redis 锁对比？**
| | ZooKeeper | Redis |
|---|---|---|
| 可靠性 | CP，过半写入，主节点切换不会丢锁 | 异步复制，主从切换可能丢锁 |
| 锁释放 | 客户端宕机会话过期自动释放 | 依赖过期时间，业务没执行完就过期需要续期（看门狗） |
| 公平性 | 顺序节点天然公平 | 默认非公平 |
| 等待方式 | Watcher 通知 | 自旋 / Pub-Sub |
| 性能 | 较低（写要过半，几千 TPS） | 高（几万 TPS） |
| 适用 | 对正确性要求高、并发不高 | 高并发、能接受极小概率失效 |
- **追问：ZK 锁绝对安全吗？** 也不是。客户端长时间 GC 停顿导致会话过期，锁被别人拿走，但它恢复后还以为自己持有锁。需要 fencing token：锁节点的序号单调递增，写资源时带上序号，资源端拒绝更小的序号。

### 场景2：Leader 选举 / Master 选举（定时任务只在一台执行）
- **方案**：所有实例创建临时顺序节点，序号最小的是 Leader；或者都尝试创建同一个临时节点 `/election/leader`，成功的是 Leader，其他 watch 它。
- Curator 提供两种：
  - `LeaderLatch`：选上后一直持有直到关闭，适合"主备"模式；
  - `LeaderSelector`：`takeLeadership()` 执行完就释放，所有实例轮流当 Leader。
- **追问：Leader 和 ZK 断开连接（SUSPENDED）时怎么办？** 应该立即暂停 Leader 工作（因为可能已经有新的 Leader），等 RECONNECTED 后再确认自己是否仍是 Leader；会话 LOST 必须彻底放弃。否则会出现两个 Leader 同时执行任务（"假死"导致的脑裂）。
- **应用**：Kafka 早期 Controller 选举、HDFS NameNode HA（ZKFC）、HBase Master、XXL-JOB 之外的自研调度主节点。

### 场景3：注册中心（服务发现）
- 目录：`/services/{服务名}/providers/{ip:port}`（临时节点，数据是元数据 JSON）。
- 提供者启动时创建临时节点；消费者 `getChildren` 并 watch 子节点变化，本地缓存地址列表。
- 提供者宕机 → 会话过期 → 临时节点删除 → 消费者收到通知更新列表。
- **追问：问题有哪些？** 会话超时期间（默认几十秒）消费者还会调用已宕机的实例，需要配合客户端重试和熔断；大量实例频繁上下线时 Watcher 推送风暴；ZK 选举期间新实例无法注册（CP）；实例多时 Leader 写压力大。所以大规模场景迁移到 Nacos（AP）或 Dubbo 3 应用级注册。

### 场景4：配置中心 / 动态开关
- 配置存在持久节点 `/config/{应用}/{key}`，客户端读取并 watch，变更时收到通知重新读取，热更新本地配置。
- **追问：配置推送有延迟或丢事件吗？** Watcher 一次性 + 通知不带数据，中间变化可能合并，但最终能读到最新值，配置场景可以接受。
- **追问：怎么做灰度发布配置？** 给节点数据加版本和灰度 IP 列表，客户端判断自己是否在灰度范围内。

### 场景5：分布式 ID / 全局序号
- 持久顺序节点：每次创建返回递增序号（10 位，单个父节点下约 21 亿，用完要换父节点）。
- 或者用 `setData` 返回的 `version` 作为计数器。
- **追问：性能？** 每次生成都要一次过半写，几千 TPS，不适合高并发，可以批量申请号段。

### 场景6：集群成员管理 / 心跳检测
- 每个节点在 `/cluster/members` 下创建临时节点，监控程序 watch 子节点，实时感知节点上下线（比如 Kafka 早期 Broker 注册在 `/brokers/ids`）。

### 场景7：分布式屏障 / 队列
- **Barrier**：等所有参与者都到齐（子节点数达到 N）再一起开始，`DistributedDoubleBarrier`。
- **队列**：持久顺序节点作为消息，消费者取最小序号节点并删除。只适合低吞吐，生产用 MQ。

---

## 五、Java 实现（Curator 5）

### 5.1 依赖与客户端配置
```xml
<dependency>
  <groupId>org.apache.curator</groupId>
  <artifactId>curator-recipes</artifactId>
  <version>5.7.0</version>
</dependency>
```

```java
@Configuration
@Slf4j
public class ZkConfig {
    @Bean(initMethod = "start", destroyMethod = "close")
    public CuratorFramework curator() {
        CuratorFramework client = CuratorFrameworkFactory.builder()
                .connectString("localhost:2181,localhost:2182,localhost:2183")
                .sessionTimeoutMs(30_000)
                .connectionTimeoutMs(10_000)
                .retryPolicy(new ExponentialBackoffRetry(1000, 3))   // 指数退避重试
                .namespace("demo")                                    // 所有路径加 /demo 前缀，隔离业务
                .build();
        client.getConnectionStateListenable().addListener((c, state) -> {
            switch (state) {
                case SUSPENDED -> log.warn("zk suspended");          // 连接断开，会话还可能恢复
                case RECONNECTED -> log.info("zk reconnected");       // 会话恢复（或新会话），检查临时节点
                case LOST -> log.error("zk session lost");            // 会话过期：临时节点、锁都没了
                default -> log.info("zk state {}", state);
            }
        });
        return client;
    }
}
```
> 原生 ZooKeeper API 需要自己处理连接重试、会话过期重建、Watcher 重新注册，生产一律用 Curator。

### 5.2 基本操作 + 乐观锁
```java
@Service
@RequiredArgsConstructor
public class ZkBasicService {
    private final CuratorFramework zk;

    public void demo() throws Exception {
        // 持久节点（自动创建父节点）
        zk.create().orSetData().creatingParentsIfNeeded()
          .forPath("/config/app/timeout", "1000".getBytes(StandardCharsets.UTF_8));

        // 临时顺序节点
        String path = zk.create().creatingParentContainersIfNeeded()
          .withMode(CreateMode.EPHEMERAL_SEQUENTIAL).forPath("/workers/w-", "ip:8080".getBytes());
        // path = /workers/w-0000000003

        // 读取数据 + Stat
        Stat stat = new Stat();
        byte[] data = zk.getData().storingStatIn(stat).forPath("/config/app/timeout");

        // 乐观锁更新：版本不对抛 KeeperException.BadVersionException
        zk.setData().withVersion(stat.getVersion()).forPath("/config/app/timeout", "2000".getBytes());

        // 事务：多个操作原子执行
        zk.transaction().forOperations(
                zk.transactionOp().create().forPath("/tx/a", "1".getBytes()),
                zk.transactionOp().setData().forPath("/config/app/timeout", "3000".getBytes()));
    }
}
```

### 5.3 分布式锁（可重入、超时、fencing token）
```java
@Service
@RequiredArgsConstructor
@Slf4j
public class ZkLockService {
    private final CuratorFramework zk;
    private final Map<String, InterProcessMutex> locks = new ConcurrentHashMap<>();

    /** 同一把锁复用同一个 InterProcessMutex 实例，才能支持本 JVM 内可重入 */
    private InterProcessMutex lockOf(String name) {
        return locks.computeIfAbsent(name, n -> new InterProcessMutex(zk, "/locks/" + n));
    }

    public <T> T withLock(String name, Duration wait, Supplier<T> action) {
        InterProcessMutex lock = lockOf(name);
        try {
            if (!lock.acquire(wait.toMillis(), TimeUnit.MILLISECONDS)) {
                throw new IllegalStateException("获取锁超时: " + name);
            }
        } catch (IllegalStateException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalStateException("获取锁失败: " + name, e);
        }
        try {
            return action.get();
        } finally {
            try { lock.release(); } catch (Exception e) { log.warn("release lock fail {}", name, e); }
        }
    }

    /** 带 fencing token：锁节点序号单调递增，写资源时带上，资源端拒绝更小的 token */
    public long fencingToken(String name) throws Exception {
        Collection<String> nodes = lockOf(name).getParticipantNodes();   // 当前持有者在第一位
        String first = nodes.iterator().next();
        return Long.parseLong(first.substring(first.length() - 10));     // 顺序节点的 10 位序号
    }
}

// 使用
public void deduct(long skuId) {
    lockService.withLock("sku-" + skuId, Duration.ofSeconds(3), () -> {
        // 临界区：查库存、扣减
        return null;
    });
}
```

### 5.4 手写分布式锁（理解原理，面试可能让手写）
```java
public class SimpleZkLock {
    private final CuratorFramework zk;
    private final String root;
    private String myNode;

    public SimpleZkLock(CuratorFramework zk, String name) { this.zk = zk; this.root = "/mylocks/" + name; }

    public void lock() throws Exception {
        // 1. 创建临时顺序节点
        myNode = zk.create().creatingParentContainersIfNeeded()
                .withMode(CreateMode.EPHEMERAL_SEQUENTIAL).forPath(root + "/lock-");
        String myName = myNode.substring(root.length() + 1);
        while (true) {
            // 2. 获取所有子节点并排序
            List<String> children = zk.getChildren().forPath(root);
            Collections.sort(children);
            int idx = children.indexOf(myName);
            if (idx == 0) return;                                        // 3. 自己最小，获得锁

            // 4. 只 watch 前一个节点，避免羊群效应
            String prev = root + "/" + children.get(idx - 1);
            CountDownLatch latch = new CountDownLatch(1);
            Stat s = zk.checkExists().usingWatcher((CuratorWatcher) e -> latch.countDown()).forPath(prev);
            if (s != null) latch.await();                                // 前一个节点存在才等待
            // 被唤醒后回到循环重新判断（前一个可能是宕机删除，不一定轮到自己）
        }
    }

    public void unlock() throws Exception {
        zk.delete().guaranteed().forPath(myNode);                        // guaranteed：失败会后台重试删除
    }
}
```

### 5.5 Leader 选举：定时任务只在一台执行
```java
@Component
@RequiredArgsConstructor
@Slf4j
public class ReportJobLeader implements InitializingBean, DisposableBean {

    private final CuratorFramework zk;
    private LeaderLatch latch;

    @Override
    public void afterPropertiesSet() throws Exception {
        latch = new LeaderLatch(zk, "/election/report-job", InetAddress.getLocalHost().getHostName());
        latch.addListener(new LeaderLatchListener() {
            @Override public void isLeader()  { log.info("become leader"); }
            @Override public void notLeader() { log.info("lose leadership"); }
        });
        latch.start();
    }

    @Scheduled(cron = "0 */5 * * * *")
    public void run() {
        // hasLeadership 在连接 SUSPENDED 时会变成 false（Curator 默认行为），避免双主
        if (!latch.hasLeadership()) return;
        log.info("generating report on leader node");
        // 业务逻辑要幂等：选主切换的瞬间仍可能出现两台都执行一次
    }

    @Override
    public void destroy() throws Exception { latch.close(); }   // 优雅关闭，主动让出 Leader
}
```

**LeaderSelector：轮流当 Leader**
```java
LeaderSelector selector = new LeaderSelector(zk, "/election/rotate", new LeaderSelectorListenerAdapter() {
    @Override
    public void takeLeadership(CuratorFramework client) throws Exception {
        log.info("I am leader now, do work");
        Thread.sleep(10_000);                 // 方法返回即释放领导权
    }
    // LeaderSelectorListenerAdapter 在 SUSPENDED / LOST 时抛 CancelLeadershipException，中断 takeLeadership
});
selector.autoRequeue();                       // 释放后重新排队参与选举
selector.start();
```

### 5.6 服务注册与发现（手写简易版）
```java
@Component
@RequiredArgsConstructor
@Slf4j
public class ZkRegistry {
    private final CuratorFramework zk;
    private final ObjectMapper json;
    private final Map<String, List<Instance>> cache = new ConcurrentHashMap<>();

    public record Instance(String host, int port, Map<String, String> meta) {}

    /** 注册：临时节点；会话重建后需要重新注册 */
    public void register(String service, Instance ins) throws Exception {
        String path = "/services/" + service + "/" + ins.host() + ":" + ins.port();
        zk.create().orSetData().creatingParentContainersIfNeeded()
          .withMode(CreateMode.EPHEMERAL).forPath(path, json.writeValueAsBytes(ins));
        zk.getConnectionStateListenable().addListener((c, s) -> {
            if (s == ConnectionState.RECONNECTED) {
                try {
                    // 会话过期又重连时临时节点已被删除，重新创建
                    zk.create().orSetData().creatingParentContainersIfNeeded()
                      .withMode(CreateMode.EPHEMERAL).forPath(path, json.writeValueAsBytes(ins));
                } catch (Exception e) { log.error("re-register fail", e); }
            }
        });
    }

    /** 订阅：CuratorCache 自动处理 Watcher 重新注册，维护本地缓存 */
    public void subscribe(String service) {
        String root = "/services/" + service;
        CuratorCache cc = CuratorCache.build(zk, root);
        cc.listenable().addListener(CuratorCacheListener.builder()
                .forAll((type, oldData, data) -> refresh(service, cc, root))
                .build());
        cc.start();
    }

    private void refresh(String service, CuratorCache cc, String root) {
        List<Instance> list = cc.stream()
                .filter(d -> !d.getPath().equals(root) && d.getData() != null && d.getData().length > 0)
                .map(d -> { try { return json.readValue(d.getData(), Instance.class); } catch (IOException e) { return null; } })
                .filter(Objects::nonNull).toList();
        cache.put(service, list);
        log.info("service {} instances: {}", service, list.size());
    }

    public Instance choose(String service) {
        List<Instance> list = cache.getOrDefault(service, List.of());
        if (list.isEmpty()) throw new IllegalStateException("no instance for " + service);
        return list.get(ThreadLocalRandom.current().nextInt(list.size()));
    }
}
```
> 生产上可以直接用 `curator-x-discovery`（ServiceDiscovery / ServiceProvider），它已经处理了重连重新注册和实例缓存。

### 5.7 配置中心：监听配置变化热更新
```java
@Component
@RequiredArgsConstructor
@Slf4j
public class ZkConfigWatcher implements InitializingBean {
    private final CuratorFramework zk;
    private final Map<String, String> local = new ConcurrentHashMap<>();

    @Override
    public void afterPropertiesSet() {
        CuratorCache cache = CuratorCache.build(zk, "/config/app");
        cache.listenable().addListener(CuratorCacheListener.builder()
                .forCreatesAndChanges((oldNode, node) -> {
                    String key = ZKPaths.getNodeFromPath(node.getPath());
                    String val = new String(node.getData(), StandardCharsets.UTF_8);
                    local.put(key, val);
                    log.info("config changed {}={}", key, val);
                })
                .forDeletes(node -> local.remove(ZKPaths.getNodeFromPath(node.getPath())))
                .build());
        cache.start();
    }

    public int getInt(String key, int def) {
        try { return Integer.parseInt(local.getOrDefault(key, String.valueOf(def))); }
        catch (NumberFormatException e) { return def; }
    }
}
```

### 5.8 分布式计数器 + 读写锁 + 屏障（Curator Recipes 速查）
```java
// 分布式计数器（乐观锁 CAS 实现）
DistributedAtomicLong counter = new DistributedAtomicLong(zk, "/counter/order", new RetryNTimes(10, 10));
AtomicValue<Long> r = counter.increment();
if (r.succeeded()) log.info("new value {}", r.postValue());

// 读写锁
InterProcessReadWriteLock rw = new InterProcessReadWriteLock(zk, "/locks/rw-config");
rw.readLock().acquire();  try { /* 读 */ } finally { rw.readLock().release(); }

// 信号量：最多 5 个客户端同时访问
InterProcessSemaphoreV2 sem = new InterProcessSemaphoreV2(zk, "/semaphore/api", 5);
Lease lease = sem.acquire(3, TimeUnit.SECONDS);
try { /* 访问受限资源 */ } finally { if (lease != null) sem.returnLease(lease); }

// 双屏障：3 个参与者都 enter 后一起开始，都 leave 后一起结束
DistributedDoubleBarrier barrier = new DistributedDoubleBarrier(zk, "/barrier/batch", 3);
barrier.enter();  /* 并行执行 */  barrier.leave();
```

### 5.9 代码亮点
| 代码点 | 能讲什么 |
|---|---|
| `ConnectionStateListener` 区分 SUSPENDED / LOST | 会话机制、会话过期后临时节点和锁都失效 |
| `namespace` | 业务隔离 |
| 临时顺序节点 + 只 watch 前一个 | 公平锁、避免羊群效应 |
| 被唤醒后重新判断 | 前一个节点可能是宕机删除 |
| `delete().guaranteed()` | 网络异常时保证删除锁节点 |
| 同一把锁复用 InterProcessMutex | 可重入的前提 |
| fencing token | GC 停顿导致会话过期的锁失效 |
| LeaderLatch + hasLeadership + 幂等 | 选主切换瞬间可能双执行 |
| 重连后重新注册临时节点 | 注册中心的正确实现 |
| CuratorCache | Watcher 一次性问题、自动重新注册 |

---

## 六、ZooKeeper vs etcd vs Nacos
| | ZooKeeper | etcd | Nacos |
|---|---|---|---|
| 一致性协议 | ZAB | Raft | 临时实例 Distro（AP）+ 持久数据 Raft（CP） |
| CAP | CP | CP | AP / CP 可选 |
| 接口 | 自定义 TCP 协议 + Java 客户端 | gRPC / HTTP，多语言友好 | HTTP / gRPC |
| 监听 | Watcher（3.6 前一次性） | Watch 持续流式，可从历史版本开始 | 长连接推送 |
| 数据模型 | 树形 ZNode | 扁平 KV + 前缀（MVCC 多版本） | 服务 + 配置模型 |
| 租约 | 会话 + 临时节点 | Lease（TTL），多个 key 绑定一个租约 | 心跳 |
| 典型用户 | Kafka（旧）、HBase、Hadoop、Dubbo | Kubernetes | Spring Cloud Alibaba、Dubbo |
| 选型 | 大数据生态、强一致协调 | 云原生、K8s | 微服务注册和配置 |
- **追问：Kafka 为什么去掉 ZK？** 见 Kafka 题库主问 1：元数据规模和 Controller 切换速度受限，运维两套系统。

---

## 七、答题模板
1. **数据模型**：ZNode 四种类型（重点临时顺序节点）、Stat 和 version。
2. **Watcher 和会话**：一次性、轻量、羊群效应；会话超时和过期后果。
3. **ZAB**：消息广播（过半提交）、崩溃恢复、ZXID 和 epoch。
4. **选举**：比较规则 epoch → ZXID → myid、过半、为什么奇数台。
5. **应用**：分布式锁（和 Redis 对比）、Leader 选举、注册中心（CP 的问题）、配置中心。
