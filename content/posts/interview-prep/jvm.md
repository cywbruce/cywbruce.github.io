---
title: "JVM 面试题库：原理 + 实验环境 + 线上排查场景 + 代码演示"
date: 2026-12-03
order: 320
summary: "内存结构、G1/ZGC、类加载、JIT，CPU 100%、OOM、Full GC、容器 OOMKilled 排查"
kind: qa
---

> 结构：主问 → 追问 → 答案。以 JDK 17 / 21 为准。JVM 没有"集群"，第三部分改为 docker-compose 搭一个可观测的排查实验环境。

---

## 一、内存结构

### 1. JVM 运行时数据区有哪些？（初级）

**主问：** JVM 运行时数据区有哪些？
| 区域 | 线程私有？ | 存什么 | 会 OOM 吗 |
|---|---|---|---|
| 程序计数器 | 是 | 当前字节码行号 | 唯一不会 |
| 虚拟机栈 | 是 | 栈帧：局部变量表、操作数栈、动态链接、返回地址 | StackOverflowError / OOM |
| 本地方法栈 | 是 | native 方法 | 同上 |
| 堆 | 否 | 对象实例、数组（字符串常量池、静态变量在 7 之后也在堆） | OOM: Java heap space |
| 元空间（方法区） | 否 | 类元数据、方法字节码、运行时常量池 | OOM: Metaspace |
| 直接内存 | 否 | NIO DirectByteBuffer、Netty | OOM: Direct buffer memory |
- **追问：永久代为什么换成元空间？** 永久代大小固定难调优，动态生成类（反射、CGLIB、JSP）容易 OOM；元空间用本地内存，默认只受物理内存限制（生产要设 `-XX:MaxMetaspaceSize`）；也便于和 JRockit 合并。
- **追问：对象一定分配在堆上吗？** 不一定。逃逸分析发现对象不逃逸出方法时，可以**标量替换**（拆成局部变量放栈上）；同步消除（不逃逸的锁去掉）。
- **追问：Java 进程内存 = 堆吗？** 不是。还包括元空间、线程栈（每个默认 1MB）、直接内存、Code Cache、GC 自身数据结构、JNI。容器里设置 `-Xmx` 等于容器内存会被 OOM Killer 杀掉，一般堆设为容器内存的 60%~75%（`-XX:MaxRAMPercentage=70`）。

### 2. 对象的创建过程和内存布局？（中级）

**主问：** 对象的创建过程和内存布局？
**创建**：类加载检查 → 分配内存（指针碰撞 / 空闲列表；并发用 CAS 或 **TLAB** 线程本地分配缓冲）→ 零值初始化 → 设置对象头 → 执行 `<init>` 构造方法。
**布局**：对象头（Mark Word 8 字节：哈希、GC 年龄、锁状态；类型指针 4 字节压缩）+ 实例数据 + 对齐填充（8 字节对齐）。
- **追问：`new Object()` 占多少字节？** 开启指针压缩：Mark Word 8 + 类型指针 4 = 12，对齐到 16 字节。
- **追问：为什么 GC 年龄最大 15？** Mark Word 里分代年龄只有 4 位。
- **追问：堆超过 32GB 为什么指针压缩失效？** 压缩指针 32 位 × 8 字节对齐 = 最大寻址 32GB；所以堆设 31GB 往往比 33GB 可用空间更大。

---

## 二、垃圾回收

### 3. 怎么判断对象可以回收？（初级）

**主问：** 怎么判断对象可以回收？
- 引用计数：无法解决循环引用，JVM 不用。
- **可达性分析**：从 GC Roots 出发，不可达的对象可回收。GC Roots 包括：栈中局部变量引用、静态变量、常量、JNI 引用、同步锁持有的对象、活跃线程。
- **四种引用**：强引用（不回收）、软引用（内存不足才回收，适合缓存）、弱引用（下次 GC 就回收，ThreadLocalMap 的 key、WeakHashMap）、虚引用（跟踪回收，管理堆外内存 Cleaner）。
- **追问：ThreadLocal 内存泄漏？** ThreadLocalMap 的 Entry key 是弱引用，value 是强引用；ThreadLocal 被回收后 key 为 null，value 还被线程强引用，线程池线程不会结束就一直泄漏。用完一定 `remove()`。

### 4. 垃圾回收算法？（初级）

