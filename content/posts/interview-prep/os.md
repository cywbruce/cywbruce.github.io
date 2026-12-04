---
title: "操作系统面试题库：原理 + 实验环境 + 线上排查 + 代码演示"
date: 2026-12-03
order: 420
summary: "进程线程、死锁、虚拟内存与缺页、Page Cache、零拷贝、inode，Linux 性能排查"
kind: qa
---

> 结构：主问 → 追问 → 答案。以 Linux 为主，后端面试侧重进程线程、内存、IO、文件系统和性能排查。

---

## 一、进程与线程

### 1. 进程、线程、协程区别？（必问）（初级）

**主问：** 进程、线程、协程区别？（必问）
| | 进程 | 线程 | 协程（虚拟线程） |
|---|---|---|---|
| 定义 | 资源分配的基本单位 | CPU 调度的基本单位 | 用户态调度的轻量执行单元 |
| 资源 | 独立地址空间、文件描述符 | 共享进程资源，私有栈和寄存器 | 共享线程，栈很小（KB 级） |
| 切换开销 | 大（切换页表、刷新 TLB） | 中（内核态切换寄存器、栈） | 小（用户态，不进内核） |
| 隔离性 | 一个崩溃不影响其他 | 一个线程崩溃整个进程崩溃 | 同线程 |
| 通信 | IPC | 共享内存（要同步） | 共享内存 / channel |
- **追问：Linux 里进程和线程的实现？** 都是 `task_struct`，通过 `clone()` 的参数决定共享哪些资源（`CLONE_VM`、`CLONE_FILES` 等）。线程就是共享地址空间的进程（轻量级进程 LWP）。Java 线程 1:1 映射到内核线程；虚拟线程是 M:N。
- **追问：为什么线程切换比进程切换快？** 线程切换不需要切换虚拟地址空间（页表），TLB 不失效，缓存局部性好。

### 2. 进程的状态？（初级）

**主问：** 进程的状态？
创建 → 就绪 → 运行 → 阻塞（等待 IO / 事件）→ 就绪 … → 终止。Linux `ps` 中：R（运行 / 就绪）、S（可中断睡眠）、**D（不可中断睡眠，通常在等磁盘 IO，kill 不掉）**、Z（僵尸）、T（停止）。
- **追问：僵尸进程和孤儿进程？** **僵尸进程**：子进程退出了，父进程没有调用 `wait()` 回收，进程表项（PID、退出状态）残留，大量积累会耗尽 PID。处理：父进程处理 SIGCHLD 并 wait；杀掉父进程让 init 接管回收。**孤儿进程**：父进程先退出，子进程被 init（PID 1）收养，无害。
- **追问：容器里为什么要关心 PID 1？** 容器里的 PID 1 要负责回收僵尸进程和转发信号；Java 进程作为 PID 1 不会回收僵尸子进程，用 `tini` / `dumb-init` 或 `docker run --init`（见 K8s 题库主问 5）。

### 3. 进程间通信（IPC）方式？（初级）

**主问：** 进程间通信（IPC）方式？
| 方式 | 特点 |
|---|---|
| 管道（pipe） | 半双工，父子进程间，`ls | grep` |
| 命名管道（FIFO） | 有文件名，无亲缘关系的进程也能用 |
| 消息队列 | 内核中的消息链表 |
| **共享内存** | 最快（不经过内核拷贝），需配合信号量同步 |
| 信号量 | 计数器，用于同步互斥 |
| 信号（signal） | 异步通知：SIGTERM(15)、SIGKILL(9，不能捕获)、SIGINT(2，Ctrl+C)、SIGHUP、SIGCHLD |
| **Socket** | 可跨机器，Unix Domain Socket 用于本机高效通信（Docker、MySQL 本地连接） |
- **追问：`kill -9` 和 `kill -15` 区别？** 15（SIGTERM）可以被捕获，程序执行清理逻辑（Java 的 ShutdownHook、Spring 优雅停机）；9（SIGKILL）直接被内核杀死，不执行任何清理。生产先 15，超时再 9。

### 4. 进程调度算法？（中级）

