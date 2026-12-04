---
title: "Java 并发面试题库：原理 + 实验环境 + 场景设计 + Java 实现"
date: 2026-12-03
order: 310
summary: "JMM、volatile、AQS、线程池、ConcurrentHashMap、CompletableFuture、虚拟线程"
kind: qa
---

> 结构：主问 → 追问 → 答案。以 JDK 17 / 21 为准。

---

## 一、线程基础与 JMM

### 1. 线程有哪些状态？（初级）

**主问：** 线程有哪些状态？
NEW → RUNNABLE（包含就绪和运行）→ BLOCKED（等 synchronized 锁）/ WAITING（`wait()`、`join()`、`LockSupport.park()`）/ TIMED_WAITING（带超时）→ TERMINATED。
- **追问：BLOCKED 和 WAITING 区别？** BLOCKED 只发生在竞争 synchronized 的 Monitor；`ReentrantLock.lock()` 等锁时线程是 WAITING（底层是 park）。
- **追问：`sleep` 和 `wait` 区别？** sleep 是 Thread 的静态方法，不释放锁；wait 是 Object 的方法，必须在 synchronized 内调用，会释放锁，需要 notify 或超时唤醒。
- **追问：怎么正确停止线程？** 用 `interrupt()` 设置中断标志，线程里检查 `isInterrupted()` 或在阻塞方法处捕获 `InterruptedException` 退出；捕获后要么退出、要么 `Thread.currentThread().interrupt()` 恢复标志，不能吞掉。`stop()` 已废弃（会释放所有锁导致数据不一致）。

### 2. Java 内存模型（JMM）？可见性、原子性、有序性？（中级）

**主问：** Java 内存模型（JMM）？可见性、原子性、有序性？
- JMM 规定：所有变量在主内存，每个线程有工作内存（CPU 缓存 / 寄存器的抽象），线程操作的是副本。
- **可见性**：一个线程改了，另一个线程不一定马上看到。`volatile`、`synchronized`、`final`、`Lock` 能保证。
- **原子性**：`i++` 是读-改-写三步，不是原子的。用 synchronized、Lock、Atomic 类。
- **有序性**：编译器和 CPU 会指令重排。volatile 和 synchronized 禁止特定重排。
- **happens-before 规则**：程序顺序、监视器锁（解锁 hb 后续加锁）、volatile（写 hb 后续读）、线程 start、线程 join、传递性。

### 3. volatile 原理？（中级）

**主问：** volatile 原理？
- **可见性**：写 volatile 变量时，JIT 生成带 `lock` 前缀的指令，把缓存行写回主存并让其他 CPU 的缓存行失效（MESI 缓存一致性协议）。
- **禁止重排**：插入内存屏障（写前 StoreStore、写后 StoreLoad、读后 LoadLoad + LoadStore）。
- **不保证原子性**：`volatile int count; count++` 仍然不安全。
- **追问：双重检查单例为什么要 volatile？** `instance = new Singleton()` 分三步：分配内存、初始化、赋值引用。重排成"分配 → 赋值 → 初始化"时，另一个线程看到 instance 非空但对象还没初始化。volatile 禁止这种重排。
- **追问：伪共享？** 两个变量在同一个 64 字节缓存行，不同线程分别写会互相让缓存行失效。用 `@Contended`（需 `-XX:-RestrictContended`）或填充字段，`LongAdder` 的 Cell 就用了它。

---

## 二、锁

### 4. synchronized 原理？（中级）

**主问：** synchronized 原理？
- 同步代码块编译成 `monitorenter` / `monitorexit`；同步方法用 `ACC_SYNCHRONIZED` 标志。
- 底层是对象头 Mark Word 关联的 **ObjectMonitor**：`_owner`（持有线程）、`_recursions`（重入次数）、`_EntryList`（等待锁的线程）、`_WaitSet`（调用 wait 的线程）。
- 锁升级：无锁 → 轻量级锁（CAS 替换 Mark Word 为栈中 Lock Record 指针）→ 重量级锁（膨胀为 Monitor，阻塞线程）。偏向锁 JDK 15 默认关闭。
- **追问：synchronized 可重入吗？公平吗？** 可重入、非公平。
- **追问：锁消除、锁粗化？** JIT 逃逸分析发现锁对象不逃逸就去掉锁；循环里反复加锁解锁会合并成一次。

