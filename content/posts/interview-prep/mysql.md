---
title: "MySQL 面试题库：原理 + 主从搭建 + 场景设计 + Java 实现"
date: 2026-12-03
order: 120
summary: "B+ 树与索引失效、三大日志与两阶段提交、MVCC 与锁、主从与分库分表，超卖、转账、大表 DDL 场景"
kind: qa
---

> 结构：主问 → 追问 → 答案。以 MySQL 8.0 + InnoDB 为准。

---

## 一、索引

### 1. InnoDB 为什么用 B+ 树做索引？（中级）

**主问：** InnoDB 为什么用 B+ 树做索引？
**答**：
- 磁盘 IO 是瓶颈，B+ 树矮胖：非叶子节点只存键和指针，一个 16KB 页能放上千个键，3 层就能存约 2000 万行（1170 × 1170 × 16），一次查询最多 3 次 IO（根节点常驻内存，通常 1~2 次）。
- 数据只在叶子节点，叶子节点之间双向链表相连，范围查询和排序只需顺序遍历。
- **追问：为什么不用 B 树？** B 树非叶子节点也存数据，一页放的键少，树更高；范围查询要中序遍历回溯。
- **追问：为什么不用哈希？** 哈希只支持等值查询，不支持范围、排序、最左前缀。InnoDB 有"自适应哈希索引"，自动对热点页建哈希，用户不能手动建。
- **追问：为什么不用红黑树 / 跳表？** 二叉树太高，IO 次数多；跳表层数也高、节点分散不利于按页读取。Redis 在内存里所以选跳表。

### 2. 聚簇索引和二级索引？回表、覆盖索引？（初级）

**主问：** 聚簇索引和二级索引？回表、覆盖索引？
**答**：
- **聚簇索引**：主键索引的叶子节点存整行数据，一张表只有一个。没有主键就用第一个非空唯一索引，再没有就用隐藏的 6 字节 row_id。
- **二级索引**：叶子节点存索引列 + 主键值。
- **回表**：通过二级索引查到主键，再去聚簇索引取整行。
- **覆盖索引**：查询的列都在二级索引里，不需要回表（Extra 显示 `Using index`）。
- **追问：主键为什么推荐自增？** 顺序插入只在最右页追加，不会页分裂；UUID 随机插入导致频繁页分裂、空间碎片、写放大。而且二级索引都存主键，主键越短越省空间。
- **追问：分布式场景用什么主键？** 雪花算法（趋势递增的 long），既全局唯一又基本有序。
- **追问：索引下推（ICP）？** 5.6 引入。联合索引 `(name, age)` 查 `name LIKE '张%' AND age = 20`，没有 ICP 时按 name 匹配后逐条回表再判断 age；有 ICP 时在存储引擎层先用索引里的 age 过滤，减少回表（Extra：`Using index condition`）。

### 3. 联合索引最左前缀原则？（中级）

**主问：** 联合索引最左前缀原则？
**答**：联合索引 `(a, b, c)` 先按 a 排序，a 相同按 b，再按 c。所以必须从最左列开始用：`a`、`a,b`、`a,b,c` 能用；`b`、`b,c` 不能用（8.0.13 起有 Skip Scan，a 区分度低时可以跳跃扫描，但不要依赖）。
- **追问：`a = 1 AND b > 2 AND c = 3` 能用到几列？** a、b 能用；b 是范围查询，之后的 c 在 b 的范围内无序，不能用于定位（但可以被索引下推过滤）。`>=`、`BETWEEN`、`LIKE 'x%'` 遇到等值边界时 8.0 也能部分利用。
- **追问：`WHERE b = 1 AND a = 2` 能用吗？** 能，优化器会调整顺序。
- **追问：联合索引列顺序怎么排？** 等值查询的列在前、范围在后；区分度高的在前；考虑排序和分组（`ORDER BY` 列放在等值列之后可以避免 filesort）。

### 4. 索引失效的场景？（中级）

