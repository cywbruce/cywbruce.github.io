---
title: "Kafka 面试题库：原理 + 集群搭建 + 场景设计 + Java 实现"
date: 2026-12-03
order: 210
summary: "KRaft、零拷贝、ISR/HW、不丢不重有序、Rebalance、积压处理，Outbox 与 exactly-once"
kind: qa
---

> 结构：主问 → 追问 → 答案。版本以 Kafka 3.x（KRaft 模式）为准。

---

## 一、基础与原理

### 1. Kafka 的基本架构？（初级）

**主问：** Kafka 的基本架构？
**答**：
- **Producer** 发消息到 **Topic**；Topic 分成多个 **Partition**（分区内有序，是并行的最小单位）。
- 每个分区有多个副本（**Replica**），其中一个是 **Leader**（负责读写），其他是 **Follower**（从 Leader 拉取同步）。
- **Broker** 是服务器节点；**Consumer Group** 内每个分区只能被一个消费者消费，不同组互不影响（广播）。
- **Controller** 管理元数据和分区 Leader 选举：老版本依赖 ZooKeeper，3.x 起用 KRaft（Raft 协议内置元数据管理），4.0 完全移除 ZooKeeper。
- **追问：为什么去掉 ZooKeeper？** 运维两套系统成本高；分区元数据全量同步到 ZK 有瓶颈，Controller 故障切换要从 ZK 重新加载全部元数据，分区数到几十万时切换要几分钟；KRaft 元数据作为日志复制，切换秒级，支持百万分区。

### 2. Kafka 为什么吞吐量高？（中级）

**主问：** Kafka 为什么吞吐量高？
1. **顺序写磁盘**：消息追加写到分区日志文件末尾，顺序写速度接近内存。
2. **Page Cache**：写入只写到操作系统页缓存，由 OS 异步刷盘；消费者读最新数据通常直接命中缓存。
3. **零拷贝**：消费时用 `sendfile`，数据从页缓存直接到网卡，不经过用户态（减少 2 次拷贝和上下文切换）。
4. **批量 + 压缩**：Producer 按批次发送（`batch.size`、`linger.ms`），整批压缩（lz4、zstd），Broker 不解压直接存。
5. **分区并行**：多个分区分布在多个 Broker 上并行读写。
- **追问：零拷贝具体是什么？** 传统方式：磁盘 → 内核缓冲区 → 用户缓冲区 → Socket 缓冲区 → 网卡，4 次拷贝、4 次上下文切换。`sendfile`：磁盘 → 内核页缓存 → 网卡（DMA gather），CPU 不参与拷贝。注意开启 SSL 后零拷贝失效（需要在用户态加密）。
- **追问：写入不刷盘，宕机会不会丢数据？** 单机可能丢，Kafka 靠多副本保证可靠性，而不是靠刷盘。

### 3. 存储结构？（中级）

**主问：** 存储结构？
**答**：每个分区是一个目录，里面按大小（默认 1GB）切分成多个 **Segment**：`.log`（消息数据）、`.index`（offset → 物理位置的稀疏索引）、`.timeindex`（时间戳 → offset）。
- **追问：怎么根据 offset 找消息？** 先二分查找文件名（文件名是该段起始 offset）定位 Segment；再在 `.index` 里二分找不大于目标的最近索引项（稀疏索引，每 4KB 一条）；然后从该物理位置顺序扫描。
- **追问：消息怎么删除？** 按时间（`retention.ms`，默认 7 天）或大小清理整个旧 Segment；或者 `cleanup.policy=compact` 日志压缩：同一个 key 只保留最新值（`__consumer_offsets` 就是这样）。

### 4. 副本同步机制？ISR、HW、LEO？（高级）

**主问：** 副本同步机制？ISR、HW、LEO？
**答**：
- **ISR**（In-Sync Replicas）：跟 Leader 保持同步的副本集合；Follower 超过 `replica.lag.time.max.ms`（默认 30 秒）没追上就被踢出 ISR。
- **LEO**（Log End Offset）：每个副本下一条要写入的位置。
- **HW**（High Watermark）：ISR 中所有副本 LEO 的最小值，消费者只能读到 HW 之前的消息（已被所有 ISR 副本确认的）。
- **追问：HW 机制有什么问题？Leader Epoch 解决什么？** 旧版靠 HW 截断日志，Leader 切换时 Follower 的 HW 更新有延迟，可能导致数据丢失或副本不一致。0.11 引入 Leader Epoch（`<epoch, 起始 offset>`），Follower 恢复时向新 Leader 请求该 epoch 的结束位置再截断，不再依赖 HW。
- **追问：Leader 挂了怎么选新 Leader？** Controller 从 ISR 里选第一个存活副本。`unclean.leader.election.enable=false`（默认）时 ISR 为空就不选，分区不可用；设为 true 会选非 ISR 副本，可用但会丢数据。

