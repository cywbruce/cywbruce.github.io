---
title: "Java 算法笔试急救速成：题型判断、核心模板与经典题解"
date: 2026-12-09
order: 519
summary: "零刷题基础的逐步讲解：先读懂题型和输入格式，再手推哈希、滑窗、前缀和、二分、贪心、DFS/BFS、DP、栈、链表、堆、回溯与二叉树，每类都有 Java 模板、手推表和常见错误"
kind: guide
interview: false
---

> **先别试图一下午学完所有算法。** 笔试的目标是尽可能拿到确定的分：先读懂输入输出、先做能做的题、用熟悉的模板解决常见题，再检查边界。本文面向刚开始刷题的人：每类题都会从「题目在问什么 → 为什么想到这个算法 → 拿小例子手推 → 代码每一步做什么 → 常见错误」讲起。先理解流程，再记模板；不要只背代码。

> **怎么使用：** 先看第一、二节，确保会读题和处理输入；然后按顺序学习哈希、滑窗、前缀和、二分、贪心、搜索、DP，再看栈、链表、堆、回溯和二叉树。时间很紧就先看第十二节的学习计划，按计划挑重点。每看一题，先遮住代码，自己用文中的小例子走一遍，再打开代码核对。想一页看完所有套路，参见[算法精简版：骨架模板 + 典型题](/posts/interview-prep/algorithm-cheatsheet/)；想看更多题型和进阶题解，参见[算法高频题完整指南](/posts/interview-prep/algorithm/)；华为 OD 机考可继续看[机考应对方法](/posts/huawei-od/algorithm-exam-playbook/)和[塔基 1–10 题解](/posts/huawei-od/tower-base-01-10/)。

## 一、临考先记住这套答题流程

1. **读输入输出**：输入几行、数据是否多组、下标从 0 还是 1、输出格式是否有空格/换行。
2. **看数据范围**：`n <= 20` 常见回溯/状态压缩；`n <= 10^3` 可能允许 `O(n²)`；`n <= 10^5` 通常要 `O(n log n)` 或 `O(n)`。
3. **先写最直白的解法**，说清它慢在哪里，再选优化：重复查找用哈希，连续区间用滑窗/前缀和，最短步数用 BFS，最优值用 DP 或贪心。
4. **先拿稳分**：不会的题先跳过；完成后手推样例，再检查空输入、单元素、重复值、负数、最大数据和整数溢出。
5. **复杂度要说得出**：排序通常 `O(n log n)`；一次扫描通常 `O(n)`；嵌套扫描通常 `O(n²)`。

### 题面信号速查

| 题目在问什么 / 题面信号 | 优先想到 |
|---|---|
| 找一对数、统计次数、去重、快速判断是否存在 | `HashMap` / `HashSet` |
| 最长/最短的**连续**子串或子数组，条件随窗口扩缩可维护 | 滑动窗口 |
| 多次查询区间和；或和为 K 且数组可能有负数 | 前缀和 + 哈希 |
| 网格连通块、可达性、树的遍历 | DFS / BFS |
| 无权图最少走几步、迷宫最短路 | BFS |
| 局部选择后能证明不会妨碍全局最优；区间安排 | 贪心 + 排序 |
| “最大/最小/多少种方法”，当前答案由较小子问题组合 | 动态规划 |
| 有序数组找位置；或答案范围内存在单调可行性 | 二分查找 / 二分答案 |
| 排列、组合、所有方案 | 回溯（选择 → 递归 → 撤销选择） |

**注意：** 滑动窗口要求窗口条件能随着左右端移动而维护；数组含负数时，“和不超过 K”一般不能直接用普通滑窗，应考虑前缀和等方法。

### 不会判断时，先把题目改写成三个问题

1. **我需要返回什么？** 一个下标、一个数量、一个最大/最小值，还是所有方案？“所有方案”通常比“最优值”更像回溯。
2. **答案依赖什么结构？** 是否必须连续？是否有顺序？元素是否能重复使用？这是区分窗口、排序、图搜索、背包 DP 的关键。
3. **最简单的解法重复做了什么？** 对每个元素重新扫描数组 → 考虑哈希；对每个区间重新求和 → 前缀和；重复探索已经走过的位置 → 访问标记/记忆化。

例如“找数组中和为 10 的两个数”：暴力是每个数都和后面所有数比较；重复工作是不断重新寻找“补数”，所以把已看过的数放进哈希表。题型不是靠题目名字猜，而是靠这类重复工作识别出来。

## 二、Java ACM 输入输出模板

笔试若给的是 `Main` 程序（ACM 模式），类名必须是 `Main`，不要写 `package`。这个模板按空白字符切分 token，适用于整数、单词等常见输入；若题目要求保留一整行（行内包含空格），改用 `BufferedReader.readLine()` 读取该行。

**先看清平台给你的代码形状。** LeetCode 常给 `class Solution` 和方法签名，只需补方法；牛客/华为 OD/ACM 常要求自己写 `public class Main`、读标准输入并打印结果。不要把 LeetCode 的方法答案原样提交到 ACM 平台。

比如输入：

```text
5
3 1 4 1 5
```

第一项 `5` 是元素个数，之后读 5 个整数。空格和换行对 token 输入来说效果相同，`nextInt()` 每调用一次就取下一个整数：

```java
int n = fs.nextInt();
int[] a = new int[n];
for (int i = 0; i < n; i++) {
    a[i] = fs.nextInt();
}
```

若题目是多组输入并以 EOF 结束，先读字符串判断结束，避免在未知有没有下一组时直接调用 `nextInt()`：

```java
String token;
while ((token = fs.next()) != null) {
    int n = Integer.parseInt(token);
    // 再读取这一组剩余数据并处理
}
```

```java
import java.io.*;
import java.util.*;

public class Main {
    static class FastScanner {
        private final InputStream in = System.in;
        private final byte[] buffer = new byte[1 << 16];
        private int ptr = 0, len = 0;

        private int read() throws IOException {
            if (ptr >= len) {
                len = in.read(buffer);
                ptr = 0;
                if (len <= 0) return -1;
            }
            return buffer[ptr++] & 0xff;
        }

        String next() throws IOException {
            int c;
            while ((c = read()) != -1 && c <= ' ') {}
            if (c == -1) return null;
            StringBuilder s = new StringBuilder();
            do {
                s.append((char) c);
                c = read();
            } while (c != -1 && c > ' ');
            return s.toString();
        }

        int nextInt() throws IOException {
            return Integer.parseInt(next());
        }

        long nextLong() throws IOException {
            return Long.parseLong(next());
        }
    }

    public static void main(String[] args) throws Exception {
        FastScanner fs = new FastScanner();
        StringBuilder out = new StringBuilder();
        // 按题目格式读取；多组输入时可用 while ((token = fs.next()) != null)
        int n = fs.nextInt();
        out.append(n).append('\n');
        System.out.print(out);
    }
}
```

若题目明确是单行/多行文本而非 token，可用：

```java
BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
String line = br.readLine();
```

