---
title: "Redis 面试题库：原理 + 集群搭建 + 场景设计 + Java 实现"
date: 2026-12-03
order: 110
summary: "原理、持久化、集群、docker-compose 搭建，王者排行榜、点赞、秒杀等 23 个场景，Spring Boot + Lua 代码"
kind: qa
---

> 结构：主问 → 追问 → 答案。第四、五部分是场景题，第六部分是 Java 代码。

---

## 一、基础与原理

### 1. Redis 为什么快？（初级）

**主问：** Redis 为什么快？
**答**：数据都在内存里；核心命令由单线程执行，没有锁竞争和线程切换开销；用 IO 多路复用（epoll）处理大量连接；数据结构专门优化过（SDS、listpack、skiplist、intset）。
- **追问：6.0 以后是多线程吗？** 只有网络 IO（读 socket、解析协议、回写）是多线程，命令执行仍是单线程，所以没有并发安全问题。用 `io-threads` 开启。
- **追问：单线程最怕什么？** 怕慢命令和大 key：`KEYS *`、对大集合 `HGETALL`/`SMEMBERS`、`DEL` 大 key 都会阻塞所有请求。解决：用 `SCAN` 代替 `KEYS`，用 `UNLINK` 异步删，把大 key 拆分。

### 2. 常用数据结构和底层实现？（初级）

**主问：** 常用数据结构和底层实现？
| 类型 | 底层 | 场景 |
|---|---|---|
| String | SDS（int/embstr/raw） | 缓存、计数器、分布式锁 |
| Hash | listpack → hashtable | 对象、购物车 |
| List | quicklist | 队列、最新列表 |
| Set | intset → hashtable | 去重、共同好友、抽奖 |
| ZSet | listpack → skiplist+dict | 排行榜、延迟队列 |
| Bitmap / HLL / GEO / Stream | — | 签到、UV、附近的人、消息流 |

- **追问：ZSet 为什么用跳表不用红黑树？** 范围查询是顺序遍历，实现简单；插入删除只改局部指针，不用旋转；层数概率可以调，在内存和性能之间取舍。另配一个 dict，按 member 查 score 是 O(1)。
- **追问：跳表复杂度？** 平均 O(logN)，最坏 O(N)；每多一层的概率是 0.25，最多 32 层。

### 3. RDB 和 AOF？（初级）

**主问：** RDB 和 AOF？
- **RDB**：fork 子进程写快照（写时复制），文件小、恢复快，可能丢几分钟数据。
- **AOF**：记录写命令，`appendfsync` 可选 always / everysec / no，everysec 最多丢 1 秒。
- **混合持久化**（4.0+，`aof-use-rdb-preamble yes`）：重写时前半段 RDB、后半段增量 AOF，生产推荐。
- **追问：fork 有什么风险？** 内存大时复制页表会卡几百毫秒；写多时写时复制让内存最多翻倍。应对：单实例内存控制在 10GB 以内，关闭透明大页。

### 4. 过期删除和内存淘汰？（中级）

**主问：** 过期删除和内存淘汰？
**答**：过期删除 = 惰性删除 + 定期随机抽查。内存满后按 `maxmemory-policy` 淘汰，共 8 种：noeviction、allkeys-lru/lfu/random、volatile-lru/lfu/random/ttl。
- **追问：LRU 是精确的吗？** 不是，是近似 LRU：随机采样 `maxmemory-samples` 个 key（默认 5），淘汰最久没访问的。LFU 用 24bit 存访问时间和对数计数器，计数会随时间衰减。

### 5. 缓存穿透、击穿、雪崩？（初级）

**主问：** 缓存穿透、击穿、雪崩？
| 问题 | 原因 | 解决 |
|---|---|---|
| 穿透 | 查不存在的数据 | 缓存空值（短 TTL）、布隆过滤器、参数校验 |
| 击穿 | 热点 key 过期瞬间 | 互斥锁重建、逻辑过期异步刷新、热点不过期 |
| 雪崩 | 大量 key 同时过期 / Redis 宕机 | TTL 加随机值、多级缓存、熔断限流、高可用 |

- **追问：缓存和数据库怎么一致？** Cache Aside：先更新数据库再删缓存；删除失败用 MQ 重试，或订阅 binlog（Canal）异步删；可加延迟双删。只能做到最终一致。
- **追问：为什么删缓存而不是更新？** 并发写时更新顺序可能错乱写入旧值；而且缓存可能没人读，更新是浪费。

### 6. 分布式锁怎么实现？（高级）

**主问：** 分布式锁怎么实现？
加锁 `SET lock:order:1 <uuid> NX PX 30000`；解锁用 Lua 比较 uuid 后再删：
```lua
if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end
```
- **追问：业务没执行完锁就过期？** 看门狗续期（Redisson 默认 30s，每 10s 续一次）。
- **追问：主从切换锁丢了？** 主节点没同步就宕机会丢锁。可用 RedLock（多数派），但有争议（时钟漂移、GC 停顿）。强一致场景用 ZooKeeper/etcd，或在数据库层用 fencing token / 乐观锁兜底。
- **追问：可重入怎么做？** 用 Hash 存 `{uuid: 重入次数}`，Lua 里 HINCRBY 加减（Redisson 就是这样）。

---

## 二、高可用与集群

### 7. 主从复制原理？（中级）

**主问：** 主从复制原理？
从节点发 `PSYNC`。第一次全量：主节点 bgsave 生成 RDB 发给从节点，期间的新写命令先缓存，发完再补发。断线重连时 offset 还在 `repl_backlog` 内就只做增量同步。
- **追问：什么时候触发全量？** 第一次同步、replid 不一致、offset 超出 backlog。应对：调大 `repl-backlog-size`。

### 8. Sentinel 和 Cluster 区别？（高级）

**主问：** Sentinel 和 Cluster 区别？
Sentinel 只解决高可用（自动故障转移），不分片。Cluster 分片 + 高可用：16384 个槽，`slot = CRC16(key) % 16384`。
- **追问：为什么 16384 个槽？** 心跳要带槽位图，16384 是 2KB，65536 就要 8KB；官方建议不超过 1000 个节点，16384 够用。
- **追问：MOVED 和 ASK？** MOVED = 槽已永久迁移，客户端更新路由表；ASK = 迁移中，只这一次去目标节点（先发 ASKING），不更新路由表。
- **追问：多 key 操作？** 用 hash tag，如 `{user:1}:info` 和 `{user:1}:cart`，只有 `{}` 内参与哈希，落在同一槽。
- **追问：脑裂？** 分区后旧主继续接收写入，恢复后数据丢失。配 `min-replicas-to-write 1` + `min-replicas-max-lag 10`，从节点不足就拒绝写。

---

## 三、docker-compose 搭建 3 主 3 从集群

```yaml
x-redis: &redis
  image: redis:7.2
  network_mode: host
  restart: always

services:
  redis-7001: { <<: *redis, command: redis-server --port 7001 --cluster-enabled yes --cluster-config-file nodes.conf --cluster-node-timeout 5000 --appendonly yes --requirepass 123456 --masterauth 123456, volumes: ["./data/7001:/data"] }
  redis-7002: { <<: *redis, command: redis-server --port 7002 --cluster-enabled yes --cluster-config-file nodes.conf --cluster-node-timeout 5000 --appendonly yes --requirepass 123456 --masterauth 123456, volumes: ["./data/7002:/data"] }
  redis-7003: { <<: *redis, command: redis-server --port 7003 --cluster-enabled yes --cluster-config-file nodes.conf --cluster-node-timeout 5000 --appendonly yes --requirepass 123456 --masterauth 123456, volumes: ["./data/7003:/data"] }
  redis-7004: { <<: *redis, command: redis-server --port 7004 --cluster-enabled yes --cluster-config-file nodes.conf --cluster-node-timeout 5000 --appendonly yes --requirepass 123456 --masterauth 123456, volumes: ["./data/7004:/data"] }
  redis-7005: { <<: *redis, command: redis-server --port 7005 --cluster-enabled yes --cluster-config-file nodes.conf --cluster-node-timeout 5000 --appendonly yes --requirepass 123456 --masterauth 123456, volumes: ["./data/7005:/data"] }
  redis-7006: { <<: *redis, command: redis-server --port 7006 --cluster-enabled yes --cluster-config-file nodes.conf --cluster-node-timeout 5000 --appendonly yes --requirepass 123456 --masterauth 123456, volumes: ["./data/7006:/data"] }
```

```bash
docker compose up -d
docker exec -it $(docker ps -qf name=redis-7001) \
  redis-cli -a 123456 --cluster create \
  127.0.0.1:7001 127.0.0.1:7002 127.0.0.1:7003 \
  127.0.0.1:7004 127.0.0.1:7005 127.0.0.1:7006 \
  --cluster-replicas 1 --cluster-yes

redis-cli -c -p 7001 -a 123456 cluster nodes
redis-cli -c -p 7001 -a 123456 set foo bar
```
> Mac Docker Desktop 上 host 网络要在 4.29+ 手动开启。用 bridge 网络时，每个节点要加 `--cluster-announce-ip <宿主机IP> --cluster-announce-port 700x --cluster-announce-bus-port 1700x`，并映射 700x 和 1700x 两个端口（总线端口 = 数据端口 + 10000）。