### 5. 怎么保证消息不丢失？（必问）（中级）

**主问：** 怎么保证消息不丢失？（必问）
| 环节 | 风险 | 配置 |
|---|---|---|
| 生产者 | 发送失败、只写到 Leader 就挂 | `acks=all`、`retries` 足够大、用带回调的 `send`，回调里处理失败 |
| Broker | Leader 挂了没同步的副本被选上 | `replication.factor>=3`、`min.insync.replicas=2`、`unclean.leader.election.enable=false` |
| 消费者 | 自动提交 offset 后处理失败 | `enable.auto.commit=false`，处理成功后手动提交 |
- **追问：acks 三种值？** 0 不等确认（最快，可能丢）；1 Leader 写入就确认（Leader 挂了可能丢）；all/-1 ISR 全部写入才确认。
- **追问：`acks=all` 但 ISR 只剩 Leader 一个呢？** 就退化成 acks=1，所以要配 `min.insync.replicas=2`，ISR 不足时写入报 `NotEnoughReplicas`，宁可不可用也不丢。

### 6. 怎么保证消息不重复？幂等和事务？（高级）

**主问：** 怎么保证消息不重复？幂等和事务？
**答**：Kafka 默认是 at-least-once（至少一次），重复消费不可避免，关键是**消费端幂等**。
- **生产者幂等**（`enable.idempotence=true`，3.0 起默认开启）：每个 Producer 有 PID，每个分区的消息带递增序列号，Broker 发现重复序列号直接丢弃。只能保证单分区、单会话内不重复（Producer 重启 PID 会变）。
- **事务**（`transactional.id`）：跨分区原子写入，配合 `sendOffsetsToTransaction` 实现"消费-处理-生产"的 exactly-once（Kafka Streams 常用）；消费者要设 `isolation.level=read_committed`。
- **消费端幂等**：数据库唯一索引、Redis `SET NX` 记录消息 ID、状态机（`UPDATE ... WHERE status=?`）、乐观锁版本号。
- **追问：事务能保证"写数据库 + 发消息"的原子性吗？** 不能，Kafka 事务只管 Kafka 内部。业务和消息一致要用本地消息表 / Outbox 模式 + CDC（Debezium）。

### 7. 怎么保证消息顺序？（中级）

**主问：** 怎么保证消息顺序？
**答**：Kafka 只保证分区内有序。需要有序的消息用相同的 key（比如订单号），会被哈希到同一分区。
- **追问：生产者重试会打乱顺序吗？** `max.in.flight.requests.per.connection>1` 时，批次 1 失败重试、批次 2 已成功会乱序。开启幂等后（要求 in-flight ≤ 5）Broker 按序列号保证顺序；不开幂等就要设为 1。
- **追问：消费端多线程处理会乱序吗？** 会。解决：按 key 哈希到固定线程的内存队列，每个线程串行处理同一 key。
- **追问：扩容分区会影响顺序吗？** 会。分区数变了，同一个 key 哈希到的分区可能变化，扩容瞬间新旧分区的消息顺序无法保证。需要严格有序时，扩容前停写或做好业务容错。

### 8. 消费者组和 Rebalance？（高级）

**主问：** 消费者组和 Rebalance？
**答**：组内消费者和分区的分配关系发生变化时触发 Rebalance：消费者加入或退出、心跳超时、订阅的 Topic 分区数变化。
- **追问：Rebalance 有什么问题？** 老的 Eager 协议期间整个组停止消费（Stop The World）；可能导致重复消费（offset 没提交就被分走）。
- **追问：怎么避免不必要的 Rebalance？**
  - `session.timeout.ms`（如 45s）和 `heartbeat.interval.ms`（约 1/3）合理设置，避免网络抖动被踢。
  - `max.poll.interval.ms`（默认 5 分钟）要大于一批消息的处理时间，或减小 `max.poll.records`；超过就被认为卡死而踢出（最常见的原因）。
  - 用 **CooperativeStickyAssignor**（增量协作式 Rebalance，只迁移需要变动的分区）。
  - **静态成员**（`group.instance.id`）：重启不触发 Rebalance。
  - Kafka 3.7+ 新的消费者组协议（KIP-848）把分配逻辑放到 Broker，进一步减少停顿。
