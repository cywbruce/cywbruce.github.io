---
title: "Elasticsearch 面试题库：原理 + 集群搭建 + 场景设计 + Java 实现"
date: 2026-12-03
order: 140
summary: "倒排索引、写入与查询流程、深分页、Mapping 设计、数据同步，商品搜索与日志平台"
kind: qa
---

> 结构：主问 → 追问 → 答案。版本以 ES 8.x 为准。

---

## 一、基础与原理

### 1. ES 为什么能快速全文检索？什么是倒排索引？（初级）

**主问：** ES 为什么能快速全文检索？什么是倒排索引？
**答**：正排索引是"文档 → 词"，倒排索引是"词 → 文档列表"。写入时把文本分词，每个词（Term）对应一个 Posting List（文档 ID、词频、位置、偏移）。查询时先在词典里找到 Term，再取出它的文档列表求交集或并集，不用扫描全部文档。
- **追问：词典很大，怎么快速找到 Term？** Term Dictionary 按字典序排好，存在磁盘；内存里只放 **Term Index**，用 FST（有限状态转换器）存储词前缀，占用很小，可以快速定位到 Term 在磁盘上的大概位置（Block），再顺序查找。
- **追问：Posting List 怎么压缩？怎么快速求交集？** 文档 ID 有序，用 Frame Of Reference（存差值再按位压缩）；过滤器缓存用 Roaring Bitmap；求交集用跳表跳跃查找。
- **追问：keyword 和 text 区别？** text 会分词，用于全文检索，不能直接聚合排序；keyword 不分词，用于精确匹配、聚合、排序。常用 multi-fields：`title` 是 text，`title.keyword` 是 keyword。
- **追问：doc_values 是什么？** 列式存储（字段 → 值），写入时生成在磁盘上，用于排序、聚合、脚本取值；text 字段没有 doc_values，聚合要开 fielddata（放堆内存，危险）。

### 2. 写入流程？为什么说 ES 是近实时（NRT）？（高级）

**主问：** 写入流程？为什么说 ES 是近实时（NRT）？
**答**：
1. 请求到协调节点，按 `shard = hash(_routing) % 主分片数` 路由到主分片。
2. 主分片写 **Index Buffer**（内存）和 **Translog**（事务日志）。
3. 每 1 秒 **refresh**：Buffer 生成新的 Segment 写入文件系统缓存（OS Cache），此时可以被搜索，但还没落盘 → 所以写入后约 1 秒可见，这就是"近实时"。
4. **flush**：Segment fsync 落盘，清空 Translog（默认 Translog 达到 512MB 或定期触发）。
5. 主分片成功后并行转发副本分片，副本都成功（或满足 `wait_for_active_shards`）才返回客户端。
- **追问：Translog 的作用？** 防止 refresh 到 flush 之间宕机丢数据，重启时重放。`index.translog.durability` 默认 `request`（每次请求都 fsync translog，不丢数据）；改成 `async` 每 5 秒刷一次，性能好但可能丢 5 秒数据。
- **追问：为什么主分片数创建后不能改？** 路由公式取模依赖主分片数，改了之后文档找不到。要改只能 reindex，或用 `_split` / `_shrink`（倍数关系）。
- **追问：写入后想立刻能查到？** 请求加 `refresh=wait_for`（等下一次 refresh 再返回）或 `refresh=true`（立即刷新，高频调用会产生大量小 Segment，不推荐）。
- **追问：segment 太多怎么办？** 后台自动 merge 小段为大段，同时真正删除被标记删除的文档。只读的历史索引可以 `_forcemerge?max_num_segments=1`。

### 3. 更新和删除是怎么实现的？（中级）

**主问：** 更新和删除是怎么实现的？
**答**：Segment 不可变。删除是在 `.liv` 文件标记删除，查询时过滤掉，merge 时才物理删除；更新 = 标记删除旧文档 + 写入新文档，版本号 `_version` +1。
- **追问：并发更新怎么控制？** 乐观锁：`if_seq_no` + `if_primary_term`，不匹配返回 409。外部版本号用 `version_type=external`（版本号必须更大才写入，适合从数据库同步）。
- **追问：Segment 为什么设计成不可变？** 不需要锁，可以被 OS Cache 长期缓存，过滤器缓存一直有效，压缩率高。代价是更新成本高。

### 4. 查询流程？Query Then Fetch？（高级）