提交前快速检查：`long` 求和；比较器用 `Integer.compare(a, b)`；`PriorityQueue` 默认小根堆；数组最后一个下标是 `length - 1`；输出不要多打调试信息。

### 常见输入格式怎么读

上面的 token 读法覆盖"空格、换行分隔的数字"。笔试还经常出现下面几种格式，统一用 `BufferedReader` 先读整行，再自己拆：

```java
BufferedReader br = new BufferedReader(new InputStreamReader(System.in));

// 1) 一行逗号分隔：1,2,3,4
int[] a = Arrays.stream(br.readLine().trim().split(","))
        .map(String::trim).mapToInt(Integer::parseInt).toArray();

// 2) 方括号数组：[1,2,3]（空数组写成 []）
String s = br.readLine().trim();
s = s.substring(1, s.length() - 1);                 // 去掉首尾方括号
int[] nums = s.isBlank() ? new int[0]
        : Arrays.stream(s.split(",")).map(String::trim).mapToInt(Integer::parseInt).toArray();

// 3) 一整行带空格的句子：直接保留整行
String sentence = br.readLine();

// 4) 读到文件结束，每行一组数据
String line;
while ((line = br.readLine()) != null) {
    line = line.trim();
    if (line.isEmpty()) continue;                    // 跳过空行
    // 处理这一行
}
```

**二维数组 `[[1,2],[3,4]]`**：去掉最外层的 `[[` 和 `]]`，再按 `],[` 切开每一行。

```java
static int[][] parseMatrix(String s) {
    s = s.trim();
    if (s.equals("[]") || s.equals("[[]]")) return new int[0][];
    s = s.substring(2, s.length() - 2);              // 去掉最外层 [[ 和 ]]
    String[] rows = s.split("\\],\\s*\\[");          // split 用的是正则，方括号要转义
    int[][] g = new int[rows.length][];
    for (int i = 0; i < rows.length; i++) {
        g[i] = rows[i].isBlank() ? new int[0]
                : Arrays.stream(rows[i].split(",")).map(String::trim).mapToInt(Integer::parseInt).toArray();
    }
    return g;
}
```

**题目给链表或树时**，ACM 模式要自己建。链表：

```java
static class ListNode {
    int val; ListNode next;
    ListNode(int val) { this.val = val; }
}

static ListNode build(int[] a) {
    ListNode dummy = new ListNode(0), tail = dummy;  // dummy 让"第一个节点"和其他节点写法一样
    for (int x : a) { tail.next = new ListNode(x); tail = tail.next; }
    return dummy.next;
}
```

树一般按层序给出，例如 `[3,9,20,null,null,15,7]`，建树代码见[完整指南的"节点定义"一节](/posts/interview-prep/algorithm/)。

**输出容易丢分的地方**

- 数组输出用空格分隔，末尾不要多一个空格：先用 `StringJoiner sj = new StringJoiner(" ")` 收集，最后打印 `sj`。
- 输出很多行时，把结果拼进一个 `StringBuilder`，最后只调用一次 `System.out.print`；逐行 `println` 可能超时。
- 保留两位小数：`System.out.printf("%.2f%n", x);`
- 题目要求取模时，每一步乘法、加法之后都要取模，乘之前先转成 `long`：`(long) a * b % MOD`。

### Java 常用 API 速查（写题时最常翻的一张表）

| 想做的事 | 写法 | 注意 |
|---|---|---|
| 数组排序 | `Arrays.sort(a)` | `int[]` 不能直接降序，降序要用 `Integer[]` 配 `Collections.reverseOrder()` |
| 按某一列排序 | `Arrays.sort(iv, (x, y) -> Integer.compare(x[0], y[0]))` | 不要写 `x[0] - y[0]`，可能溢出 |
| 填充初值 | `Arrays.fill(dp, -1)` | 二维要逐行 fill |
| 计数 | `map.merge(x, 1, Integer::sum)` | 等价于 `put(x, getOrDefault(x, 0) + 1)` |
| 分组 | `map.computeIfAbsent(k, z -> new ArrayList<>()).add(v)` | |
| 栈 | `Deque<Integer> st = new ArrayDeque<>()`，`push / pop / peek` | 不要用老的 `Stack` 类 |
| 队列 | 同一个 `ArrayDeque`，`offer / poll / peek` | 栈和队列不要混用一组方法 |
| 小顶堆 / 大顶堆 | `new PriorityQueue<>()` / `new PriorityQueue<>(Collections.reverseOrder())` | 默认是小顶堆 |
| 有序集合 | `TreeMap.floorKey(x)`（≤x 的最大键）、`ceilingKey(x)` | 找"最接近的值"时很好用 |
| 字符串拼接 | `StringBuilder`：`append`、`reverse()`、`deleteCharAt(sb.length() - 1)` | 循环里不要用 `+` 拼字符串 |
| 字符转数字 | `c - '0'`；字母下标 `c - 'a'` | |
| 子串 | `s.substring(l, r)` | 左闭右开，不包含 `r` |
| 字符串比较 | `a.equals(b)` | 不要用 `==` |
| List 转数组 | `list.stream().mapToInt(Integer::intValue).toArray()` | |
| 最值 | `Integer.MAX_VALUE`、`Long.MAX_VALUE` | `MAX_VALUE + 1` 会变成负数 |

## 三、五个最常用的数组套路

### 1. 哈希表：两数之和

**题意：** 找到两个不同下标，使 `nums[i] + nums[j] == target`。例如 `nums = [2, 7, 11, 15]`、`target = 9`，答案是下标 `[0, 1]`，因为 `2 + 7 = 9`。

**先看暴力解为什么慢：** 取下标 0 的数，挨个试后面的数；再取下标 1，继续试后面所有数。`n` 个数最多要比较约 `n × n` 次，时间是 `O(n²)`。

**优化的关键问题：** 当前数是 `x`，要和它配对的数只有一个：`target - x`。如果把“之前见过的数 → 它的下标”放在 `HashMap` 里，就能快速查有没有这个补数。

手推一遍：

| 当前下标 `i` | 当前数 `x` | 需要的补数 `target-x` | 已存的数 | 操作 |
|---:|---:|---:|---|---|
| 0 | 2 | 7 | `{}` | 没找到 7，把 `2 → 0` 存入 |
| 1 | 7 | 2 | `{2 → 0}` | 找到 2，返回 `[0, 1]` |

```java
// 返回两个下标；题目保证存在答案时，最终一定会在循环中返回。
static int[] twoSum(int[] nums, int target) {
    Map<Long, Integer> index = new HashMap<>();
    for (int i = 0; i < nums.length; i++) {
        long need = (long) target - nums[i];
        if (index.containsKey(need)) {
            return new int[]{index.get(need), i};
        }
        index.put((long) nums[i], i);
    }
    return new int[0];
}
```

**为什么必须“先查再放”？** 如果当前数是 4、目标是 8，若先把当前的 4 放进去，再查补数 4，就可能错误地把同一个下标用两次。先查旧元素、再保存当前元素，可以保证两个下标不同。时间 `O(n)`，空间 `O(n)`。注意示例用 `long` 计算补数，避免极端整数做减法时溢出。