**主问：** 进程调度算法？
- 先来先服务、短作业优先、时间片轮转、优先级调度、多级反馈队列（经典教材）。
- **Linux CFS（完全公平调度）**：按 vruntime（虚拟运行时间，按 nice 权重缩放）排序的红黑树，每次选 vruntime 最小的任务运行。6.6 内核起替换为 **EEVDF** 调度器。
- 实时调度：SCHED_FIFO、SCHED_RR。
- **追问：CPU 使用率高和负载（load average）高的区别？** load average 是处于 R 状态和 **D 状态**的平均进程数（1、5、15 分钟），所以 IO 等待多时 load 高但 CPU 使用率可能不高。load 和 CPU 核数比较判断是否过载。

### 5. 用户态和内核态？系统调用？（中级）

**主问：** 用户态和内核态？系统调用？
- CPU 特权级：内核态可以执行所有指令、访问所有内存；用户态受限。
- 用户态进入内核态的方式：**系统调用**（read、write、open、fork、mmap）、异常（缺页）、中断（时钟、网卡、磁盘）。
- 系统调用开销：保存上下文、切换栈、权限检查（几十到几百纳秒），频繁小 IO 时开销明显 → 批量、缓冲、零拷贝、io_uring。
- **追问：`strace` 是什么？** 跟踪进程的系统调用，排查程序卡在哪个调用（`strace -f -p PID -e trace=network`）。

---

## 二、同步与死锁

### 6. 死锁的四个必要条件？怎么预防？（必问）（中级）

**主问：** 死锁的四个必要条件？怎么预防？（必问）
1. **互斥**：资源只能被一个进程使用；
2. **占有并等待**：持有资源的同时等待其他资源；
3. **不可剥夺**：资源不能被强制抢走；
4. **循环等待**：形成等待环。
- **预防**（破坏任一条件）：一次性申请所有资源（破坏 2）；申请不到就释放已有资源 / 超时（`tryLock`，破坏 3）；**按固定顺序申请资源**（破坏 4，最常用）。
- **避免**：银行家算法（分配前检查是否进入不安全状态）。
- **检测与恢复**：资源分配图检测环，终止进程或回滚（MySQL InnoDB 就是检测死锁后回滚代价小的事务）。

### 7. 互斥锁、自旋锁、读写锁、信号量？（中级）

**主问：** 互斥锁、自旋锁、读写锁、信号量？
- **互斥锁**：拿不到就睡眠（线程切换），适合临界区较长。
- **自旋锁**：拿不到就循环等待，不切换线程，适合临界区很短、多核；单核上自旋没意义。
- **读写锁**：读共享写独占。
- **信号量**：计数，P（减）V（加）操作，可以实现互斥（二元信号量）和同步。
- **条件变量**：配合互斥锁，等待某个条件成立（Java 的 Condition）。
- **追问：用户态锁怎么实现的？** Linux **futex**：无竞争时在用户态通过原子 CAS 完成，有竞争时才进入内核排队睡眠。Java 的 `LockSupport.park` 和 synchronized 重量级锁底层都依赖 futex。

### 8. 经典同步问题？（中级）

**主问：** 经典同步问题？
生产者消费者（见并发题库 7.5）、读者写者、哲学家就餐（按编号顺序拿筷子 / 最多 N-1 人同时拿 / 服务员仲裁）。

---

## 三、内存管理

### 9. 虚拟内存是什么？为什么需要？（必问）（中级）

**主问：** 虚拟内存是什么？为什么需要？（必问）
- 每个进程拥有独立的、连续的虚拟地址空间（64 位 Linux 用户空间 128TB），由 MMU 通过页表映射到物理内存。
- **好处**：进程隔离（互不干扰）；程序可以使用比物理内存更大的空间（按需调页 + swap）；简化内存分配（虚拟连续、物理可以不连续）；共享内存（多个进程的虚拟页映射到同一物理页，如共享库）。
- **追问：进程的虚拟地址空间布局？** 从低到高：代码段（text）→ 数据段（已初始化全局变量）→ BSS（未初始化）→ 堆（向上增长，malloc / brk）→ 内存映射区（mmap、共享库）→ 栈（向下增长）→ 内核空间。

### 10. 分页、页表、多级页表、TLB？（高级）