**主问：** 查询流程？Query Then Fetch？
**答**：
1. **Query 阶段**：协调节点把请求发给每个分片（主或副本之一），每个分片本地查出 `from + size` 条文档 ID 和分数返回。
2. 协调节点合并排序，选出全局的 `from ~ from+size`。
3. **Fetch 阶段**：按文档 ID 去对应分片取 `_source`，返回客户端。
- **追问：深分页为什么有问题？** `from=10000, size=10` 每个分片要返回 10010 条，5 个分片协调节点要排序 50050 条，内存和 CPU 线性增长。默认 `max_result_window=10000`。
- **追问：深分页怎么解决？**
  | 方案 | 原理 | 适用 |
  |---|---|---|
  | `search_after` | 用上一页最后一条的排序值作为游标，排序字段要唯一（加 `_id` 兜底） | 无限下拉、APP 翻页（推荐） |
  | `search_after` + PIT | Point In Time 固定快照，翻页过程中数据不变 | 导出、需要一致性的翻页 |
  | `scroll` | 快照游标，适合批量导出 | 官方已不推荐，改用 PIT |
  | 业务限制 | 只允许翻前 100 页 | 百度、淘宝都这样 |
- **追问：DFS Query Then Fetch？** 默认每个分片用本地的词频算 TF-IDF/BM25，数据少时分数会不准；DFS 先收集全局词频再算分，更准但多一次网络往返。

### 5. 相关性评分怎么算？（高级）

**主问：** 相关性评分怎么算？
**答**：ES 5.0 后默认 **BM25**：词频（TF，有饱和上限，出现 100 次不会比 10 次高很多）、逆文档频率（IDF，越稀有的词越重要）、字段长度归一化（短字段命中更相关）。
- **追问：怎么人为干预排序？** `function_score`（按销量、时间衰减 `gauss`、`field_value_factor`）；`boost` 提升字段权重；`rescore` 对前 N 条做二次精排；`script_score` 自定义打分（性能差）。
- **追问：query 和 filter 区别？** query 计算相关性分数；filter 只判断是否匹配、不算分，结果可以被缓存（Roaring Bitmap），性能更好。精确条件（状态、时间范围、品类）一律放 `bool.filter`。

### 6. 分词器？中文怎么分词？（初级）

**主问：** 分词器？中文怎么分词？
**答**：Analyzer = Character Filter（去 HTML 等）→ Tokenizer（切词）→ Token Filter（小写、同义词、停用词）。中文用 IK：`ik_max_word`（最细粒度，索引时用，召回高）、`ik_smart`（粗粒度，搜索时用，准确高）。
- **追问：新词（网络热词、品牌名）分不出来？** IK 配置远程词典，热更新；或用 pinyin 分词器支持拼音搜索。
- **追问：同义词？** `synonym_graph` filter，放在搜索时 analyzer，修改后不用重建索引（8.x 支持同义词 API 热更新）。

### 7. Mapping 设计注意什么？（中级）

**主问：** Mapping 设计注意什么？
- 关闭动态映射或设为 `strict`，防止字段爆炸（`index.mapping.total_fields.limit` 默认 1000）。
- 不需要搜索的字段 `index: false`；不需要聚合排序的 keyword 关闭 `doc_values`。
- 数值型 ID（如商品 ID）如果只做精确匹配，用 keyword 比 long 更快（term 查询走倒排，数值走 BKD 树适合范围查询）。
- 嵌套对象：`object` 会扁平化，数组内多个对象的字段关系丢失；需要保持对象内关联用 `nested`（每个子对象是隐藏的独立文档，查询成本高）；父子关系用 `join`（写多读少场景）。
- **追问：nested 和 join 怎么选？** nested 子文档和父文档存在同一 segment，查询快但更新子对象要重建整个文档；join 父子独立更新，但查询慢，且父子必须同分片（routing）。

---

## 二、集群与高可用

### 8. 节点角色有哪些？（初级）

**主问：** 节点角色有哪些？
| 角色 | 职责 |
|---|---|
| master | 管理集群状态（索引、Mapping、分片分配），不参与数据读写 |
| data（hot/warm/cold/frozen） | 存数据、执行增删改查和聚合 |
| ingest | 写入前预处理（pipeline） |
| coordinating only | 接收请求、分发、合并结果（大聚合时分担内存） |
| ml、transform | 机器学习、数据转换 |

- **追问：生产环境怎么规划？** 3 个专用 master（小内存、不放数据），data 节点按冷热分层，大查询多时加协调节点。

### 9. 选主和脑裂？（高级）