### 5. AQS 原理？（必问）（高级）

**主问：** AQS 原理？（必问）
- **AbstractQueuedSynchronizer**：一个 `volatile int state` + 一个 CLH 变体的双向 FIFO 等待队列。
- 获取锁：CAS 修改 state，成功就持有；失败就把线程包装成 Node 入队，前驱是头节点时再尝试，否则 `park` 挂起。
- 释放锁：修改 state，唤醒后继节点（`unpark`）。
- **独占模式**：ReentrantLock（state 表示重入次数）。**共享模式**：Semaphore（state 是许可数）、CountDownLatch（state 是计数）、ReentrantReadWriteLock（高 16 位读锁、低 16 位写锁）。
- **Condition**：每个 Condition 一个单向等待队列，`await` 释放锁进入条件队列，`signal` 转移到同步队列。
- **追问：公平锁和非公平锁实现区别？** 非公平锁 `lock()` 一上来先 CAS 抢一次（插队），失败再入队；公平锁先检查队列里有没有排队的（`hasQueuedPredecessors`）。非公平吞吐更高（减少线程切换），但可能饥饿。
- **追问：为什么用双向队列？** 取消节点时需要找前驱；唤醒时从尾部往前找有效节点（因为入队时 `prev` 先设置、`next` 后设置，从后往前遍历才可靠）。

### 6. ReentrantLock 和 synchronized 怎么选？（中级）

**主问：** ReentrantLock 和 synchronized 怎么选？
| | synchronized | ReentrantLock |
|---|---|---|
| 实现 | JVM | AQS（Java 代码） |
| 释放 | 自动 | 必须 finally 里 unlock |
| 可中断 | 不可 | `lockInterruptibly` |
| 超时 | 不支持 | `tryLock(timeout)` |
| 公平 | 非公平 | 可选 |
| 条件 | 一个 wait/notify | 多个 Condition |
| 虚拟线程 | JDK 21~23 会 pin 住载体线程 | 不会 |
- 简单场景用 synchronized；需要超时、可中断、多条件、虚拟线程时用 ReentrantLock。

### 7. 读写锁、StampedLock？（高级）

**主问：** 读写锁、StampedLock？
- `ReentrantReadWriteLock`：读读共享、读写互斥、写写互斥；支持写锁降级为读锁，不支持读锁升级（会死锁）。读多写少时可能导致写线程饥饿。
- `StampedLock`：乐观读（`tryOptimisticRead` 不加锁，读完 `validate(stamp)` 校验期间是否有写，失败再升级为悲观读），读性能更高；不可重入、不支持 Condition。

### 8. CAS 和 ABA 问题？（中级）

**主问：** CAS 和 ABA 问题？
- CAS：比较内存值和预期值，相等才更新，CPU 指令 `cmpxchg` 保证原子。Java 用 `Unsafe` / `VarHandle`。
- 问题：**ABA**（值从 A 变 B 又变 A，CAS 认为没变）→ `AtomicStampedReference` 加版本号；**自旋开销**（竞争激烈时一直失败重试）→ `LongAdder` 分散热点；只能保证一个变量原子。
- **追问：LongAdder 为什么比 AtomicLong 快？** AtomicLong 所有线程 CAS 同一个值；LongAdder 有 base + Cell 数组，竞争时不同线程 CAS 不同 Cell，`sum()` 时累加。代价是 sum 不是精确快照，适合统计计数。

---

## 三、线程池

### 9. ThreadPoolExecutor 七个参数和执行流程？（必问）（中级）

**主问：** ThreadPoolExecutor 七个参数和执行流程？（必问）
参数：`corePoolSize`、`maximumPoolSize`、`keepAliveTime`、`unit`、`workQueue`、`threadFactory`、`handler`。

**流程**：
1. 线程数 < core：新建核心线程执行。
2. 否则放入队列。
3. 队列满了且线程数 < max：新建非核心线程。
4. 线程数达到 max 且队列满：执行拒绝策略。

**拒绝策略**：AbortPolicy（抛异常，默认）、CallerRunsPolicy（调用者线程执行，天然背压）、DiscardPolicy（丢弃）、DiscardOldestPolicy（丢弃最老的）。