**主问：** 垃圾回收算法？
| 算法 | 优点 | 缺点 | 用在 |
|---|---|---|---|
| 标记-清除 | 简单 | 碎片 | CMS 老年代 |
| 标记-复制 | 无碎片、快 | 浪费一半空间 | 新生代（Eden:S0:S1 = 8:1:1） |
| 标记-整理 | 无碎片 | 移动对象慢 | 老年代 |
| 分代收集 | 新生代朝生夕死用复制，老年代用标记整理 | | 大部分收集器 |

### 5. 对象什么时候进入老年代？（中级）

**主问：** 对象什么时候进入老年代？
1. 年龄达到阈值（`MaxTenuringThreshold`，默认 15）。
2. 大对象直接进老年代（`PretenureSizeThreshold`；G1 中超过 Region 一半是 Humongous 对象）。
3. **动态年龄判断**：Survivor 中某个年龄及以下对象总大小超过 Survivor 一半，大于等于该年龄的直接晋升。
4. Minor GC 后 Survivor 放不下，通过**空间分配担保**直接进老年代。
- **追问：什么情况触发 Full GC？** 老年代空间不足、元空间不足、`System.gc()`、晋升失败（promotion failed）、CMS 并发失败（concurrent mode failure）、G1 中混合回收跟不上分配速度（to-space exhausted）。

### 6. 常见垃圾收集器？（中级）

**主问：** 常见垃圾收集器？
| 收集器 | 区域 | 特点 |
|---|---|---|
| Serial / Serial Old | 新 / 老 | 单线程，客户端 |
| Parallel Scavenge / Old | 新 / 老 | 吞吐量优先，JDK 8 默认 |
| CMS | 老 | 低停顿，标记清除，JDK 14 移除 |
| **G1** | 整堆 | Region 化，可预测停顿，JDK 9+ 默认 |
| **ZGC** | 整堆 | 停顿 < 1ms，与堆大小无关，JDK 21 支持分代 |
| Shenandoah | 整堆 | 低停顿，RedHat |

### 7. CMS 的过程和问题？（高级）

**主问：** CMS 的过程和问题？
**过程**：初始标记（STW，只标 GC Roots 直接关联）→ 并发标记 → 重新标记（STW，修正并发期间变动，增量更新）→ 并发清除。
**问题**：CPU 敏感；浮动垃圾，要预留空间，来不及就 concurrent mode failure 退化为 Serial Old（长停顿）；标记清除产生碎片。

### 8. G1 原理？（必问）（高级）

**主问：** G1 原理？（必问）
- 堆划分为大小相等的 **Region**（1~32MB），每个 Region 动态扮演 Eden、Survivor、Old、Humongous。
- **Remembered Set**：每个 Region 记录"谁引用了我"，回收部分 Region 时不用扫描整堆。
- **停顿预测**：根据 `-XX:MaxGCPauseMillis`（默认 200ms）选择回收价值最高（垃圾最多）的 Region 集合（CSet）——Garbage First 名字来源。
- **回收类型**：Young GC → 老年代占用达到 IHOP（默认 45%）启动并发标记（初始标记 → 并发标记 → 最终标记 → 清理）→ Mixed GC（回收年轻代 + 部分老年代）→ 实在不行 Full GC（JDK 10 起并行）。
- **追问：三色标记和漏标？** 白（未访问）、灰（自身访问了子引用没扫完）、黑（全部完成）。并发标记时如果"黑对象新增了对白对象的引用，同时灰对象删除了对该白对象的引用"就会漏标导致误回收。CMS 用**增量更新**（记录新增引用，重新标记时以黑为根重扫），G1 用 **SATB 原始快照**（记录被删除的引用，当作存活，可能产生浮动垃圾但更快）。
- **追问：G1 调优？** 不要设置 `-Xmn`（会让停顿目标失效）；调 `MaxGCPauseMillis`（太小会导致频繁 GC 吞吐下降）；Humongous 对象多就调大 `G1HeapRegionSize`；Mixed GC 跟不上就降低 `InitiatingHeapOccupancyPercent`。

### 9. ZGC 为什么停顿这么短？（高级）

**主问：** ZGC 为什么停顿这么短？
- **染色指针**：把标记信息存在 64 位指针的高位（Marked0、Marked1、Remapped），而不是对象头。
- **读屏障**：应用线程读取对象引用时检查指针颜色，如果对象已被移动就修正引用（自愈）。
- 标记、转移（复制）、重定位几乎全部并发，STW 只有处理根集合的极短时间，与堆大小无关（支持 TB 级堆）。
- JDK 21 分代 ZGC（`-XX:+ZGenerational`，JDK 23 起默认分代）降低了分配压力大时的 CPU 开销。
- **追问：怎么选收集器？** 堆 < 4GB 吞吐优先用 Parallel；通用服务 G1；对延迟极敏感（交易、网关）或大堆用 ZGC。