- **追问：分区分配策略？** Range（按 Topic 连续分配，可能不均）、RoundRobin、Sticky（尽量保持原分配）、CooperativeSticky（推荐）。
- **追问：消费者数量大于分区数？** 多出来的消费者空闲。所以分区数决定了消费并行度上限。

### 9. offset 怎么管理？（中级）

**主问：** offset 怎么管理？
- 提交到内部 Topic `__consumer_offsets`（compact 策略），key 是 `group + topic + partition`。
- 自动提交：每 5 秒提交上次 poll 的位置，可能丢消息（处理失败但已提交）或重复。
- 手动提交：`commitSync`（阻塞重试）、`commitAsync`（不重试，用回调记录失败）。常见组合：平时异步提交，关闭消费者前同步提交一次。
- **追问：`auto.offset.reset`？** 没有已提交 offset（新组或 offset 过期）时：`earliest` 从头消费，`latest` 从最新消费，`none` 抛异常。

---

## 二、集群与运维

### 10. 分区数怎么定？越多越好吗？（高级）

**主问：** 分区数怎么定？越多越好吗？
- 估算：`分区数 = max(目标吞吐/单分区生产吞吐, 目标吞吐/单分区消费吞吐)`；单分区一般 10~50MB/s。
- 不是越多越好：每个分区占用文件句柄和内存（批次缓冲）、Leader 选举和元数据开销变大、端到端延迟（复制）增加。
- 分区只能增加不能减少。

### 11. 消息积压怎么处理？（必问）（中级）

**主问：** 消息积压怎么处理？（必问）
1. **先定位原因**：消费者报错卡住（毒消息反复重试）？下游数据库慢？流量突增？
2. **扩消费者**：消费者数 < 分区数时直接加实例。
3. **分区已用满**：临时建一个分区更多的新 Topic（比如 10 倍），写一个转发程序把积压消息不处理直接转发过去，再用 10 倍的消费者消费新 Topic。
4. **消费端提速**：批量拉取批量写库、单分区内多线程（按 key 分线程保证顺序）、异步化。
5. **降级**：非核心消息直接跳过（记录 offset 范围事后补偿）。
- **追问：消息过期被删除了？** 超过 retention 会丢失，需要从源头（数据库、日志）补数据。所以监控 Consumer Lag 告警很重要（Burrow、Kafka Exporter + Prometheus）。

### 12. Kafka 和 RocketMQ、RabbitMQ 对比？（中级）

**主问：** Kafka 和 RocketMQ、RabbitMQ 对比？
| 维度 | Kafka | RocketMQ | RabbitMQ |
|---|---|---|---|
| 吞吐 | 极高（百万级） | 高（十万级） | 万级 |
| 延迟 | 毫秒级 | 毫秒级 | 微秒级 |
| 延迟消息 | 不支持（需自己实现） | 支持任意时间（5.x） | 插件 / 死信 |
| 事务消息 | Kafka 内事务 | 半消息 + 回查（业务和消息一致） | 有但性能差 |
| 消息重试 / 死信 | 需自己实现 | 内置 | 内置 |
| 消息过滤 | 不支持 | Tag / SQL92 | Routing Key |
| 典型场景 | 日志、大数据、流处理 | 电商业务、交易 | 中小规模业务、复杂路由 |

---

## 三、docker-compose 搭建 3 节点 KRaft 集群 + Kafka UI

