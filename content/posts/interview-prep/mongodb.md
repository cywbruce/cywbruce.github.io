---
title: "MongoDB 面试题库：原理 + 副本集/分片搭建 + 场景设计 + Java 实现"
date: 2026-12-03
order: 130
summary: "WiredTiger、ESR 复合索引、嵌入还是引用、副本集与读写关注、分片键选择，Change Streams"
kind: qa
---

> 结构：主问 → 追问 → 答案。以 MongoDB 7.x + WiredTiger 为准。

---

## 一、基础与原理

### 1. MongoDB 是什么？适合什么场景？（初级）

**主问：** MongoDB 是什么？适合什么场景？
**答**：文档型数据库，数据以 BSON（二进制 JSON）存储，Schema 灵活，原生支持副本集高可用和分片水平扩展。
- **适合**：结构多变或嵌套的数据（商品属性、用户画像、内容 CMS）、日志和埋点、物联网时序数据（Time Series 集合）、地理位置（2dsphere）、读写量大且需要水平扩展的场景。
- **不适合**：强关联、多表 join 频繁、复杂事务的核心交易（虽然 4.0+ 支持事务，但性能和使用成本高于 MySQL）。
- **追问：和 MySQL 怎么选？** 数据结构稳定、强一致事务多 → MySQL；结构灵活、嵌套文档、需要水平扩展、写多 → MongoDB。很多公司两者并用：交易在 MySQL，商品详情、评论、日志在 MongoDB。

### 2. 基本概念和 MySQL 对应关系？（初级）

**主问：** 基本概念和 MySQL 对应关系？
| MySQL | MongoDB |
|---|---|
| database | database |
| table | collection |
| row | document（BSON，最大 16MB） |
| column | field |
| 主键 | `_id`（默认 ObjectId） |
| join | `$lookup`（尽量用嵌入代替） |
- **追问：ObjectId 结构？** 12 字节：4 字节时间戳（秒）+ 5 字节随机值（每进程唯一）+ 3 字节递增计数器。全局唯一、大致按时间递增，可以从 `_id` 取出创建时间。

### 3. 存储引擎 WiredTiger？（高级）

**主问：** 存储引擎 WiredTiger？
- 3.2 起默认。**文档级并发控制**（乐观锁 + MVCC，写冲突时重试），之前的 MMAPv1 是集合级锁。
- 数据和索引用 **B+ 树**（WiredTiger 的 B-Tree 实现）存储；支持压缩（数据默认 snappy，可选 zstd；索引前缀压缩）。
- **WiredTiger Cache**：默认 `max(50% × (内存 - 1GB), 256MB)`，其余内存留给文件系统缓存。
- **持久化**：**Journal（WAL）** 每 100ms（或 `j:true` 写入时）刷盘；**Checkpoint** 每 60 秒把内存中的数据快照写入数据文件。崩溃恢复 = 最近 checkpoint + 重放 journal。
- **追问：为什么 MongoDB 用 B 树而 MySQL 用 B+ 树？**（老问题）早期说法是 MongoDB 用 B 树（非叶子也存数据，单点查询可能更快）。实际上 WiredTiger 的实现数据也存在叶子节点、更接近 B+ 树，只是叶子之间没有链表那样用于范围扫描（靠游标在树上遍历）。回答时说明这个演进，比背老结论更加分。

### 4. 索引类型？（必问）（中级）

