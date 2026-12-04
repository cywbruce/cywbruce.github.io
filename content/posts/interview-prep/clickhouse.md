---
title: "ClickHouse 面试题库：原理 + 集群搭建 + 场景设计 + Java 实现"
date: 2026-12-03
order: 150
summary: "列存与向量化、MergeTree 与稀疏索引、引擎家族、物化视图、分片副本，行为分析与日志"
kind: qa
---

> 结构：主问 → 追问 → 答案。以 ClickHouse 24.x 为准。

---

## 一、基础与原理

### 1. ClickHouse 是什么？为什么这么快？（必问）（初级）

**主问：** ClickHouse 是什么？为什么这么快？（必问）
**答**：开源的列式 OLAP 数据库，擅长对海量数据做实时聚合分析（亿级数据秒级甚至亚秒级返回）。
**快的原因**：
1. **列式存储**：分析查询通常只读少数几列，只读需要的列，IO 大幅减少；同一列数据类型相同，压缩率高（LZ4 / ZSTD，常见 5~10 倍）。
2. **向量化执行**：按列以批（block，默认 65536 行）为单位处理，利用 CPU SIMD 指令，减少函数调用和分支。
3. **稀疏索引 + 数据有序**：数据按 `ORDER BY` 排序存储，主键索引每 8192 行（一个 granule）记录一个标记，内存很小，可以快速跳过大量不相关数据。
4. **多核并行 + 分布式**：单个查询拆分到多个线程、多个分片并行执行。
5. **追加写入、后台合并**（LSM 思想）：写入不修改已有数据，批量写入吞吐高。
6. 大量针对场景优化的算法（多种哈希表、近似计算 `uniq`、`quantile`）。
- **追问：缺点？** 不支持（高效的）事务；**不适合高频单行写入**（每次写入产生一个 part）、**不适合高频更新删除**（mutation 是重写整个数据片段）；点查询性能一般（稀疏索引）；join 能力较弱（右表要放进内存）；高并发 QPS 不高（单查询会用满多核，官方建议 QPS 在百级）。
- **追问：和 MySQL、ES、Doris / StarRocks 比？**
| | ClickHouse | MySQL | Elasticsearch | Doris / StarRocks |
|---|---|---|---|---|
| 定位 | OLAP 宽表聚合 | OLTP | 全文检索 + 日志 | OLAP（MPP） |
| 存储 | 列式 | 行式 | 倒排 + 列式 doc_values | 列式 |
| 写入 | 批量高吞吐 | 单行事务 | 近实时 | 批量 / 实时 |
| 更新 | 弱 | 强 | 文档级 | 主键模型支持 |
| join | 弱 | 中 | 几乎不支持 | 强（MPP shuffle） |
| 并发 | 低（百级 QPS） | 高 | 中 | 较高 |
| 典型 | 日志分析、用户行为、监控 | 交易 | 搜索、日志 | 报表、多表关联分析 |

### 2. MergeTree 存储结构？（必问）（中级）

**主问：** MergeTree 存储结构？（必问）
- 每次 INSERT 生成一个新的 **data part**（目录），part 内每列一个数据文件（`.bin`，压缩块）+ 标记文件（`.mrk`，granule 到压缩块偏移的映射）+ 主键索引文件（`primary.idx`）+ 可选分区 minmax、跳数索引。
- 后台线程不断把小 part **合并（merge）**成大 part（类似 LSM），合并时按 ORDER BY 重新排序，并执行去重、聚合等引擎逻辑。
- **分区（PARTITION BY）**：按月或天分区，一个分区内的 part 才能合并；查询时按分区裁剪；删除旧数据 `ALTER TABLE DROP PARTITION` 极快。
- **追问：为什么不能频繁小批量插入？** 每次插入一个 part，part 太多合并跟不上，报 `Too many parts`（默认单分区活跃 part 超过 300 拒绝写入）。正确做法：**攒批写入**（每批 1 万 ~ 10 万行，或每秒 1 次）、使用 Buffer 表、开启 **async_insert**（服务端攒批）、通过 Kafka 引擎消费。
- **追问：分区越细越好吗？** 不是。分区太多（比如按小时，或按用户 ID）会导致 part 数量爆炸、合并效率低、元数据开销大。一般按月或按天，单分区数据在几十 GB 级别。