**主问：** 索引失效的场景？
| 场景 | 例子 | 原因 |
|---|---|---|
| 对索引列用函数或运算 | `WHERE DATE(create_time) = '2026-11-28'` | 改成范围 `>= '2026-11-28' AND < '2026-11-29'` |
| 隐式类型转换 | `phone` 是 varchar，`WHERE phone = 138xxx` | 字符串和数字比较时会把字符串转数字，相当于用了函数 |
| 左模糊 | `LIKE '%abc'` | B+ 树按前缀有序 |
| 不满足最左前缀 | 联合索引 `(a,b)` 只查 b | |
| OR 一边没索引 | `a = 1 OR d = 2` | 要么全表，要么 index merge |
| 字符集不同的关联 | utf8 和 utf8mb4 表 join | 隐式转换 |
| 优化器认为全表更快 | 区分度低、回表量大（一般超过约 20~30%） | 基于成本 |
- **追问：`!=`、`IS NULL`、`NOT IN` 一定失效吗？** 不一定，取决于成本估算，`IS NULL` 通常可以用索引。
- **追问：怎么确认？** `EXPLAIN` 看 `type`（const > eq_ref > ref > range > index > ALL）、`key`、`rows`、`Extra`（Using filesort、Using temporary 要优化）；8.0 用 `EXPLAIN ANALYZE` 看实际执行耗时；`optimizer_trace` 看为什么选这个索引。

---

## 二、事务与锁

### 5. 事务的 ACID 是怎么实现的？（初级）

**主问：** 事务的 ACID 是怎么实现的？
| 特性 | 实现 |
|---|---|
| 原子性 | undo log：记录反向操作，回滚时用 |
| 持久性 | redo log：WAL，先写日志再写数据页，崩溃后重放 |
| 隔离性 | MVCC + 锁 |
| 一致性 | 由上面三者共同保证，加上约束 |

### 6. redo log、undo log、binlog 区别？两阶段提交？（高级）

**主问：** redo log、undo log、binlog 区别？两阶段提交？
| | redo log | undo log | binlog |
|---|---|---|---|
| 层级 | InnoDB 引擎 | InnoDB 引擎 | Server 层，所有引擎 |
| 内容 | 物理日志（某页某偏移改成什么） | 逻辑日志（反向操作） | 逻辑日志（SQL 或行变更） |
| 写法 | 循环写，固定大小 | 随事务产生 | 追加写 |
| 用途 | 崩溃恢复 | 回滚、MVCC | 主从复制、数据恢复 |

**两阶段提交**：
1. 写 redo log，状态 prepare；
2. 写 binlog；
3. redo log 改为 commit。

崩溃恢复时：redo 是 commit 直接提交；redo 是 prepare 就看 binlog 是否完整，完整则提交、不完整则回滚。保证 redo 和 binlog 一致，否则主从数据会不一致。
- **追问：`innodb_flush_log_at_trx_commit` 和 `sync_binlog`？** 双 1 配置最安全：每次提交都 fsync redo 和 binlog。`flush_log_at_trx_commit=2` 写 OS 缓存，每秒刷盘，MySQL 崩溃不丢、操作系统崩溃丢 1 秒。
- **追问：为什么有了 redo 还要写数据页？** redo 是循环写，空间有限；checkpoint 推进前脏页必须刷到磁盘。
- **追问：WAL 为什么快？** 日志顺序写，数据页随机写；先写日志、数据页由后台慢慢刷。
- **追问：双写缓冲（doublewrite）解决什么？** 16KB 页写到一半崩溃（部分写），redo 无法在损坏的页上重放，所以先把页写到双写区再写数据文件。

### 7. 隔离级别和 MVCC？（高级）

**主问：** 隔离级别和 MVCC？
| 隔离级别 | 脏读 | 不可重复读 | 幻读 |
|---|---|---|---|
| 读未提交 | 有 | 有 | 有 |
| 读已提交 RC | 无 | 有 | 有 |
| 可重复读 RR（默认） | 无 | 无 | 快照读无，当前读靠间隙锁 |
| 串行化 | 无 | 无 | 无 |