**主问：** 分页、页表、多级页表、TLB？
- 内存按固定大小的**页**（通常 4KB）管理，虚拟页 → 物理页框的映射存在页表中。
- **多级页表**：单级页表 64 位地址空间太大；x86-64 用 4 级（5 级）页表，只为实际使用的部分分配下级页表，节省空间。代价是一次地址转换要多次访问内存。
- **TLB**：页表项的高速缓存，命中时不用查页表。进程切换会导致 TLB 失效（ASID / PCID 可以缓解）。
- **大页（HugePage，2MB / 1GB）**：减少页表项和 TLB miss，数据库（Oracle、PostgreSQL）常用。**透明大页（THP）**会导致内存分配时的延迟抖动，Redis、MongoDB 建议关闭（见 Redis 题库主问 3）。

### 11. 缺页中断？页面置换算法？（中级）

**主问：** 缺页中断？页面置换算法？
- 访问的虚拟页没有映射到物理内存 → 触发缺页异常 → 内核分配物理页（从磁盘或 swap 读入数据）→ 更新页表 → 重新执行指令。
  - **次缺页（minor）**：页已在内存中（比如共享库已被其他进程加载、或首次访问匿名页），只需建立映射；
  - **主缺页（major）**：需要从磁盘读，很慢。
- **置换算法**：OPT（最优，理论）、FIFO（Belady 异常）、**LRU**、Clock（近似 LRU）、LFU。Linux 用双链表（active / inactive）的近似 LRU，6.1 起有 MGLRU。
- **追问：Redis 和 MySQL 怎么实现 LRU？** Redis 近似 LRU（采样）；InnoDB Buffer Pool 用改进的 LRU（old / young 分区，防止全表扫描把热数据挤出去）。

### 12. swap 和 OOM Killer？（中级）

**主问：** swap 和 OOM Killer？
- 物理内存不足时，把不常用的匿名页换出到 swap 分区。`vm.swappiness` 控制倾向（Java、数据库服务器通常设很低或关闭 swap：GC 扫描被换出的堆页面会导致极长停顿）。
- **OOM Killer**：内存实在不足时，按 `oom_score`（内存占用越大分数越高，可用 `oom_score_adj` 调整）选择进程杀掉。`dmesg | grep -i "killed process"` 查看。容器里超过 cgroup memory limit 同样触发（OOMKilled）。

### 13. fork 和写时复制（COW）？（高级）

**主问：** fork 和写时复制（COW）？
- `fork()` 创建子进程时不立即复制父进程的内存，而是共享物理页并标记为只读；任一方写入时触发缺页异常，才复制那一页。
- 应用：Redis 的 BGSAVE / AOF 重写 fork 子进程生成快照（父进程写入量大时内存可能接近翻倍）；`fork + exec` 启动新程序。
- **追问：fork 一个 50GB 内存的进程慢吗？** 需要复制页表（50GB / 4KB ≈ 1300 万个页表项，约 100MB），可能耗时几百毫秒，期间父进程阻塞 → Redis 单实例内存不宜过大。

### 14. malloc 底层？内存碎片？（高级）

**主问：** malloc 底层？内存碎片？
- glibc ptmalloc：小内存（< 128KB）通过 `brk` 扩展堆，从 bins 空闲链表分配；大内存用 `mmap` 单独映射，释放时直接归还系统。
- 多线程下有多个 arena（减少锁竞争），但会导致内存占用偏高（Java 进程 RSS 远大于堆 → `MALLOC_ARENA_MAX`、jemalloc、tcmalloc）。
- 内碎片（分配的块比请求的大）、外碎片（空闲内存分散无法满足大块请求）。伙伴系统（buddy）管理物理页，slab 分配器管理内核小对象。

---

## 四、IO 与文件系统

### 15. 一次 read 系统调用发生了什么？Page Cache？（中级）

**主问：** 一次 read 系统调用发生了什么？Page Cache？
1. 用户进程调用 `read()` → 陷入内核；
2. 检查 **Page Cache**，命中直接拷贝到用户缓冲区；
3. 未命中：向块设备发起 IO 请求，进程进入 D 状态等待，DMA 把数据从磁盘读到 Page Cache，中断通知 CPU，再拷贝到用户空间；
4. 返回用户态。
- **Page Cache**：操作系统用空闲内存缓存文件数据，读写都经过它。`write()` 默认只写到 Page Cache（脏页）就返回，由内核后台线程按 `dirty_ratio`、`dirty_expire_centisecs` 刷盘；要保证落盘需要 `fsync()`。
- **追问：`free -h` 里 buff/cache 很大，内存不够了吗？** 不是。缓存在内存紧张时可以被回收，看 `available` 列。
- **追问：Direct IO？** `O_DIRECT` 绕过 Page Cache，应用自己管理缓存（数据库，如 InnoDB `innodb_flush_method=O_DIRECT`，避免双重缓存）。

