---
title: "系统设计面试题库：方法论 + 经典题 + 追问 + Java 实现"
date: 2026-12-03
order: 510
summary: "方法论与估算，短链、IM、Feed、秒杀、分布式 ID、限流等 12 道经典题"
kind: guide
interview: false
---

> 系统设计题没有标准答案，面试官看的是：需求澄清、容量估算、架构演进、取舍和深挖的能力。每道题按「需求 → 估算 → 接口 → 数据模型 → 架构 → 深挖追问 → 代码」展开。

---

## 一、方法论（答题框架）

### 1. 拿到一道系统设计题怎么答？

**主问：** 拿到一道系统设计题怎么答？
1. **澄清需求（3~5 分钟）**：功能需求（核心功能只挑 2~3 个）、非功能需求（QPS、延迟、可用性、一致性要求、数据量）。不要上来就画架构。
2. **容量估算**：DAU → QPS（平均和峰值，峰值一般是平均的 2~5 倍）、存储（每条大小 × 每天条数 × 保存年限）、带宽。
3. **接口设计**：几个核心 API 的入参和出参。
4. **数据模型**：表结构 / KV 结构、分片键。
5. **高层架构**：先画能跑的简单版本，再逐步演进（缓存、MQ、分库分表、CDN）。
6. **深挖瓶颈**：热点、一致性、高可用、扩展性，主动讲取舍。

### 2. 常用估算数字？

**主问：** 常用估算数字？
| 数字 | 值 |
|---|---|
| 一天秒数 | 86400 ≈ 10^5 |
| 1 亿 DAU 每人每天 10 次请求 | 10^9 / 10^5 = 1 万 QPS（平均），峰值 3~5 万 |
| 内存访问 | 100 ns |
| SSD 随机读 | 100 μs |
| 同机房网络往返 | 0.5 ms |
| 跨地域网络往返 | 30~150 ms |
| MySQL 单实例 | 写几千 TPS，简单读 1~2 万 QPS |
| Redis 单实例 | 10 万 QPS |
| Kafka 单分区 | 几十 MB/s |

### 3. 高可用、高性能、可扩展的通用手段？

**主问：** 高可用、高性能、可扩展的通用手段？
| 目标 | 手段 |
|---|---|
| 高性能 | 缓存（多级）、异步（MQ）、批量、读写分离、CDN、池化、预计算 |
| 高可用 | 冗余（多副本、多机房）、故障转移、限流熔断降级、超时重试、灰度发布 |
| 可扩展 | 无状态服务水平扩展、分库分表、服务拆分、一致性哈希 |
| 一致性 | 分布式事务（TCC / Saga / 可靠消息）、幂等、对账 |

---

## 二、经典设计题

### 题1：短链系统（TinyURL）
**1）需求**
- 长链生成短链；访问短链 302 跳转到长链；可选：自定义短链、过期时间、访问统计。
- 读多写少（100:1），跳转延迟要低。

**2）估算**
- 每天生成 1 亿条 → 写 QPS ≈ 1200；读 12 万 QPS（峰值 50 万）。
- 存 5 年：1 亿 × 365 × 5 ≈ 1800 亿条 × 500 字节 ≈ 90TB。
- 短码长度：62 进制（a-zA-Z0-9），7 位 = 62^7 ≈ 3.5 万亿，够用。

**3）接口**
```
POST /api/shorten   { longUrl, expireAt?, customCode? }  → { shortUrl }
GET  /{code}        → 302 Location: longUrl
```

**4）短码生成方案（核心）**
| 方案 | 做法 | 优缺点 |
|---|---|---|
| 哈希（MD5 / MurmurHash 取前 7 位） | 长链哈希后转 62 进制 | 同一长链生成同一短码（天然去重）；有冲突，要查库重试（加盐） |
| **自增 ID + 62 进制**（推荐） | 发号器生成全局唯一 ID，转 62 进制 | 无冲突；ID 连续可被遍历，需要混淆（ID 乘一个大质数取模、或打乱字符表） |
| 预生成随机码 | 离线生成大量随机码存池子，用时取出 | 不可预测；要维护码池 |
- **发号器**：数据库号段模式（每次取 1000 个，本地发放，双 buffer 预加载，美团 Leaf）、Redis INCR、雪花算法（太长，64 位转 62 进制有 11 位）。