**MVCC 原理**：
- 每行有隐藏列 `trx_id`（最后修改的事务 ID）和 `roll_pointer`（指向 undo log 中的旧版本），旧版本串成版本链。
- **ReadView**：`m_ids`（创建时活跃的事务）、`min_trx_id`、`max_trx_id`（下一个要分配的 ID）、`creator_trx_id`。
- 可见性判断：`trx_id < min_trx_id` 可见；`>= max_trx_id` 不可见；在 m_ids 中不可见（未提交），否则可见；不可见就沿版本链往前找。
- **RC 和 RR 的区别**：RC 每次 SELECT 生成新 ReadView；RR 只在事务第一次 SELECT 时生成，后面复用。
- **追问：RR 能完全解决幻读吗？** 不能完全。快照读靠 MVCC 不会幻读；当前读（`SELECT ... FOR UPDATE`、UPDATE）靠临键锁。但"先快照读、再 UPDATE 了别的事务新插入的行、再快照读"会看到新行（因为 UPDATE 后那行的 trx_id 变成自己的）。
- **追问：为什么很多公司用 RC？** 并发更高（没有间隙锁、死锁少），binlog 用 row 格式就不会有主从不一致问题；不可重复读在多数业务里可以接受。

### 8. InnoDB 有哪些锁？（高级）

**主问：** InnoDB 有哪些锁？
- **行锁**：记录锁（Record）、间隙锁（Gap，锁区间不含记录，防插入）、临键锁（Next-Key = 记录 + 前面的间隙，RR 下默认加锁单位）。
- **表级**：意向锁（IS/IX，快速判断表里有没有行锁）、自增锁、元数据锁 MDL。
- **加锁规则（RR）**：唯一索引等值查询命中记录 → 退化成记录锁；未命中 → 间隙锁；非唯一索引 → 临键锁 + 间隙锁；**没有走索引 → 全表所有记录加锁（相当于锁表）**。
- **追问：行锁锁的是什么？** 锁的是索引。所以 UPDATE 的 WHERE 条件没有索引，会锁全表，这是线上事故高发点。
- **追问：MDL 锁导致的事故？** 有长事务或慢查询在读表时执行 `ALTER TABLE`，DDL 等待 MDL 写锁，后面所有对这张表的查询都被阻塞，表"卡死"。解决：DDL 前检查长事务，设置 `lock_wait_timeout`，用 gh-ost / pt-osc 或 8.0 的 Online DDL（`ALGORITHM=INSTANT` 加列）。

### 9. 死锁怎么排查和避免？（高级）

**主问：** 死锁怎么排查和避免？
- **排查**：`SHOW ENGINE INNODB STATUS` 看 `LATEST DETECTED DEADLOCK`；开启 `innodb_print_all_deadlocks` 记录到错误日志。InnoDB 自动检测死锁，回滚代价小的事务。
- **典型例子**：事务 A 按 1、2 顺序更新，B 按 2、1 顺序更新；或两个事务在同一个间隙加了间隙锁后都要插入（间隙锁之间不冲突，但插入意向锁和间隙锁冲突）。
- **避免**：固定加锁顺序（按 ID 排序后批量更新）、缩小事务、走索引、降为 RC、业务重试。

---

## 三、性能与架构

### 10. 慢 SQL 怎么优化？（中级）

**主问：** 慢 SQL 怎么优化？
1. 开慢日志 `slow_query_log`、`long_query_time=1`，`pt-query-digest` 分析 Top SQL。
2. `EXPLAIN` 看执行计划，加合适索引、避免失效。
3. SQL 改写：避免 `SELECT *`、大 IN 拆分、子查询改 join、`COUNT(*)`（走最小的二级索引）。
4. **深分页**：`LIMIT 1000000, 10` 要扫描 100 万行再丢弃。改成：
   - 游标：`WHERE id > 上次最大 id ORDER BY id LIMIT 10`；
   - 延迟关联：`SELECT t.* FROM t JOIN (SELECT id FROM t WHERE ... ORDER BY id LIMIT 1000000, 10) x USING(id)`（子查询走覆盖索引）。
5. 表结构：大字段拆表、冷热分离、合适的字段类型。
6. 架构：读写分离、缓存、分库分表、ES 做复杂查询。

### 11. COUNT(*)、COUNT(1)、COUNT(列) 区别？（初级）