```yaml
# docker-compose.yml
x-kafka: &kafka
  image: bitnami/kafka:3.7
  networks: [kfk]

x-env: &env
  KAFKA_CFG_PROCESS_ROLES: controller,broker          # 每个节点既是 controller 又是 broker
  KAFKA_CFG_CONTROLLER_QUORUM_VOTERS: 1@kafka1:9093,2@kafka2:9093,3@kafka3:9093
  KAFKA_KRAFT_CLUSTER_ID: abcdefghijklmnopqrstuv      # 三个节点必须一致（22 位 base64）
  KAFKA_CFG_CONTROLLER_LISTENER_NAMES: CONTROLLER
  KAFKA_CFG_INTER_BROKER_LISTENER_NAME: INTERNAL
  KAFKA_CFG_LISTENER_SECURITY_PROTOCOL_MAP: INTERNAL:PLAINTEXT,EXTERNAL:PLAINTEXT,CONTROLLER:PLAINTEXT
  KAFKA_CFG_DEFAULT_REPLICATION_FACTOR: 3
  KAFKA_CFG_MIN_INSYNC_REPLICAS: 2
  KAFKA_CFG_OFFSETS_TOPIC_REPLICATION_FACTOR: 3
  KAFKA_CFG_TRANSACTION_STATE_LOG_REPLICATION_FACTOR: 3
  KAFKA_CFG_TRANSACTION_STATE_LOG_MIN_ISR: 2
  KAFKA_CFG_NUM_PARTITIONS: 6
  KAFKA_CFG_AUTO_CREATE_TOPICS_ENABLE: "false"

services:
  kafka1:
    <<: *kafka
    ports: ["19092:19092"]
    environment:
      <<: *env
      KAFKA_CFG_NODE_ID: 1
      KAFKA_CFG_LISTENERS: INTERNAL://:9092,EXTERNAL://:19092,CONTROLLER://:9093
      KAFKA_CFG_ADVERTISED_LISTENERS: INTERNAL://kafka1:9092,EXTERNAL://localhost:19092
    volumes: ["./data/k1:/bitnami/kafka"]
  kafka2:
    <<: *kafka
    ports: ["29092:29092"]
    environment:
      <<: *env
      KAFKA_CFG_NODE_ID: 2
      KAFKA_CFG_LISTENERS: INTERNAL://:9092,EXTERNAL://:29092,CONTROLLER://:9093
      KAFKA_CFG_ADVERTISED_LISTENERS: INTERNAL://kafka2:9092,EXTERNAL://localhost:29092
    volumes: ["./data/k2:/bitnami/kafka"]
  kafka3:
    <<: *kafka
    ports: ["39092:39092"]
    environment:
      <<: *env
      KAFKA_CFG_NODE_ID: 3
      KAFKA_CFG_LISTENERS: INTERNAL://:9092,EXTERNAL://:39092,CONTROLLER://:9093
      KAFKA_CFG_ADVERTISED_LISTENERS: INTERNAL://kafka3:9092,EXTERNAL://localhost:39092
    volumes: ["./data/k3:/bitnami/kafka"]
  kafka-ui:
    image: provectuslabs/kafka-ui:latest
    ports: ["8088:8080"]
    environment:
      KAFKA_CLUSTERS_0_NAME: local
      KAFKA_CLUSTERS_0_BOOTSTRAPSERVERS: kafka1:9092,kafka2:9092,kafka3:9092
    depends_on: [kafka1, kafka2, kafka3]
    networks: [kfk]

networks:
  kfk: {}
```

```bash
mkdir -p data/k{1,2,3} && chmod 777 data/*
docker compose up -d

# 建 Topic：6 分区 3 副本
docker exec -it $(docker ps -qf name=kafka1) kafka-topics.sh --bootstrap-server kafka1:9092 \
  --create --topic order-events --partitions 6 --replication-factor 3

docker exec -it $(docker ps -qf name=kafka1) kafka-topics.sh --bootstrap-server kafka1:9092 \
  --describe --topic order-events      # 查看每个分区的 Leader、Replicas、Isr

# 消费积压
docker exec -it $(docker ps -qf name=kafka1) kafka-consumer-groups.sh --bootstrap-server kafka1:9092 \
  --describe --group order-cg          # LAG 列
```
> 关键点：**双 listener**。容器之间用 `INTERNAL://kafkaN:9092` 通信，宿主机上的 Java 程序用 `EXTERNAL://localhost:x9092` 连接。只配一个 listener 时最常见的错误是客户端能连上 bootstrap，但拿到的元数据地址是容器名，解析不了。

- **追问：演示 Leader 切换？** `docker stop kafka1`，再 describe，原来 Leader 是 1 的分区换成 ISR 里的其他副本；生产者 `acks=all` + `min.insync.replicas=2` 时仍可写入，再停一个就报 `NotEnoughReplicas`。
- **追问：分区重分配？** 新增 Broker 后用 `kafka-reassign-partitions.sh` 生成并执行迁移计划，可以用 `--throttle` 限速。

---

## 四、场景设计题

### 场景1：订单系统的异步解耦（下单后发券、加积分、通知、更新搜索）
**1）设计**
```
订单服务 ─(本地事务：写订单 + 写 outbox 表)─> Debezium / 定时任务扫 outbox ─> Kafka order-events
                                                                    ├─ 积分服务（cg-points）
                                                                    ├─ 优惠券服务（cg-coupon）
                                                                    ├─ 通知服务（cg-notify）
                                                                    └─ ES 同步（cg-search）
```
- key = 订单号，保证同一订单的"创建 → 支付 → 发货"有序。
- 每个下游一个消费者组，互不影响。