### 2. 滑动窗口：无重复字符的最长子串

**题意：** 找最长的、没有重复字符的**连续子串**。`"abcabcbb"` 的答案是 3，对应 `"abc"`。子串必须连续，不能跳过中间字符。

把窗口想成字符串上的一段 `[left, right]`：右边界逐格向右走，尝试把新字符加入窗口；如果重复，就把左边界移到那个字符上次出现位置之后。这样每次都保持窗口内没有重复字符。

用 `"abba"` 手推：

| `right` | 字符 | 字符上次位置 | 更新后的 `left` | 当前窗口 | 最长长度 |
|---:|:---:|---:|---:|---|---:|
| 0 | a | -1 | 0 | `a` | 1 |
| 1 | b | -1 | 0 | `ab` | 2 |
| 2 | b | 1 | 2 | `b` | 2 |
| 3 | a | 0 | `max(2, 1) = 2` | `ba` | 2 |

这里容易漏掉 `max`：处理最后的 `a` 时，它上次出现的位置是 0，但当前窗口已经从下标 2 开始；左边界不能倒退到 1，否则窗口会错误地重新包含旧字符。

```java
static int lengthOfLongestSubstring(String s) {
    int[] last = new int[Character.MAX_VALUE + 1];
    Arrays.fill(last, -1);
    int left = 0, best = 0;
    for (int right = 0; right < s.length(); right++) {
        char c = s.charAt(right);
        left = Math.max(left, last[c] + 1); // 重复字符出现过，窗口左侧越过它
        last[c] = right;                    // 更新字符最新位置
        best = Math.max(best, right - left + 1); // 闭区间长度
    }
    return best;
}
```

左右指针都只向右走，因此总时间 `O(n)`，空间 `O(1)`（这里数组大小固定为 Java `char` 的取值范围）。此写法按 Java `char`（UTF-16 代码单元）处理，常见英文/数字输入可直接使用。

**什么时候不能套这个模板？** 若题目条件是“窗口和不超过 K”，但数组允许负数，右扩窗口的和不一定变大、左缩窗口的和也不一定变小，窗口失去单调性。那时不能只凭“连续子数组”四个字就套普通滑窗。

#### 可复用的窗口骨架

当题目求“最长连续区间”，并且可以通过不断移除左侧元素来修复窗口时，可以从这个骨架开始。下面这份具体代码只适用于**数组元素非负**、条件为“区间和不超过 `limit`”的情况：

```java
static int longestSumAtMost(int[] nums, long limit) {
    int left = 0, best = 0;
    long sum = 0;
    for (int right = 0; right < nums.length; right++) {
        sum += nums[right];                 // 扩大窗口
        while (sum > limit) {               // 条件不满足，缩小窗口
            sum -= nums[left];
            left++;
        }
        best = Math.max(best, right - left + 1); // 窗口合法后更新答案
    }
    return best;
}
```

读 `while` 时可以这样想：右边刚加进来的数可能让窗口超标，所以持续从左边扔掉元素，直到窗口合法。`while` 不是 `if`，因为有时只移除一个数还不够。窗口合法后才更新答案。

这个骨架不能不加思考地复制到所有滑窗题：如果求“最短且满足条件”的区间，往往要在满足条件时更新答案并收缩；如果窗口维护的是字符种类数，加入和移除时还要同步更新计数。**先定义窗口必须满足的不变量，再决定何时更新答案。**

### 3. 前缀和 + 哈希：和为 K 的子数组个数

**题意：** 数一数有多少个连续子数组的和等于 `k`。例如 `[1, 1, 1]`、`k = 2`，答案是 2：两个相邻的长度为 2 的区间。

先定义前缀和：`prefix[j]` 表示从数组开头加到下标 `j` 的和。区间 `(i, j]` 的和等于 `prefix[j] - prefix[i]`。要让区间和为 `k`，就需要：

```text
之前的前缀和 = 当前前缀和 - k
```

对 `[1, 1, 1]`、`k = 2` 手推（哈希表记“某个前缀和之前出现几次”）：

| 读入的数 | 当前前缀和 `sum` | 要找的 `sum-k` | 找到的旧前缀个数 | 更新答案 | 保存后缀和计数 |
|---:|---:|---:|---:|---:|---|
| 初始 | 0 | — | — | 0 | `{0:1}` |
| 1 | 1 | -1 | 0 | 0 | `{0:1, 1:1}` |
| 1 | 2 | 0 | 1 | 1 | `{0:1, 1:1, 2:1}` |
| 1 | 3 | 1 | 1 | 2 | `{0:1, 1:2, 2:1, 3:1}` |

初始的 `{0:1}` 不能漏掉：它代表“还没取任何元素时，前缀和为 0 出现过一次”，因此可以统计从数组第一个元素开始的区间。

```java
static long subarraySum(int[] nums, long k) {
    Map<Long, Long> count = new HashMap<>();
    count.put(0L, 1L);
    long sum = 0, answer = 0;
    for (int x : nums) {
        sum += x;
        answer += count.getOrDefault(sum - k, 0L); // 先统计以当前位置结尾的区间
        count.put(sum, count.getOrDefault(sum, 0L) + 1); // 再登记当前前缀
    }
    return answer;
}
```

必须先查 `sum - k` 再登记当前 `sum`，否则 `k = 0` 时可能把空区间算进去。时间、空间都是 `O(n)`；答案和前缀和都可能很大，使用 `long`。

**和滑窗的区别：** 该方法只依赖前缀和的等式，不要求数组元素是正数，所以数组有负数也正确。

### 4. 二分查找：第一个大于等于 target 的位置

**前提：数组必须有序。** 目标不是“每次随便砍一半”，而是利用有序性排除一半候选位置。这里找的是第一个 `>= target` 的位置（lower bound）。

例如 `[1, 2, 2, 2, 5]` 找 `2`。答案是下标 1，也就是重复值最左边的位置。我们维护候选区间 `[left, right)`：左边界包含、右边界不包含；初始设为 `[0, nums.length)`，这样答案也允许是数组末尾 `n`（代表没找到，或插入到末尾）。

| `left` | `right` | `mid` | `nums[mid]` | 判断后保留的范围 |
|---:|---:|---:|---:|---|
| 0 | 5 | 2 | 2 | `nums[mid] >= target`，答案可能是 mid 或更左，令 `right = 2` |
| 0 | 2 | 1 | 2 | 答案可能是 mid 或更左，令 `right = 1` |
| 0 | 1 | 0 | 1 | `nums[mid] < target`，mid 和左侧都不行，令 `left = 1` |
| 1 | 1 | — | — | 区间为空，返回 1 |

为什么每次都能缩小？`nums[mid] < target` 时，`mid` 以及它左边都比目标小；否则 `mid` 可能就是答案，所以不能直接跳过它。

```java
static int lowerBound(int[] nums, int target) {
    int left = 0, right = nums.length;
    while (left < right) {
        int mid = left + (right - left) / 2;
        if (nums[mid] < target) left = mid + 1;
        else right = mid;
    }
    return left; // 可等于 nums.length，表示目标应插在数组末尾
}
```