- **追问：为什么先放队列而不是先扩到最大线程？** 线程创建和切换成本高，优先复用核心线程，队列做缓冲。Tomcat 的线程池反过来：先扩线程再入队（IO 密集，要尽快响应）。
- **追问：为什么阿里规约禁止用 Executors 创建？** `newFixedThreadPool` / `newSingleThreadExecutor` 用无界 `LinkedBlockingQueue`，任务堆积会 OOM；`newCachedThreadPool` 最大线程数是 `Integer.MAX_VALUE`，会创建大量线程。
- **追问：核心线程数怎么设？** CPU 密集：CPU 核数 + 1；IO 密集：核数 × (1 + 等待时间/计算时间)，经验值 2N。最终靠压测，并做成可动态调整（`setCorePoolSize` 可以运行时修改）。
- **追问：线程池里的线程抛异常会怎样？** `execute` 提交的任务异常会打印并导致该线程终止，线程池补一个新线程；`submit` 提交的异常被封装在 Future 里，不调 `get()` 就看不到（异常被"吞掉"）。
- **追问：怎么优雅关闭？** `shutdown()`（不接新任务，执行完队列）→ `awaitTermination` → 超时再 `shutdownNow()`（中断正在执行的线程，返回未执行任务）。

### 10. 阻塞队列有哪些？（初级）

**主问：** 阻塞队列有哪些？
| 队列 | 特点 |
|---|---|
| ArrayBlockingQueue | 有界数组，一把锁 |
| LinkedBlockingQueue | 默认无界（容量 Integer.MAX_VALUE），两把锁（读写分离） |
| SynchronousQueue | 不存储，必须一对一交付（CachedThreadPool） |
| PriorityBlockingQueue | 优先级无界 |
| DelayQueue | 延迟到期才能取（定时任务） |
| LinkedTransferQueue | 生产者可以等待消费者接收 |

### 11. ThreadLocal 原理？（中级）

**主问：** ThreadLocal 原理？
- 每个 Thread 有 `ThreadLocalMap`，key 是 ThreadLocal（弱引用），value 是值（强引用）。开放地址法解决哈希冲突。
- **内存泄漏**：ThreadLocal 外部引用没了 → key 被回收变 null → value 还被线程引用；线程池线程长期存活就一直泄漏。用完 `remove()`。
- **追问：子线程怎么拿到父线程的值？** `InheritableThreadLocal` 在创建子线程时复制；但线程池线程是复用的，复制只在创建时发生，所以用阿里 `TransmittableThreadLocal`（提交任务时捕获、执行时回放）。
- **追问：虚拟线程适合 ThreadLocal 吗？** 虚拟线程可能有百万个，每个一份 ThreadLocal 占内存大。JDK 21 预览 `ScopedValue`（不可变、有作用域）替代。

---

## 四、并发容器与工具

### 12. ConcurrentHashMap 原理？（必问）（高级）

**主问：** ConcurrentHashMap 原理？（必问）
- **JDK 7**：Segment 分段锁（继承 ReentrantLock），默认 16 段，并发度固定。
- **JDK 8**：数组 + 链表 / 红黑树，**CAS + synchronized 锁桶头节点**。
  - put：桶为空 CAS 放入；桶头是 `MOVED`（-1）说明在扩容，当前线程协助扩容；否则 synchronized 锁头节点插入。链表长度 ≥ 8 且数组长度 ≥ 64 转红黑树。
  - get：不加锁，Node 的 `val` 和 `next` 是 volatile。
  - size：`baseCount` + `CounterCell[]`（和 LongAdder 一样）。
  - 扩容：多线程协助迁移，每个线程领一段桶（`transferIndex`），迁移完的桶放 ForwardingNode。
- **追问：为什么 key 和 value 不能为 null？** 并发下 `get` 返回 null 无法区分"不存在"还是"值为 null"（HashMap 可以用 containsKey 再判断，但并发下两步之间可能变化）。
- **追问：`size()` 准确吗？** 不保证强一致，是某一时刻的估计值。
- **追问：复合操作安全吗？** `if (!map.containsKey(k)) map.put(k, v)` 不安全，用 `putIfAbsent`、`computeIfAbsent`、`merge`。注意 `computeIfAbsent` 的函数里不能再修改同一个 map（JDK 8 有死循环 bug）。

### 13. HashMap 线程不安全的表现？（初级）