**2）追问**
- **Q：为什么要 Outbox，不直接在代码里发 Kafka？** 写库成功、发消息失败（或反过来）就不一致；Outbox 把消息和业务放进同一个本地事务，再由 CDC 或轮询可靠投递，at-least-once。
- **Q：下游重复消费？** 积分服务以 `订单号 + 事件类型` 建唯一索引；重复插入直接忽略。
- **Q：某个下游一直失败（毒消息）？** 有限次重试后发到 `order-events.DLT` 死信 Topic，告警并人工或定时重放，不能阻塞后面的消息。
- **Q：需要"支付后 30 分钟没发货就提醒"这种延迟？** Kafka 不支持延迟消息，可以用 Redis ZSet / 时间轮 / 分级延迟 Topic（`delay-1m`、`delay-5m`...），或在这个场景用 RocketMQ。

### 场景2：日志 / 埋点数据收集（每天百亿条）
```
App / 服务 ─> Filebeat / SDK ─> Kafka（按业务分 Topic，几十到上百分区）─> Flink 实时计算 ─> ClickHouse / ES / HDFS
```
- **生产者调优**：`linger.ms=20`、`batch.size=256KB`、`compression.type=zstd`、`acks=1`（日志允许极少量丢失，换吞吐）。
- **追问：埋点数据不需要有序，key 怎么设？** 不设 key，3.x 默认 Sticky 分区（同一批次发同一分区，满了再换），批次更大、吞吐更高。
- **追问：同一用户的行为要按顺序计算（会话分析）？** key = userId；注意大 V 或机器人导致数据倾斜，可以在 key 加随机后缀先局部聚合。
- **追问：怎么做到 exactly-once 写入 ClickHouse？** Flink checkpoint + Kafka 事务 source，sink 端用幂等写（ReplacingMergeTree）或两阶段提交。

### 场景3：秒杀 / 大促削峰
- 秒杀请求在 Redis 扣库存成功后，把下单消息写 Kafka，订单服务按数据库能承受的速度消费（比如每秒 2000 单）。
- **追问：消息积压用户一直等？** 前端显示"排队中"并轮询订单状态；设置消费超时，超过一定时间未处理则回补库存、通知失败。
- **追问：怎么限制消费速度？** 控制消费者实例数和 `max.poll.records`；或者消费者内用令牌桶限流。

### 场景4：数据库变更同步（CDC）
```
MySQL binlog ─> Debezium / Canal ─> Kafka（一张表一个 Topic，key = 主键）─> 消费者 ─> ES / Redis / 数仓
```
- **追问：为什么 key 要用主键？** 同一行的变更进同一分区，保证有序，否则 UPDATE 可能比 INSERT 先到。
- **追问：表的全量初始化？** Debezium 先做 snapshot 再接增量 binlog；或者全量导入 + 从记录的 binlog 位点开始增量。
- **追问：配合 compact Topic？** 用 `cleanup.policy=compact`，Topic 中每个主键只保留最新一条，新消费者从头读就能得到全量最新数据（类似物化表）。

### 场景5：消息积压 1000 万条，怎么快速恢复？
1. 看 Lag 和消费者日志，确认是不是某条消息一直失败重试（先修复或跳过）。
2. 下游是瓶颈（数据库慢）就先解决下游；消费者是瓶颈就扩容。
3. 分区数不够：建临时 Topic（比如原来 6 分区 → 60 分区），转发程序只转发不处理，60 个消费者并行消费。
4. 消费端改为批量处理：一次 poll 500 条，批量 insert / 批量 Redis pipeline。
5. 恢复后复盘：加 Lag 告警、压测确定消费能力、预留分区。

### 场景6：多机房 / 跨集群数据同步
- MirrorMaker 2（基于 Kafka Connect）把 A 机房 Topic 复制到 B 机房，Topic 带前缀（`A.order-events`），同时同步消费者 offset 映射。
- **追问：切换机房后 offset 对不上？** MM2 的 checkpoint 会把源集群 offset 转换为目标集群 offset，消费者用 `RemoteClusterUtils.translateOffsets` 获取，避免大量重复或丢失。

### 场景7：用 Kafka 做延迟重试
- 主 Topic 消费失败 → 发到 `retry-5s` → 再失败 → `retry-1m` → `retry-10m` → 还失败 → `DLT`。
- 每个重试 Topic 的消费者判断消息时间戳，没到时间就 `pause` 分区，`sleep` 后 `resume`（不能直接 sleep 过长，会超过 `max.poll.interval.ms`）。
- Spring Kafka 的 `@RetryableTopic` 已经实现了这一套。

---

## 五、Java 实现（Spring Boot 3 + Spring Kafka）

