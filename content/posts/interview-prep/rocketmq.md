---
title: "RocketMQ 面试题库：原理 + 集群搭建 + 场景设计 + Java 实现"
date: 2026-12-03
order: 220
summary: "CommitLog、刷盘复制、事务消息、延迟消息、顺序消息、重试死信，与 Kafka 对比"
kind: qa
---

> 结构：主问 → 追问 → 答案。以 RocketMQ 5.x 为准，兼顾 4.x 常考点。

---

## 一、基础与原理

### 1. RocketMQ 的架构？（初级）

**主问：** RocketMQ 的架构？
**答**：
- **NameServer**：轻量注册中心，Broker 每 30 秒上报路由信息，生产者消费者从 NameServer 拉取路由。NameServer 之间**互不通信**，无状态，挂一台不影响。
- **Broker**：存储和转发消息，分 Master / Slave；一个 Topic 分布在多个 Broker 上，每个 Broker 上有多个 **MessageQueue**（类似 Kafka 的分区）。
- **Producer / Consumer**：消费者组内负载均衡（集群消费）或每个都收到（广播消费）。
- **5.x 新增 Proxy**：无状态代理层，客户端用 gRPC 连 Proxy，支持多语言和 SimpleConsumer（无 Rebalance 的消息粒度负载均衡），可以和 Broker 合并部署（Local 模式）或分开部署（Cluster 模式）。
- **追问：为什么不用 ZooKeeper 做注册中心？** 路由信息只需要最终一致，不需要强一致的选举；NameServer 设计极简，无状态、可水平扩展，避免 ZK 的复杂度和 CP 带来的不可用。
- **追问：NameServer 怎么发现 Broker 挂了？** 每 10 秒扫描，超过 120 秒没心跳就移除。期间客户端可能拿到旧路由，靠生产者重试和故障规避（latencyFaultTolerance）避开故障 Broker。

### 2. 存储设计？CommitLog、ConsumeQueue、IndexFile？（高级）

**主问：** 存储设计？CommitLog、ConsumeQueue、IndexFile？
**答**：
- **CommitLog**：所有 Topic 的消息顺序写入同一个文件（默认 1GB 一个），最大化顺序写。
- **ConsumeQueue**：每个 Topic 的每个队列一个逻辑队列，每条 20 字节：CommitLog 物理偏移（8B）+ 消息大小（4B）+ Tag 哈希（8B）。消费者先读 ConsumeQueue，再去 CommitLog 取消息体。
- **IndexFile**：按 Message Key 和时间建哈希索引，支持按 Key 查消息（排查问题用）。
- 使用 **mmap** 内存映射读写文件（不是 sendfile，因为要在用户态处理消息）。
- **追问：和 Kafka 存储比，优劣？** Kafka 每个分区一个文件，分区多了变成随机写，性能下降；RocketMQ 所有消息写一个 CommitLog，即使上万个 Topic 也是顺序写，适合业务场景大量 Topic。代价是读消息需要两次查找（ConsumeQueue → CommitLog），可能有随机读，依赖 Page Cache。
- **追问：Tag 过滤怎么实现？** Broker 端用 ConsumeQueue 里的 Tag 哈希初筛（不用读 CommitLog），客户端再比较 Tag 字符串精确过滤（防哈希冲突）。SQL92 过滤需要读消息属性，开销更大。

### 3. 刷盘和主从复制？（高级）

**主问：** 刷盘和主从复制？
| 配置 | 选项 | 说明 |
|---|---|---|
| 刷盘 `flushDiskType` | `ASYNC_FLUSH`（默认） | 写 PageCache 就返回，后台线程刷盘，宕机可能丢 |
| | `SYNC_FLUSH` | 刷盘完成才返回（组提交 GroupCommit 合并多条），可靠但慢 |
| 复制 `brokerRole` | `ASYNC_MASTER` | Master 写完就返回，Slave 异步复制 |
| | `SYNC_MASTER` | Slave 也写入才返回 |
- **推荐**：异步刷盘 + 同步复制（靠多副本保证可靠，性能和可靠性平衡）。金融场景用同步刷盘 + 同步复制。
- **追问：Master 挂了能自动切换吗？** 4.x 传统主从不能自动切换，Slave 只能提供读，写入会切到其他 Broker 组；4.5 引入 **DLedger**（Raft）自动选主；5.x 推荐 **Controller 模式**（可嵌入 NameServer），自动主备切换，支持 `inSyncReplicas`（类似 Kafka ISR）。

### 4. 消息发送方式？（初级）

**主问：** 消息发送方式？
| 方式 | 说明 | 场景 |
|---|---|---|
| 同步 | 等待 Broker 返回 SendResult | 重要通知、订单 |
| 异步 | 回调处理结果 | 对 RT 敏感 |
| 单向（oneway） | 只发不等 | 日志 |
| 顺序 | 用 `MessageQueueSelector` 选固定队列 | 订单状态流转 |
| 延迟 / 定时 | 4.x 18 个级别（1s 5s 10s 30s 1m ... 2h）；5.x 任意时间（时间轮） | 超时取消 |
| 事务 | 半消息 + 本地事务 + 回查 | 业务和消息一致 |
| 批量 | 一次发多条（总大小 ≤ 4MB） | 提高吞吐 |
- **追问：发送失败怎么重试？** 同步发送失败默认重试 2 次（`retryTimesWhenSendFailed`），会换一个 Broker；异步默认重试 2 次但只在同一个 Broker。所以生产者也可能重复发送，消费端必须幂等。