- **追问：怎么扩容？** `--cluster add-node` 加节点，再 `--cluster reshard` 迁槽；底层对 key 逐个 `MIGRATE`，期间客户端收到 ASK。
- **追问：演示故障转移？** `docker stop` 一个主节点，约 5 秒（`cluster-node-timeout`）后从节点被选为新主。

---

## 四、核心场景题（详细版）

> 每个场景按「需求分析 → Key 设计 → 核心实现 → 流程 → 追问 → 坑点」展开。面试时先用 1 分钟讲基础方案，再等面试官追问往深处走。

### 场景1：王者荣耀一局结束要立即看到排名

**1）需求分析**
- 写：每局结算给 10 个玩家加减星或积分，高峰期每秒几万次。
- 读：Top 100、我的名次、我前后几名、好友榜、区服榜 / 全国榜。
- 要求：结算后马上能查到（毫秒级），同分时先达到的人排前面，不能重复结算。

**2）为什么不用 MySQL**
`SELECT COUNT(*) FROM rank WHERE score > ?` 在千万行的表上要扫索引范围，每次查名次都是 O(N)；`ORDER BY score LIMIT 100` 加索引可以，但高频更新时索引维护和锁竞争都很重。ZSet 更新和查名次都是 O(logN)，天然适合。

**3）Key 设计**
| Key | 类型 | 说明 |
|---|---|---|
| `{rank:S35:qq1}:z` | ZSet | 区服赛季榜，member=uid，score=编码后的积分 |
| `rank:S35:top1000` | ZSet | 全国 Top 1000 小榜 |
| `{rank:S35:qq1}:settle:{matchId}:{uid}` | String | 结算幂等标记，TTL 1 天 |
| `{pct:S35}` | Hash | 分数段人数，算百分位 |
| `rank:day:20261127` | ZSet | 日榜，TTL 3 天 |

**4）核心命令**
```bash
ZINCRBY rank 25 u1001                 # 加分
ZREVRANK rank u1001                   # 名次，从 0 开始，+1 后展示
ZREVRANGE rank 0 99 WITHSCORES        # Top100
ZREVRANGE rank (r-5) (r+5) WITHSCORES # 我附近的名次
ZMSCORE rank f1 f2 f3 ...             # 好友分数
ZCOUNT rank (myScore +inf             # 比我分高的人数（分片榜求名次用）
```

**5）结算流程**
```
对局服务 ──结算消息──> MQ ──> 结算服务
                               ├─ 1. 写 MySQL 战绩表（数据源，唯一索引 match_id+uid）
                               ├─ 2. 执行 settle.lua（SET NX 幂等 → 读旧分 → 算新分 → ZADD → 裁剪）
                               ├─ 3. 新分 > Top1000 门槛则写全国榜
                               └─ 4. 更新分数段 Hash（百分位）
客户端结算页 ──> 排行服务 ──> ZREVRANK / ZREVRANGE（毫秒级）
```
为什么要走 MQ：削峰，结算服务挂了消息不丢；MQ 至少投递一次会产生重复消息，所以必须幂等。

**6）同分排序（必问）**
- 方案 A：`score = 积分 * 10^10 + (9999999999 - 达到时间秒)`。积分高的排前；积分相同时时间越早、低位越大，越靠前。
- 方案 B：位运算，高 32 位放积分，低 21 位放"相对赛季开始的分钟数取反"。
- 限制：score 是 double，只有 53 位精确整数，超过会丢精度、导致排序错乱。必须估算 `最大积分 × 10^10 < 2^53 ≈ 9×10^15`，所以积分上限约 90 万。
- 为什么不能用 ZINCRBY：编码后的分数加分时时间部分也要刷新，必须"读旧值 → 解码 → 加分 → 重新编码 → 写入"，这几步要原子，所以用 Lua。

**7）海量用户（必问）**
| 方案 | 做法 | 适用 |
|---|---|---|
| 按维度拆榜 | 区服、段位、地区各一个 ZSet | 业务本身就分区服，最常用 |
| Top N 小榜 | 只保留 Top 1000：先比较第 1000 名分数，大于才 ZADD，然后 `ZREMRANGEBYRANK key 0 -1001` | 全国榜 |
| 百分位 | 按分数段 Hash 计数，"超过了 87% 的玩家" | 普通玩家不需要精确名次 |
| 分片 ZSet | uid 哈希到 N 个 ZSet。Top K：每片取 K 归并；个人名次：每片 `ZCOUNT` 比我高的人数求和 +1 | 必须给全员精确名次 |

数量级：一个 member 约 60~100 字节，1000 万人约 1GB，单 key 已经是大 key（迁移、删除都会阻塞），所以必须拆。

**8）追问与答案**
- **Q：结算时 Redis 写成功、MySQL 失败怎么办？** 先写 MySQL 再写 Redis，Redis 失败重试或依赖定时校对；Redis 只是视图，以 MySQL 为准，可以全量重建（分批读库 ZADD 到新 key，再 RENAME 原子替换）。
- **Q：Redis 宕机榜单丢了？** 主从 + AOF everysec 最多丢 1 秒；丢失部分用 MySQL 战绩重算。重建期间排行接口降级为展示缓存的旧快照。
- **Q：日榜、周榜、月榜？** 每周期独立 key 并设 TTL。周榜两种做法：结算时同时写日榜和周榜（写放大但实时），或定时 `ZUNIONSTORE week 7 d1..d7` 合并（大榜合并成本高，凌晨执行）。
- **Q：好友榜？** 好友几百人，拿好友列表后一次 `ZMSCORE`，内存排序，O(好友数)。不要每个人维护一个好友榜：一个人加分要更新所有好友的榜，写扩散太重。
- **Q：赛季结束冻结排名、发奖？** 截止时刻结算服务开始写新赛季 key；旧 key 不再写，相当于冻结。分批 `ZREVRANGE 0 999`、`1000 1999` 落库生成奖励单，奖励发放按 uid 幂等。旧 key 保留 7 天后删除，用 `UNLINK` 异步删。
- **Q：排行榜读 QPS 极高？** Top 100 所有人看到的都一样，放本地缓存 1~3 秒；个人名次才实时查 Redis；读从节点分担（接受毫秒级复制延迟）。
- **Q：防作弊刷分？** 积分只能由服务端结算产生，客户端不能直接调加分接口；异常增长（单局加分超阈值）进风控。

**9）坑点**
- 不要用 `ZRANGE 0 -1` 全量拉榜。
- 删除旧赛季大 key 用 `UNLINK`，或分批 `ZREMRANGEBYRANK`。
- Cluster 下 Lua 的所有 key 要同 hash tag。

---

### 场景2：点赞

**1）需求分析**
- 点赞 / 取消点赞，不能重复点。
- 展示：点赞数、我是否点过、最近点赞的几个头像、我的点赞列表、热门帖子榜。
- 特点：写多（热帖瞬间几十万次）、读更多（每次刷信息流都要显示点赞数和"是否已赞"），能接受点赞数几秒延迟。

**2）Key 设计**
| Key | 类型 | 说明 |
|---|---|---|
| `{post:888}:likes` | ZSet | 点赞用户，score=点赞时间 |
| `{post:888}:cnt` | Hash | like、comment、share 计数 |
| `user:like:{uid}` | ZSet | 我的点赞列表，score=时间 |
| `hot:post:20261127` | ZSet | 当天热帖榜 |
| `like:dirty:{0..15}` | Set | 待落库的帖子 ID |

为什么用 ZSet 不用 Set：要按时间取"最近点赞的人"。只需要去重和判断的话用 Set 更省内存。

**3）点赞流程**
```
客户端 ─> 点赞服务 ─> like.lua（ZADD NX 成功才 HINCRBY，原子）
                    ├─ 返回 -1：重复操作，直接返回当前计数
                    ├─ ZINCRBY 热帖榜（脚本外，跨 slot）
                    ├─ SADD 脏集合
                    └─ 发 MQ（点赞明细）──> 消费者写 like_record（唯一索引）
定时任务每 5 秒：SPOP 脏集合 ─> 读计数 ─> UPDATE post SET like_count = ?（写绝对值）
```

**4）信息流批量展示**
一页 20 条帖子，每条都要点赞数和"我是否赞过"，不能发 40 次请求：用 pipeline 批量 `HGET {post:x}:cnt like` 和 `ZSCORE {post:x}:likes uid`。Cluster 下不同帖子在不同 slot，Lettuce 会按节点拆分后并行发送。