时间 `O(log n)`。如果题目要判断是否存在，再检查 `left < nums.length && nums[left] == target`。`mid` 用 `left + (right-left)/2`，不要用 `(left+right)/2`，后者在极大下标时可能溢出。

### 5. 区间贪心：合并重叠区间

**题意：** 把互相重叠的区间合并。例如 `[[1,3],[2,6],[8,10],[15,18]]` 应合并成 `[[1,6],[8,10],[15,18]]`。

如果不排序，后面的区间可能接到前面任意一个区间上，很难决定先处理谁。先按起点排序后，我们只需维护一个“当前正在合并的区间”：

1. 新区间起点 `<= 当前终点`：有重叠，把终点扩到两者较大值。
2. 新区间起点 `> 当前终点`：没有重叠，当前区间已经合并完毕，存入答案，再从新区间开始。

上面示例排序后，过程是 `[1,3]` → `[2,6]` 起点 2 不超过终点 3，合成 `[1,6]` → `[8,10]` 与 `[1,6]` 不重叠，结算 `[1,6]` → `[15,18]` 同理保留。

以下按**闭区间**处理，因此端点相接也算重叠，例如 `[1,3]` 和 `[3,5]` 合成 `[1,5]`。若题目把区间定义为半开区间 `[start,end)`，重叠判断要改成严格小于。

```java
static int[][] merge(int[][] intervals) {
    if (intervals.length == 0) return new int[0][];
    Arrays.sort(intervals, (a, b) -> Integer.compare(a[0], b[0]));
    List<int[]> result = new ArrayList<>();
    int start = intervals[0][0], end = intervals[0][1];
    for (int i = 1; i < intervals.length; i++) {
        if (intervals[i][0] <= end) {
            end = Math.max(end, intervals[i][1]);
        } else {
            result.add(new int[]{start, end});
            start = intervals[i][0];
            end = intervals[i][1];
        }
    }
    result.add(new int[]{start, end});
    return result.toArray(new int[result.size()][]);
}
```

排序 `O(n log n)`，扫描 `O(n)`。这个算法称为贪心，但不是“每一步随便选一个”：排序保证所有可能接上的新区间按起点从小到大出现，所以一旦新起点大于当前终点，后面的起点只会更大，不可能再与当前区间重叠。不要用 `a[0] - b[0]` 写比较器，以免整数溢出。

**贪心不是所有题的万能答案。** 例如“硬币面值 `[1, 3, 4]`，凑 6，用最少枚数”时，每次拿最大面值会先拿 4，再拿两个 1，共 3 枚；正确答案是 `3 + 3`，共 2 枚。局部看起来最大的选择不一定导向全局最优，这题应使用 DP。遇到贪心题，要能解释为什么当前选择不会让最优解变差；解释不了时，考虑 DP 或搜索。

## 四、DFS / BFS：网格与最短路

### DFS 经典题：岛屿数量

**先理解“连通块”：** 上下左右相邻的陆地属于同一座岛。把地图中每一格当作一个节点，相邻陆地之间有边；岛屿数量就是陆地组成的连通块数量。

外层双循环负责找到尚未处理的陆地。每发现一格新陆地，岛屿数加 1；随后用 DFS 把从它出发能到达的所有陆地都“淹掉”（改成 `'0'`）。外层再遇到这些格子时，就知道它们已经属于刚才数过的岛。

例如：

```text
1 1 0
0 1 0
1 0 1
```

左上角的三格陆地彼此连通，算第 1 座岛；左下角是第 2 座；右下角是第 3 座。返回 3。下面用显式栈实现 DFS，避免大网格递归过深导致栈溢出。把格子 `(r,c)` 编成一维编号 `r * cols + c`，取出编号时用除法和取余还原行列。

```java
static int numIslands(char[][] grid) {
    int rows = grid.length;
    if (rows == 0) return 0;
    int cols = grid[0].length, islands = 0;
    int[][] dirs = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
    ArrayDeque<Integer> stack = new ArrayDeque<>();

    for (int r = 0; r < rows; r++) {
        for (int c = 0; c < cols; c++) {
            if (grid[r][c] != '1') continue;
            islands++;
            grid[r][c] = '0';
            stack.push(r * cols + c);
            while (!stack.isEmpty()) {
                int id = stack.pop(), x = id / cols, y = id % cols;
                for (int[] d : dirs) {
                    int nx = x + d[0], ny = y + d[1];
                    if (nx >= 0 && nx < rows && ny >= 0 && ny < cols
                            && grid[nx][ny] == '1') {
                        grid[nx][ny] = '0'; // 入栈时标记，避免重复加入
                        stack.push(nx * cols + ny);
                    }
                }
            }
        }
    }
    return islands;
}
```

注意在**入栈时**就把格子改成水：如果等到出栈才标记，同一格可能被四个邻居重复加入栈。每个格子最多处理一次，时间 `O(rows × cols)`，额外空间最坏也是 `O(rows × cols)`。如果题目不允许修改输入，就另建 `boolean[][] visited`。

**DFS 和递归的关系：** DFS 的核心是“沿一条路继续探索，走不通再回退”。递归是一种写 DFS 的方式；栈是另一种方式。题目规模很大时，显式栈能规避 Java 调用栈溢出。

### BFS 经典题：网格最短路

**题意约定：** `0` 可走、`1` 是墙，从左上到右下，每次上下左右走一格，返回最少步数；不可达返回 `-1`。这相当于在无权图上找最少边数。

**为什么 BFS 能保证最短？** 队列先进先出：先处理距离起点 0 的位置，再处理距离 1 的位置、距离 2 的位置……第一次到达终点时，所有更短的路径都已经检查过，所以当前距离就是最短距离。DFS 可能先钻进很长的路，因此不能直接拿 DFS 找最短路。

手推下面这张地图（`#` 是墙，`.` 是可走格子），从左上走到右下：

```text
S . #
. . .
# . E
```

起点 `S` 距离是 0。第一轮把它的两个邻居加入队列，距离都设为 1；再处理距离为 1 的格子，找到新的格子并设为 2；继续处理距离为 2 的格子……到达 `E` 时距离为 4。每次只从距离 `d` 的位置扩展出距离 `d+1` 的位置，所以不会先走完一条很长的路再发现更短路径。

`dist` 数组同时承担“是否访问过”和“当前最短距离”的作用；入队时立刻写好距离，防止同一格被多个邻居重复加入。队列里装坐标（这里用 `r * cols + c` 编码），每次 `poll()` 取出最早加入的位置。

```java
static int shortestPath(int[][] grid) {
    int rows = grid.length;
    if (rows == 0 || grid[0].length == 0) return -1;
    int cols = grid[0].length;
    if (grid[0][0] == 1 || grid[rows - 1][cols - 1] == 1) return -1;

    int[][] dist = new int[rows][cols];
    for (int[] row : dist) Arrays.fill(row, -1);
    int[][] dirs = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
    ArrayDeque<Integer> queue = new ArrayDeque<>();
    dist[0][0] = 0;
    queue.offer(0);

    while (!queue.isEmpty()) {
        int id = queue.poll(), x = id / cols, y = id % cols;
        if (x == rows - 1 && y == cols - 1) return dist[x][y];
        for (int[] d : dirs) {
            int nx = x + d[0], ny = y + d[1];
            if (nx >= 0 && nx < rows && ny >= 0 && ny < cols
                    && grid[nx][ny] == 0 && dist[nx][ny] == -1) {
                dist[nx][ny] = dist[x][y] + 1;
                queue.offer(nx * cols + ny);
            }
        }
    }
    return -1;
}
```