### 16. 零拷贝？（必问）（高级）

**主问：** 零拷贝？（必问）
| 方式 | 拷贝次数 | 上下文切换 | 说明 |
|---|---|---|---|
| read + write | 4 次（2 次 DMA + 2 次 CPU） | 4 次 | 磁盘 → 内核 → 用户 → socket 缓冲区 → 网卡 |
| mmap + write | 3 次（2 DMA + 1 CPU） | 4 次 | 用户空间和内核共享 Page Cache，省去一次 CPU 拷贝 |
| **sendfile** | 3 次 → 支持 SG-DMA 时 2 次（全部 DMA） | 2 次 | 数据不经过用户空间，Kafka、Nginx 静态文件 |
| splice | 2 次 | 2 次 | 通过管道在两个 fd 之间移动 |
- Java：`FileChannel.transferTo()` 底层是 sendfile；`MappedByteBuffer` 是 mmap（RocketMQ CommitLog）。
- **追问：Kafka 用 sendfile、RocketMQ 用 mmap，为什么？** Kafka 消费时直接把文件内容发到网络，不需要处理消息；RocketMQ 需要在用户态读取消息（按 ConsumeQueue 定位、过滤 Tag），而且消息小、随机读多，mmap 更合适（见 RocketMQ 题库主问 2）。

### 17. IO 多路复用？（中级）

**主问：** IO 多路复用？
select / poll / epoll，见 Netty 题库主问 2。补充 **io_uring**（5.1+）：用户态和内核共享提交队列和完成队列（环形缓冲），批量提交 IO 请求，几乎不需要系统调用，真正的异步 IO（包括文件 IO）。

### 18. 文件系统基本概念？（中级）

**主问：** 文件系统基本概念？
- **inode**：文件元数据（大小、权限、时间、数据块位置），不包括文件名；**目录**是"文件名 → inode 号"的映射表。
- **硬链接**：多个文件名指向同一个 inode（不能跨文件系统、不能链接目录），删除一个不影响另一个（inode 引用计数）；**软链接**：独立 inode，内容是目标路径，目标删除后失效。
- **追问：删除了大日志文件，磁盘空间没释放？** 文件仍被进程打开（fd 引用），inode 不会释放。`lsof | grep deleted` 找到进程，重启进程或 `> /proc/PID/fd/N` 截断。清理日志应该用 `> file` 截断而不是 `rm`。
- **追问：磁盘有空间但无法创建文件？** inode 用完了（大量小文件），`df -i` 查看。
- **日志文件系统（ext4、xfs）**：先写 journal 再写数据，崩溃后可快速恢复一致性（和数据库 WAL 思想相同）。

### 19. 文件描述符（fd）？（中级）

**主问：** 文件描述符（fd）？
- 进程打开的文件、socket、管道都用 fd 表示（整数，0 / 1 / 2 是 stdin / stdout / stderr）。
- 限制：`ulimit -n`（进程级，默认 1024）、`/proc/sys/fs/file-max`（系统级）。高并发服务要调大（`Too many open files`）。
- `ls -l /proc/PID/fd | wc -l` 查看进程打开的 fd 数量。

---

## 五、实验环境：docker-compose 搭建 Linux 性能观测实验室

```yaml
# docker-compose.yml
services:
  lab:
    image: ubuntu:24.04
    command: sleep infinity
    privileged: true                      # 允许 perf、strace、bpftrace
    pid: host                             # 看到宿主机（Docker VM）所有进程
    volumes: ["./scripts:/scripts"]
    deploy:
      resources: { limits: { cpus: "2", memory: 1g } }
  stress:                                 # 制造负载
    image: alexeiled/stress-ng
    command: --cpu 2 --io 2 --vm 1 --vm-bytes 256M --timeout 600s
    profiles: ["load"]
  node-exporter:                          # 主机指标
    image: prom/node-exporter
    pid: host
    volumes: ["/:/host:ro,rslave"]
    command: ["--path.rootfs=/host"]
    ports: ["9100:9100"]
```