**主问：** COUNT(*)、COUNT(1)、COUNT(列) 区别？
`COUNT(*)` 和 `COUNT(1)` 一样，统计行数，优化器选最小的索引；`COUNT(列)` 不统计 NULL。InnoDB 因为 MVCC 不同事务看到的行数不同，不能像 MyISAM 存总行数，大表 COUNT 慢，可以用 Redis 计数或汇总表。

### 12. 主从复制原理？延迟怎么办？（高级）

**主问：** 主从复制原理？延迟怎么办？
**原理**：主库写 binlog → 从库 IO 线程拉取写入 relay log → SQL 线程重放（5.7+ 多线程并行复制，按组提交或 WRITESET 并行）。
- **复制方式**：异步（默认，主库宕机可能丢）、半同步（至少一个从库收到 relay log 才返回，`after_sync` 无损）、组复制 MGR（Paxos，强一致）。
- **binlog 格式**：statement（可能主从不一致，如 `NOW()`、`LIMIT` 无序）、row（记录行变更，安全，体积大）、mixed。推荐 row。
- **延迟原因**：大事务（一次删除 100 万行）、从库配置低、从库有慢查询、单线程重放。
- **读写分离下延迟怎么处理？**
  - 写后立刻读的请求强制走主库（比如注解或 ThreadLocal 标记）；
  - 写完记录 GTID，读从库前等 `WAIT_FOR_EXECUTED_GTID_SET`；
  - 关键业务读主库，非关键接受延迟；
  - 拆大事务、开并行复制。

### 13. 分库分表？（高级）

**主问：** 分库分表？
- **什么时候分**：单表 2000 万行左右（或 B+ 树超过 3 层、单表数据 > 10GB）考虑分表；并发连接、写入瓶颈考虑分库。先考虑归档、读写分离、缓存。
- **垂直拆分**：按业务拆库；大字段拆表。**水平拆分**：按分片键哈希或范围。
- **分片键选择**：查询最多的维度，比如订单按 user_id（用户查自己订单一个库搞定）。
- **追问：按 user_id 分片，商家要查自己的订单？** 异构一份按商家 ID 分片的数据（binlog 同步），或同步到 ES。
- **追问：用订单号查订单怎么知道在哪个库？** 基因法：订单号中嵌入 user_id 的后几位（分片基因），按订单号也能算出分片。
- **追问：扩容？** 一开始就按 2 的幂次分（比如 32 个表），扩容时一个库拆成两个只需迁移一半；或者一致性哈希；在线迁移：双写 → 全量迁移 → 校验 → 切读 → 停旧写。
- **追问：分库后的问题？** 分布式事务、跨库 join（冗余字段 / 应用层组装）、全局 ID、分页排序（各库取 Top N 归并，深分页更慢）、全局唯一约束。
- **中间件**：ShardingSphere-JDBC（客户端）、ShardingSphere-Proxy / MyCat（代理）。

---

## 四、docker-compose 搭建一主两从（GTID + 半同步可选）

```yaml
# docker-compose.yml
x-mysql: &mysql
  image: mysql:8.0
  environment:
    MYSQL_ROOT_PASSWORD: root123
    TZ: Asia/Shanghai
  networks: [db]

services:
  mysql-master:
    <<: *mysql
    ports: ["3306:3306"]
    command: >
      --server-id=1 --log-bin=mysql-bin --binlog-format=ROW
      --gtid-mode=ON --enforce-gtid-consistency=ON
      --character-set-server=utf8mb4 --collation-server=utf8mb4_0900_ai_ci
    volumes: ["./data/master:/var/lib/mysql", "./init/master.sql:/docker-entrypoint-initdb.d/init.sql"]
  mysql-slave1:
    <<: *mysql
    ports: ["3307:3306"]
    command: >
      --server-id=2 --log-bin=mysql-bin --binlog-format=ROW --relay-log=relay-bin
      --gtid-mode=ON --enforce-gtid-consistency=ON --read-only=ON --super-read-only=ON
      --replica-parallel-workers=4 --replica-preserve-commit-order=ON
    volumes: ["./data/slave1:/var/lib/mysql"]
    depends_on: [mysql-master]
  mysql-slave2:
    <<: *mysql
    ports: ["3308:3306"]
    command: >
      --server-id=3 --log-bin=mysql-bin --binlog-format=ROW --relay-log=relay-bin
      --gtid-mode=ON --enforce-gtid-consistency=ON --read-only=ON --super-read-only=ON
      --replica-parallel-workers=4 --replica-preserve-commit-order=ON
    volumes: ["./data/slave2:/var/lib/mysql"]
    depends_on: [mysql-master]

networks:
  db: {}
```