### 3. 主键 / ORDER BY / 稀疏索引？（必问）（中级）

**主问：** 主键 / ORDER BY / 稀疏索引？（必问）
- `ORDER BY` 决定数据在 part 内的物理排序；`PRIMARY KEY` 默认等于 ORDER BY（可以是它的前缀），用于生成稀疏索引。**主键不保证唯一！**
- 稀疏索引：每个 granule（默认 8192 行）记录第一行的主键值；查询时二分查找确定可能包含数据的 granule 范围，只读这些 granule。
- **怎么设计 ORDER BY**：把最常用的过滤条件放前面，**基数低的在前、基数高的在后**（低基数在前时，后面列的有序性更好，过滤和压缩都更好），例如 `ORDER BY (tenant_id, event_type, toDate(ts), user_id)`。
- **追问：查询条件不包含 ORDER BY 第一列会怎样？** 无法高效利用主键索引（只能用通用排除算法，效果有限），接近全表扫描。可以用**跳数索引**、**投影（Projection）** 或物化视图按另一种顺序存一份数据。
- **追问：跳数索引（Data Skipping Index）？** 在 granule 组上记录统计信息，查询时跳过不可能命中的块：`minmax`、`set(N)`、`bloom_filter`（等值查询高基数列，比如 trace_id）、`tokenbf_v1` / `ngrambf_v1`（日志关键词搜索）。

### 4. MergeTree 家族引擎？（必问）（高级）

**主问：** MergeTree 家族引擎？（必问）
| 引擎 | 作用 | 典型用途 |
|---|---|---|
| MergeTree | 基础 | 明细数据 |
| **ReplacingMergeTree(ver)** | 合并时按 ORDER BY 键去重，保留版本最大（或最后插入）的一条 | 数据同步（幂等写入）、需要"更新"的维表 |
| **SummingMergeTree** | 合并时按 ORDER BY 键对数值列求和 | 预聚合计数、累加指标 |
| **AggregatingMergeTree** | 存聚合函数的中间状态（`-State` / `-Merge`） | 物化视图预聚合（uniq、quantile） |
| CollapsingMergeTree / VersionedCollapsingMergeTree | 用 sign（1 / -1）折叠抵消实现更新删除 | 状态频繁变化的数据 |
| **Replicated*MergeTree** | 副本复制（基于 ZooKeeper / ClickHouse Keeper） | 高可用 |
- **追问：ReplacingMergeTree 能保证查询时没有重复吗？**（高频坑）不能。去重只在合并时发生，且只在同一分区内、合并时机不确定。查询要保证结果去重：`SELECT ... FINAL`（查询时合并，性能下降，新版本已优化）、或 `argMax` 聚合手动去重、或 `GROUP BY` 主键。也可以 `OPTIMIZE TABLE ... FINAL` 强制合并（代价大，不要频繁执行）。
- **追问：SummingMergeTree 查询时为什么还要 sum？** 同理，未合并的 part 里同一键还有多行，查询必须写 `SELECT key, sum(v) GROUP BY key`。

### 5. 怎么更新和删除数据？（中级）

**主问：** 怎么更新和删除数据？
| 方式 | 说明 |
|---|---|
| `ALTER TABLE ... UPDATE / DELETE`（mutation） | 异步重写所有受影响的 part，重操作，不适合频繁执行 |
| **轻量删除** `DELETE FROM t WHERE ...`（23.3 GA） | 打删除标记（`_row_exists` 列），查询过滤，合并时真正删除，比 mutation 快 |
| `DROP PARTITION` | 按分区删除，瞬间完成（最推荐的删除方式） |
| ReplacingMergeTree / CollapsingMergeTree | 用"插入新版本"代替更新 |
| TTL | `TTL ts + INTERVAL 90 DAY` 自动删除或迁移到冷存储 |
- 设计原则：**把更新转化为插入**，删除尽量按分区。

### 6. 物化视图？（必问）（高级）