```bash
docker compose up -d
docker compose exec lab bash -c "apt-get update && apt-get install -y procps sysstat iotop strace lsof linux-tools-generic bpfcc-tools htop"
docker compose --profile load up -d stress       # 开始施压

docker compose exec lab bash
  top / htop                      # CPU、load、内存
  vmstat 1                        # r（运行队列）、b（D 状态）、si/so（swap）、us/sy/wa、cs（上下文切换）
  mpstat -P ALL 1                 # 每个核的使用率
  pidstat -u -w -p <PID> 1        # 进程 CPU、自愿/非自愿上下文切换
  iostat -x 1                     # 磁盘：%util、await、r/s w/s
  sar -n DEV 1                    # 网卡流量
  free -h; cat /proc/meminfo
  strace -c -p <PID>              # 系统调用统计
  perf top -p <PID>               # 热点函数
```
> Mac 上 Docker 跑在 Linux 虚拟机里，看到的是虚拟机的内核和资源。

---

## 六、线上排查场景题

### 场景1：CPU 使用率 100%
1. `top` 找进程，按 1 看各核；区分 **us**（用户态代码，业务死循环、计算）、**sy**（内核态，系统调用频繁、锁竞争）、**wa**（IO 等待）、**si**（软中断，网络包多）、**st**（虚拟机被宿主机抢占）。
2. Java 进程：`top -Hp` + jstack（见 JVM 题库场景 1）；其他程序：`perf top` / 火焰图。
3. sy 高：`strace -c` 看哪个系统调用多；`pidstat -w` 上下文切换多（线程太多、锁竞争）。

### 场景2：load average 很高但 CPU 使用率不高
- 大量进程处于 **D 状态**（等待 IO）：`ps -eo stat,pid,cmd | grep '^D'`；`iostat -x` 看磁盘 `%util` 接近 100%、`await` 很大；`iotop` 找到读写最多的进程。
- 常见：日志写入过多、磁盘故障、NFS 挂载卡住、swap 频繁。

### 场景3：内存持续上涨 / 被 OOM Killer 杀掉
- `dmesg -T | grep -i oom` 确认；`ps aux --sort=-rss | head` 找到内存最大的进程。
- `cat /proc/PID/status`（VmRSS）、`pmap -x PID`、`smem`。
- Java 进程：区分堆内（jmap）和堆外（NMT），见 JVM 题库场景 2、6。
- 系统层面：slab 内存泄漏（`slabtop`，比如大量 dentry 缓存）。

### 场景4：磁盘满了
- `df -h` 找到满的分区，`du -sh /* | sort -rh | head` 逐层定位；
- 删除了但没释放：`lsof +L1` / `lsof | grep deleted`；
- `df -i` 检查 inode。
- 预防：日志滚动（logrotate、按大小切割并保留 N 个）、磁盘告警。

### 场景5：`Too many open files`
- `ulimit -n` 当前限制；`ls /proc/PID/fd | wc -l` 当前数量；`lsof -p PID | awk '{print $5}' | sort | uniq -c` 看是文件还是 socket 多。
- 原因：连接或文件未关闭（泄漏）、并发量确实大（调大限制 `LimitNOFILE` / `/etc/security/limits.conf`）。

### 场景6：上下文切换过多导致性能下降
- `vmstat` 的 cs 列每秒几十万；`pidstat -w`：**自愿切换**（cswch，等待资源：IO、锁）多说明资源竞争；**非自愿切换**（nvcswch，时间片用完被抢占）多说明 CPU 争抢、线程数过多。
- 解决：减少线程数（线程池大小合理）、减少锁竞争、异步 IO。

### 场景7：服务响应偶发卡顿几百毫秒
- 可能原因：GC 停顿、THP 内存整理（`khugepaged`）、swap、fork（Redis BGSAVE）、日志同步刷盘、CPU 被 cgroup 限流（容器 CPU limit，`cat /sys/fs/cgroup/cpu.stat` 看 `nr_throttled`）、NUMA 跨节点访问。

---

## 七、代码演示