**主问：** 选主和脑裂？
**答**：7.0 之前用 Zen Discovery，要手动配 `minimum_master_nodes = N/2+1` 防脑裂；7.0 之后用类 Raft 的新协调算法，自动维护投票配置，只需要首次启动时配 `cluster.initial_master_nodes`。
- **追问：为什么 master 节点要奇数个？** 多数派选举，3 个可以挂 1 个，4 个也只能挂 1 个，多出来的不增加容错。
- **追问：集群状态 red / yellow / green？** green 主副本都分配；yellow 主分片都在但有副本未分配（比如单节点设了副本）；red 有主分片未分配，部分数据不可用。排查：`GET _cluster/allocation/explain`。

### 10. 分片和副本怎么设置？（中级）

**主问：** 分片和副本怎么设置？
- 单分片建议 10~50GB（日志类可以到 50GB），太多小分片会让 master 管理压力大、查询扇出多；每个节点每 GB 堆内存不超过 20 个分片。
- 副本提高可用性和读吞吐，但写入成本翻倍。批量导入时先把副本设 0、`refresh_interval: -1`，导完再恢复。
- **追问：数据一直增长，分片固定怎么办？** 按时间滚动建索引 + 别名（rollover），用 ILM 管理生命周期：hot（新数据，SSD）→ warm（只读、forcemerge）→ cold → delete。

### 11. JVM 和性能调优？（高级）

**主问：** JVM 和性能调优？
- 堆内存不超过物理内存一半，且不超过约 31GB（超过会关闭指针压缩），剩下的留给 OS Cache（Lucene 文件靠它）。
- 关闭 swap（`bootstrap.memory_lock: true`）。
- 写入优化：bulk 批量（每批 5~15MB）、调大 `refresh_interval`（如 30s）、自动生成 `_id`（不用先查是否存在）、translog async。
- 查询优化：filter 代替 query、避免 wildcard 前缀模糊（`*abc`）、避免深分页、聚合用 keyword、大索引按 routing 只查一个分片。
- **追问：OOM 常见原因？** text 字段开了 fielddata 做聚合、terms 聚合 size 太大或桶太多、深分页、大量 nested。用断路器（circuit breaker）兜底。

### 12. ES 和 MySQL 数据怎么同步？（高级）

**主问：** ES 和 MySQL 数据怎么同步？
| 方案 | 做法 | 优缺点 |
|---|---|---|
| 同步双写 | 代码里写完 MySQL 再写 ES | 简单；耦合、ES 失败要补偿 |
| MQ 异步 | 写 MySQL 后发消息，消费者写 ES | 解耦；还是要保证消息必发 |
| 监听 binlog | Canal / Debezium → Kafka → 消费者写 ES | 业务无侵入，最常用 |
| 定时任务 | 按 `update_time` 增量拉取 | 延迟高，适合报表 |

- **追问：消息乱序导致旧数据覆盖新数据？** 用 `version_type=external`，版本号取数据库的 `update_time` 毫秒值或版本列，旧版本写入会被拒绝；或者消费者只拿 ID 回查数据库最新值再写 ES。
- **追问：全量重建索引不停机？** 建新索引 `goods_v2` → 全量导入 → 期间增量消息同时写 v1 和 v2（或回放）→ 别名 `goods` 原子切换到 v2 → 删除 v1。

---

## 三、docker-compose 搭建 3 节点集群 + Kibana

```yaml
# docker-compose.yml   （学习环境，关闭了安全认证）
x-es: &es
  image: docker.elastic.co/elasticsearch/elasticsearch:8.15.0
  environment: &es-env
    cluster.name: es-docker
    discovery.seed_hosts: es01,es02,es03
    cluster.initial_master_nodes: es01,es02,es03
    bootstrap.memory_lock: "true"
    xpack.security.enabled: "false"
    ES_JAVA_OPTS: -Xms1g -Xmx1g
  ulimits:
    memlock: { soft: -1, hard: -1 }
    nofile: { soft: 65536, hard: 65536 }
  networks: [esnet]

services:
  es01:
    <<: *es
    environment: { <<: *es-env, node.name: es01 }
    ports: ["9200:9200"]
    volumes: ["./data/es01:/usr/share/elasticsearch/data"]
  es02:
    <<: *es
    environment: { <<: *es-env, node.name: es02 }
    volumes: ["./data/es02:/usr/share/elasticsearch/data"]
  es03:
    <<: *es
    environment: { <<: *es-env, node.name: es03 }
    volumes: ["./data/es03:/usr/share/elasticsearch/data"]
  kibana:
    image: docker.elastic.co/kibana/kibana:8.15.0
    environment:
      ELASTICSEARCH_HOSTS: http://es01:9200
    ports: ["5601:5601"]
    depends_on: [es01]
    networks: [esnet]

networks:
  esnet: {}
```