```sql
-- init/master.sql：复制账号
CREATE USER 'repl'@'%' IDENTIFIED WITH mysql_native_password BY 'repl123';
GRANT REPLICATION SLAVE ON *.* TO 'repl'@'%';
CREATE DATABASE IF NOT EXISTS demo;
```

```bash
docker compose up -d
# 两个从库分别执行（GTID 自动定位，不用找 binlog 文件和位点）
for s in mysql-slave1 mysql-slave2; do
docker exec -i $(docker ps -qf name=$s) mysql -uroot -proot123 -e "
CHANGE REPLICATION SOURCE TO SOURCE_HOST='mysql-master', SOURCE_USER='repl', SOURCE_PASSWORD='repl123', SOURCE_AUTO_POSITION=1;
START REPLICA;"
done

docker exec -it $(docker ps -qf name=mysql-slave1) mysql -uroot -proot123 -e "SHOW REPLICA STATUS\G" \
  | grep -E "Replica_IO_Running|Replica_SQL_Running|Seconds_Behind_Source"
```
- **追问：开启半同步？** 主库 `INSTALL PLUGIN rpl_semi_sync_source SONAME 'semisync_source.so'; SET GLOBAL rpl_semi_sync_source_enabled=1;` 从库装 `semisync_replica` 并开启，重启 IO 线程。超时（`rpl_semi_sync_source_timeout`）会退化为异步。
- **追问：演示延迟？** 在主库执行一个大事务（比如 `INSERT ... SELECT` 几百万行），观察 `Seconds_Behind_Source`。
- **追问：复制报错（主键冲突）停了？** GTID 模式下注入空事务跳过：`SET GTID_NEXT='uuid:N'; BEGIN; COMMIT; SET GTID_NEXT='AUTOMATIC'; START REPLICA;`，之后用 pt-table-checksum 校验。

---

## 五、场景设计题

### 场景1：库存扣减防超卖
**方案对比**
| 方案 | SQL | 说明 |
|---|---|---|
| 悲观锁 | `SELECT stock FROM sku WHERE id=? FOR UPDATE` 后再更新 | 串行，安全，并发低 |
| 乐观锁（版本号） | `UPDATE sku SET stock=stock-1, version=version+1 WHERE id=? AND version=?` | 冲突多时失败率高 |
| 条件更新（推荐） | `UPDATE sku SET stock=stock-?, WHERE id=? AND stock>=?` | 一条语句原子，影响行数 0 表示库存不足 |
- **追问：热点商品同一行更新排队，TPS 上不去？** 行锁串行。方案：Redis 预扣 + MQ 异步落库；库存拆成多行（`sku_stock_bucket` 10 个桶，随机扣一个，扣完换桶）；合并请求（一批请求合成一次 UPDATE）；阿里 AliSQL 的热点行排队补丁。
- **追问：为什么条件更新不会超卖？** UPDATE 是当前读，会加行锁，且 `stock >= ?` 在加锁后判断，并发的第二个事务等锁释放后读到最新值。

### 场景2：订单表数据量过亿
1. 先归档：3 个月前已完成订单迁到历史库（或 TiDB / ClickHouse），在线表只留热数据。
2. 分库分表：按 user_id 分 8 库 × 32 表，订单号嵌入用户基因。
3. 商家维度、运营后台复杂查询：binlog 同步到 ES 或商家维度的分片表。
4. 全局 ID：雪花算法（含基因位）。
- **追问：怎么平滑迁移到分库分表？** 双写（以老库为准）→ 历史数据迁移 → 数据校验（全量对比 + 增量对账）→ 灰度切读 → 切写以新库为准 → 下线老库。每一步可回滚。