**主问：** 索引类型？（必问）
| 索引 | 说明 |
|---|---|
| 单字段 | `{ age: 1 }` |
| **复合索引** | `{ userId: 1, createdAt: -1 }`，最左前缀原则 |
| 多键索引 | 字段是数组时自动为每个元素建索引；复合索引中最多一个数组字段 |
| 文本索引 | `$text` 全文搜索（中文需要分词，能力弱于 ES） |
| 2dsphere | 地理位置 |
| 哈希索引 | 用于哈希分片 |
| TTL 索引 | 文档到期自动删除（后台每 60 秒扫描一次） |
| 唯一 / 部分 / 稀疏索引 | `unique`、`partialFilterExpression` 只为满足条件的文档建索引 |
| 通配符索引 | `{ "attrs.$**": 1 }`，动态字段 |
- **追问：复合索引字段顺序怎么排？** **ESR 规则**：Equality（等值）→ Sort（排序）→ Range（范围）。例如查询 `status = 'PAID' AND amount > 100 ORDER BY createdAt`，索引应为 `{ status: 1, createdAt: -1, amount: 1 }`，这样排序走索引，避免内存排序（内存排序超过 100MB 会报错，除非 allowDiskUse）。
- **追问：怎么看是否走索引？** `explain("executionStats")`：`winningPlan.stage` 是 `IXSCAN` 还是 `COLLSCAN`；`totalKeysExamined` / `totalDocsExamined` / `nReturned` 越接近越好；有 `SORT` stage 说明内存排序。覆盖查询：`PROJECTION_COVERED`，不需要 FETCH。
- **追问：在线建索引会锁表吗？** 4.2 起建索引只在开始和结束时短暂持有排他锁，中间允许读写。大集合在副本集上建索引可以滚动建（逐个从节点单独建）。

### 5. 数据建模：嵌入还是引用？（必问）（中级）

**主问：** 数据建模：嵌入还是引用？（必问）
| | 嵌入（Embed） | 引用（Reference） |
|---|---|---|
| 做法 | 子数据放在父文档里 | 存对方 `_id`，查询时 `$lookup` 或二次查询 |
| 优点 | 一次读取、原子更新（单文档天然原子） | 文档小、子数据可独立更新、无重复 |
| 缺点 | 文档变大（16MB 上限）、数组无限增长 | 多次查询 |
| 适合 | 一对一、一对少（订单的收货地址、商品规格）、总是一起读 | 一对多（大量）、多对多、子数据独立访问 |
- **追问：一篇文章有几十万评论，怎么建模？** 不要嵌入数组（无限增长）。评论单独一个集合，按 `postId` 建索引；文章里嵌入最新 / 热门的几条评论做展示（**子集模式**），并冗余评论数（**计算模式**）。
- **常见建模模式**：子集模式、扩展引用（冗余常用字段，比如订单里冗余用户名）、**分桶模式**（物联网每小时一个文档存多个点）、属性模式（商品不同属性用 `[{k, v}]` 数组 + 索引）、计算模式、版本模式。
- **追问：冗余字段如何保持一致？** 低频变更字段才冗余；变更时异步批量更新（`updateMany`），或者接受短暂不一致。

### 6. 事务？（中级）

**主问：** 事务？
- 单文档操作天然原子（所以嵌入式建模可以避免事务）。
- 4.0 支持副本集多文档事务，4.2 支持分片集群分布式事务。基于快照隔离（Snapshot Isolation），默认 60 秒超时（`transactionLifetimeLimitSeconds`），写冲突时抛 `WriteConflict` 并由驱动重试（`TransientTransactionError`）。
- **追问：使用建议？** 能用嵌入和单文档原子操作（`$inc`、`findOneAndUpdate`）就不用事务；事务尽量短、涉及文档少；分片事务开销更大（两阶段提交）。

---

## 二、高可用与扩展

### 7. 副本集原理？（必问）（中级）

**主问：** 副本集原理？（必问）
- 一个 Primary + 多个 Secondary（+ 可选 Arbiter 仲裁节点，只投票不存数据）。所有写到 Primary，记录到 **oplog**（`local.oplog.rs`，固定大小的 capped collection，记录幂等的操作），Secondary 拉取 oplog 重放。
- **选举**：基于 Raft 的协议。节点每 2 秒互发心跳，Primary 10 秒（`electionTimeoutMillis`）无响应 → Secondary 发起选举，获得多数票（且 oplog 最新、优先级高）的成为新 Primary。通常 12 秒内完成。
- **追问：为什么推荐奇数节点？** 多数派选举，同 ZooKeeper。可以用 2 数据节点 + 1 Arbiter，但 Arbiter 不存数据，一个数据节点挂了后 `w:majority` 写入会失败，生产推荐 3 个数据节点。
- **追问：oplog 窗口不够会怎样？** Secondary 落后太多，需要的 oplog 已经被覆盖，只能**全量重新同步（initial sync）**。调大 oplog（`replSetResizeOplog`），监控复制延迟（`rs.printSecondaryReplicationInfo()`）。

### 8. 读写关注（Write Concern / Read Concern / Read Preference）？（高级）