**主问：** 物化视图？（必问）
- ClickHouse 的物化视图本质是**插入触发器**：源表每插入一批数据，就对这批数据执行视图的 SELECT，把结果插入目标表（只对新数据生效，创建前的历史数据要 `POPULATE` 或手动回填）。
- 典型用法：明细表 → 物化视图 → AggregatingMergeTree / SummingMergeTree 预聚合表，查询直接读预聚合结果，几百倍加速。
- **追问：物化视图里能 join 吗？** 能，但只在源表（左表）插入时触发，右表变化不会触发；而且会拖慢源表写入。
- **追问：和 Projection 区别？** Projection 存在同一张表的 part 内部（自动维护、查询时自动选择、一致性好），但只能单表、不能改变分区；物化视图更灵活（可以写到另一张表、不同引擎、不同 ORDER BY）。

### 7. JOIN 怎么做？（高级）

**主问：** JOIN 怎么做？
- 默认 hash join：**右表全部加载到内存**建哈希表，所以小表放右边（和 MySQL 习惯相反）。
- 分布式表 join：`GLOBAL JOIN` 先把右表广播到所有分片（避免 N×N 次查询），右表要小。
- 优化手段：
  - **宽表化**（入库前在 Flink 里打宽，最推荐）；
  - **字典（Dictionary）**：维表加载到内存，`dictGet()` 查询，比 join 快很多；
  - `IN` 子查询代替 join（只需要过滤时）；
  - 先过滤再 join，减少右表大小；
  - 大表 join 用 `join_algorithm = 'partial_merge' / 'grace_hash'` 防止内存溢出。

---

## 二、集群与高可用

### 8. 分片和副本怎么实现？（必问）（高级）

**主问：** 分片和副本怎么实现？（必问）
- **副本**：`ReplicatedMergeTree('/clickhouse/tables/{shard}/table_name', '{replica}')`，通过 **ZooKeeper / ClickHouse Keeper** 协调：写入任一副本后，part 信息写入 Keeper 的复制日志，其他副本从该副本拉取 part（多主，不分主从）。
- **分片**：每个节点上建本地表，再建 **Distributed** 表（不存数据，类似视图），写入时按分片键路由到各分片，查询时分发到各分片并行执行再汇总。
- **集群配置**：`remote_servers` 定义集群的分片和副本；`macros` 定义每个节点的 `{shard}`、`{replica}`。
- **追问：写分布式表还是本地表？** 写分布式表简单，但它先写本地临时文件再异步转发，有额外开销和数据堆积风险；高吞吐场景推荐**客户端按分片规则直接写本地表**（或 `insert_distributed_sync=1` 同步写）。
- **追问：ClickHouse Keeper 和 ZooKeeper？** Keeper 是 ClickHouse 自己用 C++ 实现的兼容 ZooKeeper 协议的协调服务（Raft），资源占用更少、没有 JVM GC 问题，新部署推荐。Keeper 只存元数据和复制日志，不存业务数据，但它挂了 Replicated 表会变成**只读**。
- **追问：副本一致性？** 异步复制，最终一致；`insert_quorum` 可以要求写入多数副本才返回；查询可能读到稍旧数据（`select_sequential_consistency`）。
- **追问：扩容麻烦在哪？** 新分片不会自动迁移已有数据（不像 ES 自动 rebalance）；通常新数据按新权重写入，或者重建表迁移数据。这是 ClickHouse 运维的痛点之一（ClickHouse Cloud / SharedMergeTree 存算分离解决）。

### 9. 常见性能调优？（高级）

**主问：** 常见性能调优？
- **写入**：大批量、少分区、按 ORDER BY 预排序写入；`async_insert=1`；避免写分布式表的堆积。
- **查询**：
  - 只查需要的列（不要 `SELECT *`）；
  - WHERE 条件匹配 ORDER BY 前缀、带上分区键；
  - 用 **PREWHERE**（先读过滤列，再读其他列，优化器通常自动转换）；
  - 近似函数 `uniq` 代替 `uniqExact`、`quantile` 代替精确分位数；
  - 小表右边、字典代替 join；
  - 预聚合（物化视图）；
  - 低基数字符串用 `LowCardinality(String)`（字典编码，节省空间加速查询）；
  - 合适的类型（`UInt8` 代替 `Int64`、`DateTime` 代替字符串、`Nullable` 有额外开销尽量少用）。
- **限制**：`max_memory_usage`（单查询内存上限）、`max_execution_time`、`max_threads`、用户级 quota，防止大查询拖垮集群。
- **排查**：`system.query_log`（耗时、读取行数和字节、内存）、`system.parts`（part 数量）、`system.merges`、`system.mutations`、`EXPLAIN indexes = 1`（看用了哪些索引、跳过了多少 granule）。