时间、空间都是 `O(rows × cols)`。若题目把起点算作第 1 步，按题意在返回时加 `1`；先看清它问的是“移动步数/边数”还是“经过的格子数”。如果每一步的代价不同（例如走不同格子费用不同），普通 BFS 不再保证最低费用，应考虑 Dijkstra 等算法。

### DFS 和 BFS 怎么选？

| 目标 | 常用选择 | 为什么 |
|---|---|---|
| 数连通块、判断是否可达、枚举一个连通区域 | DFS 或 BFS | 只需把可达节点都访问一遍 |
| 无权图的最少边数 / 最少移动步数 | BFS | 队列按距离分层，首次到达就是最短 |
| 有权图的最低费用，边权不同 | Dijkstra 等 | 普通 BFS 的“每条边同样一步”前提不成立 |
| 树的层序遍历 | BFS | 队列自然按层访问 |
| 需要尝试所有选择并撤销选择 | 回溯（可看作带状态还原的 DFS） | 每条分支代表一种选择 |

不论 DFS 还是 BFS，图中都要处理“重复到达同一节点”：在**加入栈/队列时**标记访问，通常最安全。若等到取出时才标，邻居可能反复把同一位置加入容器。

## 五、动态规划 DP：先定义状态，再写转移

**DP 不是什么神秘公式。** 它是把“大问题”拆成较小问题，并记住已经算过的答案，避免重复计算。适合的问题通常有两点：当前选择会影响后续；一个问题的最优答案能由更小子问题的答案推出。

每道 DP 题写代码前先回答四个问题：

1. **状态是什么？** `dp[i]` 必须用一句完整的话定义，例如“考虑前 i 间房，最多能偷多少钱”。
2. **最后一步是什么？** 站在当前问题的最后一个选择上，列出所有可能情况。
3. **初值是什么？** 最小规模问题答案是多少？无法达到的状态如何表示？
4. **顺序是什么？** 先算哪些较小状态，才能保证转移所需的值已经有了？

写完转移后，用最小样例手算数组。若 `dp[i]` 的含义不清楚，代码就会变成硬套公式，循环方向也容易写反。

### 经典题：打家劫舍

**题意：** 房子排成一排，不能偷相邻两间，求最多能偷到多少钱。比如 `[2, 7, 9, 3, 1]`，可以偷 2、9、1，总额 12。

定义 `dp[i]` 为“只看前 `i` 间房，最多能拿多少钱”。考虑第 `i` 间房：

- **不偷第 i 间**：答案等于前 `i-1` 间的最优值 `dp[i-1]`。
- **偷第 i 间**：第 `i-1` 间不能偷，只能加上前 `i-2` 间的最优值，即 `dp[i-2] + money[i]`。

因此 `dp[i] = max(dp[i-1], dp[i-2] + money[i])`。手推示例：处理 2 后最优 2；处理 7 后 `max(2,7)=7`；处理 9 后 `max(7,2+9)=11`；处理 3 后 `max(11,7+3)=11`；处理 1 后 `max(11,11+1)=12`。

代码只保留前两个状态，不必存整张 DP 表：

```java
static long rob(int[] nums) {
    long prev2 = 0, prev1 = 0;
    for (int money : nums) {
        long current = Math.max(prev1, prev2 + money); // 不偷当前 vs 偷当前
        prev2 = prev1;
        prev1 = current;
    }
    return prev1;
}
```

开始时 `prev2 = prev1 = 0` 表示没有房子时金额为 0，所以空数组也返回 0。时间 `O(n)`，空间 `O(1)`。这段代码默认金额非负且允许一间都不偷；题目若允许负数且必须至少选一间，需要重新定义初始状态。

### 经典题：零钱兑换（最少硬币数）

**题意：** 给定面值 `coins`，每种硬币可以用无限次，凑出金额 `amount`，求最少硬币数；凑不出来返回 -1。比如硬币 `[1, 2, 5]` 凑 11，答案是 `5+5+1` 共 3 枚。

定义 `dp[x]` 为凑出金额 `x` 的最少硬币数。假设最后放进去一枚面值 `coin`，那么之前要先凑出 `x-coin`；所以候选答案是 `dp[x-coin] + 1`。把每一种不超过 `x` 的硬币都试一遍，取最小值。

- `dp[0] = 0`：凑 0 元不需要硬币。
- 其他状态初始为“不可能”，这里用 `amount + 1` 作为标记（任何有效答案都不可能大于 `amount`，因为至少有面值为 1 才可能凑成）。
- 从小到大计算 `x`，因为算 `dp[x]` 时需要的 `dp[x-coin]` 更小，已经算过。

```java
static int coinChange(int[] coins, int amount) {
    int impossible = amount + 1;
    int[] dp = new int[amount + 1];
    Arrays.fill(dp, impossible);
    dp[0] = 0;
    for (int x = 1; x <= amount; x++) {
        for (int coin : coins) {
            if (coin <= x && dp[x - coin] != impossible) { // 不能从不可达状态转移
                dp[x] = Math.min(dp[x], dp[x - coin] + 1);  // 最后使用一枚 coin
            }
        }
    }
    return dp[amount] == impossible ? -1 : dp[amount];
}
```

例如 `[1,2,5]` 计算 `dp[5]` 时，尝试最后一枚 1、2、5：分别得到 `dp[4]+1`、`dp[3]+1`、`dp[0]+1`，最小是 1。计算 `dp[11]` 时，最终会得到 3。

时间 `O(amount × coins.length)`，空间 `O(amount)`。**不要把零钱兑换的“最少枚数”与“有多少种组合”混为一谈**，两者状态转移和循环顺序可能不同。若改成 **0/1 背包**（每件物品只能用一次），一维容量循环通常要从大到小，避免同一件物品重复使用；完全背包允许重复使用，通常从小到大。

循环方向为什么会影响“能不能重复用”？假设物品重量为 2，容量为 4：

- **从小到大**：算 `dp[2]` 时可以使用这件物品；随后算 `dp[4]` 时会读到本轮刚更新的 `dp[2]`，于是同一件物品又被用一次。这适合完全背包。
- **从大到小**：算 `dp[4]` 时读到的 `dp[2]` 仍是上一轮（还没用当前物品）的结果，当前物品不会重复使用。这适合 0/1 背包。

所以循环方向不是背诵口诀，而是在控制“本轮更新的状态能不能再次被本轮读取”。

### 一眼识别：最大子数组和

**题意：** 找和最大的非空连续子数组。数组可能全是负数，所以不能把答案初始化为 0。定义 `current` 为“必须以当前位置结尾的最大子数组和”：