### 5. 消费模式？Push 和 Pull？（中级）

**主问：** 消费模式？Push 和 Pull？
- **PushConsumer**：本质是长轮询 Pull，客户端拉取，Broker 没消息时挂起请求（默认 15 秒），有消息立即返回，兼顾实时性和服务端压力。
- **集群消费**：组内每条消息只给一个消费者，offset 存 Broker；**广播消费**：每个消费者都收到，offset 存本地。
- **5.x SimpleConsumer**：主动 receive 消息，按消息粒度设置不可见时间（invisibleDuration），处理完 ack，超时未 ack 重新可见。没有队列和消费者的绑定，**不存在 Rebalance**，扩缩容更平滑。
- **追问：负载均衡策略（4.x Push）？** 平均分配（默认）、环形、一致性哈希、机房就近。消费者数大于队列数时多出来的空闲。

### 6. 怎么保证消息不丢失？（必问）（中级）

**主问：** 怎么保证消息不丢失？（必问）
| 环节 | 做法 |
|---|---|
| 生产 | 同步发送检查 `SendStatus.SEND_OK`，失败重试 / 记录补偿；或用事务消息 |
| Broker | 同步刷盘 or 同步复制；Controller / DLedger 自动切换 |
| 消费 | 处理成功才返回 `CONSUME_SUCCESS`，异常返回 `RECONSUME_LATER`；不要在消费线程里异步处理后直接返回成功 |
- **追问：`SEND_OK` 以外的状态？** `FLUSH_DISK_TIMEOUT`（同步刷盘超时）、`FLUSH_SLAVE_TIMEOUT`（同步复制超时）、`SLAVE_NOT_AVAILABLE`。这些都表示消息可能没持久化，要根据业务决定是否重发。

### 7. 消费失败重试和死信队列？（中级）

**主问：** 消费失败重试和死信队列？
- 集群消费下返回 `RECONSUME_LATER` 或抛异常，消息被发到重试 Topic `%RETRY%消费组`，按延迟级别重试：10s 30s 1m 2m 3m 4m 5m 6m 7m 8m 9m 10m 20m 30m 1h 2h，默认最多 16 次。
- 超过次数进死信 Topic `%DLQ%消费组`，不会再被自动消费，需要人工处理（控制台重发或写程序订阅死信 Topic）。
- **顺序消息失败**：不会进重试队列，而是本地暂停当前队列重试（`SUSPEND_CURRENT_QUEUE_A_MOMENT`），会阻塞该队列后面的消息，所以要设最大重试次数（`maxReconsumeTimes`）。
- **追问：广播消费失败会重试吗？** 不会。
- **追问：重试会导致什么问题？** 重复消费，所以必须幂等；消息 ID 在重试时不变（用 `msgId` 或业务 Key 判重）。

### 8. 顺序消息？（中级）

**主问：** 顺序消息？
- **全局有序**：Topic 只有 1 个队列（吞吐差）。
- **分区有序**（常用）：同一个订单号选择同一个队列（`MessageQueueSelector` 取模 / 5.x 设置 `MessageGroup`），消费者用 `MessageListenerOrderly`（对队列加锁，单线程消费该队列）。
- **追问：Broker 挂了顺序还能保证吗？** 队列所在 Broker 挂了，生产者如果切到别的队列就会乱序；严格顺序要选择"不可用时报错"而不是切换。
- **追问：顺序消费的锁？** 消费者先向 Broker 申请锁定队列（防止 Rebalance 期间两个消费者同时消费），本地对 ProcessQueue 加 synchronized，保证一个队列同时只有一个线程处理。

### 9. 事务消息原理？（必问）（高级）

**主问：** 事务消息原理？（必问）
**流程**：
1. 生产者发送**半消息**（Half Message）到 Broker 的 `RMQ_SYS_TRANS_HALF_TOPIC`，消费者不可见。
2. 半消息发送成功后执行**本地事务**（比如写订单表）。
3. 根据本地事务结果向 Broker 发 Commit（消息投递到真正的 Topic）或 Rollback（删除）。
4. 如果第 3 步因为宕机或网络问题没收到，Broker 定时**回查**（默认 60 秒后开始，最多 15 次）生产者的 `checkLocalTransaction`，由生产者查数据库决定提交还是回滚。
- **追问：为什么要先发半消息再执行本地事务？** 如果先执行本地事务，再发消息时 MQ 不可用，就不一致了；先发半消息确认 MQ 可用，再执行事务。
- **追问：回查怎么判断本地事务是否成功？** 本地事务里同时写一张事务日志表（或直接查订单是否存在），回查时查这张表。
- **追问：能保证下游消费成功吗？** 不能，事务消息只保证"本地事务和消息发送"的一致（最终一致的上半段）；下游消费失败靠重试 + 幂等，再不行人工介入。这叫**可靠消息最终一致性**方案。
- **追问：和本地消息表（Outbox）比？** 本地消息表不依赖 MQ 特性、通用，但要自己写扫描投递；事务消息业务侵入少一些，但要实现回查接口。