**5）追问与答案**
- **Q：为什么先写 Redis 再异步落库，不是先写数据库？** 点赞是低价值、高频写，直接写库每次都是一次事务，热帖会打爆数据库。写 Redis 后合并：一个热帖 5 秒内被赞 1 万次，落库只需 1 条 UPDATE。代价是 Redis 宕机可能丢几秒数据，点赞场景可以接受。
- **Q：Redis 数据丢了怎么恢复？** 明细在 like_record，计数可以 `SELECT COUNT(*)` 重算；Redis 只缓存热数据，冷数据未命中时查库回填。
- **Q：千万点赞的帖子，集合太大？** 计数单独放 Hash，不依赖 `ZCARD`；明细集合只保留最近 N 条（`ZREMRANGEBYRANK` 裁剪），"我是否点过"查不到时回源数据库 + 布隆过滤器，或者反过来存用户维度。
- **Q："我是否点过"怎么最快？** 读多的话在用户维度存：`user:like:{uid}`，信息流里一次取我最近点赞的帖子 ID 集合在内存比对。
- **Q：热点帖子（明星官宣）？** 读：点赞数放本地缓存 1 秒；写：计数拆成 `{post:888}:cnt:{0..9}` 随机写，读时求和；或者网关本地聚合 1 秒后一次 `HINCRBY 汇总值`。
- **Q：快速点赞取消，来回几十次？** Lua 保证状态正确；前端防抖；后端对同一 uid+postId 限流（`SET NX EX 1`）。
- **Q：热帖榜要考虑时间吗？** 只按点赞数排，老帖永远霸榜。用热度公式 `score = (赞 + 评论*2 + 转发*3) / (发布小时数 + 2)^1.5`，由定时任务每分钟对候选帖子重算后 ZADD。
- **Q：落库任务多实例重复执行？** `SPOP` 弹出即认领，多个实例不会拿到同一个 ID；写绝对值天然幂等；失败的 ID 放回集合。

**6）坑点**
- 计数可能因为异常变成负数，读的时候做 `max(0, cnt)`。
- 脏集合本身别成为大 key，所以分 16 片。

---

### 场景3：常见场景速答
| 场景 | 方案 | 追问点 |
|---|---|---|
| 签到 | Bitmap `SETBIT sign:1001:202611 26 1`，`BITCOUNT` | 一个月 4 字节 |
| UV | HyperLogLog，12KB，误差 0.81% | 精确用 Bitmap |
| 附近的人 | GEO `GEOADD`/`GEOSEARCH` | 按城市分 key |
| 限流 | 固定窗口 / 滑动窗口 / 令牌桶 | 原子性靠 Lua |
| 秒杀 | Lua 判断库存 + DECR + 防一人多单 | 超卖、少卖 |
| 延迟队列 | ZSet score=到期时间 | 可靠性 |
| 共同关注 | `SINTER` | 大集合离线算 |
| Feed 流 | 推 / 拉 / 推拉结合 | 大 V 写扩散 |
| 消息队列 | Stream + 消费者组 | 和 Kafka 对比 |

---

## 五、更多场景题（详细版）

### 场景4：秒杀扣库存
**需求**：1 万件商品，100 万人同时抢；不能超卖，一人限购一件，下单要快。

**Key 设计**：`seckill:{sku:1001}:stock`（String 库存）、`seckill:{sku:1001}:users`（Set 已购用户），同 hash tag。

**Lua**
```lua
-- KEYS[1]=stock KEYS[2]=users ARGV[1]=uid
if redis.call('SISMEMBER', KEYS[2], ARGV[1]) == 1 then return -2 end  -- 已买过
local s = tonumber(redis.call('GET', KEYS[1]) or '0')
if s <= 0 then return -1 end                                           -- 售罄
redis.call('DECR', KEYS[1])
redis.call('SADD', KEYS[2], ARGV[1])
return 1
```

**流程**
```
活动前：库存预热到 Redis
请求 ─> 网关限流 / 验证码 ─> 本地售罄标记(已售罄直接返回) ─> Lua 扣减
      ─> 成功：发 MQ ─> 订单服务创建订单（DB 扣库存 where stock>0）
      ─> 15 分钟未支付：延迟消息取消订单，Redis 库存 INCR 回补、SREM 用户
```

**追问**
- **Q：为什么不先 GET 再 DECR？** 两步之间会被并发插队导致超卖；Lua 整体原子。也可以直接 `DECR` 后判断结果 < 0 再 `INCR` 回滚，但会出现短暂负数。
- **Q：Redis 扣成功，MQ 发送失败？** 本地消息表 / 事务消息；或者发送失败立即回补库存。
- **Q：少卖怎么办？** 订单创建失败或超时未支付都要回补；定时对账 Redis 已售数与数据库订单数。
- **Q：单个库存 key 是热点？** 库存拆成 10 段放 10 个 key（不同 slot），请求随机选一段扣，一段扣完换下一段。
- **Q：请求量太大 Redis 也扛不住？** 层层过滤：前端按钮置灰 + 答题验证码，网关令牌桶，本地内存售罄标记（售罄后通过广播或 Redis Pub/Sub 通知所有实例）。

---

### 场景5：王者荣耀匹配系统
**需求**：按段位 / 隐藏分（MMR）匹配 10 人，等太久要放宽，同一人不能进两个房间。

**Key 设计**：`match:{pool:钻石}:mmr`（ZSet score=MMR）、`match:{pool:钻石}:time`（ZSet score=入队时间）。

**流程**
1. 入队：`ZADD mmr 1520 uid` + `ZADD time now uid`。
2. 匹配进程（每个池一个，分布式锁保证唯一）每 200ms 从等待最久的人开始：
   - 根据等待时长决定分差：0~10 秒 ±50，10~30 秒 ±100，之后 ±200。
   - Lua：`ZRANGEBYSCORE mmr low high LIMIT 0 10`，凑够 10 人则 `ZREM` 两个 ZSet，返回名单；不够返回空。
3. 名单发给房间服务创建对局。

**追问**
- **Q：为什么匹配要放 Lua？** 取人和移除必须原子，否则两个进程可能把同一个人拉进两个房间。
- **Q：玩家取消匹配和被匹配同时发生？** 取消时 `ZREM` 返回 0，说明已被取走，提示"已进入对局"。
- **Q：组队开黑（5 人一起）？** 队伍作为一个 member，score 用队伍平均 MMR，另外 Hash 记录队伍人数，匹配时按人数凑。
- **Q：匹配进程挂了？** 池数据在 Redis，锁过期后其他实例接管。
- **Q：有人匹配成功后不点确认？** 房间服务等待 10 秒，未确认者惩罚，其他人以原入队时间重新 ZADD，保证优先。

---

### 场景6：抢红包
**需求**：群里发 100 元 10 个红包，几百人同时抢；每人只能抢一次，金额随机，总额正确。

**Key 设计**：`rp:{id}:list`（List 预拆金额）、`rp:{id}:users`（Hash uid→金额），同 hash tag，TTL 24 小时。

**发红包**：二倍均值法预拆：每次随机 `(0.01, 剩余金额/剩余个数×2)`，最后一个拿剩余；以分为单位用整数，避免浮点误差。拆好后 `RPUSH`。

**抢红包 Lua**
```lua
if redis.call('HEXISTS', KEYS[2], ARGV[1]) == 1 then return -2 end
local amt = redis.call('RPOP', KEYS[1])
if not amt then return -1 end
redis.call('HSET', KEYS[2], ARGV[1], amt)
return tonumber(amt)
```
抢到后发 MQ 异步入账（账户服务按红包 id + uid 幂等）。

**追问**
- **Q：为什么预拆？** 实时计算要读剩余金额、剩余个数再写回，必须加锁；预拆后只剩一次 `RPOP`，Redis 单线程天然原子，性能最高。
- **Q：拆红包和抢红包分开（微信的"拆"）？** 先判断还有没有（`LLEN > 0` 展示"开"按钮，不保证），真正"拆"时才执行 Lua，以 Lua 结果为准。
- **Q：24 小时没抢完退款？** 发红包时投递 24 小时延迟消息，到期 `LRANGE` 求和退还，然后删除 key。
- **Q：Redis 丢数据导致重复抢？** 入账层按 `(红包id, uid)` 唯一索引兜底；金额总和对账。

---

### 场景7：限流
**需求**：每个用户每秒最多 10 次请求，或接口整体 QPS 限 1 万。

| 算法 | 实现 | 优缺点 |
|---|---|---|
| 固定窗口 | `INCR rl:{uid}:{秒}`，第一次设 `EXPIRE 1` | 简单；窗口边界可能 2 倍突发 |
| 滑动窗口 | ZSet：`ZREMRANGEBYSCORE key 0 now-1000`，`ZCARD`，未超则 `ZADD now 唯一id` | 精确；每次请求一个 member，内存大 |
| 令牌桶 | Hash 存 tokens、last_ts，Lua 按时间差补令牌再扣 | 允许一定突发，最常用 |

**令牌桶 Lua**
```lua
-- KEYS[1]=bucket ARGV[1]=容量 ARGV[2]=每秒速率 ARGV[3]=now毫秒
local cap, rate, now = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
local b = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(b[1]) or cap
local ts = tonumber(b[2]) or now
tokens = math.min(cap, tokens + (now - ts) * rate / 1000)
local ok = 0
if tokens >= 1 then tokens = tokens - 1; ok = 1 end
redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
redis.call('PEXPIRE', KEYS[1], math.ceil(cap / rate * 1000) + 1000)
return ok
```