- 若之前的连续段加上当前数更大，就接着之前的段。
- 否则丢掉之前的段，从当前数重新开始。

例如 `[-2,1,-3,4,-1,2,1,-5,4]`：扫描到 4 时重新开始；之后 `4,-1,2,1` 的和越来越大，最大值为 6。

```java
static long maxSubArray(int[] nums) {
    long current = nums[0], best = nums[0];
    for (int i = 1; i < nums.length; i++) {
        current = Math.max(nums[i], current + nums[i]);
        best = Math.max(best, current);
    }
    return best;
}
```

时间 `O(n)`，空间 `O(1)`。题目保证数组非空；若可能为空，先按题意定义空数组答案。若每一步需要“以当前位置结尾”的最佳值，就不能只保存全局最大值；`current` 和 `best` 的含义不同。

## 六、栈与单调栈：括号匹配、下一个更大元素

### 经典题：有效的括号

**题意：** 字符串只含 `()[]{}`，判断括号是否正确配对。`"([])"` 正确，`"([)]"` 错误。

**为什么想到栈？** 最后打开的括号必须最先关上，这正是"后进先出"。遇到左括号先记下"将来需要的右括号"，遇到右括号就和最近记下的那个比较。

用 `"([)]"` 手推：

| 读到 | 操作 | 栈（栈顶在右） |
|:---:|---|---|
| `(` | 将来需要 `)`，压栈 | `)` |
| `[` | 将来需要 `]`，压栈 | `) ]` |
| `)` | 弹出栈顶 `]`，和 `)` 不同 | 返回 false |

```java
static boolean isValid(String s) {
    Deque<Character> st = new ArrayDeque<>();
    for (char c : s.toCharArray()) {
        if (c == '(') st.push(')');
        else if (c == '[') st.push(']');
        else if (c == '{') st.push('}');
        else if (st.isEmpty() || st.pop() != c) return false;   // 右括号多了，或者类型对不上
    }
    return st.isEmpty();                                       // 左括号多了也不对
}
```

**常见错误：** 忘了最后检查栈是否为空，`"(("` 会被误判为正确；遇到右括号时没先判空，栈为空时调用 `pop()` 会抛异常。时间 `O(n)`。

### 经典题：每日温度（单调栈模板）

**题意：** 对每一天，求还要等几天才会出现更高的温度；之后都不会更高就填 0。输入 `[73,74,75,71,69,72,76,73]`，输出 `[1,1,4,2,1,1,0,0]`。

**暴力为什么慢：** 每一天都往后扫，找第一个更高的，最坏 `O(n²)`。

**单调栈的想法：** 栈里放"还没找到答案的日子"的下标，这些日子的温度从栈底到栈顶是递减的。新的一天比栈顶高，就说明栈顶那天的答案找到了，弹出来结算；一直弹到栈顶比今天高为止，再把今天压进去。

手推（栈里写的是下标，括号里是温度）：

| 第几天 | 温度 | 弹出并结算 | 压栈后的栈 |
|---:|---:|---|---|
| 0 | 73 | — | 0(73) |
| 1 | 74 | 0：等 1 天 | 1(74) |
| 2 | 75 | 1：等 1 天 | 2(75) |
| 3 | 71 | — | 2(75) 3(71) |
| 4 | 69 | — | 2(75) 3(71) 4(69) |
| 5 | 72 | 4：等 1 天；3：等 2 天 | 2(75) 5(72) |
| 6 | 76 | 5：等 1 天；2：等 4 天 | 6(76) |
| 7 | 73 | — | 6(76) 7(73) |

最后栈里剩下的 6、7 没有更高的温度，答案保持 0。

```java
static int[] dailyTemperatures(int[] t) {
    int[] res = new int[t.length];                 // 默认就是 0
    Deque<Integer> st = new ArrayDeque<>();        // 存下标，不存温度：结算时要算相差几天
    for (int i = 0; i < t.length; i++) {
        while (!st.isEmpty() && t[i] > t[st.peek()]) {
            int j = st.pop();
            res[j] = i - j;
        }
        st.push(i);
    }
    return res;
}
```

每个下标最多进栈一次、出栈一次，所以总时间是 `O(n)`，虽然代码里有两层循环。

**怎么变形：** 找"右边第一个更小"就把 `>` 改成 `<`；找"左边第一个更大"就从右往左遍历。柱状图最大矩形、接雨水也能用单调栈做，见[完整指南](/posts/interview-prep/algorithm/)。

## 七、链表：dummy 节点和快慢指针

链表题不难在算法，难在**指针改错顺序就丢了后面的节点**。动手前在草稿上画出几个节点和箭头，一步步改。

### 经典题：反转链表

**题意：** `1 → 2 → 3 → null` 反转成 `3 → 2 → 1 → null`。

**思路：** 从头开始，把每个节点的 `next` 改成指向它前面的节点。改之前必须先把原来的下一个节点存起来，否则就找不到了。用三个变量：`prev`（已经反转好的部分的头）、`cur`（正在处理的节点）、`next`（临时保存）。

| 步骤 | 处理前 cur | 先存 next | 改 cur.next 指向 prev | 之后 prev | 之后 cur |
|---:|---:|---:|---|---:|---:|
| 1 | 1 | 2 | 1 → null | 1 | 2 |
| 2 | 2 | 3 | 2 → 1 | 2 | 3 |
| 3 | 3 | null | 3 → 2 | 3 | null |

`cur` 变成 null 时结束，`prev` 就是新的头节点。

```java
static ListNode reverse(ListNode head) {
    ListNode prev = null, cur = head;
    while (cur != null) {
        ListNode next = cur.next;   // 1. 先存下一个
        cur.next = prev;            // 2. 掉头
        prev = cur;                 // 3. prev 前进
        cur = next;                 // 4. cur 前进
    }
    return prev;
}
```

### 快慢指针：找中点、判断有环

慢指针每次走 1 步，快指针每次走 2 步：
- **找中点**：快指针走到末尾时，慢指针正好在中间。`1→2→3→4→5` 停在 3；`1→2→3→4` 停在 3（偏右的中点）。
- **判断有环**：有环时快指针迟早会从后面追上慢指针；没环时快指针会先走到 null。

```java
static ListNode middle(ListNode head) {
    ListNode slow = head, fast = head;
    while (fast != null && fast.next != null) {   // 两个条件都要有，否则 fast.next.next 会空指针
        slow = slow.next;
        fast = fast.next.next;
    }
    return slow;
}

static boolean hasCycle(ListNode head) {
    ListNode slow = head, fast = head;
    while (fast != null && fast.next != null) {
        slow = slow.next;
        fast = fast.next.next;
        if (slow == fast) return true;            // 比较的是节点本身，不是 val
    }
    return false;
}
```

### dummy 节点：删除倒数第 n 个节点

**什么时候用 dummy：** 头节点可能被删除或改变时。在最前面加一个假节点，所有真实节点都有了"前一个节点"，不用为头节点单独写一段判断。

删除倒数第 n 个：让快指针先走 n+1 步，然后快慢一起走。快指针走到 null 时，慢指针正好停在要删除节点的前一个。