**5）数据模型**
```sql
CREATE TABLE short_link (
  id         BIGINT PRIMARY KEY,
  code       VARCHAR(10) NOT NULL UNIQUE,
  long_url   VARCHAR(2048) NOT NULL,
  url_hash   CHAR(32) NOT NULL,          -- 长链 MD5，用于同一长链去重查询
  expire_at  DATETIME NULL,
  created_at DATETIME NOT NULL,
  KEY idx_hash (url_hash)
);
```
- 分库分表：按 code 哈希分片（读按 code 查），1800 亿条按单表 2000 万估需要 ~1 万张表，可以 64 库 × 128 表，或用 KV 存储（HBase / Cassandra / TiKV）。

**6）架构**
```
客户端 ─> CDN / Nginx ─> 跳转服务（无状态多实例）
                              ├─ 本地缓存（Caffeine，热点短链）
                              ├─ Redis 集群（code → longUrl）
                              ├─ 布隆过滤器（不存在的 code 直接 404，防穿透）
                              └─ 分库分表 MySQL / KV
                         生成服务 ─> 号段发号器 ─> 写库 + 写缓存
                         访问日志 ─> Kafka ─> Flink 统计 PV/UV ─> ClickHouse
```

**7）深挖追问**
- **Q：301 还是 302？** 301 永久重定向，浏览器会缓存，后续访问不经过服务器，减轻压力但无法统计访问量、无法修改目标；302 临时重定向，每次都经过服务器。要统计用 302。
- **Q：同一个长链多次生成，返回同一个短码吗？** 看需求。要去重就按 `url_hash` 查已有记录（加缓存）；不同用户、不同过期时间通常生成不同短码。
- **Q：短码会被恶意遍历吗？** 自增 ID 混淆（如 Feistel 置换或乘法逆元），使结果看起来随机且一一对应。
- **Q：热点短链（明星微博）？** 本地缓存 + Redis，热点 key 多副本；CDN 边缘缓存 302（设置较短 Cache-Control）。
- **Q：过期删除？** 读时判断过期返回 404，后台任务分批清理；Redis 设置 TTL。
- **Q：防滥用？** 生成接口限流（按 IP / 用户）、长链域名黑名单、内容安全扫描。

**8）代码：号段发号器 + 62 进制 + 混淆**
```java
public final class Base62 {
    private static final char[] CHARS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ".toCharArray();

    public static String encode(long n) {
        if (n == 0) return "0";
        StringBuilder sb = new StringBuilder();
        while (n > 0) { sb.append(CHARS[(int) (n % 62)]); n /= 62; }
        return sb.reverse().toString();
    }

    /** 乘法混淆：在 [0, 62^7) 空间内一一映射，连续 ID 变得不连续 */
    private static final long SPACE = 3_521_614_606_208L;        // 62^7
    private static final long PRIME = 1_580_030_173L;            // 与 SPACE 互质
    public static String obfuscate(long id) {
        long x = BigInteger.valueOf(id).multiply(BigInteger.valueOf(PRIME))
                .mod(BigInteger.valueOf(SPACE)).longValue();      // id * PRIME mod 62^7，互质保证一一映射
        String s = encode(x);
        return "0".repeat(Math.max(0, 7 - s.length())) + s;      // 补齐 7 位
    }
}

/** 号段发号器：数据库 UPDATE id_segment SET max_id = max_id + step WHERE biz = ? */
@Component
@RequiredArgsConstructor
public class SegmentIdGenerator {
    private final SegmentMapper mapper;
    private static final int STEP = 10000;
    private long current = 0, max = 0;

    public synchronized long next() {
        if (current >= max) {
            long newMax = mapper.allocate("short_link", STEP);   // 事务内 UPDATE + SELECT，返回新的 max_id
            current = newMax - STEP;
            max = newMax;
        }
        return ++current;
    }
}
```
> 生产版本加双 buffer：当前号段用到 20% 时异步加载下一段，避免取号段时阻塞（美团 Leaf-segment）。`obfuscate` 里大数相乘可能溢出 long，实际实现用 `BigInteger` 或选择保证 `id * PRIME < 2^63` 的参数。