### 场景3：账户余额转账（防并发、防重复）
```sql
BEGIN;
-- 1. 幂等：转账流水号唯一索引
INSERT INTO transfer_log(req_no, from_uid, to_uid, amount, status) VALUES (?, ?, ?, ?, 'INIT');
-- 2. 按 uid 从小到大的顺序加锁，避免两人互转死锁
UPDATE account SET balance = balance - ? WHERE uid = ? AND balance >= ?;   -- 影响 0 行则回滚：余额不足
UPDATE account SET balance = balance + ? WHERE uid = ?;
UPDATE transfer_log SET status='SUCCESS' WHERE req_no = ?;
COMMIT;
```
- **追问：跨库转账（两个账户在不同分片）？** TCC（冻结余额 → 确认 / 取消）、可靠消息最终一致（扣款成功发事务消息，对方加款）、Seata。
- **追问：金额用什么类型？** `DECIMAL(18,2)` 或以分为单位的 `BIGINT`，绝不用 float/double。

### 场景4：大表加字段 / 加索引不停服
- 8.0 `ALTER TABLE t ADD COLUMN c INT, ALGORITHM=INSTANT;` 只改元数据，秒级（只能加在最后，8.0.29 起任意位置）。
- 加索引用 Online DDL（`ALGORITHM=INPLACE, LOCK=NONE`），期间允许读写，但会产生大量 IO、可能导致主从延迟。
- 超大表或老版本用 **gh-ost**（基于 binlog，无触发器，可暂停、限速）或 pt-online-schema-change（触发器）。
- **追问：注意什么？** 先检查长事务（MDL），低峰期执行，监控主从延迟，准备回滚方案。

### 场景5：评论 / 社交关注列表的分页
- 按时间倒序翻页：`WHERE post_id=? AND id < #{lastId} ORDER BY id DESC LIMIT 20`，索引 `(post_id, id)`。
- 不要用 `LIMIT offset`；需要跳页的场景限制最大页数。
- **追问：要显示总数？** 计数存 Redis 或计数表，不要实时 COUNT。

### 场景6：数据误删恢复
- binlog 是 row 格式时，用 `mysqlbinlog --base64-output=decode-rows -v` 找到误操作，用 binlog2sql / MyFlash 生成反向 SQL 闪回。
- 或用全量备份（xtrabackup）恢复到临时实例，再重放 binlog 到误操作前一个 GTID，导出数据。
- **追问：怎么预防？** 生产账号禁用无 WHERE 的 UPDATE/DELETE（`sql_safe_updates`），DDL 和数据变更走审核平台，延迟从库（`SOURCE_DELAY=3600`）作为后悔药。

### 场景7：唯一约束 + 软删除冲突
- 用户名唯一，又要软删除（`deleted=1`），删除后重新注册同名会冲突。
- 方案：唯一索引 `(username, deleted_at)`，未删除时 `deleted_at = 0`，删除时写删除时间戳；或删除时把 username 改成 `username#id`。

---

## 六、Java 实现（Spring Boot 3 + MyBatis + 读写分离）

### 6.1 库存条件更新 + 乐观锁重试
```java
@Mapper
public interface SkuMapper {
    @Update("UPDATE sku SET stock = stock - #{n} WHERE id = #{id} AND stock >= #{n}")
    int deduct(@Param("id") long id, @Param("n") int n);

    @Select("SELECT id, price, version FROM sku WHERE id = #{id}")
    Sku get(long id);

    @Update("UPDATE sku SET price = #{price}, version = version + 1 WHERE id = #{id} AND version = #{version}")
    int updatePrice(@Param("id") long id, @Param("price") BigDecimal price, @Param("version") int version);
}

@Service
@RequiredArgsConstructor
public class SkuService {
    private final SkuMapper mapper;

    public boolean deduct(long skuId, int n) {
        return mapper.deduct(skuId, n) == 1;    // 0 表示库存不足
    }

    /** 乐观锁：冲突重试 3 次 */
    public boolean changePrice(long id, BigDecimal price) {
        for (int i = 0; i < 3; i++) {
            Sku s = mapper.get(id);
            if (mapper.updatePrice(id, price, s.version()) == 1) return true;
        }
        return false;
    }
}
```