### 5.1 依赖与配置
```xml
<dependency>
  <groupId>org.springframework.kafka</groupId>
  <artifactId>spring-kafka</artifactId>
</dependency>
```

```yaml
spring:
  kafka:
    bootstrap-servers: localhost:19092,localhost:29092,localhost:39092
    producer:
      acks: all
      retries: 2147483647
      key-serializer: org.apache.kafka.common.serialization.StringSerializer
      value-serializer: org.springframework.kafka.support.serializer.JsonSerializer
      compression-type: lz4
      batch-size: 65536
      properties:
        enable.idempotence: true
        linger.ms: 10
        max.in.flight.requests.per.connection: 5
        delivery.timeout.ms: 120000
    consumer:
      group-id: order-cg
      enable-auto-commit: false
      auto-offset-reset: earliest
      max-poll-records: 200
      key-deserializer: org.apache.kafka.common.serialization.StringDeserializer
      value-deserializer: org.springframework.kafka.support.serializer.ErrorHandlingDeserializer
      properties:
        spring.deserializer.value.delegate.class: org.springframework.kafka.support.serializer.JsonDeserializer
        spring.json.trusted.packages: "com.demo.*"
        max.poll.interval.ms: 300000
        session.timeout.ms: 45000
        partition.assignment.strategy: org.apache.kafka.clients.consumer.CooperativeStickyAssignor
        isolation.level: read_committed
    listener:
      ack-mode: manual_immediate
      concurrency: 3            # 每个实例 3 个消费线程，总线程数不超过分区数
```
> `ErrorHandlingDeserializer` 很重要：一条格式错误的消息反序列化失败时，不会导致消费者无限循环报错（毒消息），而是交给错误处理器进死信。

### 5.2 Topic 声明
```java
@Configuration
public class TopicConfig {
    @Bean public NewTopic orderEvents() {
        return TopicBuilder.name("order-events").partitions(6).replicas(3)
                .config(TopicConfig.MIN_IN_SYNC_REPLICAS_CONFIG, "2").build();
    }
    @Bean public NewTopic orderEventsDlt() {
        return TopicBuilder.name("order-events.DLT").partitions(6).replicas(3).build();
    }
}
```

### 5.3 生产者：带回调、按订单号分区
```java
public record OrderEvent(String eventId, String orderNo, String type, long amount, long ts) {}

@Service
@RequiredArgsConstructor
@Slf4j
public class OrderEventProducer {

    private final KafkaTemplate<String, OrderEvent> kafka;

    public CompletableFuture<SendResult<String, OrderEvent>> send(OrderEvent e) {
        // key=订单号：同一订单的事件进同一分区，保证有序
        return kafka.send("order-events", e.orderNo(), e)
                .whenComplete((r, ex) -> {
                    if (ex != null) {
                        // 重试耗尽仍失败（delivery.timeout.ms 到期）：记录下来，由补偿任务重发
                        log.error("send fail eventId={}", e.eventId(), ex);
                    } else {
                        var m = r.getRecordMetadata();
                        log.debug("sent {} -> p{}@{}", e.eventId(), m.partition(), m.offset());
                    }
                });
    }
}
```

### 5.4 Outbox：业务和消息的可靠一致
```java
// 表：outbox(id PK, topic, msg_key, payload JSON, status TINYINT, retry INT, created_at)
@Service
@RequiredArgsConstructor
public class OrderService {
    private final OrderMapper orderMapper;
    private final OutboxMapper outboxMapper;
    private final ObjectMapper json;

    @Transactional
    public void createOrder(Order o) throws JsonProcessingException {
        orderMapper.insert(o);
        var evt = new OrderEvent(UUID.randomUUID().toString(), o.orderNo(), "CREATED", o.amount(), System.currentTimeMillis());
        outboxMapper.insert(new Outbox(evt.eventId(), "order-events", o.orderNo(), json.writeValueAsString(evt)));
        // 同一个本地事务：订单和消息要么都在，要么都不在
    }
}

@Component
@RequiredArgsConstructor
@Slf4j
public class OutboxRelay {
    private final OutboxMapper outboxMapper;
    private final KafkaTemplate<String, String> kafka;   // 直接发 JSON 字符串

    @Scheduled(fixedDelay = 1000)
    public void relay() {
        // SELECT ... WHERE status=0 ORDER BY id LIMIT 200 FOR UPDATE SKIP LOCKED（多实例不重复）
        for (Outbox m : outboxMapper.lockPending(200)) {
            try {
                kafka.send(m.topic(), m.msgKey(), m.payload()).get(5, TimeUnit.SECONDS);
                outboxMapper.markSent(m.id());
            } catch (Exception e) {
                outboxMapper.incRetry(m.id());
                log.warn("relay fail {}", m.id(), e);
            }
        }
    }
}
```
> 发送成功但 `markSent` 前宕机会重发一次，所以消费端必须幂等。生产上更推荐 Debezium 监听 outbox 表 binlog，延迟更低，不用轮询。