```java
static ListNode removeNthFromEnd(ListNode head, int n) {
    ListNode dummy = new ListNode(0);
    dummy.next = head;
    ListNode fast = dummy, slow = dummy;
    for (int i = 0; i <= n; i++) fast = fast.next;    // 走 n+1 步，拉开距离
    while (fast != null) { fast = fast.next; slow = slow.next; }
    slow.next = slow.next.next;                       // 跳过要删除的节点
    return dummy.next;                                // 不能返回 head：head 可能刚被删掉
}
```

## 八、堆：第 K 大、前 K 个

**什么时候想到堆：** 题目出现"第 k 大""前 k 个""最小的 k 个"，或者要不断取出当前最小 / 最大的元素。Java 的 `PriorityQueue` 默认是**小顶堆**，`peek()` 拿到的是最小值。

### 经典题：数组中第 K 大的元素

**思路：** 维护一个只装 k 个数的小顶堆。堆满了还要放新数时，把最小的那个扔掉。扫完之后，堆里是最大的 k 个数，堆顶（其中最小的）就是第 k 大。

用 `[3,2,1,5,6,4]`、`k = 2` 手推：

| 放入 | 放入后的堆 | 超过 k 个？ | 弹出最小 | 剩下 |
|---:|---|---|---:|---|
| 3 | 3 | 否 | — | 3 |
| 2 | 2, 3 | 否 | — | 2, 3 |
| 1 | 1, 2, 3 | 是 | 1 | 2, 3 |
| 5 | 2, 3, 5 | 是 | 2 | 3, 5 |
| 6 | 3, 5, 6 | 是 | 3 | 5, 6 |
| 4 | 4, 5, 6 | 是 | 4 | 5, 6 |

最后堆顶是 5，就是第 2 大。

```java
static int findKthLargest(int[] nums, int k) {
    PriorityQueue<Integer> heap = new PriorityQueue<>();   // 小顶堆
    for (int x : nums) {
        heap.offer(x);
        if (heap.size() > k) heap.poll();                  // 扔掉最小的
    }
    return heap.peek();
}
```

时间 `O(n log k)`。

**为什么不用大顶堆？** 大顶堆要把 n 个数全放进去，再弹 k 次，空间是 `O(n)`。小顶堆只留 k 个，数据量很大、一边读一边处理时也能用。

**"前 K 个高频元素"怎么做？** 先用 `HashMap` 数出每个数出现几次，再用小顶堆按次数保留 k 个。比较器写成 `(a, b) -> Integer.compare(a[1], b[1])`，其中 `a[1]` 是次数。

## 九、回溯：列出所有方案

**什么时候用回溯：** 题目要"所有排列""所有组合""所有子集""所有可行方案"，并且数据规模很小（一般 n ≤ 20）。

**把回溯想成走一棵选择树：** 每走一层做一个选择，走到底就得到一个方案，然后**退回上一步，撤销刚才的选择**，换另一个选项继续走。

### 经典题：子集

**题意：** `[1,2,3]` 的所有子集：`[] [1] [1,2] [1,2,3] [1,3] [2] [2,3] [3]`。

为了不重复（`[1,2]` 和 `[2,1]` 是同一个子集），规定**只能往后选**：用 `start` 记录这一层最多从哪个下标开始选。

```text
[]                       start=0，可以选 1、2、3
├─ [1]                   start=1，可以选 2、3
│  ├─ [1,2]              start=2，可以选 3
│  │  └─ [1,2,3]
│  └─ [1,3]
├─ [2]                   start=2，可以选 3
│  └─ [2,3]
└─ [3]
```

树上的**每个节点**都是一个子集，所以一进入函数就把当前路径存起来。

```java
static List<List<Integer>> subsets(int[] nums) {
    List<List<Integer>> res = new ArrayList<>();
    dfs(nums, 0, new ArrayList<>(), res);
    return res;
}

static void dfs(int[] nums, int start, List<Integer> path, List<List<Integer>> res) {
    res.add(new ArrayList<>(path));            // 一定要复制一份，不能直接 add(path)
    for (int i = start; i < nums.length; i++) {
        path.add(nums[i]);                     // 做选择
        dfs(nums, i + 1, path, res);           // 下一层只能从 i+1 开始选
        path.remove(path.size() - 1);          // 撤销选择
    }
}
```

**最常见的错误：** 写成 `res.add(path)`。`path` 是同一个对象，后面还会被不断修改，最后所有结果都会变成空列表。

### 经典题：全排列

**题意：** `[1,2,3]` 的全排列有 6 个。排列里顺序不同就算不同答案，所以每一层都可以从头选，只是**已经用过的数不能再选**，用 `used` 数组记下来。

```java
static List<List<Integer>> permute(int[] nums) {
    List<List<Integer>> res = new ArrayList<>();
    perm(nums, new boolean[nums.length], new ArrayList<>(), res);
    return res;
}

static void perm(int[] nums, boolean[] used, List<Integer> path, List<List<Integer>> res) {
    if (path.size() == nums.length) {          // 走到底：所有数都用上了
        res.add(new ArrayList<>(path));
        return;
    }
    for (int i = 0; i < nums.length; i++) {
        if (used[i]) continue;
        used[i] = true;  path.add(nums[i]);    // 做选择
        perm(nums, used, path, res);
        used[i] = false; path.remove(path.size() - 1);   // 撤销选择，两处都要恢复
    }
}
```

### 子集、组合、排列怎么区分

| 类型 | 顺序不同算不同吗 | 怎么控制 | 什么时候存结果 |
|---|---|---|---|
| 子集 | 不算 | 传 `start`，只往后选 | 每个节点都存 |
| 组合（选 k 个 / 和为 target） | 不算 | 传 `start` | 满足条件时存 |
| 排列 | 算 | `used[]` 数组，每层从 0 开始 | 路径长度够了才存 |

**输入有重复数字时去重**：先排序，然后在同一层里跳过和前一个相同的值。子集、组合写 `if (i > start && nums[i] == nums[i - 1]) continue;`；排列写 `if (i > 0 && nums[i] == nums[i - 1] && !used[i - 1]) continue;`。

## 十、二叉树：先想清楚递归函数返回什么

树题几乎都用递归。写之前先回答三个问题：
1. **函数返回什么？** 用一句话写出来，例如"返回以 root 为根的树的最大深度"。
2. **空节点返回什么？** 这是递归的终点。
3. **知道了左右子树的结果，当前节点怎么算？**

### 经典题：二叉树的最大深度

套用三个问题：返回以 `root` 为根的最大深度；空节点深度是 0；当前深度 = 左右子树深度的较大值 + 1。

```java
static int maxDepth(TreeNode root) {
    if (root == null) return 0;
    return Math.max(maxDepth(root.left), maxDepth(root.right)) + 1;
}
```

同样的套路能做很多题：
- 翻转二叉树：交换左右孩子，再分别翻转左右子树。
- 判断两棵树相同：根的值相同，并且左右子树分别相同。
- 二叉树的直径：递归函数返回深度，顺便用"左深度 + 右深度"更新全局最大值。