```bash
# Linux 宿主机需要调大 mmap 限制（Mac Docker Desktop 一般不用）
sudo sysctl -w vm.max_map_count=262144
mkdir -p data/es0{1,2,3} && chmod 777 data/*
docker compose up -d

curl localhost:9200/_cat/nodes?v        # 3 个节点，带 * 的是 master
curl localhost:9200/_cluster/health?pretty

# 安装 IK 分词器（每个节点都要装，然后重启；版本必须和 ES 一致）
docker exec -it <es01容器> bin/elasticsearch-plugin install https://get.infini.cloud/elasticsearch/analysis-ik/8.15.0
```
- **追问：演示故障转移？** `docker stop es01`，`_cat/shards` 看到副本被提升为主分片，集群状态 yellow，等新副本分配完变 green。
- **追问：生产环境区别？** 开启安全（TLS + 账号）、专用 master、堆内存按规划设置、数据盘用 SSD、做快照备份（`_snapshot` 到 S3/HDFS）。

---

## 四、场景设计题

### 场景1：电商商品搜索
**1）需求**：按关键词搜商品，支持品牌、价格、分类筛选，按综合 / 销量 / 价格排序，展示筛选面板的品牌和价格区间统计，搜索词高亮，拼音和错别字纠错。

**2）Mapping**
```json
PUT goods_v1
{
  "settings": {
    "number_of_shards": 3, "number_of_replicas": 1,
    "analysis": {
      "analyzer": {
        "ik_pinyin": { "tokenizer": "ik_max_word", "filter": ["py"] }
      },
      "filter": {
        "py": { "type": "pinyin", "keep_full_pinyin": false, "keep_joined_full_pinyin": true, "keep_original": true }
      }
    }
  },
  "mappings": {
    "dynamic": "strict",
    "properties": {
      "id":        { "type": "keyword" },
      "title":     { "type": "text", "analyzer": "ik_max_word", "search_analyzer": "ik_smart",
                     "fields": { "py": { "type": "text", "analyzer": "ik_pinyin" } } },
      "brand":     { "type": "keyword" },
      "category":  { "type": "keyword" },
      "price":     { "type": "scaled_float", "scaling_factor": 100 },
      "sales":     { "type": "long" },
      "status":    { "type": "byte" },
      "tags":      { "type": "keyword" },
      "attrs":     { "type": "nested", "properties": { "k": { "type": "keyword" }, "v": { "type": "keyword" } } },
      "suggest":   { "type": "completion", "analyzer": "ik_max_word" },
      "updatedAt": { "type": "date" }
    }
  }
}
POST _aliases { "actions": [ { "add": { "index": "goods_v1", "alias": "goods" } } ] }
```

**3）查询**
```json
GET goods/_search
{
  "query": {
    "function_score": {
      "query": {
        "bool": {
          "must":   [ { "multi_match": { "query": "华为手机", "fields": ["title^3", "title.py"] } } ],
          "filter": [ { "term": { "status": 1 } },
                      { "terms": { "brand": ["华为"] } },
                      { "range": { "price": { "gte": 1000, "lte": 5000 } } } ]
        }
      },
      "functions": [ { "field_value_factor": { "field": "sales", "modifier": "log1p", "factor": 0.1 } } ],
      "boost_mode": "sum"
    }
  },
  "aggs": {
    "brands": { "terms": { "field": "brand", "size": 20 } },
    "price_ranges": { "range": { "field": "price", "ranges": [ {"to":1000}, {"from":1000,"to":3000}, {"from":3000} ] } }
  },
  "highlight": { "fields": { "title": {} }, "pre_tags": ["<em>"], "post_tags": ["</em>"] },
  "sort": [ "_score", { "id": "asc" } ],
  "size": 20
}
```