### 5.5 消费者：手动提交 + 幂等 + 重试 + 死信
```java
@Component
@RequiredArgsConstructor
@Slf4j
public class PointsConsumer {

    private final StringRedisTemplate redis;
    private final PointsMapper pointsMapper;

    @KafkaListener(topics = "order-events", groupId = "cg-points")
    public void onEvent(ConsumerRecord<String, OrderEvent> rec, Acknowledgment ack) {
        OrderEvent e = rec.value();
        if (!"PAID".equals(e.type())) { ack.acknowledge(); return; }

        // 第一层幂等：Redis 快速判重（7 天）
        Boolean first = redis.opsForValue().setIfAbsent("mq:done:points:" + e.eventId(), "1", Duration.ofDays(7));
        if (Boolean.FALSE.equals(first)) { ack.acknowledge(); return; }

        try {
            // 第二层幂等：points_log 表 (event_id) 唯一索引
            pointsMapper.addPoints(e.eventId(), e.orderNo(), e.amount() / 100);
            ack.acknowledge();
        } catch (DuplicateKeyException dup) {
            ack.acknowledge();
        } catch (Exception ex) {
            redis.delete("mq:done:points:" + e.eventId());   // 处理失败，释放判重标记以便重试
            throw ex;                                         // 交给错误处理器重试 / 进死信
        }
    }
}
```

```java
@Configuration
public class KafkaErrorConfig {
    /** 重试 3 次（间隔 1s、2s、4s），仍失败发到 <topic>.DLT，同一分区号 */
    @Bean
    public DefaultErrorHandler errorHandler(KafkaTemplate<Object, Object> template) {
        var recoverer = new DeadLetterPublishingRecoverer(template,
                (rec, ex) -> new TopicPartition(rec.topic() + ".DLT", rec.partition()));
        var backoff = new ExponentialBackOffWithMaxRetries(3);
        backoff.setInitialInterval(1000);
        backoff.setMultiplier(2);
        var handler = new DefaultErrorHandler(recoverer, backoff);
        // 这类异常重试也没用，直接进死信
        handler.addNotRetryableExceptions(IllegalArgumentException.class,
                org.springframework.messaging.converter.MessageConversionException.class);
        return handler;
    }
}
```
> Spring Boot 会自动把容器中唯一的 `CommonErrorHandler` Bean 设置到默认监听容器工厂上。注意阻塞式重试期间该分区后面的消息会暂停；不想阻塞就用 5.7 的非阻塞重试。

### 5.6 批量消费 + 按 key 分线程（保序提速）
```java
@Component
@Slf4j
public class BatchOrderConsumer {

    private static final int WORKERS = 8;
    private final ExecutorService[] lanes = IntStream.range(0, WORKERS)
            .mapToObj(i -> Executors.newSingleThreadExecutor()).toArray(ExecutorService[]::new);

    @KafkaListener(topics = "order-events", groupId = "cg-search", batch = "true",
                   properties = "max.poll.records=500")
    public void onBatch(List<ConsumerRecord<String, OrderEvent>> records, Acknowledgment ack) throws Exception {
        List<Future<?>> fs = new ArrayList<>();
        // 同一订单号进同一条单线程"车道"，保证顺序；不同订单并行
        Map<Integer, List<ConsumerRecord<String, OrderEvent>>> byLane = records.stream()
                .collect(Collectors.groupingBy(r -> Math.floorMod(r.key().hashCode(), WORKERS)));
        byLane.forEach((lane, list) -> fs.add(lanes[lane].submit(() -> list.forEach(this::handle))));
        for (Future<?> f : fs) f.get(60, TimeUnit.SECONDS);   // 整批处理完再提交
        ack.acknowledge();
    }

    private void handle(ConsumerRecord<String, OrderEvent> r) {
        // 写 ES / 数据库，必须幂等
    }
}
```
> 必须等整批完成再提交 offset，否则会出现"后面的提交了、前面的还没处理完就宕机"导致丢消息。整批处理时间要小于 `max.poll.interval.ms`。