### 7.1 进程创建与信号处理（Java 调用外部进程 + 优雅退出）
```java
public class SignalDemo {
    public static void main(String[] args) throws Exception {
        // ShutdownHook：收到 SIGTERM / SIGINT 时执行，kill -9 不会执行
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            System.out.println("cleaning up: flush buffers, close connections, deregister");
        }, "shutdown-hook"));

        // 启动子进程，必须读取输出并 waitFor，否则缓冲区满会阻塞子进程，不等待会留下僵尸进程
        Process p = new ProcessBuilder("sh", "-c", "for i in 1 2 3; do echo tick $i; sleep 1; done")
                .redirectErrorStream(true).start();
        try (var r = new BufferedReader(new InputStreamReader(p.getInputStream()))) {
            r.lines().forEach(System.out::println);
        }
        System.out.println("child exit code = " + p.waitFor());     // waitFor 相当于 wait()，回收子进程

        System.out.println("pid=" + ProcessHandle.current().pid() + "，在另一个终端执行 kill -15 " + ProcessHandle.current().pid());
        Thread.sleep(Long.MAX_VALUE);
    }
}
```

### 7.2 零拷贝：传统拷贝 vs transferTo vs mmap
```java
public class ZeroCopyDemo {
    // 传统：read 到用户缓冲区再 write（4 次拷贝）
    static void traditional(Path src, Path dst) throws IOException {
        try (InputStream in = Files.newInputStream(src); OutputStream out = Files.newOutputStream(dst)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
        }
    }

    // sendfile：FileChannel.transferTo，数据不经过用户空间
    static void sendfile(Path src, Path dst) throws IOException {
        try (FileChannel in = FileChannel.open(src, StandardOpenOption.READ);
             FileChannel out = FileChannel.open(dst, StandardOpenOption.CREATE, StandardOpenOption.WRITE)) {
            long pos = 0, size = in.size();
            while (pos < size) pos += in.transferTo(pos, size - pos, out);   // 单次最多 2GB，要循环
        }
    }

    // mmap：把文件映射进地址空间，像访问内存一样读写（RocketMQ CommitLog）
    static long mmapSum(Path src) throws IOException {
        try (FileChannel ch = FileChannel.open(src, StandardOpenOption.READ)) {
            MappedByteBuffer mb = ch.map(FileChannel.MapMode.READ_ONLY, 0, Math.min(ch.size(), Integer.MAX_VALUE));
            long sum = 0;
            while (mb.hasRemaining()) sum += mb.get();                         // 首次访问每页触发缺页中断
            return sum;
        }
    }

    public static void main(String[] args) throws IOException {
        Path src = Path.of("big.bin");
        if (!Files.exists(src)) try (var ch = FileChannel.open(src, StandardOpenOption.CREATE, StandardOpenOption.WRITE)) {
            ch.write(ByteBuffer.allocate(1), 512L * 1024 * 1024);            // 512MB 稀疏文件
        }
        long t = System.nanoTime(); traditional(src, Path.of("a.bin"));
        System.out.printf("traditional %dms%n", (System.nanoTime() - t) / 1_000_000);
        t = System.nanoTime(); sendfile(src, Path.of("b.bin"));
        System.out.printf("transferTo  %dms%n", (System.nanoTime() - t) / 1_000_000);
        // 注意：第二次运行时文件已在 Page Cache，结果会更快 —— 测试前用 echo 3 > /proc/sys/vm/drop_caches 清缓存
    }
}
```

### 7.3 fsync：写入真正落盘（理解 Page Cache 和持久性）
```java
static void durableAppend(Path file, String line) throws IOException {
    try (FileChannel ch = FileChannel.open(file, StandardOpenOption.CREATE, StandardOpenOption.APPEND)) {
        ch.write(ByteBuffer.wrap((line + "\n").getBytes(StandardCharsets.UTF_8)));   // 只到 Page Cache
        ch.force(false);   // fsync / fdatasync：落盘后才返回；断电也不丢（Redis appendfsync always、MySQL 双 1 的本质）
    }
}
```