---

## 三、docker-compose 搭建 2 分片 × 2 副本 + Keeper

**目录**
```
clickhouse/
├── docker-compose.yml
└── config/
    ├── cluster.xml        # 所有节点共用：集群定义、Keeper 地址
    ├── keeper.xml         # Keeper 节点配置
    └── macros/ch1.xml ... ch4.xml
```

**config/cluster.xml**
```xml
<clickhouse>
  <remote_servers>
    <demo>
      <shard>
        <internal_replication>true</internal_replication>   <!-- 由 Replicated 表自己复制，分布式表只写一个副本 -->
        <replica><host>ch1</host><port>9000</port></replica>
        <replica><host>ch2</host><port>9000</port></replica>
      </shard>
      <shard>
        <internal_replication>true</internal_replication>
        <replica><host>ch3</host><port>9000</port></replica>
        <replica><host>ch4</host><port>9000</port></replica>
      </shard>
    </demo>
  </remote_servers>
  <zookeeper>
    <node><host>keeper</host><port>9181</port></node>
  </zookeeper>
  <listen_host>0.0.0.0</listen_host>
</clickhouse>
```

**config/macros/ch1.xml**（ch2：shard 01 / replica ch2；ch3：shard 02 / replica ch3；ch4：shard 02 / replica ch4）
```xml
<clickhouse>
  <macros>
    <shard>01</shard>
    <replica>ch1</replica>
  </macros>
</clickhouse>
```

**config/keeper.xml**
```xml
<clickhouse>
  <listen_host>0.0.0.0</listen_host>
  <keeper_server>
    <tcp_port>9181</tcp_port>
    <server_id>1</server_id>
    <log_storage_path>/var/lib/clickhouse/coordination/log</log_storage_path>
    <snapshot_storage_path>/var/lib/clickhouse/coordination/snapshots</snapshot_storage_path>
    <raft_configuration>
      <server><id>1</id><hostname>keeper</hostname><port>9234</port></server>
    </raft_configuration>
  </keeper_server>
</clickhouse>
```

**docker-compose.yml**
```yaml
x-ch: &ch
  image: clickhouse/clickhouse-server:24.8
  ulimits: { nofile: { soft: 262144, hard: 262144 } }
  environment:
    CLICKHOUSE_USER: default
    CLICKHOUSE_PASSWORD: ""
    CLICKHOUSE_DEFAULT_ACCESS_MANAGEMENT: 1
  depends_on: [keeper]
  networks: [ch]

services:
  keeper:                                  # 演示用单节点 Keeper，生产 3 节点
    image: clickhouse/clickhouse-keeper:24.8
    volumes: ["./config/keeper.xml:/etc/clickhouse-keeper/keeper_config.d/keeper.xml"]
    networks: [ch]
  ch1:
    <<: *ch
    hostname: ch1
    ports: ["8123:8123", "9000:9000"]      # 8123 HTTP，9000 原生 TCP
    volumes: ["./config/cluster.xml:/etc/clickhouse-server/config.d/cluster.xml", "./config/macros/ch1.xml:/etc/clickhouse-server/config.d/macros.xml"]
  ch2:
    <<: *ch
    hostname: ch2
    volumes: ["./config/cluster.xml:/etc/clickhouse-server/config.d/cluster.xml", "./config/macros/ch2.xml:/etc/clickhouse-server/config.d/macros.xml"]
  ch3:
    <<: *ch
    hostname: ch3
    volumes: ["./config/cluster.xml:/etc/clickhouse-server/config.d/cluster.xml", "./config/macros/ch3.xml:/etc/clickhouse-server/config.d/macros.xml"]
  ch4:
    <<: *ch
    hostname: ch4
    volumes: ["./config/cluster.xml:/etc/clickhouse-server/config.d/cluster.xml", "./config/macros/ch4.xml:/etc/clickhouse-server/config.d/macros.xml"]

networks:
  ch: {}
```