**主问：** 读写关注（Write Concern / Read Concern / Read Preference）？
| 配置 | 选项 | 说明 |
|---|---|---|
| Write Concern | `w:1` | Primary 写入即确认（5.0 前默认） |
| | **`w:"majority"`** | 多数节点写入才确认（5.0 起默认），主从切换不会回滚 |
| | `j:true` | 写入 journal 后才确认 |
| Read Concern | `local` | 读本节点最新数据（可能被回滚） |
| | `majority` | 只读已被多数节点确认的数据 |
| | `linearizable` | 线性一致读，只能读 Primary，慢 |
| | `snapshot` | 事务中使用 |
| Read Preference | `primary`（默认）/ `primaryPreferred` / `secondary` / `secondaryPreferred` / `nearest` | 读哪个节点 |
- **追问：`w:1` 下主从切换可能丢数据吗？** 会。旧 Primary 上还没复制到 Secondary 的写入，在它重新加入集群时会被 **rollback**（写到 rollback 目录），客户端以为成功了实际丢失。核心数据用 `w:majority`。
- **追问：读 Secondary 有什么问题？** 复制延迟导致读到旧数据（写后立即读读不到）；需要"读自己的写"时用 `primary` 或因果一致性会话（causal consistency session）。

### 9. 分片集群架构？（必问）（高级）

**主问：** 分片集群架构？（必问）
- **mongos**：路由，无状态，客户端连它；**Config Server**（副本集）：存元数据（分片键范围到分片的映射）；**Shard**（每个分片是一个副本集）：存数据。
- 数据按**分片键**切成 **chunk**（默认 128MB，6.0 前 64MB），Balancer 在后台迁移 chunk 让分片之间均衡。
- **分片策略**：
  - **范围分片**：相邻的键在同一分片，范围查询高效；单调递增键（时间、ObjectId）会导致所有写入集中在最后一个分片（**热点**）。
  - **哈希分片**：写入均匀，范围查询要广播到所有分片。
  - **Zone 分片**：按标签把指定范围放到指定分片（按地区就近存储、冷热分离）。
- **追问：分片键怎么选？**（必问）
  1. **基数高**（取值多，否则 chunk 无法拆分形成 jumbo chunk）；
  2. **写入分散**（避免单调递增）；
  3. **查询能带上分片键**（定向查询只打一个分片，否则 scatter-gather 广播）。
  常用复合分片键：`{ userId: 1, createdAt: 1 }`（按用户分散写入，同一用户的数据在一起，按用户查询定向）。
- **追问：分片键能改吗？** 4.4 起可以给分片键加后缀字段（refineCollectionShardKey）；5.0 起支持 `reshardCollection` 在线重新分片（代价很大）。所以一开始就要选好。

---

## 三、docker-compose 搭建

### 3.1 三节点副本集
```yaml
# docker-compose.yml
x-mongo: &mongo
  image: mongo:7.0
  command: ["--replSet", "rs0", "--bind_ip_all", "--keyFile", "/etc/mongo-keyfile"]
  environment:
    MONGO_INITDB_ROOT_USERNAME: root
    MONGO_INITDB_ROOT_PASSWORD: example
  volumes:
    - ./mongo-keyfile:/etc/mongo-keyfile:ro    # 副本集开启认证必须有 keyFile（节点间认证）
  networks: [mongo]

services:
  mongo1:
    <<: *mongo
    hostname: mongo1
    ports: ["27017:27017"]
    volumes: ["./mongo-keyfile:/etc/mongo-keyfile:ro", "./data/m1:/data/db"]
  mongo2:
    <<: *mongo
    hostname: mongo2
    ports: ["27018:27017"]
    volumes: ["./mongo-keyfile:/etc/mongo-keyfile:ro", "./data/m2:/data/db"]
  mongo3:
    <<: *mongo
    hostname: mongo3
    ports: ["27019:27017"]
    volumes: ["./mongo-keyfile:/etc/mongo-keyfile:ro", "./data/m3:/data/db"]

networks:
  mongo: {}
```