### 6.2 转账：幂等 + 固定加锁顺序
```java
@Service
@RequiredArgsConstructor
public class TransferService {
    private final AccountMapper accountMapper;
    private final TransferLogMapper logMapper;

    @Transactional(rollbackFor = Exception.class)
    public void transfer(String reqNo, long from, long to, long amountFen) {
        try {
            logMapper.insert(reqNo, from, to, amountFen);   // req_no 唯一索引
        } catch (DuplicateKeyException e) {
            return;                                          // 重复请求，幂等返回
        }
        // 按 uid 顺序先锁住两行，避免 A→B 和 B→A 同时发生时死锁
        long first = Math.min(from, to), second = Math.max(from, to);
        accountMapper.lockById(first);    // SELECT ... FOR UPDATE
        accountMapper.lockById(second);

        if (accountMapper.decrease(from, amountFen) == 0) {   // WHERE balance >= ?
            throw new BizException("余额不足");
        }
        accountMapper.increase(to, amountFen);
        logMapper.markSuccess(reqNo);
    }
}
```
> 面试点：`@Transactional` 默认只回滚 RuntimeException，所以写 `rollbackFor = Exception.class`；同类内部方法调用不走代理，事务失效（Spring 文档会讲）。

### 6.3 读写分离：AbstractRoutingDataSource
```java
public final class DbContext {
    private static final ThreadLocal<String> KEY = new ThreadLocal<>();
    public static void master() { KEY.set("master"); }
    public static void slave()  { KEY.set("slave"); }
    public static String get()  { return KEY.get(); }
    public static void clear()  { KEY.remove(); }
}

public class RoutingDataSource extends AbstractRoutingDataSource {
    private final AtomicInteger idx = new AtomicInteger();
    private final List<String> slaves;
    public RoutingDataSource(List<String> slaves) { this.slaves = slaves; }

    @Override
    protected Object determineCurrentLookupKey() {
        // 在事务中一律走主库（事务内可能先写后读）
        if (TransactionSynchronizationManager.isActualTransactionActive()) return "master";
        if ("slave".equals(DbContext.get())) {
            return slaves.get(Math.floorMod(idx.getAndIncrement(), slaves.size()));   // 轮询从库
        }
        return "master";
    }
}

@Target(ElementType.METHOD) @Retention(RetentionPolicy.RUNTIME)
public @interface ReadOnly {}

@Aspect @Component @Order(Ordered.HIGHEST_PRECEDENCE)   // 必须在事务切面之前执行
public class ReadOnlyAspect {
    @Around("@annotation(ReadOnly)")
    public Object around(ProceedingJoinPoint pjp) throws Throwable {
        DbContext.slave();
        try { return pjp.proceed(); } finally { DbContext.clear(); }
    }
}

@Configuration
public class DataSourceConfig {
    @Bean @ConfigurationProperties("app.ds.master") DataSource master() { return DataSourceBuilder.create().type(HikariDataSource.class).build(); }
    @Bean @ConfigurationProperties("app.ds.slave1") DataSource slave1() { return DataSourceBuilder.create().type(HikariDataSource.class).build(); }
    @Bean @ConfigurationProperties("app.ds.slave2") DataSource slave2() { return DataSourceBuilder.create().type(HikariDataSource.class).build(); }

    @Bean @Primary
    DataSource dataSource(DataSource master, DataSource slave1, DataSource slave2) {
        var r = new RoutingDataSource(List.of("slave1", "slave2"));
        r.setTargetDataSources(Map.of("master", master, "slave1", slave1, "slave2", slave2));
        r.setDefaultTargetDataSource(master);
        r.afterPropertiesSet();
        // 用 LazyConnectionDataSourceProxy 包一层：真正执行 SQL 时才取连接，路由判断才准确
        return new LazyConnectionDataSourceProxy(r);
    }
}
```

```yaml
app:
  ds:
    master: { jdbc-url: "jdbc:mysql://localhost:3306/demo", username: root, password: root123 }
    slave1: { jdbc-url: "jdbc:mysql://localhost:3307/demo", username: root, password: root123 }
    slave2: { jdbc-url: "jdbc:mysql://localhost:3308/demo", username: root, password: root123 }
```
> 生产上更常用 ShardingSphere-JDBC 的读写分离（还支持 `HintManager.setWriteRouteOnly()` 强制走主库）。