### 10. 延迟消息原理？（高级）

**主问：** 延迟消息原理？
- **4.x**：消息先存到 `SCHEDULE_TOPIC_XXXX` 对应级别的队列，定时任务扫描到期后投递到真实 Topic。只支持 18 个固定级别。
- **5.x**：基于 **TimerWheel 时间轮 + TimerLog**，支持任意秒级定时（默认最长 3 天，可配置），Proxy / gRPC 客户端用 `setDeliveryTimestamp`。
- **追问：大量消息同一时刻到期？** 时间轮同一刻度消息很多会造成投递毛刺；业务上给到期时间加随机偏移。
- **追问：到期前想取消？** RocketMQ 不支持撤回，消费时检查业务状态（订单已支付则忽略）。

---

## 二、集群与运维

### 11. 集群部署模式？（高级）

**主问：** 集群部署模式？
| 模式 | 特点 |
|---|---|
| 单 Master | 测试用 |
| 多 Master | 性能最好，某台宕机期间其上未消费消息不可读 |
| 多 Master 多 Slave（异步复制） | 主挂了可能丢少量消息，Slave 可读 |
| 多 Master 多 Slave（同步双写） | 不丢消息，RT 略高 |
| DLedger / Controller | 自动选主，生产推荐（5.x 用 Controller） |

### 12. 消息积压怎么处理？（中级）

**主问：** 消息积压怎么处理？
1. 看消费组的 `Diff`（积压量）和消费 TPS，确认是消费慢还是消费卡住（异常一直重试）。
2. 加消费者实例（不能超过队列数）；或调大 `consumeThreadMin/Max`（并发消费）、`consumeMessageBatchMaxSize`（批量消费）。
3. 队列不够：给 Topic 扩队列（`updateTopic -r -w`）再加消费者；或者临时转发到队列更多的新 Topic。
4. 5.x 用 SimpleConsumer / POP 模式，消息粒度负载均衡，消费者数可以超过队列数。
- **追问：消息堆积会影响写入吗？** 不会。CommitLog 顺序写，积压只是 offset 没推进；但大量读取冷数据（不在 Page Cache）会影响 Broker 磁盘 IO。

### 13. 为什么消费者订阅关系要一致？（中级）

**主问：** 为什么消费者订阅关系要一致？
同一个消费组内所有消费者必须订阅相同的 Topic 和 Tag。否则 Rebalance 按 Topic 分配队列，A 订阅 TagA、B 订阅 TagB，分给 A 的队列里 TagB 的消息会被 A 过滤掉（直接丢弃），造成消息"丢失"。

---

## 三、docker-compose 搭建 2 主 2 从（5.x）+ Proxy + Dashboard

**目录结构**
```
rocketmq/
├── docker-compose.yml
└── conf/
    ├── broker-a.conf
    ├── broker-a-s.conf
    ├── broker-b.conf
    └── broker-b-s.conf
```

**conf/broker-a.conf**（其他三个按注释修改）
```properties
brokerClusterName = DefaultCluster
brokerName = broker-a          # broker-b.conf 改为 broker-b
brokerId = 0                   # 0 表示 Master；Slave 文件改成 1
brokerRole = SYNC_MASTER       # Slave 文件改成 SLAVE
flushDiskType = ASYNC_FLUSH
namesrvAddr = namesrv:9876
brokerIP1 = 宿主机IP            # 让宿主机上的 Java 程序能连上，例如 192.168.1.10
listenPort = 10911             # 4 个 Broker 分别用 10911 / 11911 / 12911 / 13911
deleteWhen = 04
fileReservedTime = 48
autoCreateTopicEnable = false
timerWheelEnable = true        # 5.x 任意延迟消息
```