**追问**
- **Q：时间用客户端传还是 Redis 取？** 多实例时钟不一致，可在 Lua 里用 `redis.call('TIME')`（7.0 起脚本默认效果复制，可以用）。
- **Q：Redis 挂了限流怎么办？** 降级为单机限流（Guava RateLimiter / Sentinel），按实例数平分阈值。
- **Q：全局 QPS 1 万，所有请求打同一个 key？** 热 key：每个实例本地预取一批令牌（如一次取 100）再本地发放。

---

### 场景8：延迟队列（订单 30 分钟未支付自动取消）
**实现**：`ZADD delay:order <到期时间戳> orderId`；消费者每秒 `ZRANGEBYSCORE delay:order 0 now LIMIT 0 100`，对每个 ID `ZREM` 返回 1 才处理（抢占）。用 Lua 把取出和删除合并成一步更好。

**追问**
- **Q：处理失败消息丢了？** `ZREM` 后处理前宕机会丢。改进：Lua 把到期 ID 从 delay 移入 `processing` ZSet（score=处理超时时间），处理完删除；超时未完成的再移回。
- **Q：和 RocketMQ 延迟消息、RabbitMQ 死信比？** Redis 实现简单、精度秒级，但没有 ACK、持久化弱；订单这种核心场景建议用 MQ，Redis 适合轻量任务。
- **Q：支付和取消同时发生？** 数据库状态机 `UPDATE order SET status='CANCEL' WHERE id=? AND status='UNPAID'`，影响行数 0 说明已支付。

---

### 场景9：签到（连续签到、补签）
**Key**：`sign:{uid}:202611`，offset = 日期 - 1，一个月 31 bit。

```bash
SETBIT sign:1001:202611 26 1          # 27 号签到
GETBIT sign:1001:202611 26            # 今天签了没
BITCOUNT sign:1001:202611             # 本月签到天数
BITFIELD sign:1001:202611 GET u27 0   # 取 1~27 号的位，在程序里从低位往前数连续 1
```
**追问**
- **Q：连续签到天数怎么算？** `BITFIELD GET u{今天} 0` 得到一个整数，最低位是今天，循环 `& 1` 遇 0 停止。跨月要再取上个月。
- **Q：1 亿用户内存？** 每人每月 4 字节，1 亿人约 400MB。
- **Q：统计某天所有用户签到人数？** 换维度：`sign:day:20261127`，offset = uid，`BITCOUNT`；uid 不连续（雪花 ID）要先映射成连续序号，否则 Bitmap 稀疏浪费。
- **Q：补签？** 消耗补签卡后 `SETBIT` 历史日期，补签次数用 Hash 记录。

---

### 场景10：UV / DAU 统计
| 方案 | 内存 | 精确度 | 能做交并集 |
|---|---|---|---|
| Set | 极大 | 精确 | 可以 |
| Bitmap（uid 连续） | 1 亿用户 12.5MB / 天 | 精确 | `BITOP` |
| HyperLogLog | 固定 12KB | 误差 0.81% | 只能并集 `PFMERGE` |

**追问**
- **Q：HLL 原理？** 对元素哈希，看二进制末尾连续 0 的最大长度估算基数（抛硬币连续出现 k 次反面，大概抛了 2^k 次）；分 16384 个桶取调和平均降低误差。
- **Q：7 日 UV？** HLL 用 `PFMERGE`；Bitmap 用 `BITOP OR`。7 日留存（连续活跃）只能用 Bitmap `BITOP AND`。

---

### 场景11：附近的人 / 附近的店
```bash
GEOADD geo:shop:shanghai 121.47 31.23 shop:1
GEOSEARCH geo:shop:shanghai FROMLONLAT 121.48 31.22 BYRADIUS 3 km ASC COUNT 20 WITHDIST
```
**追问**
- **Q：底层原理？** GeoHash 把经纬度二分编码成 52 位整数作为 ZSet score，相邻区域前缀相同；查询时计算中心格子和周围 8 个格子的范围做 `ZRANGEBYSCORE`，再精确算距离过滤。
- **Q：数据量大？** 按城市分 key；附近的人位置变化频繁，加更新频率限制（移动 100 米以上才更新）。
- **Q：还要按评分、品类筛选？** GEO 只管距离，先取较多候选再在内存过滤；复杂检索用 Elasticsearch geo_distance。

---

### 场景12：Feed 流（关注的人发的动态）
| 模式 | 做法 | 优点 | 缺点 |
|---|---|---|---|
| 推（写扩散） | 发帖时写入每个粉丝的收件箱 `feed:{uid}` ZSet | 读快 | 大 V 千万粉丝写不动 |
| 拉（读扩散） | 读时拉所有关注者的发件箱合并 | 写快 | 关注很多时读慢 |
| 推拉结合 | 普通用户推；大 V 只写发件箱，读时拉大 V 的合并 | 平衡 | 实现复杂 |

**追问**
- **Q：收件箱无限增长？** 每个收件箱 `ZREMRANGEBYRANK` 只留最近 1000 条，更早的回源数据库。
- **Q：分页？** 用 score（时间戳）游标：`ZREVRANGEBYSCORE feed (lastScore -inf LIMIT 0 20`，避免新数据插入导致按偏移分页重复。
- **Q：只推给活跃粉丝？** 大 V 发帖只推最近 7 天活跃的粉丝，不活跃的上线时拉取。
- **Q：取关后动态怎么处理？** 异步清理收件箱，或读时过滤。

---

### 场景13：接口幂等 / 防重复提交
- **Token 方案**：进入页面 `SET idem:{token} 1 EX 600`，提交时 `DEL idem:{token}` 返回 1 才处理。`DEL` 是原子的，并发只有一个成功。
- **业务唯一号方案**：`SET idem:{orderNo} PROCESSING NX EX 600`；成功改成 `DONE` 并缓存结果；失败删除允许重试；重复请求看到 PROCESSING 返回"处理中"，DONE 直接返回结果。
- **追问**：为什么不是先 GET 再 SET？不是原子。Redis 宕机？数据库唯一索引最终兜底。

---

### 场景14：分布式 Session / 单点登录
- 登录后生成 token，`HSET session:{token} uid 1001 role vip`，`EXPIRE 1800`，每次请求续期（可以只在剩余时间少于一半时续，减少写）。
- 单端登录：`SET user:token:{uid} token`，新登录先查旧 token 并删除其 session。
- **追问：和 JWT 对比？** JWT 无状态、不用查 Redis，但无法主动失效；实践中 JWT + Redis 黑名单（或存版本号）。

---

### 场景15：分布式 ID
- `INCR id:order:20261127` 生成日内序号，拼成 `20261127 + 业务码 + 8 位序号`。
- 号段：`INCRBY id:order 1000` 一次取 1000 个，本地发放，用完再取，QPS 可以很高。
- **追问：Redis 主从切换导致 ID 重复？** 异步复制可能回退。解决：号段起点持久化到数据库，或使用雪花算法（时钟回拨要能讲：等待、报错或借用备用位）。

---

### 场景16：购物车
- `HSET cart:{uid} sku:1001 2`，`HINCRBY` 改数量，`HDEL` 删除，`HLEN` 种类数，`HGETALL` 列表。
- 勾选状态另用 Set `cart:{uid}:checked`。
- 未登录：用设备 id 做 key，登录后合并（同一 SKU 数量相加）再删除临时购物车。
- 价格、库存不存在购物车里，展示时批量查商品服务。
- **追问：持久化？** 购物车价值较高，异步写数据库，Redis 作为缓存。

---

### 场景17：抽奖
- 名单抽取：可重复中奖 `SRANDMEMBER`，不重复 `SPOP lottery:{id} 3`。
- 概率抽奖 Lua：参与判重 `SADD drawn uid` → 生成随机数落区间（一等奖 1%、二等奖 5%）→ 对应奖品 `DECR` 库存，库存不足降级为"谢谢参与"。
- **追问：Lua 里能用随机数吗？** 7.0 以前脚本按命令复制，`math.random` 会导致主从不一致，需要外部传随机数；7.0 起默认效果复制可以用。

---

### 场景18：在线状态 / 活跃统计
- 心跳：客户端每 30 秒上报，`ZADD online <now> uid`；定时 `ZREMRANGEBYSCORE online 0 now-60`；在线人数 `ZCARD`。
- 好友在线：pipeline `ZMSCORE online f1 f2 ...`，时间较新即在线。
- 日活：`SETBIT active:20261127 uid 1`；7 天都活跃 `BITOP AND`，7 天内活跃过 `BITOP OR`。
- **追问：千万在线，单 ZSet 太大？** 按 uid 取模分片 ZSet，在线人数求和。

---

### 场景19：直播间弹幕 / 礼物榜
- 弹幕：`LPUSH live:{room}:dm 消息`，`LTRIM 0 999` 只保留最近 1000 条；或用 Stream `XADD ... MAXLEN ~ 1000`，客户端按消息 ID 增量拉取。
- 礼物贡献榜：`ZINCRBY live:{room}:gift 价值 uid`；关播后落库。
- **追问：几十万观众的房间？** 弹幕不是每条推给每个人：服务端按 100~200ms 合并成一批推送，弹幕太多时抽样展示；读走本地缓存，礼物榜秒级刷新。
- **追问：完整弹幕要存吗？** 进 Kafka 落库做回放和审核，Redis 只放最近一段。