**建表**
```sql
-- 在 ch1 执行，ON CLUSTER 会在集群所有节点执行
CREATE DATABASE IF NOT EXISTS demo ON CLUSTER demo;

-- 本地表（每个节点一份，同分片的两个副本互相复制）
CREATE TABLE demo.events_local ON CLUSTER demo
(
    event_date  Date DEFAULT toDate(ts),
    ts          DateTime64(3, 'Asia/Shanghai'),
    tenant_id   UInt32,
    event_type  LowCardinality(String),
    user_id     UInt64,
    page        String,
    duration_ms UInt32,
    trace_id    String,
    INDEX idx_trace trace_id TYPE bloom_filter(0.01) GRANULARITY 4
)
ENGINE = ReplicatedMergeTree('/clickhouse/tables/{shard}/demo/events_local', '{replica}')
PARTITION BY toYYYYMM(event_date)
ORDER BY (tenant_id, event_type, event_date, user_id)
TTL event_date + INTERVAL 180 DAY
SETTINGS index_granularity = 8192;

-- 分布式表：按 user_id 哈希分片，同一用户的数据在同一分片（用户级去重和漏斗可以本地计算）
CREATE TABLE demo.events ON CLUSTER demo AS demo.events_local
ENGINE = Distributed(demo, demo, events_local, cityHash64(user_id));
```

```bash
docker compose up -d
docker compose exec ch1 clickhouse-client --query "SELECT cluster, shard_num, replica_num, host_name FROM system.clusters WHERE cluster='demo'"
# 写 100 万行测试数据
docker compose exec ch1 clickhouse-client --query "
INSERT INTO demo.events (ts, tenant_id, event_type, user_id, page, duration_ms, trace_id)
SELECT now64() - number % 86400, number % 10, ['view','click','pay'][number % 3 + 1], number % 100000,
       concat('/p/', toString(number % 500)), rand() % 3000, generateUUIDv4()
FROM numbers(1000000)"
docker compose exec ch1 clickhouse-client --query "SELECT event_type, count() FROM demo.events GROUP BY event_type"
```
- **追问：演示副本？** 停掉 ch1，查询分布式表仍然正常（走 ch2）；ch1 恢复后自动从 ch2 补齐 part（`system.replication_queue`）。

---

## 四、场景设计题

### 场景1：用户行为分析平台（埋点、PV / UV、漏斗、留存）
**架构**
```
App / Web SDK ─> 网关 ─> Kafka ─> Flink（清洗、打宽：补充用户属性、设备、地域）─> ClickHouse（批量写本地表）
                                                                            └─> 物化视图预聚合（按天、按页面）
BI / 自助分析 ─> ClickHouse
```
- 明细表 ORDER BY `(tenant_id, event_type, event_date, user_id)`；按用户 ID 哈希分片。
- **PV / UV**：`count()`、`uniq(user_id)`（近似，HyperLogLog 变体）；精确去重 `uniqExact` 或 Bitmap（`groupBitmap`）。
- **漏斗**：`windowFunnel(86400)(ts, event_type = 'view', event_type = 'cart', event_type = 'pay')`，按用户计算 24 小时内依次完成了几步。
- **留存**：`retention(cond1, cond2, ...)`；或者用 Bitmap 求交集（第 1 天活跃用户 Bitmap AND 第 N 天活跃用户 Bitmap）。
- **追问：为什么按 user_id 分片？** 用户级计算（去重、漏斗、留存）在每个分片本地完成再汇总，不需要跨分片 shuffle（`distributed_group_by_no_merge` 等优化）。
- **追问：实时性？** Flink 每 1~5 秒攒批写入，端到端延迟秒级。

### 场景2：日志 / 链路分析（替代 ELK，节省成本）
- 很多公司把日志从 ES 迁到 ClickHouse：压缩率高（存储成本降到 1/5~1/10）、聚合分析快；代价是全文检索弱于 ES。
- 表设计：`ORDER BY (service, level, ts)`，`message` 列加 `tokenbf_v1` / `ngrambf_v1` 跳数索引支持关键词过滤；`trace_id` 加 `bloom_filter`；TTL 冷热分层（7 天 SSD，30 天 HDD / 对象存储，`TTL ... TO VOLUME 'cold'`）。
- 查询：`WHERE service = 'order' AND ts > now() - INTERVAL 1 HOUR AND hasToken(message, 'timeout')`。
- **追问：和 ES 怎么选？** 需要复杂全文检索、相关性排序、模糊匹配 → ES；以结构化字段过滤 + 聚合统计为主、数据量巨大、在意成本 → ClickHouse。