**docker-compose.yml**
```yaml
x-mq: &mq
  image: apache/rocketmq:5.3.0
  networks: [mq]
  environment:
    JAVA_OPT_EXT: -Xms512m -Xmx512m

services:
  namesrv:
    <<: *mq
    command: sh mqnamesrv
    ports: ["9876:9876"]

  broker-a:
    <<: *mq
    command: sh mqbroker -c /home/rocketmq/conf/broker.conf
    ports: ["10909:10909", "10911:10911", "10912:10912"]
    volumes:
      - ./conf/broker-a.conf:/home/rocketmq/conf/broker.conf
      - ./data/broker-a:/home/rocketmq/store
    depends_on: [namesrv]
  broker-a-s:
    <<: *mq
    command: sh mqbroker -c /home/rocketmq/conf/broker.conf
    ports: ["11911:11911"]
    volumes:
      - ./conf/broker-a-s.conf:/home/rocketmq/conf/broker.conf
      - ./data/broker-a-s:/home/rocketmq/store
    depends_on: [namesrv]
  broker-b:
    <<: *mq
    command: sh mqbroker -c /home/rocketmq/conf/broker.conf
    ports: ["12911:12911"]
    volumes:
      - ./conf/broker-b.conf:/home/rocketmq/conf/broker.conf
      - ./data/broker-b:/home/rocketmq/store
    depends_on: [namesrv]
  broker-b-s:
    <<: *mq
    command: sh mqbroker -c /home/rocketmq/conf/broker.conf
    ports: ["13911:13911"]
    volumes:
      - ./conf/broker-b-s.conf:/home/rocketmq/conf/broker.conf
      - ./data/broker-b-s:/home/rocketmq/store
    depends_on: [namesrv]

  proxy:                     # 5.x gRPC 客户端走 8081
    <<: *mq
    command: sh mqproxy
    environment:
      NAMESRV_ADDR: namesrv:9876
    ports: ["8080:8080", "8081:8081"]
    depends_on: [broker-a, broker-b]

  dashboard:
    image: apacherocketmq/rocketmq-dashboard:latest
    environment:
      JAVA_OPTS: -Drocketmq.namesrv.addr=namesrv:9876
    ports: ["8180:8080"]
    depends_on: [namesrv]
    networks: [mq]

networks:
  mq: {}
```

```bash
mkdir -p data/broker-{a,a-s,b,b-s} && chmod -R 777 data
docker compose up -d

# 查看集群
docker exec -it $(docker ps -qf name=namesrv) sh mqadmin clusterList -n namesrv:9876

# 建 Topic：每个 Broker 4 个读写队列
docker exec -it $(docker ps -qf name=namesrv) sh mqadmin updateTopic -n namesrv:9876 -c DefaultCluster -t order-topic -r 4 -w 4
# 5.x 延迟消息 Topic 需要声明类型
docker exec -it $(docker ps -qf name=namesrv) sh mqadmin updateTopic -n namesrv:9876 -c DefaultCluster -t delay-topic -a +message.type=DELAY
```
> 最常见的坑：Broker 在容器里注册给 NameServer 的是容器内 IP，宿主机上的客户端连不上，所以必须配 `brokerIP1=宿主机IP`，并映射各自的 `listenPort`（4 个 Broker 端口不能重复）。镜像目录以实际版本为准，如果启动报权限问题，给 `data` 目录 777 或用 `user: root`。

- **追问：演示主从？** 停掉 broker-a，生产者自动只往 broker-b 写；broker-a 的旧消息可以从 broker-a-s 读取消费（传统主从不会自动选主，要自动切换得配 Controller 模式）。

---

## 四、场景设计题

### 场景1：下单扣库存，订单和库存的分布式事务（事务消息）
**1）需求**：订单服务创建订单后，库存服务扣减库存、积分服务加积分；不能出现"订单创建了但库存没扣"或"订单失败了库存却扣了"。

**2）方案：事务消息 + 可靠消息最终一致性**
```
订单服务                         Broker                   库存服务
  │ 1. 发送半消息 ───────────────> 存储（消费者不可见）
  │ <───────────── 2. 返回成功
  │ 3. 执行本地事务：写订单 + 写事务日志（同一个 DB 事务）
  │ 4. Commit / Rollback ────────> 投递到 order-topic / 删除
  │                                │ ──────────────────> 5. 扣库存（幂等）
  │ <──── 回查（第 4 步丢失时）──── │                     失败 → 重试 16 次 → 死信 → 告警人工
  │ 查事务日志表返回结果
```

**3）追问**
- **Q：库存扣减失败（库存不足）怎么办？** 事务消息只保证"订单 → 消息"可靠，下游业务失败无法自动回滚上游。方案：库存不足的业务失败发"扣减失败"消息，订单服务消费后取消订单（反向补偿，Saga 思想）；或者下单前先在 Redis 预扣库存，保证下游基本不会失败。
- **Q：和 Seata 比？** Seata AT/TCC 是同步强一致（或近似），性能低、实现复杂；事务消息是异步最终一致，吞吐高，适合能接受短暂不一致的场景（大部分电商下游）。
- **Q：回查时本地事务还没执行完？** 返回 `UNKNOW`，Broker 稍后继续回查。
- **Q：事务日志表要清理吗？** 定期清理已完成的记录（比如 7 天前）。

### 场景2：订单 30 分钟未支付自动取消（延迟消息）
**1）方案**：下单成功时发送延迟 30 分钟的消息（5.x 任意时间；4.x 用级别 16 = 30 分钟）。消费者收到后查订单状态：未支付则 `UPDATE ... SET status=CANCEL WHERE status=UNPAID`，回补库存；已支付则忽略。

**2）对比其他方案**
| 方案 | 优点 | 缺点 |
|---|---|---|
| 定时任务扫表 | 简单 | 有延迟，扫大表压力大 |
| Redis ZSet | 实现简单、精度高 | 可靠性靠自己保证 |
| RocketMQ 延迟消息 | 可靠、高吞吐、有重试 | 4.x 只有固定级别 |
| JDK DelayQueue / 时间轮 | 快 | 单机，重启丢失 |