---

## 三、类加载

### 10. 类加载过程？（中级）

**主问：** 类加载过程？
加载 → 验证 → 准备（静态变量赋零值，`static final` 常量直接赋值）→ 解析（符号引用转直接引用）→ 初始化（执行 `<clinit>`，静态变量赋值和静态代码块，JVM 保证线程安全）。
- **追问：什么时候触发初始化？** new、访问静态变量或方法、反射、初始化子类先初始化父类、main 类。被动引用不触发：通过子类访问父类静态字段只初始化父类；定义数组 `new A[10]`；访问编译期常量。
- **追问：静态内部类单例为什么线程安全又懒加载？** 外部类加载时不初始化内部类，第一次调用 `getInstance()` 才初始化，`<clinit>` 由 JVM 加锁保证只执行一次。

### 11. 双亲委派？怎么打破？（中级）

**主问：** 双亲委派？怎么打破？
**双亲委派**：类加载器收到请求先委托父加载器，父加载不了才自己加载。层级：Bootstrap → Platform（JDK 9 前叫 Extension）→ Application → 自定义。
**好处**：避免重复加载，保证核心类安全（自己写的 `java.lang.String` 不会被加载）。
**打破的例子**：
- **SPI（JDBC）**：`DriverManager` 在 Bootstrap 加载，但驱动实现在 classpath，用线程上下文类加载器（TCCL）反向加载。
- **Tomcat**：每个 Web 应用一个 WebAppClassLoader，优先加载自己 `WEB-INF` 下的类，实现应用之间隔离（不同版本的 Spring）。
- **热部署 / OSGi**、**Spring Boot fat jar**（LaunchedURLClassLoader 加载 BOOT-INF/lib）。
- **追问：怎么打破？** 自定义类加载器重写 `loadClass()`（只想遵守双亲委派就重写 `findClass()`）。

---

## 四、JIT 与其他

### 12. JIT 即时编译？（高级）

**主问：** JIT 即时编译？
- 解释执行 + 热点代码编译成机器码。分层编译：C1（快速编译，少量优化）、C2（激进优化）。方法调用计数器和回边计数器触发。
- 优化：方法内联（最重要）、逃逸分析、锁消除、锁粗化、循环展开。
- **追问：为什么服务刚启动时 RT 高？** 还在解释执行，JIT 没编译完（"预热"）；可以用流量预热、JDK 的 CDS / AppCDS 加快启动，或 GraalVM Native Image / CRaC。

### 13. synchronized 锁升级？（高级）

**主问：** synchronized 锁升级？
- 无锁 → 偏向锁（JDK 15 起默认禁用、18 移除相关代码）→ 轻量级锁（CAS 把 Mark Word 复制到栈中的 Lock Record）→ 重量级锁（Monitor，竞争激烈时线程阻塞）。
- **追问：和 ReentrantLock 比？** synchronized 是 JVM 实现、自动释放；ReentrantLock 支持可中断、超时、公平锁、多个 Condition。JDK 21 虚拟线程在 synchronized 块里阻塞会 pin 住载体线程（JDK 24 已解决），所以虚拟线程场景推荐 ReentrantLock。

---

## 五、实验环境：docker-compose 搭建可观测 Java 应用

```yaml
# docker-compose.yml：Spring Boot 应用 + Prometheus + Grafana（JVM 监控面板）
services:
  app:
    image: eclipse-temurin:21-jre
    working_dir: /app
    volumes: ["./target/jvm-lab.jar:/app/app.jar", "./dumps:/dumps"]
    command: >
      java -XX:MaxRAMPercentage=70 -XX:+UseG1GC -XX:MaxGCPauseMillis=200
      -Xlog:gc*:file=/dumps/gc.log:time,uptime,level,tags:filecount=5,filesize=20m
      -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/dumps/
      -XX:+ExitOnOutOfMemoryError
      -XX:NativeMemoryTracking=summary
      -Dcom.sun.management.jmxremote.port=9010 -Dcom.sun.management.jmxremote.rmi.port=9010
      -Dcom.sun.management.jmxremote.authenticate=false -Dcom.sun.management.jmxremote.ssl=false
      -Djava.rmi.server.hostname=localhost
      -jar app.jar
    ports: ["8080:8080", "9010:9010"]
    deploy:
      resources: { limits: { memory: 1g, cpus: "2" } }
  prometheus:
    image: prom/prometheus:latest
    volumes: ["./prometheus.yml:/etc/prometheus/prometheus.yml"]
    ports: ["9090:9090"]
  grafana:
    image: grafana/grafana:latest
    ports: ["3000:3000"]   # 导入 JVM (Micrometer) 面板 ID 4701
```