### 场景3：实时监控大盘 / 指标存储（Prometheus 长期存储、业务指标）
- 指标表用 `SummingMergeTree` / `AggregatingMergeTree` 按分钟预聚合；查询按时间范围 + 维度过滤。
- 物化视图从明细实时生成分钟级、小时级汇总（降采样），历史只保留低精度数据。

### 场景4：MySQL 业务数据同步到 ClickHouse 做报表
- 方案：Canal / Debezium → Kafka → Flink / ClickHouse Kafka 引擎 → **ReplacingMergeTree(version)**，以主键为 ORDER BY，`version` 用 binlog 位点或 `update_time`，删除用 `is_deleted` 标记。
- 查询：`SELECT ... FROM orders FINAL WHERE is_deleted = 0`，或 `argMax(status, version) GROUP BY order_id`。
- **追问：为什么不能直接 UPDATE？** mutation 太重，高频更新会把集群拖垮；把更新转化为"插入新版本 + 合并去重"。
- 也可以用 `MaterializedMySQL` 数据库引擎（实验性）或 ClickPipes。

### 场景5：广告 / 推荐实时报表（多维度任意组合查询）
- 宽表 + 低基数字段 `LowCardinality` + 合理的 ORDER BY；常用维度组合建物化视图预聚合；任意维度组合查询直接扫明细（列存 + 向量化，亿级秒级）。
- **追问：并发上来怎么办？** ClickHouse 单查询吃满 CPU，高并发不适合。方案：结果缓存（查询缓存 `use_query_cache`，或应用层 Redis）、预聚合减少扫描量、增加副本分担查询、限制每个用户的并发和资源。

### 场景6：`Too many parts` 报错
- 原因：写入太频繁（每条或每几条一次 INSERT）、分区太细、合并跟不上（磁盘 IO 不足）。
- 处理：攒批（每批 ≥ 1 万行、每秒 ≤ 1 次）、`async_insert=1, wait_for_async_insert=1`、减少分区数、检查 `system.merges` 和磁盘；临时调大 `parts_to_throw_insert` 只是缓解。

### 场景7：查询内存超限 `Memory limit exceeded`
- 原因：GROUP BY 高基数字段、大表 join（右表太大）、`uniqExact`、ORDER BY 大量数据。
- 处理：`max_bytes_before_external_group_by` / `max_bytes_before_external_sort`（溢出到磁盘）、换近似函数、join 改字典或宽表、先过滤、分批查询。

---

## 五、Java 实现

### 5.1 依赖
```xml
<!-- 官方 JDBC 驱动（底层 HTTP 协议） -->
<dependency>
  <groupId>com.clickhouse</groupId>
  <artifactId>clickhouse-jdbc</artifactId>
  <version>0.6.5</version>
  <classifier>all</classifier>
</dependency>
```
```yaml
spring:
  datasource:
    clickhouse:
      jdbc-url: jdbc:clickhouse://localhost:8123/demo?compress=1&socket_timeout=300000
      username: default
      password: your-password
      maximum-pool-size: 10           # ClickHouse 不适合大量并发连接
```