**4）追问**
- **Q：综合排序怎么设计？** 文本相关性（BM25）+ 业务因子（销量取对数、好评率、上架时间衰减、广告加权），用 `function_score` 组合；更复杂的用 LTR（Learning To Rank）插件或召回后在排序服务里精排。
- **Q：筛选面板的品牌统计要不要受当前品牌筛选影响？** 选了"华为"后品牌列表还应显示其他品牌，所以品牌条件放 `post_filter`（只过滤结果、不影响聚合），其他维度的聚合用 filter 聚合各自排除自身条件。
- **Q：搜索提示（输入"hua"提示"华为"）？** `completion` suggester（FST 存在内存，前缀匹配极快），或 `search_as_you_type` 字段；热门搜索词另建索引按搜索次数排序。
- **Q：错别字（"华维手机"）？** `match` 加 `fuzziness: AUTO`（编辑距离）；或 phrase suggester 做"你是不是要找"。
- **Q：商品价格库存频繁变化？** 库存不放 ES（变化太快），搜索结果展示时批量查库存服务；价格变化走 binlog 增量同步，用 external version 防乱序。
- **Q：大促时搜索 QPS 暴涨？** 热门词结果缓存（Redis / 本地）、扩副本增加读吞吐、限流降级（关闭聚合面板、只返回基本结果）。

### 场景2：日志检索平台（ELK / EFK）
**1）架构**
```
应用 ─> Filebeat ─> Kafka ─> Logstash / Flink（解析、脱敏）─> ES（按天滚动索引）─> Kibana
```
为什么中间加 Kafka：削峰（日志突增不会打爆 ES）、ES 故障时日志不丢、多个消费方复用。

**2）索引设计**
- Index Template + Data Stream：`logs-app-*`，按 rollover（50GB 或 1 天）。
- ILM：hot 3 天（SSD，1 副本）→ warm 30 天（只读、forcemerge、shrink、0~1 副本）→ delete。
- Mapping：`message` 用 text，`level`/`service`/`traceId` 用 keyword，大部分字段不分词；关闭 `_source` 中不需要的字段或用 `synthetic _source` 节省空间。

**3）追问**
- **Q：每天几 TB 日志怎么优化写入？** bulk、`refresh_interval: 30s`、副本先少、自动生成 ID、`translog.durability: async`、减少分词字段、写入节点和查询节点分离。
- **Q：怎么按 traceId 查一次请求的全链路日志？** traceId 是 keyword，term 查询；跨多个服务索引用通配索引 `logs-*`，时间范围先过滤缩小分片数。
- **Q：存储成本太高？** 冷数据转到 cold/frozen 层（可搜索快照，数据在对象存储）；压缩 `index.codec: best_compression`。

### 场景3：附近的门店 / 外卖商家
```json
"location": { "type": "geo_point" }

GET shop/_search
{
  "query": { "bool": {
    "must":   [ { "match": { "name": "奶茶" } } ],
    "filter": [ { "geo_distance": { "distance": "3km", "location": { "lat": 31.23, "lon": 121.47 } } } ] } },
  "sort": [ { "_geo_distance": { "location": { "lat": 31.23, "lon": 121.47 }, "order": "asc", "unit": "km" } } ]
}
```
- **追问：和 Redis GEO 比？** Redis 只能按距离筛选，速度最快；ES 可以同时全文搜索、多条件过滤、按评分距离综合排序。
- **追问：外卖的配送范围是多边形？** 商家配送范围存 `geo_shape`，用户位置做 `geo_shape intersects` 查询。
- **追问：距离近和评分高怎么综合？** `function_score` 里 `gauss` 衰减函数（`origin` 用户位置，`scale` 2km）乘以评分因子。

### 场景4：订单列表 / 多条件后台查询（MySQL 查不动）
**问题**：订单分库分表后，运营后台要按手机号、商品名、时间、状态、金额任意组合查询，MySQL 无法跨分片做复杂查询。
**方案**：binlog → Kafka → ES 作为查询副本（宽表，把订单、用户、商品信息冗余进一个文档），ES 查出订单 ID 再回 MySQL 查详情（或直接用 ES 数据展示列表）。
- **追问：ES 和 MySQL 不一致？** 详情页以 MySQL 为准；定时对账（按小时比对订单数和抽样比对）；消费失败进死信重试。
- **追问：冗余字段（用户改了手机号）？** 用户变更消息触发 `_update_by_query` 批量更新该用户的订单，或查询时不依赖冗余字段。
- **追问：用户 C 端"我的订单"也走 ES？** 用 `routing=userId`，一个用户的订单在同一个分片，查询只打一个分片。

### 场景5：热搜榜 / 搜索词统计
- 搜索日志写 ES，`terms` 聚合最近 1 小时搜索词 Top 10；或实时计算（Flink）写 Redis ZSet，ES 做历史分析。
- **追问：terms 聚合是精确的吗？** 不一定。每个分片返回自己的 Top N 再合并，可能漏掉；调大 `shard_size`（默认 size*1.5+10），或者按 routing 让同一词在同一分片。
- **追问：去重计数（搜索 UV）？** `cardinality` 聚合，基于 HyperLogLog++，有误差，`precision_threshold` 最大 40000 以内接近精确。