---

### 场景20：未读数 / 小红点
- 单聊：`HINCRBY unread:{uid} chat:{peer} 1`，打开会话 `HDEL`；总数另维护 `total` 字段同步增减（Lua）。
- 群聊：500 人群每条消息给 500 人加计数是写扩散。改为：`HSET group:{gid} seq <最新消息序号>`、`HSET read:{uid} {gid} <已读序号>`，未读数 = 最新序号 - 已读序号，读时计算。
- **追问：总未读数和分项不一致？** 用 Lua 同时改分项和总数；定期以分项之和校正总数。

---

### 场景21：短信验证码
```bash
SET sms:lock:{phone} 1 NX EX 60        # 60 秒内只能发一次
INCR sms:cnt:{phone}:20261127          # 每天上限 10 次（首次设过期）
SET sms:code:{phone} 482913 EX 300     # 5 分钟有效
```
- 校验成功立即 `DEL`，防重复使用；失败 `INCR sms:fail:{phone}`，超过 5 次删除验证码。
- **追问：被刷短信接口？** 加图形验证码、IP 维度限流、设备指纹。

---

### 场景22：热 key / 大 key
**发现**：`redis-cli --hotkeys`（需 LFU 淘汰策略）、`--bigkeys`、`MEMORY USAGE key`、客户端或代理层统计、离线分析 RDB。

**热 key 处理**
1. 本地缓存（Caffeine）+ 短 TTL，配合 Pub/Sub 广播失效。
2. 复制多份：`hot:item:1:{0..9}`，分布在不同节点，随机读，写时全部更新。
3. 京东 hotkey 这类中间件：实时探测后自动推到本地缓存。

**大 key 处理**
- 拆分：大 Hash 按 field 哈希拆成多个 key；大 List 按时间分段。
- 删除：`UNLINK` 或 `HSCAN` / `SSCAN` 分批删除；开启 `lazyfree-lazy-eviction` 等配置。
- **追问：大 key 有什么危害？** 阻塞单线程、网络带宽打满、集群数据倾斜、迁移槽时阻塞。

---

### 场景23：布隆过滤器（防缓存穿透）
- RedisBloom：`BF.RESERVE bf:user 0.01 100000000`，`BF.ADD`，`BF.EXISTS`；或 Redisson `RBloomFilter`（Bitmap + 多个哈希）。
- 判断"不存在"一定准确，"存在"可能误判，误判的请求查数据库即可。
- **追问：容量估算？** 1 亿元素、1% 误判约 114MB、7 个哈希函数。
- **追问：数据删除了？** 标准布隆不能删，可用布谷鸟过滤器 `CF.DEL`，或定期全量重建（新建后切换）。
- **追问：新增数据没进布隆导致被拦截？** 写数据库成功后同步 `BF.ADD`，异步重试保证最终写入。

---

## 六、Java 实现（Spring Boot 3 + Lettuce + Redis Cluster）

### 6.1 依赖与配置
```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-data-redis</artifactId>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-web</artifactId>
</dependency>
<dependency>
  <groupId>org.apache.commons</groupId>
  <artifactId>commons-pool2</artifactId>
</dependency>
```

```yaml
spring:
  data:
    redis:
      password: 123456
      cluster:
        nodes: 127.0.0.1:7001,127.0.0.1:7002,127.0.0.1:7003,127.0.0.1:7004,127.0.0.1:7005,127.0.0.1:7006
        max-redirects: 3
      lettuce:
        pool: { max-active: 16, max-idle: 8 }
        cluster:
          refresh:          # 故障转移后自动刷新拓扑
            adaptive: true
            period: 30s
```

### 6.2 排行榜

**分数编码：同分先到者靠前**
```java
public final class RankScore {
    private static final long TIME_BASE = 10_000_000_000L;   // 10^10
    private static final long MAX_TS    = 9_999_999_999L;

    public static double encode(long points, long epochSecond) {
        return (double) (points * TIME_BASE + (MAX_TS - epochSecond));
    }
    public static long points(double score) {
        return (long) score / TIME_BASE;
    }
}
```
> 积分上限约 2^53 / 10^10 ≈ 90 万。不够时把时间换成"相对赛季开始的秒数"压缩低位。

**结算 Lua：幂等 + 加分 + 裁剪 Top N**
```lua
-- resources/lua/settle.lua
-- KEYS[1]=幂等key KEYS[2]=排行榜zset
-- ARGV[1]=uid ARGV[2]=积分增量 ARGV[3]=当前秒 ARGV[4]=TopN上限(0不裁剪)
if redis.call('SET', KEYS[1], 1, 'NX', 'EX', 86400) == false then
  return -1
end
local base  = 10000000000
local maxTs = 9999999999
local old   = redis.call('ZSCORE', KEYS[2], ARGV[1])
local pts   = 0
if old then pts = math.floor(tonumber(old) / base) end
pts = pts + tonumber(ARGV[2])
if pts < 0 then pts = 0 end
redis.call('ZADD', KEYS[2], pts * base + (maxTs - tonumber(ARGV[3])), ARGV[1])
local n = tonumber(ARGV[4])
if n > 0 then redis.call('ZREMRANGEBYRANK', KEYS[2], 0, -(n + 1)) end
return pts
```
> 集群下 Lua 涉及的 key 必须在同一 slot，所以统一使用 hash tag `{rank:S35:qq1}`，否则报 `CROSSSLOT`。

**RankService**
```java
@Service
@RequiredArgsConstructor
public class RankService {

    private final StringRedisTemplate redis;
    private static final DefaultRedisScript<Long> SETTLE =
            new DefaultRedisScript<>(load("lua/settle.lua"), Long.class);

    private String rankKey(String season, String zone) {
        return "{rank:" + season + ":" + zone + "}:z";
    }
    private String settleKey(String season, String zone, String matchId, String uid) {
        return "{rank:" + season + ":" + zone + "}:settle:" + matchId + ":" + uid;
    }

    /** 返回最新积分；-1 表示重复结算 */
    public long settle(String season, String zone, String matchId, String uid, int delta) {
        Long r = redis.execute(SETTLE,
                List.of(settleKey(season, zone, matchId, uid), rankKey(season, zone)),
                uid, String.valueOf(delta),
                String.valueOf(Instant.now().getEpochSecond()), "0");
        return r == null ? -1 : r;
    }

    public List<RankItem> top(String season, String zone, int n) {
        var set = redis.opsForZSet().reverseRangeWithScores(rankKey(season, zone), 0, n - 1);
        List<RankItem> list = new ArrayList<>();
        int i = 1;
        if (set != null) for (var t : set)
            list.add(new RankItem(i++, t.getValue(), RankScore.points(t.getScore())));
        return list;
    }

    public RankItem myRank(String season, String zone, String uid) {
        String key = rankKey(season, zone);
        Long rank = redis.opsForZSet().reverseRank(key, uid);
        if (rank == null) return null;
        Double score = redis.opsForZSet().score(key, uid);
        return new RankItem(rank + 1, uid, RankScore.points(score));
    }

    /** 前后各 k 名 */
    public List<RankItem> around(String season, String zone, String uid, int k) {
        String key = rankKey(season, zone);
        Long rank = redis.opsForZSet().reverseRank(key, uid);
        if (rank == null) return List.of();
        long start = Math.max(0, rank - k);
        var set = redis.opsForZSet().reverseRangeWithScores(key, start, rank + k);
        List<RankItem> list = new ArrayList<>();
        long i = start + 1;
        for (var t : set) list.add(new RankItem(i++, t.getValue(), RankScore.points(t.getScore())));
        return list;
    }

    /** 好友榜：ZMSCORE 一次往返，内存排序 */
    public List<RankItem> friendRank(String season, String zone, List<String> friendUids) {
        List<Double> scores = redis.opsForZSet().score(rankKey(season, zone), friendUids.toArray());
        List<RankItem> list = new ArrayList<>();
        for (int i = 0; i < friendUids.size(); i++) {
            Double s = scores.get(i);
            if (s != null) list.add(new RankItem(0, friendUids.get(i), RankScore.points(s)));
        }
        list.sort(Comparator.comparingLong(RankItem::points).reversed());
        for (int i = 0; i < list.size(); i++) list.set(i, list.get(i).withRank(i + 1));
        return list;
    }

    static String load(String path) {
        try (var in = new ClassPathResource(path).getInputStream()) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) { throw new UncheckedIOException(e); }
    }
}

public record RankItem(long rank, String uid, long points) {
    public RankItem withRank(long r) { return new RankItem(r, uid, points); }
}
```