```bash
openssl rand -base64 756 > mongo-keyfile
chmod 400 mongo-keyfile && sudo chown 999:999 mongo-keyfile   # 容器内 mongodb 用户 uid 999
docker compose up -d

docker exec -it $(docker ps -qf name=mongo1) mongosh -u root -p example --eval '
rs.initiate({ _id: "rs0", members: [
  { _id: 0, host: "mongo1:27017", priority: 2 },
  { _id: 1, host: "mongo2:27017", priority: 1 },
  { _id: 2, host: "mongo3:27017", priority: 1 } ] })'

docker exec -it $(docker ps -qf name=mongo1) mongosh -u root -p example --eval 'rs.status().members.map(m => m.name + " " + m.stateStr)'
```
> 宿主机上的 Java 程序连接副本集时，驱动会使用 `rs.conf()` 里的主机名（mongo1/2/3），需要在 `/etc/hosts` 加 `127.0.0.1 mongo1 mongo2 mongo3` 并保证端口一致；或者连接串加 `directConnection=true` 只连单个节点（失去自动切换）。最省事的方式是把应用也放进同一个 compose 网络。

- **追问：演示故障转移？** `docker stop mongo1`，约 10~12 秒后 `rs.status()` 看到新 Primary；驱动开启 `retryWrites=true`（默认）时，切换期间的写入会自动重试一次。

### 3.2 最小分片集群（了解结构）
```yaml
# 1 个 config 副本集 + 2 个 shard（各 1 节点副本集，仅演示）+ 1 个 mongos
services:
  cfg:
    image: mongo:7.0
    command: mongod --configsvr --replSet cfgrs --port 27017 --bind_ip_all
  shard1:
    image: mongo:7.0
    command: mongod --shardsvr --replSet sh1 --port 27017 --bind_ip_all
  shard2:
    image: mongo:7.0
    command: mongod --shardsvr --replSet sh2 --port 27017 --bind_ip_all
  mongos:
    image: mongo:7.0
    command: mongos --configdb cfgrs/cfg:27017 --port 27017 --bind_ip_all
    ports: ["27020:27017"]
    depends_on: [cfg, shard1, shard2]
```
```bash
docker compose exec cfg    mongosh --eval 'rs.initiate({_id:"cfgrs",configsvr:true,members:[{_id:0,host:"cfg:27017"}]})'
docker compose exec shard1 mongosh --eval 'rs.initiate({_id:"sh1",members:[{_id:0,host:"shard1:27017"}]})'
docker compose exec shard2 mongosh --eval 'rs.initiate({_id:"sh2",members:[{_id:0,host:"shard2:27017"}]})'
docker compose exec mongos mongosh --eval '
sh.addShard("sh1/shard1:27017"); sh.addShard("sh2/shard2:27017");
sh.enableSharding("demo");
sh.shardCollection("demo.orders", { userId: "hashed" });
sh.status()'
```

---

## 四、场景设计题

### 场景1：商品中心（SPU / SKU，不同品类属性完全不同）
- 手机有屏幕、内存，衣服有尺码、颜色：MySQL 要么 EAV 表（查询痛苦）要么大量空列。MongoDB 一个商品一个文档，规格用**属性模式**：
```json
{ "_id": "spu_1001", "title": "iPhone 16", "categoryId": 12, "brand": "Apple",
  "attrs": [ { "k": "屏幕", "v": "6.1英寸" }, { "k": "芯片", "v": "A18" } ],
  "skus": [ { "skuId": "sku_1", "spec": { "颜色": "黑", "容量": "256G" }, "price": 599900 } ],
  "updatedAt": ISODate() }
```
- 索引 `{ "attrs.k": 1, "attrs.v": 1 }` 支持任意属性筛选。
- **追问：库存放这里吗？** 不放。库存频繁变化且需要强一致扣减，放 MySQL / Redis；搜索走 ES；MongoDB 存商品详情（读多、结构灵活）。

### 场景2：IM 消息 / 评论 / 动态存储
- 消息集合 `{ convId, seq, from, content, ts }`，索引 `{ convId: 1, seq: -1 }`，按 `convId` 哈希分片（同一会话的消息在同一分片，查询定向）。
- 分页用 `seq` 游标：`find({ convId, seq: { $lt: lastSeq } }).sort({ seq: -1 }).limit(20)`，不用 skip。
- 冷数据：TTL 索引自动过期，或按月归档到 Online Archive / 对象存储。
- **追问：为什么不用 skip 分页？** `skip(100000)` 要扫描并丢弃 10 万条，和 MySQL 深分页一样慢。