### 经典题：层序遍历（一层一层打印）

**题意：** 按层从上到下、每层从左到右输出节点值。`[3,9,20,null,null,15,7]` 输出 `[[3],[9,20],[15,7]]`。

**为什么用队列：** BFS 天然按层扩展。关键技巧是：每轮开始前先记下队列里有几个节点，这一轮就只处理这么多个，它们正好是同一层。

```java
static List<List<Integer>> levelOrder(TreeNode root) {
    List<List<Integer>> res = new ArrayList<>();
    if (root == null) return res;
    Queue<TreeNode> q = new ArrayDeque<>();
    q.offer(root);
    while (!q.isEmpty()) {
        int size = q.size();                    // 这一层有几个节点
        List<Integer> level = new ArrayList<>();
        for (int i = 0; i < size; i++) {
            TreeNode n = q.poll();
            level.add(n.val);
            if (n.left != null) q.offer(n.left);   // 下一层的节点排在后面
            if (n.right != null) q.offer(n.right);
        }
        res.add(level);
    }
    return res;
}
```

**常见错误：** 在 `for` 循环条件里直接写 `i < q.size()`。循环过程中队列一直在变长，会把下一层的节点也算进这一层。

### 前序、中序、后序是什么

区别只在"什么时候处理当前节点"：
- **前序**：先处理自己，再左，再右。适合从上往下传信息，比如复制一棵树、序列化。
- **中序**：先左，再自己，再右。**二叉搜索树的中序遍历结果是升序的**，判断 BST、找第 k 小都靠它。
- **后序**：先左，再右，最后自己。需要先拿到子树结果再算自己的题都是后序，比如深度、直径、路径和。

## 十一、二分答案：在答案范围里二分

**什么时候用：** 题目问"最小的速度 / 最小的容量 / 最大的最小距离"，并且能写出一个 `check(x)` 判断"答案取 x 时行不行"，而且 x 越大越容易行（或者越难行）。这时不用直接求答案，在答案的取值范围里二分就行。

### 经典题：爱吃香蕉的珂珂

**题意：** 有几堆香蕉 `[3,6,7,11]`，珂珂每小时最多吃 k 根，一堆吃完了这一小时也不会去吃别的堆。要在 `h = 8` 小时内吃完，求最小的 k。

**单调性：** 速度越快，用的时间越少。所以存在一个分界点：比它小的速度都来不及，比它大的速度都来得及。我们要找的就是第一个来得及的速度，这正是第四节 `lowerBound` 的思路。

`check(k)`：每堆要 `ceil(pile / k)` 小时，全部加起来不超过 h 就行。

| l | r | 试速度 m | 需要的小时数 | 结论 |
|---:|---:|---:|---|---|
| 1 | 11 | 6 | 1+1+2+2 = 6 | 来得及，答案可能更小，r = 6 |
| 1 | 6 | 3 | 1+2+3+4 = 10 | 来不及，l = 4 |
| 4 | 6 | 5 | 1+2+2+3 = 8 | 来得及，r = 5 |
| 4 | 5 | 4 | 1+2+2+3 = 8 | 来得及，r = 4 |
| 4 | 4 | — | — | 结束，答案 4 |

```java
static int minEatingSpeed(int[] piles, int h) {
    int l = 1, r = 0;
    for (int p : piles) r = Math.max(r, p);          // 速度再快也没必要超过最大的一堆
    while (l < r) {
        int m = l + (r - l) / 2;
        if (hours(piles, m) <= h) r = m;             // 来得及：m 可能就是答案，保留
        else l = m + 1;                              // 来不及：m 和更小的都不行
    }
    return l;
}

static long hours(int[] piles, int k) {
    long total = 0;
    for (int p : piles) total += (p + k - 1) / k;    // 向上取整的整数写法
    return total;
}
```

**常见错误：** 小时数用 `int` 累加溢出；向上取整写成 `p / k + 1`，整除时会多算 1 小时。

**同类题：** 运送包裹的最低运力（LC 1011）、分割数组的最大值（LC 410）、两球之间的磁力（LC 1552）。

## 十二、学习计划：按剩下的时间来

| 剩下的时间 | 看什么 |
|---|---|
| **3 小时** | 第一、二节（读题、输入输出）→ 第三节的哈希、滑窗、前缀和、二分 → 第四节的岛屿数量 → 第五节打家劫舍。每题遮住代码，自己用手推表走一遍 |
| **1 天** | 3 小时的内容，加上：第四节 BFS 最短路、第五节零钱兑换、第六节栈、第七节反转链表、第八节第 K 大。每题至少自己从头写一遍 |
| **3 天** | 本文全部内容自己写一遍，再去[完整指南](/posts/interview-prep/algorithm/)按"题型识别表"每类挑 3 道做 |

**每道题的练法**
1. 先只看题意，花 5 分钟想：属于哪一类？最笨的解法是什么，慢在哪？
2. 想不出来再看思路，用手推表自己走一遍小例子。
3. 关掉文章，从空白开始写代码，写完用题目样例和"空输入、只有一个元素、全部相同"这几种情况检查。
4. 第二天再写一次。第二次能 10 分钟内写对，才算掌握。

## 十三、考场最后速记

- **哈希**：先查需要的值，再记录当前值；计数用 `getOrDefault`。
- **窗口**：扩右、修复条件、更新答案；左边界只向右走。有负数就别用普通滑窗。
- **前缀和**：区间和 `prefix[right] - prefix[left]`；和为 K 统计 `prefix - K`，初始放 `{0:1}`。
- **二分**：左闭右开 `[l, r)` 一套写到底；答案有单调性就二分答案。
- **贪心**：先排序，再说明局部选择为什么安全；说不清就换 DP。
- **DFS**：访问标记要及时做，防止重复入栈或递归；大网格用迭代栈。
- **BFS**：入队时标记已访问；无权最短路用队列，不能换成 DFS。
- **DP**：状态含义、转移、初值、顺序四件事先写在草稿上。0-1 背包倒序，完全背包正序。
- **栈**：括号匹配、"下一个更大 / 更小"用栈；单调栈里存下标。
- **链表**：改指针前先存 `next`；头节点可能变就加 dummy；中点和环用快慢指针。
- **堆**：第 k 大用大小为 k 的小顶堆；`PriorityQueue` 默认小顶堆。
- **回溯**：做选择、递归、撤销选择；存结果要 `new ArrayList<>(path)`；组合传 `start`，排列用 `used`。
- **二叉树**：先想递归函数返回什么、空节点返回什么、左右结果怎么合并；层序遍历先记下 `size`。
- **Java**：结果或累加可能溢出就用 `long`；大输入不用 `Scanner`；比较器不要写减法；字符串比较用 `equals`。
- **时间不够**：先保证输入输出、基础边界和一两道简单题正确；不要在一道难题上耗完整场。暴力解能拿部分分就先交。

更多题型和进阶题解见[算法高频题：分类模板 + 高频题 + Java 实现](/posts/interview-prep/algorithm/)（104 题，含考前速记表），机考专题见[华为 OD 50 题清单](/posts/huawei-od/checklist-50/)。