**3）追问**
- **Q：用户在第 29 分 59 秒支付，同时取消消息到达？** 数据库状态机 + 条件更新（乐观锁），只有一个能成功；支付回调发现订单已取消则自动退款。
- **Q：4.x 需要 15 分钟、45 分钟这种不在级别里的延迟？** 改 Broker 配置 `messageDelayLevel`（全局生效）；或者分段投递：先发 30 分钟，消费时发现还没到时间再发一个 10 分钟+5 分钟。

### 场景3：订单状态顺序变更同步（顺序消息）
**1）需求**：订单的"创建 → 支付 → 发货 → 完成"事件要按顺序同步到下游（比如数据仓库、物流系统），乱序会导致状态错乱。

**2）方案**：生产者用订单号做 `MessageQueueSelector` 的 key（5.x 用 `messageGroup = 订单号`），同一订单进同一队列；消费者用 `MessageListenerOrderly`。

**3）追问**
- **Q：某个订单的消息一直消费失败，阻塞了整个队列？** 设 `maxReconsumeTimes`（如 3 次），超过后记录到数据库并返回成功跳过，由补偿任务处理；或者把该订单后续消息也暂存，保证该订单内部顺序。
- **Q：顺序消费吞吐太低？** 增加队列数（并行度 = 队列数）；消费逻辑里不要做慢操作。
- **Q：下游其实能接受乱序吗？** 很多场景可以用状态机兜底（只允许状态前进，旧事件忽略），这样直接用并发消费，吞吐高得多——面试里提出这个取舍是加分项。

### 场景4：秒杀异步下单
- Redis Lua 扣库存成功 → 同步发送 RocketMQ 下单消息（消息 Key = 秒杀单号）→ 订单服务消费写库。
- **追问：发送失败？** 同步发送重试 2 次仍失败则回补 Redis 库存，返回"系统繁忙"。
- **追问：消费速度控制？** `consumeThreadMax` 控制并发，`pullBatchSize`；数据库压力大时可以动态调整（Dashboard 改配置或重启）。
- **追问：怎么查某个用户的秒杀消息有没有被消费？** 按消息 Key（秒杀单号）在 Dashboard 查询消息轨迹（需开启 `traceTopicEnable`）。

### 场景5：分布式缓存失效通知（广播消费）
- 商品信息修改后，各应用实例的本地缓存（Caffeine）都要清除：用广播模式，每个实例都收到失效消息。
- **追问：实例重启期间错过消息？** 广播消费 offset 存本地，重启可能从最新开始；本地缓存设较短的 TTL 作为兜底。
- **追问：为什么不用 Redis Pub/Sub？** Pub/Sub 不持久化，实例断线期间的消息直接丢；RocketMQ 可靠性更高。两者都可以，看对一致性的要求。

### 场景6：消息过滤（一个 Topic 多种业务）
- 订单 Topic 用 Tag 区分 `CREATED`、`PAID`、`CANCELLED`；积分服务只订阅 `PAID`，库存服务订阅 `CREATED || CANCELLED`。
- 更复杂的条件（金额 > 1000 且地区=上海）用 SQL92 过滤（需开启 `enablePropertyFilter=true`）。
- **追问：Tag 和 Topic 怎么划分？** 业务完全不同、数据量差异大的用不同 Topic；同一业务的不同类型用 Tag。消费组订阅关系必须一致。

### 场景7：消息积压 2 小时，大促中怎么处理？
1. Dashboard 看各消费组 Diff 和消费 TPS；看消费者日志有没有异常和慢调用（RT 突增）。
2. 修复异常（毒消息直接跳过）；下游数据库慢就扩数据库或限流降级非核心逻辑。
3. 扩容消费者（不超过队列总数），调大消费线程数，开批量消费。
4. 队列不够：扩队列（Topic 的读写队列数调大）后加消费者。
5. 非核心消息（日志、统计）可以重置消费位点跳过（`resetOffsetByTime`），事后补数据。

---

## 五、Java 实现（Spring Boot 3 + rocketmq-spring-boot-starter）

### 5.1 依赖与配置
```xml
<dependency>
  <groupId>org.apache.rocketmq</groupId>
  <artifactId>rocketmq-spring-boot-starter</artifactId>
  <version>2.3.1</version>
</dependency>
```

```yaml
rocketmq:
  name-server: localhost:9876
  producer:
    group: order-producer-group
    send-message-timeout: 3000
    retry-times-when-send-failed: 2
    retry-times-when-send-async-failed: 2
    retry-next-server: true          # 存储失败时换 Broker 重试
```