### 5.7 非阻塞重试（@RetryableTopic）
```java
@Component
@Slf4j
public class NotifyConsumer {

    @RetryableTopic(attempts = "4",
            backoff = @Backoff(delay = 5000, multiplier = 6.0),   // 5s → 30s → 3min
            dltTopicSuffix = ".DLT",
            exclude = { IllegalArgumentException.class })
    @KafkaListener(topics = "order-events", groupId = "cg-notify")
    public void onEvent(OrderEvent e) {
        sendSms(e);   // 失败抛异常，消息转到 order-events-retry-5000 等重试 Topic，主 Topic 继续往下消费
    }

    @DltHandler
    public void dlt(OrderEvent e, @Header(KafkaHeaders.ORIGINAL_TOPIC) String topic) {
        log.error("notify finally failed {} from {}", e.eventId(), topic);   // 告警、落库等人工处理
    }

    private void sendSms(OrderEvent e) { /* ... */ }
}
```
> 非阻塞重试会打乱顺序（失败的消息去了重试 Topic，后面的消息先处理了），所以只适合不要求顺序的场景，比如通知。

### 5.8 事务：消费-处理-生产 exactly-once
```java
// 生产者配置 spring.kafka.producer.transaction-id-prefix: tx-order-
@Component
@RequiredArgsConstructor
public class OrderAggregator {

    private final KafkaTemplate<String, OrderEvent> kafka;

    // Spring Kafka 容器检测到事务型 KafkaTemplate 后，会在事务中提交消费 offset（sendOffsetsToTransaction）
    @KafkaListener(topics = "order-events", groupId = "cg-agg")
    @Transactional("kafkaTransactionManager")
    public void onEvent(OrderEvent e) {
        if ("PAID".equals(e.type())) {
            kafka.send("order-paid-stats", e.orderNo(), e);
        }
        // 输出消息和输入 offset 在同一个 Kafka 事务里提交：要么都成功，要么都回滚
    }
}
```
> 下游消费 `order-paid-stats` 要设 `isolation.level=read_committed`，否则会读到回滚的消息。

### 5.9 积压时手动重置 offset / 跳过
```java
@Service
@RequiredArgsConstructor
public class OffsetAdmin {
    private final KafkaAdmin kafkaAdmin;

    /** 把消费者组某个分区的 offset 重置到指定时间点（组必须先停掉） */
    public void resetToTime(String group, String topic, long timestamp) throws Exception {
        try (AdminClient admin = AdminClient.create(kafkaAdmin.getConfigurationProperties())) {
            var parts = admin.describeTopics(List.of(topic)).allTopicNames().get().get(topic).partitions();
            Map<TopicPartition, OffsetSpec> spec = new HashMap<>();
            parts.forEach(p -> spec.put(new TopicPartition(topic, p.partition()), OffsetSpec.forTimestamp(timestamp)));
            var offsets = admin.listOffsets(spec).all().get();
            Map<TopicPartition, OffsetAndMetadata> commit = new HashMap<>();
            offsets.forEach((tp, info) -> { if (info.offset() >= 0) commit.put(tp, new OffsetAndMetadata(info.offset())); });
            admin.alterConsumerGroupOffsets(group, commit).all().get();
        }
    }
}
```
> 命令行等价：`kafka-consumer-groups.sh --group cg-points --topic order-events --reset-offsets --to-datetime 2026-11-28T00:00:00.000 --execute`。

### 5.10 代码亮点
| 代码点 | 能讲什么 |
|---|---|
| `acks=all` + 幂等 + `min.insync.replicas=2` | 生产端和 Broker 端不丢 |
| key = 订单号 | 分区内有序 |
| Outbox + 中继 / CDC | 业务和消息一致，at-least-once |
| Redis 判重 + 唯一索引 | 两层消费幂等，失败释放标记 |
| `ErrorHandlingDeserializer` + DLT | 毒消息不卡死消费 |
| 按 key 分车道 + 整批提交 | 提速又保序，不丢消息 |
| `@RetryableTopic` | 非阻塞重试，但会乱序 |
| 事务 + read_committed | 消费-生产 exactly-once |
| CooperativeSticky + 静态成员 | 减少 Rebalance 影响 |

---

## 六、答题模板
1. **架构**：Topic / Partition / Replica / Consumer Group / KRaft。
2. **高性能**：顺序写、Page Cache、零拷贝、批量压缩。
3. **可靠性三板斧**：生产端 acks、Broker 端副本、消费端手动提交。
4. **重复和顺序**：幂等生产者 + 消费端幂等；同 key 同分区。
5. **运维**：积压处理、Rebalance、分区规划、监控 Lag。