**主问：** HashMap 线程不安全的表现？
JDK 7 头插法并发扩容可能形成环形链表导致 get 死循环（CPU 100%）；JDK 8 改尾插法解决了死循环，但仍会数据覆盖丢失、size 不准。

### 14. CountDownLatch、CyclicBarrier、Semaphore？（初级）

**主问：** CountDownLatch、CyclicBarrier、Semaphore？
| 工具 | 作用 | 可复用 |
|---|---|---|
| CountDownLatch | 一个或多个线程等其他 N 个任务完成 | 否 |
| CyclicBarrier | N 个线程互相等待到齐后一起继续，可带回调 | 是 |
| Semaphore | 控制同时访问资源的数量（限流、连接池） | 是 |
| Phaser | 多阶段、动态增减参与者 | 是 |

### 15. CompletableFuture？（中级）

**主问：** CompletableFuture？
- 异步编排：`supplyAsync`、`thenApply`（转换）、`thenCompose`（扁平化依赖）、`thenCombine`（两个合并）、`allOf` / `anyOf`、`exceptionally` / `handle`（异常）、`orTimeout` / `completeOnTimeout`（JDK 9）。
- **追问：默认用什么线程池？** `ForkJoinPool.commonPool()`（核数 - 1 个线程），IO 任务会把公共池占满，影响其他用到公共池的代码（parallelStream），所以必须传自定义线程池。
- **追问：`thenApply` 和 `thenApplyAsync`？** 不带 Async 时，如果前一阶段已完成，就在当前调用线程执行；否则在完成前一阶段的线程执行。带 Async 提交到线程池。

### 16. 虚拟线程（JDK 21）？（高级）

**主问：** 虚拟线程（JDK 21）？
- 由 JVM 调度的轻量线程，挂载在少量平台线程（载体线程，ForkJoinPool）上；遇到阻塞 IO 时卸载，载体线程去跑其他虚拟线程。可以创建百万个。
- 适合 IO 密集的"一个请求一个线程"模型（不用写响应式代码）；不适合 CPU 密集。
- **注意**：不要池化虚拟线程（用 `Executors.newVirtualThreadPerTaskExecutor()`）；synchronized 内阻塞会 pinning（JDK 24 解决）；用 Semaphore 控制对下游的并发（以前靠线程池大小限流，现在没了）。
- Spring Boot 3.2+：`spring.threads.virtual.enabled=true`。

---

## 五、实验环境：docker-compose 压测并发问题

```yaml
# docker-compose.yml：应用 + Redis + MySQL + JMeter 压测（非 GUI 模式）
services:
  app:
    image: eclipse-temurin:21-jdk
    working_dir: /app
    volumes: ["./target/concurrency-lab.jar:/app/app.jar"]
    command: java -XX:+UseG1GC -Xmx512m -jar app.jar
    ports: ["8080:8080"]
    deploy: { resources: { limits: { cpus: "2", memory: 1g } } }
  mysql:
    image: mysql:8.0
    environment: { MYSQL_ROOT_PASSWORD: root123, MYSQL_DATABASE: demo }
    ports: ["3306:3306"]
  redis:
    image: redis:7.2
    ports: ["6379:6379"]
  jmeter:
    image: justb4/jmeter:5.6.3
    volumes: ["./jmeter:/jmeter"]
    command: -n -t /jmeter/test.jmx -l /jmeter/result.jtl -e -o /jmeter/report
    depends_on: [app]
    profiles: ["bench"]          # docker compose --profile bench up jmeter
```
> 用来复现：线程不安全计数丢失、线程池打满拒绝、超卖。限制容器 CPU 为 2 核时，`Runtime.availableProcessors()` 返回 2，可以观察线程池参数的影响。

---

## 六、场景设计题

### 场景1：接口聚合查询优化（商品详情页并行调用 5 个服务）
- 串行 5 × 100ms = 500ms；用 CompletableFuture + 自定义线程池并行，总耗时接近最慢的那个。
- 每个子调用设超时和降级（`completeOnTimeout` 返回默认值），一个失败不影响整体。
- **追问：线程池怎么隔离？** 核心依赖和非核心依赖不同线程池，非核心池满了直接降级。
- **追问：ThreadLocal（用户信息、traceId）怎么传？** TaskDecorator 或 TTL。