```java
@RestController
@RequiredArgsConstructor
public class ShortLinkController {
    private final ShortLinkService svc;

    @PostMapping("/api/shorten")
    public Map<String, String> shorten(@RequestBody Map<String, String> req) {
        return Map.of("shortUrl", "https://t.cn/" + svc.create(req.get("longUrl")));
    }

    @GetMapping("/{code:[0-9a-zA-Z]{7}}")
    public ResponseEntity<Void> redirect(@PathVariable String code) {
        String url = svc.resolve(code);                               // 本地缓存 → 布隆 → Redis → DB
        if (url == null) return ResponseEntity.notFound().build();
        return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(url)).build();
    }
}

@Service
@RequiredArgsConstructor
public class ShortLinkService {
    private final SegmentIdGenerator ids;
    private final ShortLinkMapper mapper;
    private final StringRedisTemplate redis;
    private final RBloomFilter<String> bloom;                         // Redisson 布隆过滤器
    private final Cache<String, String> local = Caffeine.newBuilder()
            .maximumSize(100_000).expireAfterWrite(Duration.ofMinutes(5)).build();

    public String create(String longUrl) {
        String code = Base62.obfuscate(ids.next());
        mapper.insert(code, longUrl, DigestUtils.md5DigestAsHex(longUrl.getBytes(StandardCharsets.UTF_8)));
        redis.opsForValue().set("sl:" + code, longUrl, Duration.ofDays(7));
        bloom.add(code);
        return code;
    }

    public String resolve(String code) {
        return local.get(code, c -> {
            if (!bloom.contains(c)) return null;                      // 一定不存在
            String v = redis.opsForValue().get("sl:" + c);
            if (v != null) return v;
            v = mapper.findLongUrl(c);
            if (v != null) redis.opsForValue().set("sl:" + c, v, Duration.ofDays(7));
            else redis.opsForValue().set("sl:" + c, "", Duration.ofMinutes(1));   // 布隆误判时缓存空值
            return v == null || v.isEmpty() ? null : v;
        });
    }
}
```

---

### 题2：IM 即时通讯系统（微信、钉钉）
**1）需求**：单聊、群聊（500 人）、消息必达不丢不重、有序、离线消息、多端同步、已读未读。

**2）估算**：DAU 1 亿，人均每天发 50 条 → 50 亿条 / 天 ≈ 6 万 QPS（峰值 20 万）；在线长连接 3000 万，单机 50 万连接需要约 60 台网关。

**3）架构**
```
客户端 ──长连接──> 接入网关（Netty，无业务，只管连接）
                     │  uid → 网关节点 路由存 Redis
                     ▼
                  逻辑服务（消息、会话、群组、用户在线状态）──> MQ ──> 存储服务
                     │                                              ├─ 消息表（按会话 ID 分片）
                     ▼                                              └─ 用户收件箱 / 同步序号
                  推送：查路由 → 目标网关 → 下发；离线 → APNs / 厂商推送
```

**4）核心设计**
- **消息 ID 和顺序**：每个会话一个单调递增序号（`seq`，Redis INCR `conv:{id}:seq`），客户端按 seq 排序、检测空洞。
- **可靠投递（不丢）**：
  1. 客户端发消息带 `clientMsgId`（客户端生成的 UUID，用于去重）；
  2. 服务端落库成功后返回 ACK（含 seq），客户端收不到 ACK 就重发；
  3. 服务端推送给接收方后等待接收方 ACK，超时重推；
  4. 接收方按 seq 去重。