### 场景3：物联网设备上报（每秒几十万点）
- 5.0+ **Time Series 集合**：自动按时间和 metaField 分桶列式存储，压缩率高、聚合快。
```js
db.createCollection("metrics", { timeseries: { timeField: "ts", metaField: "device", granularity: "seconds" },
                                 expireAfterSeconds: 60 * 60 * 24 * 90 })
```
- 低版本手动**分桶模式**：一个设备一小时一个文档，`$push` 测点，`$inc` 计数，减少文档数和索引大小。
- **追问：和 ClickHouse / InfluxDB 比？** 大规模分析聚合 ClickHouse 更快；MongoDB 的优势是同一个库里既有设备档案（灵活文档）又有时序数据，运维简单。

### 场景4：用户画像 / 标签系统
- 一个用户一个文档，标签用数组 `tags: ["vip", "female", "sh"]`（多键索引），动态属性用通配符索引。
- 圈人查询：`find({ tags: { $all: ["vip", "sh"] }, "profile.age": { $gte: 18 } })`。
- 大规模圈人和统计更适合 ClickHouse / ES / Bitmap，MongoDB 适合按用户 ID 读取画像（在线服务）。

### 场景5：附近的人 / 门店
```js
db.shops.createIndex({ location: "2dsphere" })
db.shops.find({ location: { $near: { $geometry: { type: "Point", coordinates: [121.47, 31.23] }, $maxDistance: 3000 } },
                category: "coffee" }).limit(20)
```
- 和 Redis GEO 比：可以同时做属性过滤和多边形查询（配送范围 `$geoIntersects`）。

### 场景6：慢查询排查
1. 开启 profiler：`db.setProfilingLevel(1, { slowms: 100 })`，查 `db.system.profile`；或看日志里的慢查询。
2. `explain("executionStats")`：COLLSCAN、keysExamined 远大于 nReturned、内存 SORT。
3. 按 ESR 规则建复合索引；投影只返回需要的字段；避免 `$where`、前缀不固定的正则、大 `$in`、skip 深分页。
4. `db.currentOp()` 查正在执行的长操作，`db.killOp(opid)`。
5. 检查 WiredTiger Cache 使用率（`db.serverStatus().wiredTiger.cache`），脏页比例高会导致写入抖动。

### 场景7：MySQL 数据同步到 MongoDB / MongoDB 变更通知下游
- **Change Streams**（3.6+，基于 oplog）：订阅集合变更，支持断点续传（resumeToken），用于同步到 ES、刷新缓存、触发业务事件。
- **追问：和 binlog + Canal 对比？** 思路相同；Change Streams 是官方 API，要求副本集或分片集群，resumeToken 存起来，重启后从上次位置继续（只要 oplog 还在窗口内）。

---

## 五、Java 实现（Spring Boot 3 + Spring Data MongoDB）

### 5.1 依赖与配置
```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-data-mongodb</artifactId>
</dependency>
```
```yaml
spring:
  data:
    mongodb:
      uri: mongodb://root:example@mongo1:27017,mongo2:27017,mongo3:27017/demo?replicaSet=rs0&authSource=admin&w=majority&readPreference=primaryPreferred&retryWrites=true&maxPoolSize=100&connectTimeoutMS=3000
      auto-index-creation: false      # 生产不要自动建索引（大集合建索引影响性能），由脚本 / 迁移工具管理
```

### 5.2 文档实体 + 复合索引（ESR）
```java
@Document("orders")
@CompoundIndexes({
    // ESR：等值 userId/status → 排序 createdAt → 范围 amount
    @CompoundIndex(name = "idx_user_status_created", def = "{ 'userId': 1, 'status': 1, 'createdAt': -1 }")
})
public class OrderDoc {
    @Id private String id;
    @Indexed(unique = true) private String orderNo;
    private Long userId;
    private String status;
    private Long amount;
    private List<Item> items;                 // 嵌入：订单明细总是和订单一起读
    private Address address;                  // 嵌入：一对一
    @Version private Long version;            // 乐观锁
    @CreatedDate private Instant createdAt;
    @LastModifiedDate private Instant updatedAt;

    public record Item(String skuId, String title, int count, long price) {}
    public record Address(String name, String phone, String detail) {}
    // getter / setter 省略
}

@Configuration
@EnableMongoAuditing
public class MongoConfig {
    /** 去掉 _class 字段，减少存储 */
    @Bean
    public MappingMongoConverter mappingMongoConverter(MongoDatabaseFactory f, MongoMappingContext ctx, MongoCustomConversions conv) {
        var c = new MappingMongoConverter(new DefaultDbRefResolver(f), ctx);
        c.setCustomConversions(conv);
        c.setTypeMapper(new DefaultMongoTypeMapper(null));
        return c;
    }
}
```