### 场景6：数据量过大的深分页导出
- 用户要导出 100 万条订单：用 PIT + `search_after` 每次 1000 条，异步任务写文件，完成后通知下载。
- **追问：为什么不用 from+size？** 超过 10000 条直接报错，且越往后越慢。
- **追问：scroll 和 PIT 区别？** scroll 绑定一次查询的上下文，不能换查询条件，保留资源开销大；PIT 是轻量快照，可以配合不同的 search_after 和排序，官方推荐。

### 场景7：拼音 + 模糊 + 联想搜索（通讯录 / 城市选择）
- 字段多种分析器：`name`（ik）、`name.py`（全拼和首字母）、`name.ngram`（edge_ngram，前缀匹配）。
- 输入"zs"能搜出"张三"：首字母拼音；输入"张"能联想：edge_ngram。
- **追问：为什么不用 wildcard `*张*`？** 前缀通配要遍历整个词典，非常慢；ngram 在写入时就切好，查询变成精确 term 匹配（用空间换时间）。

### 场景8：向量检索 / 语义搜索（新热点）
```json
"embedding": { "type": "dense_vector", "dims": 768, "index": true, "similarity": "cosine" }

GET doc/_search
{ "knn": { "field": "embedding", "query_vector": [ ... ], "k": 10, "num_candidates": 100 },
  "query": { "match": { "content": "退货政策" } } }
```
- **追问：原理？** HNSW 图索引做近似最近邻（ANN）；`num_candidates` 越大越准越慢。
- **追问：关键词检索和向量检索怎么融合（混合检索）？** 两路召回后用 RRF（倒数排名融合）合并，ES 8.x 支持 `rank: { rrf: {} }`；常用于 RAG 知识库问答。

---

## 五、Java 实现（Spring Boot 3 + Elasticsearch Java API Client）

### 5.1 依赖与配置
```xml
<dependency>
  <groupId>co.elastic.clients</groupId>
  <artifactId>elasticsearch-java</artifactId>
  <version>8.15.0</version>
</dependency>
<dependency>
  <groupId>com.fasterxml.jackson.core</groupId>
  <artifactId>jackson-databind</artifactId>
</dependency>
```

```java
@Configuration
public class EsConfig {
    @Bean
    public ElasticsearchClient esClient() {
        RestClient rest = RestClient.builder(
                new HttpHost("localhost", 9200, "http")).build();
        var transport = new RestClientTransport(rest, new JacksonJsonpMapper());
        return new ElasticsearchClient(transport);
    }
}
```
> Spring Data Elasticsearch 也可以用，但面试和生产更推荐官方 Java API Client（类型安全，和 REST DSL 一一对应）。旧的 `RestHighLevelClient` 已经废弃。