**超大榜：百分位**
```java
public void onPointsChange(String season, long oldPts, long newPts) {
    String key = "{pct:" + season + "}";
    if (oldPts >= 0) redis.opsForHash().increment(key, bucket(oldPts), -1);
    redis.opsForHash().increment(key, bucket(newPts), 1);
}
private String bucket(long pts) { return String.valueOf(pts / 10); }

public double beatPercent(String season, long myPts) {
    Map<Object, Object> m = redis.opsForHash().entries("{pct:" + season + "}");
    long total = 0, lower = 0, my = myPts / 10;
    for (var e : m.entrySet()) {
        long b = Long.parseLong((String) e.getKey()), c = Long.parseLong((String) e.getValue());
        total += c;
        if (b < my) lower += c;
    }
    return total == 0 ? 0 : lower * 100.0 / total;
}
```

### 6.3 点赞

**Lua（集群版，只操作同一帖子的两个 key）**
```lua
-- resources/lua/like.lua
-- KEYS[1]={post:ID}:likes(zset)  KEYS[2]={post:ID}:cnt(hash)
-- ARGV[1]=uid ARGV[2]=ts ARGV[3]=1点赞/0取消
if ARGV[3] == '1' then
  if redis.call('ZADD', KEYS[1], 'NX', ARGV[2], ARGV[1]) == 0 then return -1 end
  return redis.call('HINCRBY', KEYS[2], 'like', 1)
else
  if redis.call('ZREM', KEYS[1], ARGV[1]) == 0 then return -1 end
  return redis.call('HINCRBY', KEYS[2], 'like', -1)
end
```
> 热度榜、脏集合是全局 key，与帖子不在同一 slot，所以放在脚本外执行，接受最终一致。

**LikeService**
```java
@Service
@RequiredArgsConstructor
public class LikeService {

    private final StringRedisTemplate redis;
    private static final DefaultRedisScript<Long> LIKE =
            new DefaultRedisScript<>(RankService.load("lua/like.lua"), Long.class);
    private static final int DIRTY_SHARDS = 16;

    private String likesKey(long postId) { return "{post:" + postId + "}:likes"; }
    private String cntKey(long postId)   { return "{post:" + postId + "}:cnt"; }
    private String dirtyKey(int shard)   { return "like:dirty:" + shard; }
    private String hotKey()              { return "hot:post:" + LocalDate.now(); }

    /** 返回最新点赞数；-1 表示重复操作 */
    public long toggle(long postId, String uid, boolean like) {
        Long cnt = redis.execute(LIKE, List.of(likesKey(postId), cntKey(postId)),
                uid, String.valueOf(System.currentTimeMillis()), like ? "1" : "0");
        if (cnt != null && cnt >= 0) {
            redis.opsForZSet().incrementScore(hotKey(), String.valueOf(postId), like ? 1 : -1);
            redis.opsForSet().add(dirtyKey((int) (postId % DIRTY_SHARDS)), String.valueOf(postId));
        }
        return cnt == null ? -1 : cnt;
    }

    public boolean liked(long postId, String uid) {
        return redis.opsForZSet().score(likesKey(postId), uid) != null;
    }
    public long count(long postId) {
        Object v = redis.opsForHash().get(cntKey(postId), "like");
        return v == null ? 0 : Long.parseLong((String) v);
    }
    public Set<String> recentLikers(long postId) {
        return redis.opsForZSet().reverseRange(likesKey(postId), 0, 4);
    }
    public Set<String> hotPosts(int n) {
        return redis.opsForZSet().reverseRange(hotKey(), 0, n - 1);
    }
}
```

**定时落库**
```java
@Component
@RequiredArgsConstructor
public class LikeSyncJob {

    private final StringRedisTemplate redis;
    private final PostMapper postMapper;   // UPDATE post SET like_count=? WHERE id=?

    @Scheduled(fixedDelay = 5000)
    public void sync() {
        for (int shard = 0; shard < 16; shard++) {
            String key = "like:dirty:" + shard;
            List<String> ids = redis.opsForSet().pop(key, 500);   // 弹出即认领，多实例不重复
            if (ids == null || ids.isEmpty()) continue;
            for (String id : ids) {
                try {
                    Object v = redis.opsForHash().get("{post:" + id + "}:cnt", "like");
                    long cnt = v == null ? 0 : Long.parseLong((String) v);
                    postMapper.updateLikeCount(Long.parseLong(id), cnt);   // 写绝对值，幂等
                } catch (Exception e) {
                    redis.opsForSet().add(key, id);   // 失败放回重试
                }
            }
        }
    }
}
```

### 6.4 Controller
```java
@RestController
@RequiredArgsConstructor
@RequestMapping("/api")
public class DemoController {
    private final RankService rank;
    private final LikeService like;

    @PostMapping("/settle")
    public long settle(@RequestParam String matchId, @RequestParam String uid, @RequestParam int delta) {
        return rank.settle("S35", "qq1", matchId, uid, delta);
    }
    @GetMapping("/rank/top")    public List<RankItem> top(@RequestParam(defaultValue = "100") int n) { return rank.top("S35", "qq1", n); }
    @GetMapping("/rank/me")     public RankItem me(@RequestParam String uid) { return rank.myRank("S35", "qq1", uid); }
    @GetMapping("/rank/around") public List<RankItem> around(@RequestParam String uid) { return rank.around("S35", "qq1", uid, 5); }

    @PostMapping("/post/{id}/like")   public long doLike(@PathVariable long id, @RequestParam String uid)   { return like.toggle(id, uid, true); }
    @DeleteMapping("/post/{id}/like") public long undoLike(@PathVariable long id, @RequestParam String uid) { return like.toggle(id, uid, false); }
    @GetMapping("/post/hot")          public Set<String> hot() { return like.hotPosts(10); }
}
```

```bash
curl -X POST "localhost:8080/api/settle?matchId=m1&uid=u1&delta=25"
curl -X POST "localhost:8080/api/settle?matchId=m1&uid=u1&delta=25"   # 返回 -1，幂等
curl "localhost:8080/api/rank/top?n=10"
curl -X POST "localhost:8080/api/post/888/like?uid=u1"
```

### 6.5 通用：脚本加载工具

```java
public final class Scripts {
    public static <T> DefaultRedisScript<T> of(String path, Class<T> type) {
        DefaultRedisScript<T> s = new DefaultRedisScript<>();
        s.setLocation(new ClassPathResource(path));   // 启动时加载，执行时走 EVALSHA
        s.setResultType(type);
        return s;
    }
}
```
> Spring 的 `DefaultRedisScript` 会先发 `EVALSHA`，遇到 `NOSCRIPT` 再自动用 `EVAL` 重试。集群下每个节点各自缓存脚本，这一点面试可以提。

---

### 6.6 秒杀扣库存

**Lua**
```lua
-- resources/lua/seckill.lua
-- KEYS[1]={sku:ID}:stock  KEYS[2]={sku:ID}:users   ARGV[1]=uid
if redis.call('SISMEMBER', KEYS[2], ARGV[1]) == 1 then return -2 end
local s = tonumber(redis.call('GET', KEYS[1]) or '0')
if s <= 0 then return -1 end
redis.call('DECR', KEYS[1])
redis.call('SADD', KEYS[2], ARGV[1])
return 1
```

```lua
-- resources/lua/seckill_rollback.lua  （超时未支付 / 下单失败时回补）
-- KEYS[1]=stock KEYS[2]=users ARGV[1]=uid
if redis.call('SREM', KEYS[2], ARGV[1]) == 1 then
  return redis.call('INCR', KEYS[1])
end
return -1
```

**SeckillService**
```java
@Service
@RequiredArgsConstructor
@Slf4j
public class SeckillService {

    private final StringRedisTemplate redis;
    private final RocketMQTemplate mq;          // 用 Kafka 也可以，思路一样

    private static final DefaultRedisScript<Long> DEDUCT   = Scripts.of("lua/seckill.lua", Long.class);
    private static final DefaultRedisScript<Long> ROLLBACK = Scripts.of("lua/seckill_rollback.lua", Long.class);

    /** 本地售罄标记：售罄后请求直接在 JVM 内返回，不打 Redis */
    private final Map<Long, Boolean> soldOut = new ConcurrentHashMap<>();

    private String stockKey(long sku) { return "{sku:" + sku + "}:stock"; }
    private String usersKey(long sku) { return "{sku:" + sku + "}:users"; }

    /** 活动开始前预热库存 */
    public void preload(long sku, int stock, Duration ttl) {
        redis.opsForValue().set(stockKey(sku), String.valueOf(stock), ttl);
        redis.delete(usersKey(sku));
        soldOut.remove(sku);
    }

    public SeckillResult kill(long sku, String uid) {
        if (soldOut.containsKey(sku)) return SeckillResult.SOLD_OUT;

        Long r = redis.execute(DEDUCT, List.of(stockKey(sku), usersKey(sku)), uid);
        if (r == null) return SeckillResult.ERROR;
        if (r == -2) return SeckillResult.REPEAT;
        if (r == -1) {
            soldOut.put(sku, true);
            redis.convertAndSend("seckill:soldout", String.valueOf(sku));   // 通知其他实例
            return SeckillResult.SOLD_OUT;
        }

        // 扣减成功 → 异步下单；发送失败立即回补，避免少卖
        String orderNo = sku + "-" + uid;   // 一人限购一件，所以 sku+uid 就是幂等单号
        try {
            mq.syncSend("seckill-order", new OrderMsg(orderNo, sku, uid));
        } catch (Exception e) {
            log.error("send order msg fail, rollback {}", orderNo, e);
            rollback(sku, uid);
            return SeckillResult.ERROR;
        }
        return SeckillResult.QUEUING;   // 前端轮询订单状态
    }

    /** 订单创建失败或超时未支付时调用 */
    public void rollback(long sku, String uid) {
        Long r = redis.execute(ROLLBACK, List.of(stockKey(sku), usersKey(sku)), uid);
        if (r != null && r > 0) {
            soldOut.remove(sku);
            redis.convertAndSend("seckill:restock", String.valueOf(sku));
        }
    }

    /** 收到其他实例的售罄 / 回补广播 */
    public void onSoldOut(long sku) { soldOut.put(sku, true); }
    public void onRestock(long sku) { soldOut.remove(sku); }

    public enum SeckillResult { QUEUING, SOLD_OUT, REPEAT, ERROR }
    public record OrderMsg(String orderNo, long sku, String uid) {}
}
```