### 5.2 批量写入器：攒批 + 定时刷新（避免 Too many parts）
```java
public record Event(Instant ts, int tenantId, String eventType, long userId, String page, int durationMs, String traceId) {}

@Component
@Slf4j
public class ClickHouseBatchWriter implements DisposableBean {

    private final DataSource ds;
    private final BlockingQueue<Event> queue = new LinkedBlockingQueue<>(200_000);   // 有界，满了背压
    private final ScheduledExecutorService flusher = Executors.newSingleThreadScheduledExecutor(
            r -> new Thread(r, "ch-flusher"));
    private static final int BATCH = 20_000;
    private static final String SQL =
            "INSERT INTO events_local (ts, tenant_id, event_type, user_id, page, duration_ms, trace_id) VALUES (?, ?, ?, ?, ?, ?, ?)";

    public ClickHouseBatchWriter(@Qualifier("clickhouseDataSource") DataSource ds) {
        this.ds = ds;
        flusher.scheduleWithFixedDelay(this::flushSafely, 1, 1, TimeUnit.SECONDS);    // 至多每秒一批
    }

    /** 业务调用：只入队，不直接写库 */
    public boolean offer(Event e) {
        return queue.offer(e);    // false：队列满，调用方降级（丢弃 / 写本地文件 / 发 Kafka）
    }

    private void flushSafely() {
        try {
            while (!queue.isEmpty()) {
                List<Event> batch = new ArrayList<>(BATCH);
                queue.drainTo(batch, BATCH);
                if (batch.isEmpty()) return;
                write(batch);
                if (batch.size() < BATCH) return;                                   // 不满一批，等下一秒
            }
        } catch (Exception e) {
            log.error("flush to clickhouse failed", e);                              // 生产：失败的批次重试或落盘
        }
    }

    private void write(List<Event> batch) throws SQLException {
        long t = System.currentTimeMillis();
        try (Connection c = ds.getConnection(); PreparedStatement ps = c.prepareStatement(SQL)) {
            for (Event e : batch) {
                ps.setObject(1, LocalDateTime.ofInstant(e.ts(), ZoneId.of("Asia/Shanghai")));
                ps.setInt(2, e.tenantId());
                ps.setString(3, e.eventType());
                ps.setLong(4, e.userId());
                ps.setString(5, e.page());
                ps.setInt(6, e.durationMs());
                ps.setString(7, e.traceId());
                ps.addBatch();
            }
            ps.executeBatch();                                                       // 驱动合并成一次 INSERT
        }
        log.info("wrote {} rows in {}ms", batch.size(), System.currentTimeMillis() - t);
    }

    @Override
    public void destroy() {
        flusher.shutdown();
        flushSafely();                                                               // 停机前刷完剩余数据
    }
}
```
> 写本地表时，客户端需要自己按 `cityHash64(user_id) % 分片数` 选择分片节点（或者写分布式表，接受它的异步转发）。也可以让业务把事件发 Kafka，由 Flink / ClickHouse Kafka 引擎批量消费写入，更可靠。

### 5.3 分析查询：PV / UV、漏斗、留存
```java
@Repository
public class AnalyticsRepository {
    private final JdbcTemplate ch;
    public AnalyticsRepository(@Qualifier("clickhouseJdbcTemplate") JdbcTemplate ch) { this.ch = ch; }

    /** 每天 PV / UV（uniq 近似去重） */
    public List<Map<String, Object>> pvuv(int tenantId, LocalDate from, LocalDate to) {
        return ch.queryForList("""
            SELECT event_date, count() AS pv, uniq(user_id) AS uv
            FROM events
            WHERE tenant_id = ? AND event_type = 'view' AND event_date BETWEEN ? AND ?
            GROUP BY event_date ORDER BY event_date
            """, tenantId, from, to);
    }

    /** 漏斗：24 小时内 浏览 → 加购 → 支付，每一步的用户数 */
    public List<Map<String, Object>> funnel(int tenantId, LocalDate day) {
        return ch.queryForList("""
            SELECT level, count() AS users
            FROM (
                SELECT user_id,
                       windowFunnel(86400)(toDateTime(ts), event_type = 'view', event_type = 'cart', event_type = 'pay') AS level
                FROM events
                WHERE tenant_id = ? AND event_date = ?
                GROUP BY user_id
            )
            WHERE level > 0
            GROUP BY level ORDER BY level
            """, tenantId, day);
    }

    /** 次日 / 7 日留存 */
    public Map<String, Object> retention(int tenantId, LocalDate day) {
        return ch.queryForMap("""
            SELECT sum(r[1]) AS day0, sum(r[2]) AS day1, sum(r[3]) AS day7
            FROM (
                SELECT user_id,
                       retention(event_date = ?, event_date = ? + 1, event_date = ? + 7) AS r
                FROM events
                WHERE tenant_id = ? AND event_date IN (?, ? + 1, ? + 7)
                GROUP BY user_id
            )
            """, day, day, day, tenantId, day, day, day);
    }

    /** 按 trace_id 查明细（走 bloom_filter 跳数索引） */
    public List<Map<String, Object>> byTrace(String traceId, LocalDate day) {
        return ch.queryForList("SELECT ts, event_type, page, duration_ms FROM events WHERE event_date = ? AND trace_id = ?",
                day, traceId);
    }
}
```