- **离线消息 / 多端同步**：采用**拉模式**：每个用户维护每个会话的已同步 seq，上线或收到"有新消息"通知后，拉取 `seq > 本地最大 seq` 的消息。推送只发轻量通知（或消息本身作为加速），以拉为准。
- **群聊写扩散 vs 读扩散**：
  - 写扩散：每条消息写到每个成员的收件箱，读快、写放大 500 倍；
  - 读扩散：消息只写一份到群会话，成员拉取群会话的消息，写快、读时合并多个会话。
  - 实践：单聊和小群写扩散；大群读扩散。
- **已读未读**：单聊记录对方已读到的 seq；群聊已读回执是 O(N) 的，大群不做或只给发送者异步统计。

**5）深挖追问**
- **Q：消息存储选型？** 消息写多读少、按会话时间顺序查询：HBase / Cassandra（rowkey = 会话ID + seq）、或 MySQL 按会话 ID 分库分表 + 冷热分离。
- **Q：网关和逻辑服务为什么分开？** 网关维持长连接，要稳定、少发版；业务逻辑经常变更。分开后业务发版不会断连接。
- **Q：怎么判断用户在线？** 网关心跳续期 Redis 路由 TTL；路由不存在即离线，走离线推送。
- **Q：消息风暴（大群里所有人同时说话）？** 群消息合并推送、限流发言频率、大群只推送通知不推送内容。

**6）代码：消息发送（幂等 + 会话序号 + 异步推送）**
```java
public record SendReq(String clientMsgId, String from, String convId, String content) {}
public record MsgAck(String clientMsgId, long seq, long serverTime) {}

@Service
@RequiredArgsConstructor
public class MessageService {
    private final StringRedisTemplate redis;
    private final MessageMapper mapper;                // message(conv_id, seq, client_msg_id, from_uid, content, ts)
    private final RocketMQTemplate mq;

    public MsgAck send(SendReq r) {
        // 1. 客户端重发去重：clientMsgId → seq，24 小时
        String dedupKey = "im:dedup:" + r.from() + ":" + r.clientMsgId();
        String existed = redis.opsForValue().get(dedupKey);
        if (existed != null) return new MsgAck(r.clientMsgId(), Long.parseLong(existed), System.currentTimeMillis());

        // 2. 会话内单调递增序号
        long seq = redis.opsForValue().increment("im:conv:" + r.convId() + ":seq");
        long now = System.currentTimeMillis();

        // 3. 落库（conv_id + seq 唯一索引；from_uid + client_msg_id 唯一索引兜底去重）
        try {
            mapper.insert(r.convId(), seq, r.clientMsgId(), r.from(), r.content(), now);
        } catch (DuplicateKeyException e) {
            long old = mapper.findSeq(r.from(), r.clientMsgId());
            return new MsgAck(r.clientMsgId(), old, now);
        }
        redis.opsForValue().set(dedupKey, String.valueOf(seq), Duration.ofHours(24));

        // 4. 异步推送给会话成员（按会话 ID 顺序发送保证同一会话有序）
        mq.syncSendOrderly("im-push", Map.of("convId", r.convId(), "seq", seq), r.convId());
        return new MsgAck(r.clientMsgId(), seq, now);
    }

    /** 客户端同步：拉取 seq 之后的消息 */
    public List<Message> sync(String convId, long afterSeq, int limit) {
        return mapper.listAfter(convId, afterSeq, Math.min(limit, 200));
    }
}
```

---

### 题3：Feed 流 / 朋友圈 / 微博时间线
**1）需求**：发布动态、查看关注的人的动态（按时间倒序）、点赞评论、分页。