**售罄广播监听**
```java
@Configuration
public class SeckillPubSubConfig {
    @Bean
    RedisMessageListenerContainer container(RedisConnectionFactory f, SeckillService svc) {
        var c = new RedisMessageListenerContainer();
        c.setConnectionFactory(f);
        c.addMessageListener((m, p) -> svc.onSoldOut(Long.parseLong(new String(m.getBody()))),
                new ChannelTopic("seckill:soldout"));
        c.addMessageListener((m, p) -> svc.onRestock(Long.parseLong(new String(m.getBody()))),
                new ChannelTopic("seckill:restock"));
        return c;
    }
}
```

**订单消费者（数据库兜底）**
```java
@Component
@RequiredArgsConstructor
@RocketMQMessageListener(topic = "seckill-order", consumerGroup = "seckill-order-cg")
public class SeckillOrderConsumer implements RocketMQListener<SeckillService.OrderMsg> {

    private final OrderMapper orderMapper;
    private final StockMapper stockMapper;
    private final SeckillService seckill;

    @Override
    @Transactional
    public void onMessage(SeckillService.OrderMsg msg) {
        try {
            // UPDATE stock SET num = num - 1 WHERE sku = ? AND num > 0
            if (stockMapper.deduct(msg.sku()) == 0) {
                seckill.rollback(msg.sku(), msg.uid());
                return;
            }
            orderMapper.insert(msg.orderNo(), msg.sku(), msg.uid());   // order_no 唯一索引，重复消费直接抛 DuplicateKey
            // 投递 15 分钟延迟消息，未支付则取消并回补（见 6.9 延迟队列）
        } catch (DuplicateKeyException ignore) {
            // 重复消息，幂等忽略
        }
    }
}
```

**亮点**
| 点 | 讲什么 |
|---|---|
| 本地售罄标记 + Pub/Sub | 售罄后 99% 的请求不到 Redis |
| Lua 判重 + 判库存 + 扣减 | 原子，不会超卖 |
| MQ 发送失败立即回补 | 防少卖 |
| DB `num > 0` + 唯一索引 | Redis 出问题时最后一道防线 |

---

### 6.7 抢红包

**发红包：二倍均值法（单位：分）**
```java
public final class RedPacketSplitter {
    /** total 分，count 个；每个至少 1 分 */
    public static List<Long> split(long total, int count) {
        if (total < count) throw new IllegalArgumentException("金额不足");
        List<Long> list = new ArrayList<>(count);
        long remain = total;
        ThreadLocalRandom rnd = ThreadLocalRandom.current();
        for (int left = count; left > 1; left--) {
            long max = remain / left * 2 - 1;                 // (0, 2×均值) 开区间
            long amt = Math.max(1, rnd.nextLong(1, Math.max(2, max + 1)));
            amt = Math.min(amt, remain - (left - 1));         // 保证后面每人至少 1 分
            list.add(amt);
            remain -= amt;
        }
        list.add(remain);
        Collections.shuffle(list);
        return list;
    }
}
```

**抢红包 Lua**
```lua
-- resources/lua/grab.lua
-- KEYS[1]={rp:ID}:list  KEYS[2]={rp:ID}:users   ARGV[1]=uid
if redis.call('HEXISTS', KEYS[2], ARGV[1]) == 1 then return -2 end
local amt = redis.call('RPOP', KEYS[1])
if not amt then return -1 end
redis.call('HSET', KEYS[2], ARGV[1], amt)
return tonumber(amt)
```

**RedPacketService**
```java
@Service
@RequiredArgsConstructor
public class RedPacketService {

    private final StringRedisTemplate redis;
    private final RocketMQTemplate mq;
    private static final DefaultRedisScript<Long> GRAB = Scripts.of("lua/grab.lua", Long.class);
    private static final Duration TTL = Duration.ofHours(25);   // 比退款时间多 1 小时

    private String listKey(String id)  { return "{rp:" + id + "}:list"; }
    private String usersKey(String id) { return "{rp:" + id + "}:users"; }

    /** 发红包：先扣发送者余额（DB 事务），成功后写 Redis */
    public String send(String uid, long totalFen, int count) {
        String id = UUID.randomUUID().toString().replace("-", "");
        List<String> amounts = RedPacketSplitter.split(totalFen, count)
                .stream().map(String::valueOf).toList();

        // listKey 和 usersKey 同 slot，用 pipeline 一次发出
        redis.executePipelined((RedisCallback<Object>) conn -> {
            byte[] lk = listKey(id).getBytes(StandardCharsets.UTF_8);
            conn.listCommands().rPush(lk, amounts.stream().map(String::getBytes).toArray(byte[][]::new));
            conn.keyCommands().expire(lk, TTL.toSeconds());
            return null;
        });
        // 24 小时后退款（RocketMQ 5.x 支持任意延迟时间）
        mq.syncSendDeliverTimeMills("rp-refund", id, System.currentTimeMillis() + Duration.ofHours(24).toMillis());
        return id;
    }

    /** 返回分；-1 抢完了，-2 已抢过 */
    public long grab(String id, String uid) {
        Long amt = redis.execute(GRAB, List.of(listKey(id), usersKey(id)), uid);
        if (amt == null) return -1;
        if (amt > 0) {
            redis.expire(usersKey(id), TTL);
            mq.syncSend("rp-credit", new Credit(id, uid, amt));   // 入账服务按 (id, uid) 唯一索引幂等
        }
        return amt;
    }

    /** 还剩几个，用于展示"开"按钮，不作为能否抢到的依据 */
    public long remain(String id) {
        Long n = redis.opsForList().size(listKey(id));
        return n == null ? 0 : n;
    }

    /** 退款：把剩余金额求和退还，删除 key */
    public long refund(String id) {
        List<String> left = redis.opsForList().range(listKey(id), 0, -1);
        long sum = left == null ? 0 : left.stream().mapToLong(Long::parseLong).sum();
        redis.unlink(listKey(id));
        return sum;   // 调账户服务退给发送者
    }

    public record Credit(String rpId, String uid, long fen) {}
}
```
> 注意 `refund` 先 `LRANGE` 再删除，两步之间可能还有人抢到，导致多退。严谨做法：用 Lua 循环 `RPOP` 求和后删除，一次原子完成；或者退款前先设置一个"已过期"标记，`grab.lua` 先检查这个标记。

---

### 6.8 限流

**令牌桶 Lua（用 Redis 服务器时间，避免各实例时钟不一致）**
```lua
-- resources/lua/token_bucket.lua
-- KEYS[1]=bucket  ARGV[1]=容量 ARGV[2]=每秒速率 ARGV[3]=本次需要的令牌数
local cap  = tonumber(ARGV[1])
local rate = tonumber(ARGV[2])
local need = tonumber(ARGV[3])
local t    = redis.call('TIME')
local now  = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local b    = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(b[1]) or cap
local ts     = tonumber(b[2]) or now
tokens = math.min(cap, tokens + (now - ts) * rate / 1000)
local ok = 0
if tokens >= need then tokens = tokens - need; ok = 1 end
redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
redis.call('PEXPIRE', KEYS[1], math.ceil(cap / rate * 1000) + 1000)
return ok
```
> 7.0 以前的脚本按命令复制，`TIME` 会导致主从不一致，需要加 `redis.replicate_commands()`（5.0 起默认开启效果复制）。

**滑动窗口 Lua（精确计数，适合小阈值，比如每分钟 5 次登录）**
```lua
-- resources/lua/sliding_window.lua
-- KEYS[1]=zset ARGV[1]=窗口毫秒 ARGV[2]=上限 ARGV[3]=请求唯一id
local t   = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, now - tonumber(ARGV[1]))
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[2]) then return 0 end
redis.call('ZADD', KEYS[1], now, ARGV[3])
redis.call('PEXPIRE', KEYS[1], ARGV[1])
return 1
```

**注解 + AOP**
```java
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface RateLimit {
    String key();                 // 支持 SpEL，如 "'login:' + #uid"
    int capacity() default 10;
    int rate() default 10;        // 每秒补充令牌数
}
```