### 5.2 商品搜索
```java
public record Goods(String id, String title, String brand, String category,
                    Double price, Long sales, Integer status, Long updatedAt) {}

public record SearchReq(String keyword, List<String> brands, Double minPrice, Double maxPrice,
                        String sort, List<FieldValue> searchAfter, int size) {}

public record SearchResp(List<Goods> items, Map<String, Long> brandAgg, List<FieldValue> nextCursor) {}

@Service
@RequiredArgsConstructor
public class GoodsSearchService {

    private final ElasticsearchClient es;
    private static final String INDEX = "goods";   // 别名

    public SearchResp search(SearchReq req) throws IOException {
        // 1. 文本条件
        Query text = StringUtils.hasText(req.keyword())
                ? Query.of(q -> q.multiMatch(m -> m.query(req.keyword()).fields("title^3", "title.py")))
                : Query.of(q -> q.matchAll(m -> m));

        // 2. 精确条件放 filter（不算分、可缓存）
        List<Query> filters = new ArrayList<>();
        filters.add(Query.of(q -> q.term(t -> t.field("status").value(1))));
        if (req.minPrice() != null || req.maxPrice() != null) {
            filters.add(Query.of(q -> q.range(r -> r.number(n -> {
                n.field("price");
                if (req.minPrice() != null) n.gte(req.minPrice());
                if (req.maxPrice() != null) n.lte(req.maxPrice());
                return n;
            }))));
        }

        // 3. 综合排序：相关性 + log(销量)
        Query scored = Query.of(q -> q.functionScore(fs -> fs
                .query(b -> b.bool(bb -> bb.must(text).filter(filters)))
                .functions(f -> f.fieldValueFactor(v -> v.field("sales")
                        .modifier(FieldValueFactorModifier.Log1p).factor(0.1).missing(0.0)))
                .boostMode(FunctionBoostMode.Sum)));

        // 4. 品牌条件放 post_filter：品牌聚合不受自身筛选影响
        Query postFilter = (req.brands() == null || req.brands().isEmpty()) ? null
                : Query.of(q -> q.terms(t -> t.field("brand")
                        .terms(v -> v.value(req.brands().stream().map(FieldValue::of).toList()))));

        SearchResponse<Goods> resp = es.search(s -> {
            s.index(INDEX).query(scored).size(req.size())
             .aggregations("brands", a -> a.terms(t -> t.field("brand").size(20)))
             .highlight(h -> h.fields("title", f -> f.preTags("<em>").postTags("</em>")));
            if (postFilter != null) s.postFilter(postFilter);
            // 排序：最后加 id 保证唯一，search_after 才稳定
            switch (req.sort() == null ? "" : req.sort()) {
                case "sales" -> s.sort(o -> o.field(f -> f.field("sales").order(SortOrder.Desc)));
                case "price_asc" -> s.sort(o -> o.field(f -> f.field("price").order(SortOrder.Asc)));
                default -> s.sort(o -> o.score(sc -> sc.order(SortOrder.Desc)));
            }
            s.sort(o -> o.field(f -> f.field("id").order(SortOrder.Asc)));
            if (req.searchAfter() != null && !req.searchAfter().isEmpty()) s.searchAfter(req.searchAfter());
            return s;
        }, Goods.class);

        List<Goods> items = new ArrayList<>();
        List<FieldValue> cursor = null;
        for (Hit<Goods> hit : resp.hits().hits()) {
            Goods g = hit.source();
            List<String> hl = hit.highlight().get("title");
            if (g != null && hl != null && !hl.isEmpty()) {
                g = new Goods(g.id(), hl.get(0), g.brand(), g.category(), g.price(), g.sales(), g.status(), g.updatedAt());
            }
            items.add(g);
            cursor = hit.sort();   // 最后一条的排序值，作为下一页游标
        }

        Map<String, Long> brandAgg = new LinkedHashMap<>();
        resp.aggregations().get("brands").sterms().buckets().array()
                .forEach(b -> brandAgg.put(b.key().stringValue(), b.docCount()));

        return new SearchResp(items, brandAgg, cursor);
    }

    /** 搜索提示 */
    public List<String> suggest(String prefix) throws IOException {
        var resp = es.search(s -> s.index(INDEX)
                .suggest(sg -> sg.suggesters("s", fs -> fs.prefix(prefix)
                        .completion(c -> c.field("suggest").size(10).skipDuplicates(true)))), Goods.class);
        return resp.suggest().get("s").get(0).completion().options().stream()
                .map(CompletionSuggestOption::text).toList();
    }
}
```

### 5.3 binlog 同步：外部版本号防乱序
```java
@Component
@RequiredArgsConstructor
@Slf4j
public class GoodsSyncConsumer {

    private final ElasticsearchClient es;

    /** Canal → Kafka 的消息：type=INSERT/UPDATE/DELETE，version 取 update_time 毫秒 */
    public record GoodsChange(String type, Goods data, long version) {}

    @KafkaListener(topics = "canal.goods", groupId = "es-sync", batch = "true")
    public void onMessage(List<GoodsChange> changes, Acknowledgment ack) throws IOException {
        BulkRequest.Builder br = new BulkRequest.Builder();
        for (GoodsChange c : changes) {
            if ("DELETE".equals(c.type())) {
                br.operations(op -> op.delete(d -> d.index("goods").id(c.data().id())
                        .version(c.version()).versionType(VersionType.External)));
            } else {
                br.operations(op -> op.index(i -> i.index("goods").id(c.data().id()).document(c.data())
                        .version(c.version()).versionType(VersionType.External)));
            }
        }
        BulkResponse resp = es.bulk(br.build());
        if (resp.errors()) {
            for (BulkResponseItem item : resp.items()) {
                if (item.error() == null) continue;
                // 版本冲突 = 旧消息晚到，直接忽略；其他错误抛出让 Kafka 重试
                if (item.status() == 409) continue;
                log.error("es sync fail id={} reason={}", item.id(), item.error().reason());
                throw new IllegalStateException("bulk failed");
            }
        }
        ack.acknowledge();   // 全部成功才提交 offset
    }
}
```