**2）三种模式**
| 模式 | 写 | 读 | 适合 |
|---|---|---|---|
| 推（写扩散） | 发帖写入所有粉丝收件箱 | 读自己收件箱，极快 | 粉丝少（朋友圈，好友上限 5000） |
| 拉（读扩散） | 只写自己发件箱 | 拉所有关注的人发件箱合并排序 | 关注少、大 V 多 |
| **推拉结合**（微博） | 普通用户推给粉丝；大 V 只写发件箱 | 读收件箱 + 拉关注的大 V 发件箱，合并 | 有大 V 的社交平台 |

**3）数据结构（Redis）**
- 发件箱 `outbox:{uid}`：ZSet，score = 发帖时间，member = postId，保留最近 1000 条。
- 收件箱 `inbox:{uid}`：ZSet，同上，保留最近 1000 条。
- 动态内容 `post:{id}`：Hash 或缓存 JSON；关注列表、粉丝列表存数据库 + 缓存。

**4）深挖追问**
- **Q：大 V 1000 万粉丝发帖，推模式怎么办？** 写扩散 1000 万次不可接受。大 V（粉丝 > 10 万）不推，粉丝读时拉取；或只推给活跃粉丝（最近 7 天登录），不活跃的上线时拉。
- **Q：分页？** 用时间戳游标：`ZREVRANGEBYSCORE inbox (lastScore -inf LIMIT 0 20`；推拉合并时对每个来源各取 20 条再归并。
- **Q：取关后收件箱里的旧动态？** 异步清理该用户的动态（`ZREM`），或读时过滤关注关系。
- **Q：删除动态？** 标记删除，读时过滤（不去扫所有粉丝收件箱）。
- **Q：收件箱数据丢了？** 收件箱是可重建的派生数据：从关注列表的发件箱重新聚合。

**5）代码：推拉结合**
```java
@Service
@RequiredArgsConstructor
public class FeedService {
    private final StringRedisTemplate redis;
    private final FollowService follow;
    private final ThreadPoolExecutor fanoutPool;
    private static final long BIG_V = 100_000;
    private static final int KEEP = 1000;

    public void publish(String uid, long postId, long ts) {
        String pid = String.valueOf(postId);
        redis.opsForZSet().add("outbox:" + uid, pid, ts);
        redis.opsForZSet().removeRange("outbox:" + uid, 0, -(KEEP + 1));
        if (follow.fansCount(uid) >= BIG_V) return;                  // 大 V 不推，粉丝读时拉

        fanoutPool.execute(() -> {                                    // 生产上走 MQ，按粉丝分批
            for (List<String> batch : follow.activeFansBatches(uid, 500)) {
                redis.executePipelined((RedisCallback<Object>) c -> {
                    for (String fan : batch) {
                        byte[] k = ("inbox:" + fan).getBytes(StandardCharsets.UTF_8);
                        c.zSetCommands().zAdd(k, ts, pid.getBytes(StandardCharsets.UTF_8));
                        c.zSetCommands().zRemRange(k, 0, -(KEEP + 1));
                    }
                    return null;
                });
            }
        });
    }

    /** 读时间线：收件箱 + 关注的大 V 发件箱，按时间归并 */
    public List<Long> timeline(String uid, double maxScoreExclusive, int size) {
        List<ZSetOperations.TypedTuple<String>> all = new ArrayList<>();
        all.addAll(fetch("inbox:" + uid, maxScoreExclusive, size));
        for (String v : follow.followingBigV(uid)) all.addAll(fetch("outbox:" + v, maxScoreExclusive, size));
        return all.stream()
                .sorted(Comparator.comparingDouble((ZSetOperations.TypedTuple<String> t) -> t.getScore()).reversed())
                .map(ZSetOperations.TypedTuple::getValue).distinct().limit(size)
                .map(Long::parseLong).toList();
    }

    /** 取 score < max 的最新 size 条（时间戳是整数毫秒，max - 1 即"小于"） */
    private Set<ZSetOperations.TypedTuple<String>> fetch(String key, double max, int size) {
        var r = redis.opsForZSet().reverseRangeByScoreWithScores(key, Double.NEGATIVE_INFINITY, max - 1, 0, size);
        return r == null ? Set.of() : r;
    }
}
```
> 第一页传 `maxScoreExclusive = Double.MAX_VALUE`，下一页传上一页最后一条的时间戳。