### 场景2：线程池参数动态调整 + 监控
- 参数放配置中心，监听变更调用 `setCorePoolSize` / `setMaximumPoolSize`；队列容量 `LinkedBlockingQueue` 是 final 不能改，需要自定义可调整容量的队列（美团动态线程池方案）。
- 监控：活跃线程数、队列长度、拒绝次数、任务耗时；队列使用率超过 80% 告警。
- **追问：先改 core 还是先改 max？** 调大时先调 max 再调 core；调小时先调 core 再调 max，否则 `core > max` 抛 IllegalArgumentException。

### 场景3：批量任务并行处理（100 万条数据处理并汇总）
- 分片（每 1000 条一批）提交到线程池，CountDownLatch 或 `CompletableFuture.allOf` 等待；结果用 ConcurrentHashMap / LongAdder 汇总。
- 有界队列 + CallerRunsPolicy 背压，防止一次提交 1000 批导致内存暴涨。
- **追问：某一批失败？** 记录失败批次重试，不影响其他批；整体做断点续跑（记录已完成的批次号）。

### 场景4：生产者消费者
- BlockingQueue 实现（`put` / `take`）；或 `wait/notify`（必须用 while 判断条件，防止虚假唤醒）；或 Condition 双条件（notFull、notEmpty）。

### 场景5：多线程交替打印（ABC 循环 / 奇偶）
- 经典手写题：ReentrantLock + 3 个 Condition，或 Semaphore 依次传递许可。（代码见第七部分）

### 场景6：本地缓存防击穿（同一个 key 只加载一次）
- `ConcurrentHashMap<String, CompletableFuture<V>>`，`computeIfAbsent` 放入 Future，多个线程拿到同一个 Future 等待结果（single-flight）。Caffeine 的 `LoadingCache` 已内置。

### 场景7：限制对下游的并发（下游只能承受 50 并发）
- Semaphore(50)，`tryAcquire(timeout)` 拿不到就降级；虚拟线程时代尤其重要。

### 场景8：定时任务
- `ScheduledThreadPoolExecutor`（DelayedWorkQueue 小顶堆）；`scheduleAtFixedRate` 任务抛异常会导致后续不再执行，必须 try-catch。
- 分布式环境多实例重复执行：分布式锁、或 XXL-JOB / ElasticJob。
- **追问：时间轮？** Netty `HashedWheelTimer`、Kafka 分层时间轮：大量定时任务时插入删除 O(1)，比堆的 O(logN) 好。

---

## 七、Java 实现

### 7.1 生产级线程池（命名、有界、拒绝、监控、优雅关闭）
```java
@Configuration
public class ExecutorConfig {

    @Bean(destroyMethod = "shutdown")
    public ThreadPoolExecutor ioExecutor(MeterRegistry registry) {
        int cpu = Runtime.getRuntime().availableProcessors();
        ThreadPoolExecutor ex = new ThreadPoolExecutor(
                cpu * 2, cpu * 4, 60, TimeUnit.SECONDS,
                new ArrayBlockingQueue<>(2000),
                new ThreadFactory() {
                    private final AtomicInteger n = new AtomicInteger();
                    public Thread newThread(Runnable r) {
                        Thread t = new Thread(r, "io-pool-" + n.incrementAndGet());
                        t.setUncaughtExceptionHandler((th, e) ->
                                LoggerFactory.getLogger("io-pool").error("uncaught in {}", th.getName(), e));
                        return t;
                    }
                },
                (r, executor) -> {
                    Metrics.counter("pool.rejected", "pool", "io").increment();
                    new ThreadPoolExecutor.CallerRunsPolicy().rejectedExecution(r, executor);   // 背压
                });
        ex.allowCoreThreadTimeOut(false);
        ex.prestartAllCoreThreads();                         // 预热核心线程
        // Micrometer 自动暴露 active、queued、completed 等指标
        ExecutorServiceMetrics.monitor(registry, ex, "io-pool");
        return ex;
    }
}
```