### 7.4 死锁演示 + 按顺序加锁预防
```java
public class DeadlockDemo {
    record Account(int id, AtomicLong balance, ReentrantLock lock) {
        Account(int id, long b) { this(id, new AtomicLong(b), new ReentrantLock()); }
    }

    // 错误：按参数顺序加锁，A→B 和 B→A 同时发生就死锁
    static void transferBad(Account from, Account to, long amt) {
        from.lock().lock();
        try {
            sleep(10);
            to.lock().lock();
            try { from.balance().addAndGet(-amt); to.balance().addAndGet(amt); }
            finally { to.lock().unlock(); }
        } finally { from.lock().unlock(); }
    }

    // 正确：按 id 顺序加锁，破坏"循环等待"条件
    static void transferGood(Account from, Account to, long amt) {
        Account first = from.id() < to.id() ? from : to;
        Account second = first == from ? to : from;
        first.lock().lock();
        try {
            second.lock().lock();
            try { from.balance().addAndGet(-amt); to.balance().addAndGet(amt); }
            finally { second.lock().unlock(); }
        } finally { first.lock().unlock(); }
    }

    // 另一种：tryLock 超时，破坏"不可剥夺"条件
    static boolean transferTry(Account from, Account to, long amt) throws InterruptedException {
        if (from.lock().tryLock(100, TimeUnit.MILLISECONDS)) {
            try {
                if (to.lock().tryLock(100, TimeUnit.MILLISECONDS)) {
                    try { from.balance().addAndGet(-amt); to.balance().addAndGet(amt); return true; }
                    finally { to.lock().unlock(); }
                }
            } finally { from.lock().unlock(); }
        }
        return false;   // 调用方随机退避后重试
    }

    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) {} }
}
```

### 7.5 LRU 缓存（页面置换算法手写题）
```java
public class LRUCache<K, V> {
    private final int capacity;
    private final Map<K, Node<K, V>> map = new HashMap<>();
    private final Node<K, V> head = new Node<>(null, null), tail = new Node<>(null, null);   // 哨兵

    static final class Node<K, V> { K k; V v; Node<K, V> prev, next; Node(K k, V v) { this.k = k; this.v = v; } }

    public LRUCache(int capacity) { this.capacity = capacity; head.next = tail; tail.prev = head; }

    public V get(K k) {
        Node<K, V> n = map.get(k);
        if (n == null) return null;
        moveToHead(n);                    // 访问后变为最近使用
        return n.v;
    }

    public void put(K k, V v) {
        Node<K, V> n = map.get(k);
        if (n != null) { n.v = v; moveToHead(n); return; }
        if (map.size() == capacity) {     // 淘汰最久未使用（尾部）
            Node<K, V> lru = tail.prev;
            remove(lru);
            map.remove(lru.k);
        }
        n = new Node<>(k, v);
        addFirst(n);
        map.put(k, n);
    }

    private void moveToHead(Node<K, V> n) { remove(n); addFirst(n); }
    private void remove(Node<K, V> n) { n.prev.next = n.next; n.next.prev = n.prev; }
    private void addFirst(Node<K, V> n) { n.next = head.next; n.prev = head; head.next.prev = n; head.next = n; }
}
// 简化版：new LinkedHashMap<>(cap, 0.75f, true) { protected boolean removeEldestEntry(Map.Entry e) { return size() > cap; } }
```

### 7.6 文件 fd 泄漏复现
```java
// 不关闭流 → fd 持续增长 → Too many open files
// 查看：ls /proc/<pid>/fd | wc -l
List<InputStream> leaked = new ArrayList<>();
for (int i = 0; i < 100_000; i++) leaked.add(Files.newInputStream(Path.of("/etc/hosts")));
// 修复：try (InputStream in = Files.newInputStream(p)) { ... }
```

### 7.7 亮点
| 点 | 能讲什么 |
|---|---|
| ShutdownHook vs kill -9 | 信号、优雅退出 |
| Process 必须读输出 + waitFor | 管道缓冲区、僵尸进程 |
| transferTo / mmap | 零拷贝、缺页中断 |
| `force()` | Page Cache 与持久化 |
| 按顺序加锁 / tryLock | 死锁四条件 |
| 手写 LRU | 页面置换 |
| fd 泄漏 | 文件描述符限制 |

---

## 八、答题模板
1. **进程线程**：区别、切换开销、状态（D 和 Z）、IPC、信号。
2. **同步**：死锁四条件和预防、各种锁、futex。
3. **内存**：虚拟内存、页表和 TLB、缺页、置换、COW、swap、OOM。
4. **IO**：Page Cache、fsync、零拷贝、IO 多路复用、文件系统 inode。
5. **排查**：top / vmstat / iostat / pidstat / strace / lsof / perf，按 us、sy、wa、load 区分问题。