### 5.3 查询：游标分页、投影、原子更新
```java
@Service
@RequiredArgsConstructor
public class OrderDocService {
    private final MongoTemplate mongo;

    /** 游标分页：按 createdAt 倒序，lastCreatedAt + lastId 作为游标（时间相同时用 _id 兜底） */
    public List<OrderDoc> page(long userId, String status, Instant lastCreatedAt, String lastId, int size) {
        Criteria c = Criteria.where("userId").is(userId).and("status").is(status);
        if (lastCreatedAt != null) {
            c = c.orOperator(
                    Criteria.where("createdAt").lt(lastCreatedAt),
                    Criteria.where("createdAt").is(lastCreatedAt).and("_id").lt(new ObjectId(lastId)));
        }
        Query q = Query.query(c)
                .with(Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("_id")))
                .limit(Math.min(size, 100));
        q.fields().include("orderNo", "status", "amount", "createdAt");   // 投影：列表页不返回明细
        return mongo.find(q, OrderDoc.class);
    }

    /** 原子更新：状态机条件更新，单文档天然原子，不需要事务 */
    public boolean pay(String orderNo) {
        UpdateResult r = mongo.updateFirst(
                Query.query(Criteria.where("orderNo").is(orderNo).and("status").is("UNPAID")),
                new Update().set("status", "PAID").currentDate("updatedAt").inc("version", 1),
                OrderDoc.class);
        return r.getModifiedCount() == 1;     // 0 表示状态已变化（已支付或已取消）
    }

    /** 计数器：findAndModify + upsert，原子自增，用于生成序号 */
    public long nextSeq(String name) {
        Document d = mongo.findAndModify(
                Query.query(Criteria.where("_id").is(name)),
                new Update().inc("seq", 1),
                FindAndModifyOptions.options().returnNew(true).upsert(true),
                Document.class, "counters");
        return ((Number) d.get("seq")).longValue();
    }

    /** 批量写：bulkWrite 一次网络往返，unordered 某条失败不影响其他 */
    public int bulkUpsert(List<OrderDoc> docs) {
        BulkOperations ops = mongo.bulkOps(BulkOperations.BulkMode.UNORDERED, OrderDoc.class);
        for (OrderDoc d : docs) {
            ops.upsert(Query.query(Criteria.where("orderNo").is(d.getOrderNo())),
                    new Update().set("status", d.getStatus()).set("amount", d.getAmount()).setOnInsert("userId", d.getUserId()));
        }
        BulkWriteResult r = ops.execute();
        return r.getModifiedCount() + r.getUpserts().size();
    }
}
```

### 5.4 聚合管道：按天统计 GMV Top 用户
```java
public List<Document> dailyGmv(Instant from, Instant to) {
    Aggregation agg = Aggregation.newAggregation(
            Aggregation.match(Criteria.where("status").is("PAID").and("createdAt").gte(from).lt(to)),   // 先过滤，走索引
            Aggregation.project("amount", "userId")
                    .and(DateOperators.DateToString.dateOf("createdAt").toString("%Y-%m-%d")
                            .withTimezone(DateOperators.Timezone.valueOf("Asia/Shanghai"))).as("day"),
            Aggregation.group("day").sum("amount").as("gmv").count().as("orders").addToSet("userId").as("users"),
            Aggregation.project("gmv", "orders").and("users").size().as("buyers").and("_id").as("day"),
            Aggregation.sort(Sort.Direction.ASC, "day")
    ).withOptions(AggregationOptions.builder().allowDiskUse(true).build());   // 超过 100MB 内存限制时落盘
    return mongo.aggregate(agg, "orders", Document.class).getMappedResults();
}
```
> 聚合优化：`$match` 和 `$sort` 放最前面才能用索引；`$project` 尽早裁剪字段；`$lookup` 的关联字段要有索引。