### 5.2 各种发送方式
```java
public record OrderMsg(String orderNo, String type, long amount, String uid) {}

@Service
@RequiredArgsConstructor
@Slf4j
public class OrderMqProducer {

    private final RocketMQTemplate mq;
    private static final String TOPIC = "order-topic";

    /** 同步发送：destination 格式 "topic:tag"，KEYS 用于按业务号查询消息 */
    public void sendSync(OrderMsg m) {
        Message<OrderMsg> msg = MessageBuilder.withPayload(m)
                .setHeader(RocketMQHeaders.KEYS, m.orderNo()).build();
        SendResult r = mq.syncSend(TOPIC + ":" + m.type(), msg);
        if (r.getSendStatus() != SendStatus.SEND_OK) {
            // 刷盘或同步复制超时：消息可能没持久化，记录下来补偿
            log.warn("send status {} for {}", r.getSendStatus(), m.orderNo());
        }
    }

    /** 异步发送 */
    public void sendAsync(OrderMsg m) {
        mq.asyncSend(TOPIC + ":" + m.type(), m, new SendCallback() {
            @Override public void onSuccess(SendResult r) { log.debug("ok {}", r.getMsgId()); }
            @Override public void onException(Throwable e) { log.error("async fail {}", m.orderNo(), e); /* 落库补偿 */ }
        });
    }

    /** 顺序发送：hashKey=订单号 → 同一订单进同一队列 */
    public void sendOrderly(OrderMsg m) {
        mq.syncSendOrderly(TOPIC + ":" + m.type(), m, m.orderNo());
    }

    /** 4.x 延迟级别：16 = 30 分钟 */
    public void sendDelayLevel(OrderMsg m) {
        mq.syncSend("order-timeout-topic", MessageBuilder.withPayload(m).build(), 3000, 16);
    }

    /** 5.x 任意延迟（Broker 开启 timerWheelEnable，Topic 类型为 DELAY） */
    public void sendDelay(OrderMsg m, Duration delay) {
        mq.syncSendDelayTimeMills("order-timeout-topic", m, delay.toMillis());
    }

    /** 批量发送（同一 Topic，总大小 ≤ 4MB） */
    public void sendBatch(List<OrderMsg> list) {
        List<Message<OrderMsg>> msgs = list.stream()
                .map(m -> MessageBuilder.withPayload(m).setHeader(RocketMQHeaders.KEYS, m.orderNo()).build())
                .toList();
        mq.syncSend(TOPIC, msgs);
    }
}
```

### 5.3 事务消息：下单 + 发消息一致
**表**
```sql
CREATE TABLE tx_log (
  tx_id      VARCHAR(64) PRIMARY KEY,   -- 事务 ID，回查用
  biz_no     VARCHAR(64) NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

**发送半消息**
```java
@Service
@RequiredArgsConstructor
public class OrderTxService {

    private final RocketMQTemplate mq;

    public void createOrder(CreateOrderCmd cmd) {
        String txId = UUID.randomUUID().toString();
        Message<OrderMsg> msg = MessageBuilder
                .withPayload(new OrderMsg(cmd.orderNo(), "CREATED", cmd.amount(), cmd.uid()))
                .setHeader(RocketMQHeaders.TRANSACTION_ID, txId)
                .setHeader(RocketMQHeaders.KEYS, cmd.orderNo())
                .build();
        // 第 3 个参数会原样传给 executeLocalTransaction
        TransactionSendResult r = mq.sendMessageInTransaction("order-topic:CREATED", msg, cmd);
        if (r.getLocalTransactionState() != LocalTransactionState.COMMIT_MESSAGE) {
            throw new IllegalStateException("下单失败: " + r.getLocalTransactionState());
        }
    }
}
```

**本地事务与回查**
```java
@RocketMQTransactionListener   // 2.x 起一个 RocketMQTemplate 对应一个事务监听器
@RequiredArgsConstructor
@Slf4j
public class OrderTxListener implements RocketMQLocalTransactionListener {

    private final OrderLocalTx localTx;      // 单独 Bean，保证 @Transactional 生效
    private final TxLogMapper txLogMapper;

    /** 半消息发送成功后执行 */
    @Override
    public RocketMQLocalTransactionState executeLocalTransaction(Message msg, Object arg) {
        String txId = (String) msg.getHeaders().get(RocketMQHeaders.TRANSACTION_ID);
        try {
            localTx.createOrderAndLog((CreateOrderCmd) arg, txId);   // 订单 + tx_log 同一个 DB 事务
            return RocketMQLocalTransactionState.COMMIT;
        } catch (DuplicateKeyException e) {
            return RocketMQLocalTransactionState.COMMIT;              // 订单已存在（重复请求）
        } catch (Exception e) {
            log.error("local tx fail {}", txId, e);
            return RocketMQLocalTransactionState.ROLLBACK;
        }
        // 如果这里宕机或网络超时没返回，Broker 会回查 checkLocalTransaction
    }

    /** Broker 回查：查 tx_log 判断本地事务结果 */
    @Override
    public RocketMQLocalTransactionState checkLocalTransaction(Message msg) {
        String txId = (String) msg.getHeaders().get(RocketMQHeaders.TRANSACTION_ID);
        if (txId == null) {   // 部分版本回查时 header 里的事务 ID 在属性 "__transactionId__"
            txId = (String) msg.getHeaders().get("rocketmq_" + RocketMQHeaders.TRANSACTION_ID);
        }
        return txLogMapper.exists(txId)
                ? RocketMQLocalTransactionState.COMMIT
                : RocketMQLocalTransactionState.UNKNOWN;   // 还没写完或失败，稍后再查；超过回查次数默认回滚
    }
}