### 7.2 CompletableFuture 并行聚合 + 超时降级
```java
@Service
@RequiredArgsConstructor
public class ItemDetailService {

    private final ThreadPoolExecutor ioExecutor;
    private final ItemClient item;
    private final PriceClient price;
    private final StockClient stock;
    private final CommentClient comment;

    public ItemDetail detail(long id) {
        var itemF = CompletableFuture.supplyAsync(() -> item.get(id), ioExecutor)
                .orTimeout(300, TimeUnit.MILLISECONDS);                  // 核心数据：超时就失败
        var priceF = CompletableFuture.supplyAsync(() -> price.get(id), ioExecutor)
                .completeOnTimeout(Price.UNKNOWN, 200, TimeUnit.MILLISECONDS)
                .exceptionally(e -> Price.UNKNOWN);                     // 降级
        var stockF = CompletableFuture.supplyAsync(() -> stock.get(id), ioExecutor)
                .completeOnTimeout(-1, 200, TimeUnit.MILLISECONDS)
                .exceptionally(e -> -1);
        var commentF = CompletableFuture.supplyAsync(() -> comment.top(id, 3), ioExecutor)
                .completeOnTimeout(List.of(), 200, TimeUnit.MILLISECONDS)
                .exceptionally(e -> List.of());

        try {
            CompletableFuture.allOf(itemF, priceF, stockF, commentF).join();
        } catch (CompletionException e) {
            throw new BizException(503, "商品信息加载失败");             // 核心数据失败才整体失败
        }
        return new ItemDetail(itemF.join(), priceF.join(), stockF.join(), commentF.join());
    }
}
```

### 7.3 Single-flight：同一个 key 并发只加载一次
```java
public class SingleFlightCache<K, V> {
    private final ConcurrentHashMap<K, V> cache = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<K, CompletableFuture<V>> inflight = new ConcurrentHashMap<>();

    public V get(K key, Function<K, V> loader) {
        V v = cache.get(key);
        if (v != null) return v;
        CompletableFuture<V> f = inflight.computeIfAbsent(key, k ->
                CompletableFuture.supplyAsync(() -> {
                    V loaded = loader.apply(k);           // 只有一个线程真正查数据库
                    cache.put(k, loaded);
                    return loaded;
                }).whenComplete((r, e) -> inflight.remove(k)));
        return f.join();                                  // 其他线程等同一个结果
    }
}
```

### 7.4 三个线程交替打印 ABC（ReentrantLock + Condition）
```java
public class PrintABC {
    private final ReentrantLock lock = new ReentrantLock();
    private final Condition[] conds = { lock.newCondition(), lock.newCondition(), lock.newCondition() };
    private int turn = 0;

    private void run(int me, char ch, int times) {
        for (int i = 0; i < times; i++) {
            lock.lock();
            try {
                while (turn != me) conds[me].await();     // while 防虚假唤醒
                System.out.print(ch);
                turn = (me + 1) % 3;
                conds[turn].signal();                      // 精准唤醒下一个
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            } finally {
                lock.unlock();
            }
        }
    }

    public static void main(String[] args) {
        PrintABC p = new PrintABC();
        new Thread(() -> p.run(0, 'A', 10)).start();
        new Thread(() -> p.run(1, 'B', 10)).start();
        new Thread(() -> p.run(2, 'C', 10)).start();
    }
}
```

**Semaphore 版**
```java
Semaphore a = new Semaphore(1), b = new Semaphore(0), c = new Semaphore(0);
Runnable pa = () -> { for (int i = 0; i < 10; i++) { a.acquireUninterruptibly(); System.out.print('A'); b.release(); } };
Runnable pb = () -> { for (int i = 0; i < 10; i++) { b.acquireUninterruptibly(); System.out.print('B'); c.release(); } };
Runnable pc = () -> { for (int i = 0; i < 10; i++) { c.acquireUninterruptibly(); System.out.print('C'); a.release(); } };
```

### 7.5 手写阻塞队列（wait/notify）
```java
public class MyBlockingQueue<T> {
    private final Object[] items;
    private int head, tail, count;

    public MyBlockingQueue(int cap) { items = new Object[cap]; }

    public synchronized void put(T t) throws InterruptedException {
        while (count == items.length) wait();     // 必须 while：被唤醒后条件可能又不满足
        items[tail] = t;
        tail = (tail + 1) % items.length;
        count++;
        notifyAll();                               // 用 notifyAll：notify 可能唤醒同类导致"假死"
    }

    @SuppressWarnings("unchecked")
    public synchronized T take() throws InterruptedException {
        while (count == 0) wait();
        T t = (T) items[head];
        items[head] = null;
        head = (head + 1) % items.length;
        count--;
        notifyAll();
        return t;
    }
}
```