---

### 题4：秒杀系统
**1）需求**：1 万件库存、100 万人在活动开始瞬间抢购；不超卖、不少卖、一人一件；系统不能被打垮。

**2）设计原则：层层过滤，把请求挡在越前面越好**
```
用户 ─> 前端：按钮置灰到点开放、答题/验证码（拉平峰值）、随机延迟提交
     ─> CDN：活动页静态化
     ─> 网关：限流（令牌桶，只放进库存 × N 的请求）、黑名单、风控
     ─> 秒杀服务：本地售罄标记 → Redis Lua 扣库存 + 一人一单
     ─> MQ：异步下单（削峰）
     ─> 订单服务：数据库扣库存（stock > 0）+ 唯一索引
     ─> 支付超时：延迟消息取消订单，回补库存
```

**3）深挖追问**
- **Q：为什么独立部署秒杀服务？** 隔离：秒杀流量不影响正常交易；可以单独扩容、单独降级。
- **Q：秒杀链接提前暴露被脚本刷？** 动态秒杀地址：到点后接口才返回带签名的 token（`md5(uid + skuId + salt)`），下单时校验。
- **Q：Redis 扣完库存、MQ 发送失败？** 立即回补；或者事务消息。
- **Q：怎么防黄牛？** 实名、风控（设备指纹、行为分析）、限购、答题。
- **Q：怎么压测？** 全链路压测（影子库、流量打标），提前预热缓存，演练降级预案。

（Redis Lua 和 Java 实现见 Redis 题库 6.6，这里不重复）

---

### 题5：分布式 ID 生成器
| 方案 | 优点 | 缺点 |
|---|---|---|
| UUID | 本地生成、简单 | 36 字符太长、无序（B+ 树页分裂） |
| 数据库自增 | 简单、有序 | 单点、性能低；多主可以设步长 |
| 号段模式（Leaf-segment） | 高性能、趋势递增 | 依赖数据库；ID 连续可被推测 |
| Redis INCR | 快 | 持久化和主从切换可能重复 |
| **雪花算法** | 本地生成、趋势递增、高性能 | 依赖时钟（回拨问题）、需要分配机器 ID |

**雪花算法结构（64 位）**：1 位符号 + 41 位毫秒时间戳（约 69 年）+ 10 位机器 ID（1024 台）+ 12 位序列号（每毫秒 4096 个）。

- **追问：时钟回拨怎么办？** 回拨几毫秒：等待追上；回拨较大：报错或切换备用机器 ID；或者不依赖系统时间，用"启动时间 + 自增毫秒"逻辑时钟（百度 UidGenerator 借用未来时间）。
- **追问：机器 ID 怎么分配？** 启动时从 ZooKeeper / Redis / 数据库注册获取（K8s 里 Pod 重建 IP 变化，不能用 IP 计算）。

```java
public class Snowflake {
    private static final long EPOCH = 1735660800000L;     // 2025-01-01
    private static final int WORKER_BITS = 10, SEQ_BITS = 12;
    private static final long MAX_SEQ = (1L << SEQ_BITS) - 1;
    private final long workerId;
    private long lastTs = -1, seq = 0;

    public Snowflake(long workerId) {
        if (workerId < 0 || workerId >= (1L << WORKER_BITS)) throw new IllegalArgumentException("workerId");
        this.workerId = workerId;
    }

    public synchronized long nextId() {
        long ts = System.currentTimeMillis();
        if (ts < lastTs) {
            long offset = lastTs - ts;
            if (offset <= 5) {                                  // 小回拨：等待
                try { Thread.sleep(offset << 1); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                ts = System.currentTimeMillis();
                if (ts < lastTs) throw new IllegalStateException("clock moved backwards");
            } else {
                throw new IllegalStateException("clock moved backwards " + offset + "ms");
            }
        }
        if (ts == lastTs) {
            seq = (seq + 1) & MAX_SEQ;
            if (seq == 0) {                                     // 本毫秒用完，等下一毫秒
                while ((ts = System.currentTimeMillis()) <= lastTs) Thread.onSpinWait();
            }
        } else {
            seq = ThreadLocalRandom.current().nextInt(2);       // 低并发时避免末位总是 0（分表取模倾斜）
        }
        lastTs = ts;
        return ((ts - EPOCH) << (WORKER_BITS + SEQ_BITS)) | (workerId << SEQ_BITS) | seq;
    }
}
```