@Service
@RequiredArgsConstructor
public class OrderLocalTx {
    private final OrderMapper orderMapper;
    private final TxLogMapper txLogMapper;

    @Transactional
    public void createOrderAndLog(CreateOrderCmd cmd, String txId) {
        orderMapper.insert(cmd);
        txLogMapper.insert(txId, cmd.orderNo());
    }
}
```
> 回查返回 `UNKNOWN` 而不是 `ROLLBACK` 的原因：回查时本地事务可能还在执行中（慢 SQL），直接回滚会导致订单成功但消息丢失。

### 5.4 并发消费：幂等 + 重试 + 死信
```java
@Component
@RequiredArgsConstructor
@Slf4j
@RocketMQMessageListener(
        topic = "order-topic",
        selectorExpression = "CREATED",       // 只要创建事件
        consumerGroup = "stock-consumer-group",
        consumeThreadNumber = 20,
        maxReconsumeTimes = 5)                 // 超过 5 次进 %DLQ%stock-consumer-group
public class StockConsumer implements RocketMQListener<MessageExt> {

    private final StockMapper stockMapper;
    private final MqDedupMapper dedupMapper;   // mq_dedup(biz_key, consumer_group) 唯一索引
    private final ObjectMapper json;

    @Override
    @Transactional
    public void onMessage(MessageExt ext) {
        String key = ext.getKeys();            // 业务号，重试时不变
        try {
            // 幂等：去重记录和业务操作在同一个事务，要么都成功，要么都回滚
            dedupMapper.insert(key, "stock-consumer-group");
        } catch (DuplicateKeyException dup) {
            log.info("dup msg {}, skip", key);
            return;
        }
        OrderMsg m = readJson(ext);
        int rows = stockMapper.deduct(m.orderNo());   // UPDATE ... WHERE stock >= ?
        if (rows == 0) {
            // 库存不足属于业务失败，重试没用：发补偿消息让订单服务取消，而不是抛异常重试
            log.warn("stock not enough {}", m.orderNo());
            return;
        }
        // 抛出任何 RuntimeException → 框架返回 RECONSUME_LATER → 按 10s、30s、1m... 重试
    }

    private OrderMsg readJson(MessageExt ext) {
        try { return json.readValue(ext.getBody(), OrderMsg.class); }
        catch (IOException e) { throw new IllegalArgumentException(e); }
    }
}
```

**死信处理**
```java
@Component
@Slf4j
@RocketMQMessageListener(topic = "%DLQ%stock-consumer-group", consumerGroup = "stock-dlq-group")
public class StockDlqConsumer implements RocketMQListener<MessageExt> {
    @Override
    public void onMessage(MessageExt ext) {
        log.error("DLQ msgId={} keys={} reconsume={}", ext.getMsgId(), ext.getKeys(), ext.getReconsumeTimes());
        // 落库 + 告警，人工修复后通过 Dashboard 重新投递
    }
}
```
> 死信 Topic 默认权限是只写不读（perm=2），要先用 `mqadmin updateTopicPerm -t %DLQ%stock-consumer-group -p 6` 改成可读，才能订阅。

### 5.5 顺序消费
```java
@Component
@RequiredArgsConstructor
@Slf4j
@RocketMQMessageListener(
        topic = "order-topic",
        consumerGroup = "order-sync-group",
        consumeMode = ConsumeMode.ORDERLY,     // 队列加锁，单线程顺序消费
        maxReconsumeTimes = 3)
public class OrderSyncConsumer implements RocketMQListener<MessageExt> {

    private final OrderSyncService sync;
    private final FailedMsgMapper failedMapper;

    @Override
    public void onMessage(MessageExt ext) {
        try {
            sync.apply(ext);   // 状态机：只允许状态前进，旧事件忽略（双保险）
        } catch (Exception e) {
            if (ext.getReconsumeTimes() >= 3) {
                // 顺序消费不会进重试队列，会在本地一直重试阻塞队列；超过次数落库跳过，不能卡死整个队列
                failedMapper.insert(ext.getKeys(), new String(ext.getBody(), StandardCharsets.UTF_8));
                log.error("skip after retries {}", ext.getKeys(), e);
                return;
            }
            throw e;   // 暂停当前队列一会儿后重试
        }
    }
}
```

### 5.6 延迟消息消费：订单超时取消
```java
@Component
@RequiredArgsConstructor
@Slf4j
@RocketMQMessageListener(topic = "order-timeout-topic", consumerGroup = "order-timeout-group")
public class OrderTimeoutConsumer implements RocketMQListener<OrderMsg> {

    private final OrderMapper orderMapper;
    private final StockClient stockClient;