### 7.6 批量并行处理 + 背压 + 汇总
```java
public BatchResult processAll(List<Long> ids, Function<List<Long>, Integer> worker) {
    ThreadPoolExecutor pool = new ThreadPoolExecutor(8, 8, 0, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(16), new ThreadPoolExecutor.CallerRunsPolicy());
    LongAdder ok = new LongAdder();
    Queue<Integer> failedBatches = new ConcurrentLinkedQueue<>();
    List<List<Long>> batches = partition(ids, 1000);
    CountDownLatch latch = new CountDownLatch(batches.size());

    for (int i = 0; i < batches.size(); i++) {
        final int idx = i;
        final List<Long> batch = batches.get(i);
        pool.execute(() -> {
            try {
                ok.add(worker.apply(batch));
            } catch (Exception e) {
                failedBatches.add(idx);            // 记录失败批次，之后重试
            } finally {
                latch.countDown();                 // finally 里 countDown，避免异常时永远等待
            }
        });
    }
    try {
        if (!latch.await(10, TimeUnit.MINUTES)) throw new IllegalStateException("timeout");
    } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
    } finally {
        pool.shutdown();
    }
    return new BatchResult(ok.sum(), List.copyOf(failedBatches));
}

static <T> List<List<T>> partition(List<T> list, int size) {
    List<List<T>> r = new ArrayList<>();
    for (int i = 0; i < list.size(); i += size) r.add(list.subList(i, Math.min(i + size, list.size())));
    return r;
}
```

### 7.7 虚拟线程 + Semaphore 限制下游并发
```java
public List<String> fetchAll(List<String> urls) throws Exception {
    Semaphore limit = new Semaphore(50);                          // 下游最多 50 并发
    HttpClient http = HttpClient.newHttpClient();
    try (var ex = Executors.newVirtualThreadPerTaskExecutor()) { // 每个任务一个虚拟线程，不要池化
        List<Future<String>> fs = urls.stream().map(u -> ex.submit(() -> {
            limit.acquire();
            try {
                return http.send(HttpRequest.newBuilder(URI.create(u)).build(),
                        HttpResponse.BodyHandlers.ofString()).body();
            } finally {
                limit.release();
            }
        })).toList();
        List<String> r = new ArrayList<>();
        for (Future<String> f : fs) r.add(f.get());
        return r;
    }   // close() 等待所有任务完成
}
```

### 7.8 线程不安全复现（面试讲给面试官听）
```java
// 1. 计数丢失：结果通常小于 200000
int[] c = {0};
Thread t1 = new Thread(() -> { for (int i = 0; i < 100000; i++) c[0]++; });
Thread t2 = new Thread(() -> { for (int i = 0; i < 100000; i++) c[0]++; });
t1.start(); t2.start(); t1.join(); t2.join();
System.out.println(c[0]);   // 修复：AtomicInteger / LongAdder / synchronized

// 2. 可见性：不加 volatile 时，子线程可能永远不退出（JIT 把读提到循环外）
static boolean running = true;
new Thread(() -> { while (running) {} System.out.println("stop"); }).start();
Thread.sleep(1000);
running = false;
```

### 7.9 代码亮点
| 代码点 | 能讲什么 |
|---|---|
| 有界队列 + CallerRunsPolicy | 防 OOM + 背压 |
| 线程命名 + UncaughtExceptionHandler + 监控 | 可观测性 |
| `orTimeout` / `completeOnTimeout` | 核心和非核心依赖分开降级 |
| single-flight | `computeIfAbsent` + Future 防击穿 |
| Condition 精准唤醒、while 防虚假唤醒 | AQS 条件队列 |
| finally 里 countDown | 异常不会导致永久等待 |
| 虚拟线程 + Semaphore | 虚拟线程不池化，用信号量限流 |

---

## 八、答题模板
1. **JMM**：三大特性、happens-before、volatile。
2. **锁**：synchronized 升级、AQS、公平和非公平、CAS。
3. **线程池**：参数、流程、拒绝策略、参数怎么定、异常和关闭。
4. **容器**：ConcurrentHashMap 7 和 8、复合操作。
5. **工具和新特性**：CountDownLatch 等、CompletableFuture、虚拟线程。