```yaml
# prometheus.yml
scrape_configs:
  - job_name: app
    metrics_path: /actuator/prometheus
    static_configs: [{ targets: ["app:8080"] }]
```

```bash
docker compose up -d
docker exec -it <app容器> jcmd 1 GC.heap_info         # JRE 镜像没有 jcmd 时换 eclipse-temurin:21-jdk
docker exec -it <app容器> jcmd 1 VM.native_memory summary
# Arthas
docker exec -it <app容器> sh -c "curl -O https://arthas.aliyun.com/arthas-boot.jar && java -jar arthas-boot.jar 1"
```
> 配置要点：容器内用 `MaxRAMPercentage` 而不是写死 `-Xmx`；OOM 时自动 dump 并退出（让 K8s 重启，比"半死不活"好）；GC 日志滚动保存。

---

## 六、线上排查场景题

### 场景1：CPU 飙到 100%
**排查步骤**
```bash
top                                  # 找到 Java 进程 PID
top -Hp <PID>                        # 找到最耗 CPU 的线程 TID
printf '%x\n' <TID>                  # 转 16 进制
jstack <PID> | grep -A 30 <nid>      # 找到线程栈
# 或 Arthas 一条命令：thread -n 3（最忙的 3 个线程）
```
**常见原因**：死循环（HashMap 并发 1.7 环形链表、正则回溯）、频繁 GC（GC 线程占满 CPU，看是不是 `GC task thread`）、大量计算（序列化大对象、加密）、自旋锁竞争。
- **追问：如果是 GC 线程占 CPU？** 转到场景 3 排查 GC。
- **追问：正则回溯？** `(a+)+b` 这类表达式遇到长字符串指数级回溯，改写正则或限制输入长度。

### 场景2：OOM 了怎么排查？
1. 看报错类型：
   - `Java heap space`：堆满，可能内存泄漏或数据量太大；
   - `GC overhead limit exceeded`：98% 时间在 GC 只回收不到 2%；
   - `Metaspace`：动态生成类太多（CGLIB、Groovy 脚本反复编译、类加载器泄漏）；
   - `Direct buffer memory`：Netty 堆外内存没释放；
   - `unable to create native thread`：线程太多（检查线程池、`ulimit -u`）。
2. 拿到 dump（`HeapDumpOnOutOfMemoryError` 或 `jmap -dump:live,format=b,file=heap.hprof <PID>`，会 STW，生产慎用）。
3. MAT / JProfiler 分析：**Leak Suspects**、**Dominator Tree**（谁占内存最大）、看 GC Roots 引用链（是谁持有它不放）。
**常见原因**：
- 一次查询全表数据到内存（`SELECT *` 无分页、导出 Excel）；
- 本地缓存无上限（`static Map` 只放不删）；
- ThreadLocal 没 remove；
- 大量未关闭的连接、流；
- 监听器 / 回调注册后没注销。
- **追问：dump 文件 10GB 怎么分析？** MAT 命令行模式 `ParseHeapDump.sh heap.hprof org.eclipse.mat.api:suspects` 在大内存机器上分析；或者先用 `jmap -histo:live` 看对象统计（快）。

### 场景3：频繁 Full GC / Young GC 停顿长
**排查**：`jstat -gcutil <PID> 1000` 看各区占用和 GC 次数、耗时；分析 GC 日志（GCEasy 网站）。
| 现象 | 可能原因 | 处理 |
|---|---|---|
| Young GC 频繁 | 新生代太小、分配速率高 | 调大新生代，减少临时对象 |
| 每次 Young GC 后老年代上涨很快 | 过早晋升（Survivor 太小、动态年龄） | 调大 Survivor，看对象存活周期 |
| Full GC 后老年代降不下来 | 内存泄漏 | dump 分析 |
| Full GC 后能降下来但又很快涨满 | 堆太小或有大对象 | 扩容、拆分大对象 |
| 元空间触发 Full GC | Metaspace 太小或类泄漏 | 设 `MetaspaceSize` 初始值 |
| 定时 Full GC | 代码或 RMI 调用 `System.gc()` | `-XX:+DisableExplicitGC`（注意 NIO 直接内存依赖它回收） |
- **追问：Young GC 一次 2 秒？** 存活对象多（复制成本高）、Survivor 放不下走担保、卡表扫描慢（老年代引用新生代多）、或者是 STW 前等待线程到达安全点太久（`-Xlog:safepoint` 看 time to safepoint，可能是可数循环 int 不放安全点）。