### 5.4 物化视图：分钟级预聚合
```sql
-- 目标表：存聚合中间状态
CREATE TABLE demo.page_stats_1m_local ON CLUSTER demo
(
    minute    DateTime,
    tenant_id UInt32,
    page      String,
    pv        SimpleAggregateFunction(sum, UInt64),
    uv        AggregateFunction(uniq, UInt64),
    p95       AggregateFunction(quantile(0.95), UInt32)
)
ENGINE = ReplicatedAggregatingMergeTree('/clickhouse/tables/{shard}/demo/page_stats_1m_local', '{replica}')
PARTITION BY toYYYYMMDD(minute)
ORDER BY (tenant_id, page, minute)
TTL minute + INTERVAL 30 DAY;

-- 物化视图：events_local 每插入一批，就把这批数据聚合后写入目标表
CREATE MATERIALIZED VIEW demo.page_stats_1m_mv ON CLUSTER demo TO demo.page_stats_1m_local AS
SELECT toStartOfMinute(ts) AS minute, tenant_id, page,
       count() AS pv, uniqState(user_id) AS uv, quantileState(0.95)(duration_ms) AS p95
FROM demo.events_local
WHERE event_type = 'view'
GROUP BY minute, tenant_id, page;

-- 查询：-Merge 合并中间状态（因为可能有未合并的 part，必须 GROUP BY）
SELECT page, sum(pv) AS pv, uniqMerge(uv) AS uv, quantileMerge(0.95)(p95) AS p95
FROM demo.page_stats_1m_local
WHERE tenant_id = 1 AND minute >= now() - INTERVAL 1 HOUR
GROUP BY page ORDER BY pv DESC LIMIT 10;
```

### 5.5 MySQL 同步表：ReplacingMergeTree + 去重查询
```sql
CREATE TABLE demo.orders_local ON CLUSTER demo
(
    order_id   UInt64,
    user_id    UInt64,
    status     LowCardinality(String),
    amount     Decimal(18, 2),
    created_at DateTime,
    updated_at DateTime64(3),
    is_deleted UInt8 DEFAULT 0,
    version    UInt64                                   -- binlog 位点或 updated_at 毫秒
)
ENGINE = ReplicatedReplacingMergeTree('/clickhouse/tables/{shard}/demo/orders_local', '{replica}', version)
PARTITION BY toYYYYMM(created_at)                       -- 分区键必须是不会变的字段，否则同一订单会落在不同分区无法去重
ORDER BY order_id;
```
```java
/** 查询最新状态：argMax 手动去重，比 FINAL 更可控 */
public List<Map<String, Object>> paidOrders(LocalDate day) {
    return ch.queryForList("""
        SELECT order_id, argMax(status, version) AS st, argMax(amount, version) AS amt, argMax(is_deleted, version) AS del
        FROM orders
        WHERE created_at >= ? AND created_at < ? + INTERVAL 1 DAY
        GROUP BY order_id
        HAVING st = 'PAID' AND del = 0
        """, day.atStartOfDay(), day.atStartOfDay());
}
```

### 5.6 亮点
| 代码点 | 能讲什么 |
|---|---|
| 有界队列 + 每秒一批 | Too many parts、背压 |
| ORDER BY 低基数在前 | 稀疏索引、压缩 |
| `LowCardinality`、`bloom_filter` 跳数索引 | 存储和查询优化 |
| 按 user_id 哈希分片 | 用户级计算本地完成 |
| `windowFunnel` / `retention` | 行为分析内置函数 |
| 物化视图 + `-State` / `-Merge` | 预聚合、插入触发器 |
| ReplacingMergeTree + argMax | 去重只在合并时、更新转插入 |
| 分区键用不变字段 | 跨分区无法去重的坑 |

---

## 六、答题模板
1. **定位**：列存 OLAP，快的原因（列存、向量化、稀疏索引、并行），不适合什么。
2. **MergeTree**：part、合并、分区、ORDER BY 设计、跳数索引。
3. **引擎家族**：Replacing / Summing / Aggregating，去重只在合并时。
4. **物化视图**：插入触发器、预聚合。
5. **集群**：Replicated + Keeper、Distributed 表、写本地表、扩容痛点。