### 6.4 深分页：游标分页 + 延迟关联
```java
@Mapper
public interface CommentMapper {
    /** 游标分页：lastId 为 null 时取第一页 */
    @Select("""
        <script>
        SELECT id, post_id, uid, content, created_at FROM comment
        WHERE post_id = #{postId}
        <if test="lastId != null"> AND id &lt; #{lastId} </if>
        ORDER BY id DESC LIMIT #{size}
        </script>""")
    List<Comment> page(@Param("postId") long postId, @Param("lastId") Long lastId, @Param("size") int size);

    /** 延迟关联：必须支持跳页的后台场景 */
    @Select("""
        SELECT c.* FROM comment c
        JOIN (SELECT id FROM comment WHERE post_id = #{postId} ORDER BY id DESC LIMIT #{offset}, #{size}) t
        ON c.id = t.id ORDER BY c.id DESC""")
    List<Comment> pageByOffset(@Param("postId") long postId, @Param("offset") int offset, @Param("size") int size);
}
```

### 6.5 批量插入（rewriteBatchedStatements）
```java
// JDBC URL 加 &rewriteBatchedStatements=true，驱动会把多条 INSERT 合并成一条多值 INSERT
@Transactional
public void batchInsert(List<Order> list) {
    try (SqlSession session = sqlSessionFactory.openSession(ExecutorType.BATCH, false)) {
        OrderMapper m = session.getMapper(OrderMapper.class);
        for (int i = 0; i < list.size(); i++) {
            m.insert(list.get(i));
            if (i % 1000 == 999) session.flushStatements();   // 每 1000 条发送一次
        }
        session.flushStatements();
        session.commit();
    }
}
```

### 6.6 分库分表：ShardingSphere-JDBC 配置
```yaml
# 8 库 × 4 表，按 user_id 分片；order_no 嵌入用户基因后也能路由
dataSources:
  ds_0: { dataSourceClassName: com.zaxxer.hikari.HikariDataSource, jdbcUrl: "jdbc:mysql://db0:3306/order", username: root, password: root123 }
  # ... ds_1 ~ ds_7
rules:
- !SHARDING
  tables:
    t_order:
      actualDataNodes: ds_${0..7}.t_order_${0..3}
      databaseStrategy:
        standard: { shardingColumn: user_id, shardingAlgorithmName: db_mod }
      tableStrategy:
        standard: { shardingColumn: user_id, shardingAlgorithmName: tb_mod }
      keyGenerateStrategy: { column: id, keyGeneratorName: snowflake }
  shardingAlgorithms:
    db_mod: { type: INLINE, props: { algorithm-expression: "ds_${user_id % 8}" } }
    tb_mod: { type: INLINE, props: { algorithm-expression: "t_order_${(user_id.intdiv(8)) % 4}" } }
  keyGenerators:
    snowflake: { type: SNOWFLAKE }
```
> 表的分片用 `user_id / 8 % 4` 而不是 `user_id % 4`：否则 `user_id % 8 = 1` 的数据，表下标只会是 1 或 3（数据倾斜）。

### 6.7 代码亮点
| 代码点 | 能讲什么 |
|---|---|
| `stock >= n` 条件更新 | 当前读 + 行锁，原子防超卖 |
| 乐观锁版本号重试 | 冲突少的场景 |
| 转账固定加锁顺序 + 流水号唯一索引 | 防死锁、防重复 |
| 事务中强制主库 + LazyConnectionDataSourceProxy | 读写分离的路由时机 |
| 切面 `@Order` 高于事务 | 先决定数据源，再开启事务 |
| 游标分页 / 延迟关联 | 深分页 |
| `rewriteBatchedStatements` | 批量插入提速 |
| `user_id / 8 % 4` | 分库分表避免数据倾斜 |

---

## 七、答题模板
1. **索引**：B+ 树、聚簇、回表、最左前缀、失效。
2. **事务**：三大日志、两阶段提交、MVCC、锁。
3. **优化**：EXPLAIN、慢日志、深分页。
4. **架构**：主从、读写分离延迟、分库分表。
5. **场景**：超卖、转账、大表 DDL、误删恢复。