```java
@Aspect
@Component
@RequiredArgsConstructor
@Slf4j
public class RateLimitAspect {

    private final StringRedisTemplate redis;
    private static final DefaultRedisScript<Long> BUCKET = Scripts.of("lua/token_bucket.lua", Long.class);
    private final ExpressionParser parser = new SpelExpressionParser();
    private final ParameterNameDiscoverer names = new DefaultParameterNameDiscoverer();

    /** Redis 不可用时降级为单机限流 */
    private final Map<String, com.google.common.util.concurrent.RateLimiter> local = new ConcurrentHashMap<>();

    @Around("@annotation(rl)")
    public Object around(ProceedingJoinPoint pjp, RateLimit rl) throws Throwable {
        String key = "rl:" + resolve(pjp, rl.key());
        boolean pass;
        try {
            Long r = redis.execute(BUCKET, List.of(key),
                    String.valueOf(rl.capacity()), String.valueOf(rl.rate()), "1");
            pass = r != null && r == 1;
        } catch (Exception e) {
            log.warn("redis rate limit degrade: {}", key);
            pass = local.computeIfAbsent(key,
                    k -> com.google.common.util.concurrent.RateLimiter.create(rl.rate())).tryAcquire();
        }
        if (!pass) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "请求太频繁");
        return pjp.proceed();
    }

    private String resolve(ProceedingJoinPoint pjp, String spel) {
        Method m = ((MethodSignature) pjp.getSignature()).getMethod();
        var ctx = new MethodBasedEvaluationContext(null, m, pjp.getArgs(), names);
        return String.valueOf(parser.parseExpression(spel).getValue(ctx));
    }
}
```

**使用**
```java
@RateLimit(key = "'like:' + #uid", capacity = 5, rate = 2)
@PostMapping("/post/{id}/like")
public long doLike(@PathVariable long id, @RequestParam String uid) { ... }
```

---

### 6.9 延迟队列（订单超时取消）

**Lua：到期任务从 delay 移到 processing（带处理超时），保证不丢**
```lua
-- resources/lua/delay_poll.lua
-- KEYS[1]={dq:order}:delay  KEYS[2]={dq:order}:processing
-- ARGV[1]=now毫秒 ARGV[2]=批量 ARGV[3]=处理超时毫秒
local ids = redis.call('ZRANGEBYSCORE', KEYS[1], 0, ARGV[1], 'LIMIT', 0, tonumber(ARGV[2]))
for _, id in ipairs(ids) do
  redis.call('ZREM', KEYS[1], id)
  redis.call('ZADD', KEYS[2], tonumber(ARGV[1]) + tonumber(ARGV[3]), id)
end
return ids
```

```lua
-- resources/lua/delay_requeue.lua  处理超时（消费者挂了）的任务放回 delay
-- KEYS[1]=delay KEYS[2]=processing ARGV[1]=now
local ids = redis.call('ZRANGEBYSCORE', KEYS[2], 0, ARGV[1], 'LIMIT', 0, 100)
for _, id in ipairs(ids) do
  redis.call('ZREM', KEYS[2], id)
  redis.call('ZADD', KEYS[1], ARGV[1], id)
end
return #ids
```

**DelayQueue**
```java
@Component
@RequiredArgsConstructor
@Slf4j
public class OrderDelayQueue {

    private final StringRedisTemplate redis;
    private final OrderService orderService;
    private final SeckillService seckill;

    private static final String DELAY = "{dq:order}:delay";
    private static final String PROC  = "{dq:order}:processing";
    @SuppressWarnings("rawtypes")
    private static final DefaultRedisScript<List> POLL    = Scripts.of("lua/delay_poll.lua", List.class);
    private static final DefaultRedisScript<Long> REQUEUE = Scripts.of("lua/delay_requeue.lua", Long.class);

    /** 下单后调用：30 分钟后检查 */
    public void add(String orderNo, Duration delay) {
        redis.opsForZSet().add(DELAY, orderNo, System.currentTimeMillis() + delay.toMillis());
    }

    /** 支付成功可以提前移除（不移除也没关系，状态机会兜底） */
    public void remove(String orderNo) {
        redis.opsForZSet().remove(DELAY, orderNo);
    }

    @Scheduled(fixedDelay = 1000)
    @SuppressWarnings("unchecked")
    public void poll() {
        List<String> ids = redis.execute(POLL, List.of(DELAY, PROC),
                String.valueOf(System.currentTimeMillis()), "100", "60000");
        if (ids == null) return;
        for (String orderNo : ids) {
            try {
                // UPDATE orders SET status='CANCEL' WHERE order_no=? AND status='UNPAID'
                if (orderService.cancelIfUnpaid(orderNo)) {
                    var o = orderService.get(orderNo);
                    seckill.rollback(o.sku(), o.uid());   // 回补 Redis 库存
                }
                redis.opsForZSet().remove(PROC, orderNo);   // ACK
            } catch (Exception e) {
                log.error("cancel order fail {}", orderNo, e);   // 不 ACK，超时后自动放回
            }
        }
    }

    @Scheduled(fixedDelay = 10000)
    public void requeue() {
        Long n = redis.execute(REQUEUE, List.of(DELAY, PROC), String.valueOf(System.currentTimeMillis()));
        if (n != null && n > 0) log.warn("requeue {} timeout tasks", n);
    }
}
```
> 两个 key 用同一个 hash tag `{dq:order}`，Lua 才能在集群下执行。代价是整个队列都落在一个节点上；量大时按订单号取模拆成 `{dq:order:0..7}` 多个队列，每个实例轮询全部分片。

---

### 6.10 签到（连续签到）

```java
@Service
@RequiredArgsConstructor
public class SignService {

    private final StringRedisTemplate redis;

    private String key(String uid, YearMonth ym) {
        return "sign:" + uid + ":" + ym.format(DateTimeFormatter.ofPattern("yyyyMM"));
    }

    /** 签到；返回 false 表示今天已签 */
    public boolean sign(String uid, LocalDate day) {
        Boolean old = redis.opsForValue().setBit(key(uid, YearMonth.from(day)), day.getDayOfMonth() - 1, true);
        return !Boolean.TRUE.equals(old);
    }

    /** 本月签到天数 */
    public long monthCount(String uid, YearMonth ym) {
        Long n = redis.execute((RedisCallback<Long>) c ->
                c.stringCommands().bitCount(key(uid, ym).getBytes(StandardCharsets.UTF_8)));
        return n == null ? 0 : n;
    }

    /** 截至今天的连续签到天数（本月内） */
    public int continuous(String uid, LocalDate today) {
        int d = today.getDayOfMonth();
        List<Long> r = redis.opsForValue().bitField(key(uid, YearMonth.from(today)),
                BitFieldSubCommands.create()
                        .get(BitFieldSubCommands.BitFieldType.unsigned(d)).valueAt(0));
        if (r == null || r.isEmpty() || r.get(0) == null) return 0;
        long bits = r.get(0);      // 第 1 天在最高位，今天在最低位
        int cnt = 0;
        while ((bits & 1) == 1) { cnt++; bits >>>= 1; }
        return cnt;
    }
}
```
> BITFIELD 的 unsigned 最多 63 位，一个月 31 天没问题。跨月连续签到时，如果本月第 1 天就已经连续，再取上个月的位接着数。

---

### 6.11 代码亮点汇总
| 场景 | 面试可讲点 |
|---|---|
| 秒杀 | Lua 原子扣减、本地售罄标记 + Pub/Sub、MQ 失败回补、DB `num>0` 兜底 |
| 红包 | 二倍均值法用整数分、预拆后 RPOP 原子、退款需要原子化 |
| 限流 | Redis `TIME` 统一时钟、令牌桶 vs 滑动窗口、Redis 宕机降级单机 |
| 延迟队列 | processing 集合实现 ACK + 超时重投、状态机防并发、同 hash tag |
| 签到 | Bitmap 4 字节 / 月、BITFIELD 一次取整月算连续 |

### 6.12 排行榜 / 点赞代码亮点
| 代码点 | 能讲什么 |
|---|---|
| settle.lua 先 SET NX 再加分 | 幂等 + 原子性 |
| RankScore.encode | 同分先到者靠前；double 53 位精度 |
| `{rank:S35:qq1}` hash tag | Cluster 下 Lua / 多 key 必须同 slot |
| ZREMRANGEBYRANK | 只保留 Top N，避免大 key |
| friendRank 用 ZMSCORE | 读时计算 vs 写扩散 |
| 热度榜放 Lua 外 | 跨 slot 放弃强一致，换最终一致 |
| SPOP + 写绝对值 | 多实例不重复、落库幂等、失败重试 |
| Lettuce adaptive refresh | 主从切换后客户端感知新拓扑 |

---

## 七、场景题通用答题模板
1. **选数据结构**，说清时间复杂度。
2. **讲边界**：同分、幂等、原子性（Lua）。
3. **扩展到海量**：大 key 拆分、热 key、分片。
4. **说可靠性**：数据库是数据源，Redis 是视图；怎么落库、怎么重建。
5. **讲取舍**：精确 vs 近似，实时性 vs 成本。