### 5.4 零停机重建索引（别名切换）
```java
@Service
@RequiredArgsConstructor
public class ReindexService {

    private final ElasticsearchClient es;

    public void rebuild(String alias, String oldIndex, String newIndex, String mappingJson) throws IOException {
        // 1. 建新索引，导入期间关闭副本和 refresh，加快速度
        es.indices().create(c -> c.index(newIndex)
                .withJson(new StringReader(mappingJson))
                .settings(s -> s.numberOfReplicas("0").refreshInterval(t -> t.time("-1"))));

        // 2. 服务端 reindex（异步任务，不阻塞 HTTP 连接）
        var task = es.reindex(r -> r.source(s -> s.index(oldIndex)).dest(d -> d.index(newIndex))
                .waitForCompletion(false));
        waitTask(task.task());

        // 3. 恢复副本和 refresh
        es.indices().putSettings(p -> p.index(newIndex)
                .settings(s -> s.numberOfReplicas("1").refreshInterval(t -> t.time("1s"))));

        // 4. 别名原子切换
        es.indices().updateAliases(u -> u
                .actions(a -> a.remove(r -> r.index(oldIndex).alias(alias)))
                .actions(a -> a.add(ad -> ad.index(newIndex).alias(alias))));
        // 5. 观察一段时间再删除旧索引
    }

    private void waitTask(String taskId) throws IOException {
        while (true) {
            var t = es.tasks().get(g -> g.taskId(taskId));
            if (t.completed()) return;
            try { Thread.sleep(2000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); return; }
        }
    }
}
```
> reindex 期间的增量数据：同步消费者同时写新旧两个索引（或者记下开始时间，切换前按 `updatedAt` 再补一次增量）。

### 5.5 PIT + search_after 导出
```java
public long export(Query query, Consumer<List<Goods>> sink) throws IOException {
    String pit = es.openPointInTime(p -> p.index("goods").keepAlive(t -> t.time("2m"))).id();
    long total = 0;
    List<FieldValue> after = null;
    try {
        while (true) {
            final List<FieldValue> cur = after;
            final String curPit = pit;
            SearchResponse<Goods> resp = es.search(s -> {
                s.query(query).size(1000)
                 .pit(p -> p.id(curPit).keepAlive(t -> t.time("2m")))
                 .sort(o -> o.field(f -> f.field("_shard_doc")));   // PIT 自带的唯一排序字段，最高效
                if (cur != null) s.searchAfter(cur);
                return s;
            }, Goods.class);
            var hits = resp.hits().hits();
            if (hits.isEmpty()) break;
            sink.accept(hits.stream().map(Hit::source).toList());
            total += hits.size();
            after = hits.get(hits.size() - 1).sort();
            if (resp.pitId() != null) pit = resp.pitId();
        }
    } finally {
        final String closePit = pit;
        es.closePointInTime(c -> c.id(closePit));
    }
    return total;
}
```

### 5.6 乐观锁更新
```java
public boolean updatePrice(String id, double price) throws IOException {
    GetResponse<Goods> g = es.get(r -> r.index("goods").id(id), Goods.class);
    if (!g.found()) return false;
    try {
        es.update(u -> u.index("goods").id(id)
                .ifSeqNo(g.seqNo()).ifPrimaryTerm(g.primaryTerm())
                .doc(Map.of("price", price)), Goods.class);
        return true;
    } catch (ElasticsearchException e) {
        if (e.status() == 409) return false;   // 被别人改过，调用方重试
        throw e;
    }
}
```

### 5.7 代码亮点
| 代码点 | 能讲什么 |
|---|---|
| filter 放精确条件 | 不算分、走缓存 |
| `post_filter` 放品牌 | 聚合面板不受自身筛选影响 |
| `function_score` + log1p(sales) | 相关性和业务因子结合 |
| 排序最后加 id + search_after | 稳定游标，解决深分页 |
| external version | binlog 乱序不覆盖新数据，409 直接忽略 |
| bulk 全部成功才 ack | at-least-once + 幂等写入 |
| 别名切换 + reindex 时关副本 | 零停机重建、加快导入 |
| PIT + `_shard_doc` | 一致性快照导出 |

---

## 六、答题模板
1. **先讲原理**：倒排索引、segment、refresh/flush/translog。
2. **再讲 Mapping**：text/keyword、分词器、nested。
3. **查询优化**：filter、深分页、routing。
4. **数据同步**：binlog + MQ + 版本号、别名重建。
5. **集群运维**：分片规划、冷热分层、JVM。