---

### 题6：分布式限流系统（API 网关限流）
- **需求**：按用户、IP、接口多维度限流；集群总 QPS 精确；低延迟（< 1ms 额外开销）。
- **方案**：
  - 单机限流（Guava / Sentinel 本地），按实例数平分阈值：简单，实例数变化时不准；
  - 集中式（Redis + Lua 令牌桶）：精确，每次请求多一次 Redis 调用；
  - **混合**：本地预取令牌（每次从 Redis 批量拿 100 个），平衡精确和性能。
- **追问：Redis 挂了？** 降级为本地限流，不能因为限流组件故障导致全部请求失败（fail-open）。
- **追问：热点参数限流（某个商品 ID 被刷）？** Sentinel 热点参数规则：统计参数值的 Top N（LRU），对热点值单独限流。

（令牌桶 Lua 和注解 AOP 实现见 Redis 题库 6.8）

---

### 题7：排行榜 / 点赞 / 计数系统
- 实时排行榜：Redis ZSet（见 Redis 题库场景 1）。
- 计数系统（微博转发、评论、点赞数，千亿级）：
  - 写：Redis 计数 + 异步合并落库；
  - 存储优化：自研计数存储（Key 是 ID，Value 是多个计数压缩存储），冷数据下沉到 SSD；
  - 热点：本地聚合后批量写。
- **追问：计数要求绝对准确吗？** 展示类计数允许短暂误差，定期对账修正；金额类不允许，必须走数据库事务。

---

### 题8：分布式定时任务 / 延迟任务调度系统
- **需求**：百万级定时任务、秒级精度、不重复不遗漏、可扩展。
- **方案**：
  - 任务存储：MySQL（任务表，`next_fire_time` 索引）；
  - 调度：分片调度（每个调度节点负责一部分任务，按任务 ID 哈希），节点加载未来 1 分钟要执行的任务放入**时间轮**；
  - 执行：投递到 MQ，执行器消费，执行结果回写；
  - 高可用：节点心跳，宕机后分片重新分配（ZK / Redis 注册）。
- **追问：怎么保证不重复执行？** 抢占：`UPDATE task SET status='RUNNING', version=version+1 WHERE id=? AND version=?`；执行器幂等。
- **参考**：XXL-JOB（中心化调度 + 数据库锁）、ElasticJob（ZK 分片）。

---

### 题9：开放平台 API 网关 / 接口鉴权
- **签名鉴权**：`sign = HMAC-SHA256(appSecret, method + path + sortedParams + timestamp + nonce)`。
- **防重放**：timestamp 5 分钟内有效 + nonce 在 Redis `SET NX EX 300` 去重。
- **其他**：限流配额（按 appKey）、IP 白名单、调用量统计计费、灰度路由。