### 场景4：接口 RT 突然变慢，但 CPU 和内存都正常
- `jstack` 看大量线程是否 `BLOCKED`（锁竞争）或 `WAITING` 在连接池获取连接（`HikariPool.getConnection`）、HTTP 客户端连接池。
- Arthas `trace com.xxx.Service method` 看方法内部每一步耗时；`watch` 看入参返回值。
- 常见原因：数据库慢 SQL、连接池满、下游超时没设置（线程全部阻塞在远程调用）、日志同步写磁盘、锁竞争、GC 停顿（看 GC 日志时间点是否吻合）。

### 场景5：死锁
- `jstack <PID>` 最后会输出 `Found one Java-level deadlock`，列出线程互相持有和等待的锁；Arthas `thread -b`。
- 避免：固定加锁顺序、`tryLock(timeout)`、缩小锁范围。

### 场景6：容器里 Java 进程被 OOMKilled（没有 Java OOM 日志）
- 说明是进程总内存超过容器限制，被内核杀掉，堆不一定满。
- 排查堆外：`-XX:NativeMemoryTracking=summary` + `jcmd <PID> VM.native_memory summary` 对比各部分；线程数 × 栈大小；Netty 直接内存；glibc malloc 的 arena 碎片（设置 `MALLOC_ARENA_MAX=2` 或换 jemalloc）。
- 调整：堆占容器内存 60%~75%，限制 `MaxDirectMemorySize`、`MaxMetaspaceSize`。

### 场景7：服务启动慢 / 刚发布 RT 抖动
- 原因：类加载多、JIT 未预热、连接池懒初始化、缓存未加载。
- 方案：启动后先做预热请求再接入流量（K8s readiness probe 配合预热接口）、连接池 `minimumIdle` 预建连接、AppCDS、Spring 的 `spring.main.lazy-initialization` 要谨慎。

### 场景8：JVM 参数怎么设？（给一套 8C16G 的线上配置）
```bash
-Xms10g -Xmx10g                       # 固定堆大小，避免扩缩容
-XX:+UseG1GC -XX:MaxGCPauseMillis=100
-XX:MetaspaceSize=256m -XX:MaxMetaspaceSize=512m
-XX:MaxDirectMemorySize=1g
-Xss512k                              # 线程多时减小栈
-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/data/dump/
-Xlog:gc*,safepoint:file=/data/logs/gc-%t.log:time,uptime:filecount=10,filesize=50m
-XX:+ParallelRefProcEnabled
```
- **追问：为什么 Xms = Xmx？** 避免堆扩展收缩带来的 Full GC 和停顿；启动时就确认内存可用。

---

## 七、代码演示（每段都可以复现一个面试场景）

### 7.1 复现堆 OOM + 内存泄漏
```java
// 启动参数：-Xmx64m -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=./dumps
@RestController
public class LeakController {
    // 典型泄漏：static 集合只放不删
    private static final Map<String, byte[]> CACHE = new HashMap<>();

    @GetMapping("/leak")
    public int leak(@RequestParam(defaultValue = "100") int n) {
        for (int i = 0; i < n; i++) CACHE.put(UUID.randomUUID().toString(), new byte[1024 * 100]);
        return CACHE.size();
    }
}
// 用 MAT 打开 dump：Dominator Tree 第一名是 HashMap，GC Root 路径指向 LeakController.CACHE
```

**修复：有上限、有过期的本地缓存（Caffeine）**
```java
Cache<String, byte[]> cache = Caffeine.newBuilder()
        .maximumWeight(50 * 1024 * 1024)                  // 按字节上限
        .weigher((String k, byte[] v) -> v.length)
        .expireAfterWrite(Duration.ofMinutes(10))
        .recordStats()
        .build();
```