    @Override
    @Transactional
    public void onMessage(OrderMsg m) {
        // 条件更新：只有未支付才能取消，和支付回调竞争时只有一个成功
        int rows = orderMapper.cancelIfUnpaid(m.orderNo());   // UPDATE orders SET status='CANCEL' WHERE order_no=? AND status='UNPAID'
        if (rows == 1) {
            stockClient.restore(m.orderNo());   // 回补库存（库存服务按订单号幂等）
            log.info("order {} canceled by timeout", m.orderNo());
        }
        // rows == 0：已支付或已取消，直接忽略
    }
}
```

### 5.7 广播消费：本地缓存失效
```java
@Component
@RequiredArgsConstructor
@RocketMQMessageListener(topic = "cache-evict-topic", consumerGroup = "cache-evict-group",
        messageModel = MessageModel.BROADCASTING)
public class CacheEvictConsumer implements RocketMQListener<String> {

    private final Cache<String, Object> localCache;   // Caffeine

    @Override
    public void onMessage(String key) {
        localCache.invalidate(key);   // 每个实例都会收到
    }
}
```

### 5.8 5.x gRPC 客户端：SimpleConsumer（无 Rebalance）
```xml
<dependency>
  <groupId>org.apache.rocketmq</groupId>
  <artifactId>rocketmq-client-java</artifactId>
  <version>5.0.7</version>
</dependency>
```

```java
public class SimpleConsumerDemo {
    public static void main(String[] args) throws Exception {
        ClientServiceProvider p = ClientServiceProvider.loadService();
        ClientConfiguration conf = ClientConfiguration.newBuilder().setEndpoints("localhost:8081").build();   // Proxy

        // 定时消息：任意时间
        Producer producer = p.newProducerBuilder().setClientConfiguration(conf).setTopics("delay-topic").build();
        producer.send(p.newMessageBuilder().setTopic("delay-topic").setKeys("order-1")
                .setDeliveryTimestamp(System.currentTimeMillis() + Duration.ofMinutes(30).toMillis())
                .setBody("order-1".getBytes(StandardCharsets.UTF_8)).build());

        // SimpleConsumer：主动拉取，每条消息 30 秒不可见，处理完 ack
        SimpleConsumer consumer = p.newSimpleConsumerBuilder().setClientConfiguration(conf)
                .setConsumerGroup("delay-group")
                .setSubscriptionExpressions(Map.of("delay-topic", FilterExpression.SUB_ALL))
                .setAwaitDuration(Duration.ofSeconds(10))
                .build();
        while (true) {
            List<MessageView> list = consumer.receive(16, Duration.ofSeconds(30));
            for (MessageView mv : list) {
                try {
                    handle(mv);
                    consumer.ack(mv);   // 不 ack，30 秒后重新可见，被其他消费者拿到
                } catch (Exception e) {
                    // 可以 changeInvisibleDuration 延后重试
                }
            }
        }
    }
    static void handle(MessageView mv) { /* ... */ }
}
```

### 5.9 代码亮点
| 代码点 | 能讲什么 |
|---|---|
| `syncSend` 检查 `SendStatus` | 非 `SEND_OK` 也可能没持久化 |
| 事务消息 + tx_log 回查 | 半消息先确认 MQ 可用；回查返回 UNKNOWN 而不是 ROLLBACK |
| 去重表和业务同事务 | 消费幂等的最稳做法 |
| 业务失败不抛异常 | 区分"可重试错误"和"业务失败"（反向补偿） |
| 顺序消费超次数跳过 | 防止阻塞整个队列 |
| 延迟消息 + 条件更新 | 和支付并发只有一个成功 |
| 广播消费 | 本地缓存失效 |
| SimpleConsumer | 5.x 消息粒度负载均衡，无 Rebalance |
| DLQ 权限 perm=6 | 死信默认不可读的坑 |

---

## 六、Kafka vs RocketMQ 高频对比题
| 问题 | Kafka | RocketMQ |
|---|---|---|
| 存储 | 每分区独立日志文件 | 所有消息一个 CommitLog + ConsumeQueue |
| 大量 Topic 性能 | 分区多时退化为随机写 | 依然顺序写 |
| 读消息 | sendfile 零拷贝 | mmap |
| 高可用 | ISR + Controller（KRaft） | 主从 + DLedger / Controller |
| 延迟消息 | 无 | 有（5.x 任意时间） |
| 事务 | Kafka 内部 exactly-once | 业务本地事务 + 消息一致（半消息回查） |
| 重试 / 死信 | 自己实现（Spring 封装） | 内置 16 级重试 + DLQ |
| 消息过滤 | 无 | Tag / SQL92 |
| 按 Key 查消息 | 不支持 | IndexFile 支持 |
| 选型 | 日志、大数据、流计算 | 电商交易、业务消息 |

---

## 七、答题模板
1. **架构**：NameServer / Broker / Proxy，为什么不用 ZK。
2. **存储**：CommitLog + ConsumeQueue，刷盘和复制。
3. **三大特性**：事务消息、延迟消息、顺序消息，各讲原理和坑。
4. **可靠性**：发送检查状态、同步复制、消费成功才返回、重试 + 死信 + 幂等。
5. **运维**：积压处理、订阅关系一致、和 Kafka 选型对比。