### 5.5 多文档事务
```java
@Configuration
public class MongoTxConfig {
    @Bean
    MongoTransactionManager transactionManager(MongoDatabaseFactory f) { return new MongoTransactionManager(f); }
}

@Service
@RequiredArgsConstructor
public class TransferService {
    private final MongoTemplate mongo;

    /** 副本集才支持事务；驱动遇到 TransientTransactionError 时 Spring 不会自动重试，需要自己包一层 */
    @Retryable(retryFor = UncategorizedMongoDbException.class, maxAttempts = 3)
    @Transactional
    public void transfer(String from, String to, long amount) {
        UpdateResult r = mongo.updateFirst(
                Query.query(Criteria.where("_id").is(from).and("balance").gte(amount)),
                new Update().inc("balance", -amount), "accounts");
        if (r.getModifiedCount() == 0) throw new IllegalStateException("余额不足");
        mongo.updateFirst(Query.query(Criteria.where("_id").is(to)), new Update().inc("balance", amount), "accounts");
    }
}
```

### 5.6 Change Streams：订阅变更同步到 ES（断点续传）
```java
@Component
@RequiredArgsConstructor
@Slf4j
public class OrderChangeListener implements ApplicationRunner {
    private final MongoTemplate mongo;
    private final StringRedisTemplate redis;          // 保存 resumeToken
    private static final String TOKEN_KEY = "mongo:resume:orders";

    @Override
    public void run(ApplicationArguments args) {
        Executors.newSingleThreadExecutor(r -> new Thread(r, "order-change-stream")).submit(this::listen);
    }

    private void listen() {
        MongoCollection<Document> coll = mongo.getCollection("orders");
        String saved = redis.opsForValue().get(TOKEN_KEY);
        ChangeStreamIterable<Document> stream = coll.watch(List.of(
                        Aggregates.match(Filters.in("operationType", List.of("insert", "update", "replace", "delete")))))
                .fullDocument(FullDocument.UPDATE_LOOKUP);    // update 时带上完整的最新文档
        if (saved != null) stream = stream.resumeAfter(BsonDocument.parse(saved));

        try (MongoChangeStreamCursor<ChangeStreamDocument<Document>> cursor = stream.cursor()) {
            while (cursor.hasNext()) {
                ChangeStreamDocument<Document> e = cursor.next();
                try {
                    syncToEs(e);                                // 写 ES（幂等：以 orderNo 为 id，带版本号）
                    redis.opsForValue().set(TOKEN_KEY, e.getResumeToken().toJson());   // 处理成功才保存位点
                } catch (Exception ex) {
                    log.error("sync fail, will resume from last token", ex);
                    throw ex;                                   // 退出后由外层重启，从上次 token 继续
                }
            }
        }
    }

    private void syncToEs(ChangeStreamDocument<Document> e) {
        log.info("{} {}", e.getOperationType(), e.getDocumentKey());
    }
}
```

### 5.7 亮点
| 代码点 | 能讲什么 |
|---|---|
| ESR 复合索引 | 排序走索引、避免内存排序 |
| 嵌入明细和地址 | 建模取舍、单文档原子 |
| 游标分页 + `_id` 兜底 | skip 深分页问题 |
| 条件 `updateFirst` | 不用事务的状态机 |
| `findAndModify` 计数器 | 原子自增 |
| bulkWrite unordered | 批量写入性能 |
| `w=majority` + `retryWrites` | 主从切换不丢、自动重试 |
| Change Streams + resumeToken | 基于 oplog 的 CDC 和断点续传 |
| 关闭 `auto-index-creation` | 生产索引管理 |

---

## 六、答题模板
1. **定位**：文档模型适合什么、和 MySQL 的取舍。
2. **建模**：嵌入 vs 引用、常见模式、16MB 和无限数组。
3. **索引**：复合索引 ESR、explain、TTL / 多键 / 2dsphere。
4. **高可用**：副本集 oplog、选举、读写关注和回滚。
5. **扩展**：分片架构、分片键三原则、热点问题。