### 7.2 复现 CPU 100% 和死锁
```java
@RestController
public class TroubleController {

    @GetMapping("/cpu")
    public String cpu() {
        new Thread(() -> { while (true) { Math.sqrt(Math.random()); } }, "busy-loop").start();
        return "started";   // top -Hp 能看到 busy-loop 线程
    }

    private final Object a = new Object(), b = new Object();

    @GetMapping("/deadlock")
    public String deadlock() {
        new Thread(() -> { synchronized (a) { sleep(100); synchronized (b) {} } }, "t1").start();
        new Thread(() -> { synchronized (b) { sleep(100); synchronized (a) {} } }, "t2").start();
        return "started";   // jstack 输出 Found one Java-level deadlock；Arthas thread -b
    }

    private static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) {} }
}
```

### 7.3 ThreadLocal 正确用法（线程池里必须 remove）
```java
public final class UserContext {
    private static final ThreadLocal<Long> UID = new ThreadLocal<>();
    public static void set(Long uid) { UID.set(uid); }
    public static Long get() { return UID.get(); }
    public static void clear() { UID.remove(); }
}

@Component
public class UserContextFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse resp, FilterChain chain)
            throws ServletException, IOException {
        try {
            UserContext.set(parseUid(req));
            chain.doFilter(req, resp);
        } finally {
            UserContext.clear();   // Tomcat 线程会复用：不清理就会串用户 + 泄漏
        }
    }
    private Long parseUid(HttpServletRequest req) { return 1L; }
}
```

### 7.4 堆外内存泄漏演示 + NMT
```java
// -XX:MaxDirectMemorySize=64m -XX:NativeMemoryTracking=summary
@GetMapping("/direct")
public long direct() {
    List<ByteBuffer> keep = DIRECT_HOLDER;            // static List 持有引用
    keep.add(ByteBuffer.allocateDirect(10 * 1024 * 1024));
    return keep.size();   // 约 7 次后：OutOfMemoryError: Direct buffer memory
}
// jcmd <PID> VM.native_memory summary 看 Internal / Other 增长；堆 dump 里只能看到很小的 DirectByteBuffer 对象
```

### 7.5 代码里获取 GC 和内存信息（自建监控）
```java
public final class JvmStats {
    public static Map<String, Object> snapshot() {
        Map<String, Object> m = new LinkedHashMap<>();
        MemoryMXBean mem = ManagementFactory.getMemoryMXBean();
        m.put("heapUsedMB", mem.getHeapMemoryUsage().getUsed() >> 20);
        m.put("nonHeapUsedMB", mem.getNonHeapMemoryUsage().getUsed() >> 20);
        for (GarbageCollectorMXBean gc : ManagementFactory.getGarbageCollectorMXBeans()) {
            m.put(gc.getName() + ".count", gc.getCollectionCount());
            m.put(gc.getName() + ".timeMs", gc.getCollectionTime());
        }
        ThreadMXBean t = ManagementFactory.getThreadMXBean();
        m.put("threads", t.getThreadCount());
        long[] dl = t.findDeadlockedThreads();
        m.put("deadlocked", dl == null ? 0 : dl.length);
        return m;
    }
}
```
> 生产直接用 Micrometer + `spring-boot-starter-actuator` 暴露 `/actuator/prometheus`，配合 Grafana 面板。

### 7.6 Arthas 常用命令速查
| 命令 | 用途 |
|---|---|
| `dashboard` | 线程、内存、GC 总览 |
| `thread -n 3` / `thread -b` | 最忙线程 / 死锁 |
| `trace 类 方法 '#cost > 100'` | 方法内部耗时，只看超过 100ms 的 |
| `watch 类 方法 '{params, returnObj, throwExp}' -x 2` | 看入参、返回值、异常 |
| `stack 类 方法` | 谁调用了这个方法 |
| `jad 类` | 反编译，确认线上代码版本 |
| `heapdump /tmp/h.hprof` | 堆 dump |
| `vmtool --action getInstances --className xxx` | 获取对象实例（查看缓存内容） |
| `profiler start` / `stop` | 火焰图 |

---

## 八、答题模板（排查类）
1. **先止血**：重启 / 扩容 / 摘流量，保留现场（dump、jstack、GC 日志）。
2. **看指标**：CPU、内存、GC、线程数、RT 在什么时间点异常。
3. **定位**：top -Hp + jstack、jstat、MAT、Arthas trace。
4. **根因**：代码（泄漏、死循环、大查询）、配置（堆、池大小）、外部（下游慢）。
5. **预防**：监控告警、压测、代码规范（ThreadLocal remove、缓存有上限、查询分页）。