```java
public boolean verify(HttpServletRequest req, String body) {
    String appKey = req.getHeader("X-App-Key");
    long ts = Long.parseLong(req.getHeader("X-Timestamp"));
    String nonce = req.getHeader("X-Nonce");
    String sign = req.getHeader("X-Sign");

    if (Math.abs(System.currentTimeMillis() - ts) > 300_000) return false;                 // 5 分钟窗口
    if (!Boolean.TRUE.equals(redis.opsForValue().setIfAbsent("nonce:" + appKey + ":" + nonce, "1", Duration.ofMinutes(5))))
        return false;                                                                         // 重放

    String secret = appService.secretOf(appKey);
    String toSign = req.getMethod() + "\n" + req.getRequestURI() + "\n" + sortedQuery(req) + "\n" + ts + "\n" + nonce + "\n" + body;
    String expect = HexFormat.of().formatHex(hmacSha256(secret, toSign));
    return MessageDigest.isEqual(expect.getBytes(StandardCharsets.UTF_8), sign.getBytes(StandardCharsets.UTF_8));   // 常量时间比较，防时序攻击
}
```

---

### 题10：附近的人 / 外卖派单 / 打车
- **位置存储**：Redis GEO（GeoHash + ZSet）、ES geo_point、或 GeoHash 分格子自建索引。
- **附近查询**：GeoHash 前缀匹配当前格子 + 周围 8 个格子，再精确算距离过滤（解决边界问题）。
- **打车派单**：司机每 3~5 秒上报位置（写多：按城市分片，只存内存）；乘客下单后搜索附近 3km 空闲司机，按距离、评分、接单率打分，推送给 Top N 司机抢单或直接派单；用分布式锁锁定司机防止一个司机被派两单。
- **追问：位置写入 QPS 百万？** 不落库，只更新内存 / Redis；轨迹数据走 Kafka 异步入时序库；按城市拆集群。

---

### 题11：评论系统（盖楼、热评）
- 数据模型：`comment(id, subject_id, root_id, parent_id, uid, content, like_count, created_at)`，两级结构（根评论 + 楼中楼），楼中楼只展示前 3 条。
- 按 subject_id 分片；根评论按时间或热度（点赞数 + 时间衰减）分页，热评列表用 Redis ZSet。
- 敏感词过滤（DFA / AC 自动机）、审核异步化。
- 计数（评论数、楼中楼数）走计数服务。

---

### 题12：文件上传 / 网盘（大文件、秒传、断点续传）
- **秒传**：客户端计算文件哈希（MD5 / SHA-256），服务端已存在相同哈希的文件就直接引用（文件元数据和物理存储分离，引用计数）。
- **分片上传 / 断点续传**：文件切成 5MB 分片，每片独立上传并记录已完成分片（Redis Set 或数据库），断线后查询已完成分片继续；全部完成后合并（对象存储的 Multipart Upload）。
- **直传对象存储**：服务端签发预签名 URL，客户端直接上传 S3 / OSS，不经过应用服务器带宽。
- **追问：哈希碰撞？** 用 SHA-256 碰撞概率可忽略；可以再比对文件大小和抽样内容。

---

## 三、答题模板（每道题都按这个讲）
1. **需求澄清**：功能 2~3 个，非功能：QPS、延迟、一致性、可用性。
2. **估算**：QPS、存储、带宽，得出"单机扛不住，需要分布式"的结论。
3. **接口 + 数据模型**：核心 API、表结构、分片键。
4. **架构**：先简单版，再加缓存、MQ、分片、CDN。
5. **深挖**：热点、一致性、高可用、扩展性、成本；每个决定都说出取舍。

---

## 四、常见追问速答
| 问题 | 回答要点 |
|---|---|
| 怎么保证高可用？ | 无状态多实例 + 负载均衡，数据多副本，多机房，限流熔断降级，监控告警 |
| 缓存和数据库一致性？ | Cache Aside，先更新库再删缓存，删除失败重试或 binlog 异步删 |
| 怎么扩容？ | 无状态服务加机器；数据层提前规划分片，2 的幂次扩容或一致性哈希 |
| 热点问题？ | 本地缓存、热 key 多副本、请求合并、拆分计数 |
| 数据一致性要求高？ | TCC、事务消息、对账、幂等 |
| 怎么监控？ | 指标（Prometheus）、日志（ELK）、链路追踪（SkyWalking）、业务大盘 |
| 怎么做降级？ | 开关（配置中心），区分核心和非核心链路，返回兜底数据 |
