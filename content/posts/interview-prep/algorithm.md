---
title: "算法高频题：分类模板 + 高频题 + 追问 + Java 实现"
date: 2026-12-09
order: 520
summary: "按题型组织 100+ 道高频笔试题：每题思路、复杂度、Java 代码、易错点和追问；附 ACM 输入输出模板、Java API 速查、题型识别表和考前速记表"
kind: guide
interview: false
---

> 后端笔试、面试手撕题以 LeetCode Hot 100 / 剑指 Offer 为主，难度集中在 Easy ~ Medium。本文按**题型**组织：先记模板，再刷对应题目。
> 每道题统一格式：**思路 → 复杂度 → 代码 → 易错点 → 追问**。代码都是 LeetCode 核心代码模式；笔试是 ACM 模式（自己读输入）时，套第一部分的输入输出模板。
>
> **怎么快速掌握**：
> 1. 先看「一、笔试准备」，把输入输出模板和 Java API 背熟，笔试最容易在这里丢分。
> 2. 用「题型识别表」练"看题想算法"，再按章节刷题，每章先背模板。
> 3. 考前一天只看文末的「考前速记表」：每题一句话核心思路。
>
> **今天就要笔试？** 先看[Java 算法笔试急救速成](/posts/interview-prep/algorithm-crash-course/)。只想过一遍套路，看[算法精简版：骨架模板 + 典型题](/posts/interview-prep/algorithm-cheatsheet/)。

---

## 一、笔试准备

### 1. ACM 模式输入输出模板（必背）

笔试平台（牛客、赛码、华为 OD 等）大多要求写完整的 `Main` 类，自己读输入、自己打印输出。**类名必须是 `Main`，不能写 `package`**。

**通用快速读入**：数据量大时比 `Scanner` 快 5~10 倍，可以跨行读数字。
```java
import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws IOException {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        PrintWriter out = new PrintWriter(new BufferedWriter(new OutputStreamWriter(System.out)));

        // 第一行：n
        int n = Integer.parseInt(br.readLine().trim());
        // 第二行：n 个整数，空格分隔
        StringTokenizer st = new StringTokenizer(br.readLine());
        int[] a = new int[n];
        for (int i = 0; i < n; i++) a[i] = Integer.parseInt(st.nextToken());

        out.println(solve(a));
        out.flush();                       // 必须 flush，否则没有输出
    }

    static long solve(int[] a) {
        long sum = 0;
        for (int x : a) sum += x;
        return sum;
    }
}
```

**常见输入格式的写法**
```java
// 1. 多组数据，读到文件结束
String line;
while ((line = br.readLine()) != null) {
    line = line.trim();
    if (line.isEmpty()) continue;
    // 处理 line
}

// 2. 一行逗号分隔：1,2,3,4
int[] arr = Arrays.stream(br.readLine().trim().split(",")).mapToInt(Integer::parseInt).toArray();

// 3. 数组形式：[1,2,3]
String s = br.readLine().trim();
s = s.substring(1, s.length() - 1);
int[] nums = s.isEmpty() ? new int[0] : Arrays.stream(s.split(",")).map(String::trim).mapToInt(Integer::parseInt).toArray();

// 4. 矩阵：第一行 m n，接下来 m 行
st = new StringTokenizer(br.readLine());
int m = Integer.parseInt(st.nextToken()), cols = Integer.parseInt(st.nextToken());
int[][] g = new int[m][cols];
for (int i = 0; i < m; i++) {
    st = new StringTokenizer(br.readLine());
    for (int j = 0; j < cols; j++) g[i][j] = Integer.parseInt(st.nextToken());
}

// 5. 不确定换行位置、只关心按顺序读数字：用 StreamTokenizer（最快，只适合数字）
StreamTokenizer in = new StreamTokenizer(new BufferedReader(new InputStreamReader(System.in)));
in.nextToken(); int k = (int) in.nval;
```

**Scanner 版**：数据量小时写起来最快。
```java
Scanner sc = new Scanner(System.in);
while (sc.hasNextInt()) {
    int n = sc.nextInt();
    // ...
}
sc.nextLine();   // nextInt 之后要读整行，先吃掉残留的换行符
```

**输出**
```java
// 空格分隔输出数组，末尾不带多余空格
StringBuilder sb = new StringBuilder();
for (int i = 0; i < a.length; i++) sb.append(i == 0 ? "" : " ").append(a[i]);
System.out.println(sb);
// 保留两位小数
System.out.printf("%.2f%n", 3.14159);
```

**易错点**
- 忘记 `flush()` 或用了 `System.out.print` 大量输出导致超时：大量输出用 `PrintWriter` 或 `StringBuilder` 一次打印。
- `nextInt()` 后直接 `nextLine()` 拿到的是空字符串。
- 结果可能超过 `int`：求和、乘积、计数默认用 `long`。
- 题目要求取模时，每一步都取模：`(a * b) % MOD` 前把 `a`、`b` 转成 `long`。

### 2. Java 常用 API 速查

| 用途 | 写法 |
|---|---|
| 数组排序 | `Arrays.sort(a)`；降序要用 `Integer[]` 配 `Arrays.sort(b, Collections.reverseOrder())` |
| 二维数组按第一列排序 | `Arrays.sort(iv, (x, y) -> Integer.compare(x[0], y[0]))`（不要写 `x[0] - y[0]`，可能溢出） |
| 填充 | `Arrays.fill(dp, Integer.MAX_VALUE)` |
| 数组转字符串 | `Arrays.toString(a)` |
| 动态数组 | `List<Integer> list = new ArrayList<>()`；`list.get(i)`、`list.remove(list.size() - 1)` |
| List 转 int[] | `list.stream().mapToInt(Integer::intValue).toArray()` |
| 哈希表计数 | `map.merge(x, 1, Integer::sum)`；`map.getOrDefault(x, 0)` |
| 分组 | `map.computeIfAbsent(key, k -> new ArrayList<>()).add(v)` |
| 栈 / 队列 / 双端队列 | `Deque<Integer> st = new ArrayDeque<>()`：栈用 `push/pop/peek`，队列用 `offer/poll/peek` |
| 小顶堆 / 大顶堆 | `new PriorityQueue<>()` / `new PriorityQueue<>(Collections.reverseOrder())` |
| 有序表 | `TreeMap`：`floorKey(x)`（≤x 的最大键）、`ceilingKey(x)`、`firstKey()`；`TreeSet` 同理 |
| 字符串拼接 | `StringBuilder sb`：`append`、`reverse()`、`deleteCharAt(sb.length() - 1)`、`setCharAt` |
| 字符处理 | `s.charAt(i)`、`s.toCharArray()`、`c - 'a'`、`Character.isDigit(c)`、`Character.isLetterOrDigit(c)` |
| 子串 | `s.substring(l, r)`（左闭右开） |
| 字符串比较 | `a.equals(b)`（不要用 `==`）；`a.compareTo(b)` |
| 数字与字符串 | `Integer.parseInt(s)`、`String.valueOf(x)`、`Integer.toBinaryString(x)` |
| 最值常量 | `Integer.MAX_VALUE`、`Long.MAX_VALUE`；`Math.max / min / abs` |
| 位运算 | `x & (x - 1)` 去掉最低位的 1；`Integer.bitCount(x)`；`x >>> 1` 无符号右移 |

### 3. 题目里常用的节点定义

LeetCode 已经给出这些类。ACM 模式要自己写，并自己根据输入建链表或建树。
```java
class ListNode {
    int val; ListNode next;
    ListNode() {}
    ListNode(int val) { this.val = val; }
    ListNode(int val, ListNode next) { this.val = val; this.next = next; }
}

class TreeNode {
    int val; TreeNode left, right;
    TreeNode() {}
    TreeNode(int val) { this.val = val; }
}

// 数组建链表：1 2 3 → 1->2->3
static ListNode build(int[] a) {
    ListNode dummy = new ListNode(0), t = dummy;
    for (int x : a) { t.next = new ListNode(x); t = t.next; }
    return dummy.next;
}

// 层序数组建树：[3,9,20,null,null,15,7]，null 用 Integer 的 null 表示
static TreeNode buildTree(Integer[] a) {
    if (a.length == 0 || a[0] == null) return null;
    TreeNode root = new TreeNode(a[0]);
    Queue<TreeNode> q = new ArrayDeque<>();
    q.offer(root);
    for (int i = 1; i < a.length; ) {
        TreeNode n = q.poll();
        if (i < a.length && a[i] != null) { n.left = new TreeNode(a[i]); q.offer(n.left); }
        i++;
        if (i < a.length && a[i] != null) { n.right = new TreeNode(a[i]); q.offer(n.right); }
        i++;
    }
    return root;
}
```

### 4. 根据数据规模判断该用什么算法

| n 的范围 | 可接受复杂度 | 常用算法 |
|---|---|---|
| ≤ 20 | O(2^n)、O(n!) | 回溯、状态压缩 |
| ≤ 500 | O(n³) | 区间 DP、Floyd |
| ≤ 5000 | O(n²) | 二维 DP、暴力枚举两层 |
| ≤ 10^5 ~ 10^6 | O(n log n)、O(n) | 排序、二分、堆、双指针、哈希、前缀和 |
| ≥ 10^9 | O(log n)、O(1) | 二分答案、数学、快速幂 |

一般 1 秒能跑 10^8 次简单运算，用这个数估算会不会超时。

### 5. 题型识别表（看到关键词想到算法）

| 题目特征 | 优先想到 |
|---|---|
| 有序数组、找位置、"最小的最大值 / 最大的最小值" | 二分查找 / 二分答案 |
| 连续子数组、子串，要求最长 / 最短 / 满足条件 | 滑动窗口（元素非负）或前缀和 + 哈希（有负数） |
| 子数组和等于 k、区间和 | 前缀和 |
| 两个数 / 三个数之和 | 哈希表，或排序 + 双指针 |
| "下一个更大 / 更小的元素"、柱子、温度 | 单调栈 |
| 滑动窗口最大值 | 单调队列 |
| 第 k 大、前 k 个、动态中位数 | 堆 |
| 括号匹配、表达式、嵌套解码 | 栈 |
| 链表找中点、找环、倒数第 k 个 | 快慢指针 |
| 所有方案、全排列、组合、子集、棋盘放置 | 回溯 |
| 网格、连通块、岛屿 | DFS / BFS / 并查集 |
| 最短步数（每步代价相同） | BFS |
| 带权最短路径 | Dijkstra |
| 任务依赖、先修课程、判断有环 | 拓扑排序 |
| 求最值或方案数，且大问题由小问题组成 | 动态规划 |
| 区间重叠、调度、跳跃 | 贪心（通常先排序） |
| 出现一次 / 奇数次、二进制 | 位运算 |
| 字符串匹配 | KMP；简单题直接 `indexOf` |

---

## 二、数组与哈希

### 6. 两数之和（LC 1）
**思路**：哈希表存"值 → 下标"，遍历到 x 时查 `target - x` 是否出现过。先查再放，避免用到自己。
**复杂度**：时间 O(n)，空间 O(n)。
```java
public int[] twoSum(int[] nums, int target) {
    Map<Integer, Integer> idx = new HashMap<>();
    for (int i = 0; i < nums.length; i++) {
        Integer j = idx.get(target - nums[i]);
        if (j != null) return new int[]{j, i};
        idx.put(nums[i], i);
    }
    return new int[0];
}
```
**追问**：数组有序时？用双指针，空间 O(1)。

### 7. 三数之和（LC 15）
**思路**：排序后固定 i，在 i 右边用左右指针找和为 `-nums[i]` 的两个数。**去重是关键**：i 跳过相同值，找到一组后 l、r 也跳过相同值。
**复杂度**：时间 O(n²)，空间 O(log n)（排序）。
```java
public List<List<Integer>> threeSum(int[] nums) {
    Arrays.sort(nums);
    List<List<Integer>> res = new ArrayList<>();
    for (int i = 0; i < nums.length - 2; i++) {
        if (nums[i] > 0) break;                          // 最小的都大于 0，后面不可能和为 0
        if (i > 0 && nums[i] == nums[i - 1]) continue;   // 去重
        int l = i + 1, r = nums.length - 1;
        while (l < r) {
            int s = nums[i] + nums[l] + nums[r];
            if (s == 0) {
                res.add(List.of(nums[i], nums[l], nums[r]));
                while (l < r && nums[l] == nums[l + 1]) l++;
                while (l < r && nums[r] == nums[r - 1]) r--;
                l++; r--;
            } else if (s < 0) l++;
            else r--;
        }
    }
    return res;
}
```
**易错**：去重写成 `nums[i] == nums[i + 1]` 会漏掉 `[-1,-1,2]` 这类答案。

### 8. 字母异位词分组（LC 49）
**思路**：把每个单词排序后的字符串作为 key 分组。
**复杂度**：时间 O(n·k log k)，k 是单词长度。
```java
public List<List<String>> groupAnagrams(String[] strs) {
    Map<String, List<String>> groups = new HashMap<>();
    for (String s : strs) {
        char[] c = s.toCharArray();
        Arrays.sort(c);
        groups.computeIfAbsent(new String(c), k -> new ArrayList<>()).add(s);
    }
    return new ArrayList<>(groups.values());
}
```
**追问**：不排序怎么做？统计 26 个字母的次数，拼成 `"1#0#2#..."` 当 key，时间 O(n·k)。

### 9. 最长连续序列（LC 128）
**思路**：所有数放进 HashSet，只从序列起点（`x - 1` 不在集合里）开始往后数。
**复杂度**：时间 O(n)，每个数最多被访问两次。
```java
public int longestConsecutive(int[] nums) {
    Set<Integer> set = new HashSet<>();
    for (int x : nums) set.add(x);
    int best = 0;
    for (int x : set) {
        if (set.contains(x - 1)) continue;   // 不是起点，跳过
        int y = x;
        while (set.contains(y + 1)) y++;
        best = Math.max(best, y - x + 1);
    }
    return best;
}
```

### 10. 移动零（LC 283）
**思路**：双指针，把非零数依次往前放，剩下的位置补 0。
```java
public void moveZeroes(int[] nums) {
    int k = 0;
    for (int x : nums) if (x != 0) nums[k++] = x;
    while (k < nums.length) nums[k++] = 0;
}
```

### 11. 和为 K 的子数组（LC 560）——前缀和 + 哈希
**思路**：`sum[j] - sum[i] = k` 说明区间 (i, j] 和为 k。遍历时统计之前出现过多少次 `sum - k`。
**复杂度**：时间 O(n)，空间 O(n)。
```java
public int subarraySum(int[] nums, int k) {
    Map<Integer, Integer> cnt = new HashMap<>();
    cnt.put(0, 1);                       // 前缀和为 0 出现 1 次，对应从下标 0 开始的子数组
    int sum = 0, res = 0;
    for (int x : nums) {
        sum += x;
        res += cnt.getOrDefault(sum - k, 0);
        cnt.merge(sum, 1, Integer::sum);
    }
    return res;
}
```
**易错**：忘记 `cnt.put(0, 1)`。
**追问**：为什么不能用滑动窗口？数组有负数，窗口和不随左右移动单调变化。

### 12. 除自身以外数组的乘积（LC 238）
**思路**：答案 = 左边所有数的乘积 × 右边所有数的乘积。先从左往右算左积存进结果，再从右往左乘上右积。
**复杂度**：时间 O(n)，额外空间 O(1)（不算结果数组），不用除法。
```java
public int[] productExceptSelf(int[] nums) {
    int n = nums.length;
    int[] res = new int[n];
    res[0] = 1;
    for (int i = 1; i < n; i++) res[i] = res[i - 1] * nums[i - 1];
    int right = 1;
    for (int i = n - 1; i >= 0; i--) {
        res[i] *= right;
        right *= nums[i];
    }
    return res;
}
```

### 13. 合并区间（LC 56）
**思路**：按左端点排序，依次和结果里最后一个区间比较，重叠就合并右端点。
**复杂度**：时间 O(n log n)。
```java
public int[][] merge(int[][] intervals) {
    Arrays.sort(intervals, (a, b) -> Integer.compare(a[0], b[0]));
    List<int[]> res = new ArrayList<>();
    for (int[] cur : intervals) {
        if (res.isEmpty() || res.get(res.size() - 1)[1] < cur[0]) {
            res.add(cur);
        } else {
            int[] last = res.get(res.size() - 1);
            last[1] = Math.max(last[1], cur[1]);   // 注意取较大值：[1,10] 和 [2,3] 合并后仍是 [1,10]
        }
    }
    return res.toArray(new int[0][]);
}
```

---

## 三、双指针与滑动窗口

### 14. 滑动窗口模板
适用：**连续**子数组 / 子串，元素非负，求满足条件的最长或最短窗口。
```java
int left = 0;
for (int right = 0; right < n; right++) {
    // 1. 把 s[right] 加入窗口
    while (窗口不满足条件) {
        // 2. 把 s[left] 移出窗口
        left++;
    }
    // 3. 此时窗口 [left, right] 满足条件，更新答案
}
```
求**最短**时，通常是"满足条件时一边收缩一边更新答案"（见 LC 209、LC 76）。

### 15. 无重复字符的最长子串（LC 3）
**思路**：记录每个字符上次出现的位置，遇到重复就把左边界跳到那个位置之后。
**复杂度**：时间 O(n)。
```java
public int lengthOfLongestSubstring(String s) {
    int[] last = new int[128];             // 字符上次出现的位置 + 1
    int best = 0;
    for (int l = 0, r = 0; r < s.length(); r++) {
        char c = s.charAt(r);
        l = Math.max(l, last[c]);          // 只能往右跳，不能回退
        best = Math.max(best, r - l + 1);
        last[c] = r + 1;
    }
    return best;
}
```
**易错**：`l = last[c]` 没取最大值，"abba" 会算错。

### 16. 长度最小的子数组（LC 209）
**思路**：元素都是正数，窗口和 ≥ target 时记录长度并收缩左边。
```java
public int minSubArrayLen(int target, int[] nums) {
    int l = 0, sum = 0, best = Integer.MAX_VALUE;
    for (int r = 0; r < nums.length; r++) {
        sum += nums[r];
        while (sum >= target) {
            best = Math.min(best, r - l + 1);
            sum -= nums[l++];
        }
    }
    return best == Integer.MAX_VALUE ? 0 : best;
}
```

### 17. 找到字符串中所有字母异位词（LC 438）
**思路**：固定长度为 `p.length()` 的窗口，比较窗口内的字母计数和 p 的计数。
**复杂度**：时间 O(26·n)。
```java
public List<Integer> findAnagrams(String s, String p) {
    List<Integer> res = new ArrayList<>();
    int m = p.length();
    if (s.length() < m) return res;
    int[] need = new int[26], win = new int[26];
    for (char c : p.toCharArray()) need[c - 'a']++;
    for (int i = 0; i < s.length(); i++) {
        win[s.charAt(i) - 'a']++;
        if (i >= m) win[s.charAt(i - m) - 'a']--;          // 移出窗口左边的字符
        if (i >= m - 1 && Arrays.equals(need, win)) res.add(i - m + 1);
    }
    return res;
}
```

### 18. 最小覆盖子串（LC 76，Hard 但高频）
**思路**：`need` 记录还缺哪些字符，`missing` 记录还缺几个。窗口覆盖了 t 之后尽量收缩左边，并更新最短答案。
**复杂度**：时间 O(n)。
```java
public String minWindow(String s, String t) {
    int[] need = new int[128];
    for (char c : t.toCharArray()) need[c]++;
    int missing = t.length(), start = 0, minLen = Integer.MAX_VALUE;
    for (int l = 0, r = 0; r < s.length(); r++) {
        if (need[s.charAt(r)]-- > 0) missing--;          // 这个字符是需要的
        while (missing == 0) {                           // 已经覆盖 t，尝试收缩
            if (r - l + 1 < minLen) { minLen = r - l + 1; start = l; }
            if (++need[s.charAt(l++)] > 0) missing++;    // 移出了一个必需字符
        }
    }
    return minLen == Integer.MAX_VALUE ? "" : s.substring(start, start + minLen);
}
```

### 19. 盛最多水的容器（LC 11）
**思路**：左右指针，每次移动较矮的那一边。移动较高的一边，宽度变小、高度不会变高，面积不可能变大。
```java
public int maxArea(int[] h) {
    int l = 0, r = h.length - 1, best = 0;
    while (l < r) {
        best = Math.max(best, Math.min(h[l], h[r]) * (r - l));
        if (h[l] < h[r]) l++; else r--;
    }
    return best;
}
```

### 20. 接雨水（LC 42）
**思路**：每个格子能接的水 = min(左边最高, 右边最高) - 自身高度。双指针维护 `lmax`、`rmax`，哪边矮就先结算哪边。
**复杂度**：时间 O(n)，空间 O(1)。
```java
public int trap(int[] h) {
    int l = 0, r = h.length - 1, lmax = 0, rmax = 0, res = 0;
    while (l < r) {
        if (h[l] < h[r]) {                 // 左边矮，左边的水量只取决于 lmax
            lmax = Math.max(lmax, h[l]);
            res += lmax - h[l++];
        } else {
            rmax = Math.max(rmax, h[r]);
            res += rmax - h[r--];
        }
    }
    return res;
}
```
**追问**：另一种做法？单调栈按层计算；或者先用两个数组分别算每个位置左边、右边的最大值。

---

## 四、链表（后端面试最高频之一）

> 链表题两个通用技巧：**dummy 头节点**（头节点可能被删除或改变时用）、**快慢指针**（找中点、找环、找倒数第 k 个）。

### 21. 反转链表（LC 206）——必须秒写
```java
public ListNode reverseList(ListNode head) {
    ListNode prev = null, cur = head;
    while (cur != null) {
        ListNode next = cur.next;   // 先保存下一个
        cur.next = prev;
        prev = cur;
        cur = next;
    }
    return prev;
}
// 递归版
public ListNode reverseRec(ListNode head) {
    if (head == null || head.next == null) return head;
    ListNode p = reverseRec(head.next);
    head.next.next = head;
    head.next = null;
    return p;
}
```

### 22. 反转链表 II：反转区间 [left, right]（LC 92）
**思路**：找到区间前一个节点 `pre`，然后用"头插法"把区间里后面的节点依次挪到 `pre` 后面。
```java
public ListNode reverseBetween(ListNode head, int left, int right) {
    ListNode dummy = new ListNode(0, head), pre = dummy;
    for (int i = 1; i < left; i++) pre = pre.next;
    ListNode cur = pre.next;
    for (int i = 0; i < right - left; i++) {
        ListNode nx = cur.next;     // 把 cur 后面的节点挪到 pre 后面
        cur.next = nx.next;
        nx.next = pre.next;
        pre.next = nx;
    }
    return dummy.next;
}
```

### 23. K 个一组翻转链表（LC 25）
**思路**：每次先往后数 k 个，不足 k 个就停；够 k 个就反转这一段，再把前后接上。
```java
public ListNode reverseKGroup(ListNode head, int k) {
    ListNode dummy = new ListNode(0, head), groupPrev = dummy;
    while (true) {
        ListNode kth = groupPrev;
        for (int i = 0; i < k && kth != null; i++) kth = kth.next;
        if (kth == null) break;                          // 不足 k 个，保持原样
        ListNode groupNext = kth.next, prev = groupNext, cur = groupPrev.next;
        while (cur != groupNext) {                       // 反转本组，尾部接到下一组
            ListNode nx = cur.next; cur.next = prev; prev = cur; cur = nx;
        }
        ListNode first = groupPrev.next;                 // 反转前的第一个，反转后成了本组最后一个
        groupPrev.next = kth;
        groupPrev = first;
    }
    return dummy.next;
}
```

### 24. 环形链表（LC 141 / 142）
**思路**：快指针每次走 2 步，慢指针走 1 步，相遇说明有环。找入口：相遇后一个指针回到头，两个指针都每次走 1 步，再次相遇的地方就是入口。
**为什么**：设头到入口距离 a，入口到相遇点 b，环长 c。快指针走的路程是慢指针的 2 倍：`2(a+b) = a+b+nc`，得出 `a = (n-1)c + (c-b)`。也就是从头走 a 步和从相遇点走 a 步，会同时到达入口。
```java
public ListNode detectCycle(ListNode head) {
    ListNode slow = head, fast = head;
    while (fast != null && fast.next != null) {
        slow = slow.next; fast = fast.next.next;
        if (slow == fast) {
            ListNode p = head;
            while (p != slow) { p = p.next; slow = slow.next; }
            return p;
        }
    }
    return null;
}
```

### 25. 删除链表的倒数第 N 个节点（LC 19）
**思路**：快指针先走 n+1 步，然后快慢一起走，快指针到末尾时，慢指针正好在待删节点的前一个。用 dummy 处理删除头节点的情况。
```java
public ListNode removeNthFromEnd(ListNode head, int n) {
    ListNode dummy = new ListNode(0, head), fast = dummy, slow = dummy;
    for (int i = 0; i <= n; i++) fast = fast.next;
    while (fast != null) { fast = fast.next; slow = slow.next; }
    slow.next = slow.next.next;
    return dummy.next;
}
```

### 26. 相交链表（LC 160）
**思路**：两个指针各自走完自己的链表后换到对方链表开头。两人走的总路程相同，会在交点相遇；不相交时同时走到 null。
```java
public ListNode getIntersectionNode(ListNode headA, ListNode headB) {
    ListNode a = headA, b = headB;
    while (a != b) {
        a = a == null ? headB : a.next;
        b = b == null ? headA : b.next;
    }
    return a;
}
```

### 27. 合并两个有序链表（LC 21）
```java
public ListNode mergeTwoLists(ListNode a, ListNode b) {
    ListNode dummy = new ListNode(0), t = dummy;
    while (a != null && b != null) {
        if (a.val <= b.val) { t.next = a; a = a.next; }
        else { t.next = b; b = b.next; }
        t = t.next;
    }
    t.next = a != null ? a : b;           // 剩下的直接接上
    return dummy.next;
}
```

### 28. 合并 K 个有序链表（LC 23）
**思路**：小顶堆里放每个链表当前的头节点，每次弹出最小的接到结果后面，再把它的下一个节点放进堆。
**复杂度**：时间 O(N log k)，N 是总节点数。
```java
public ListNode mergeKLists(ListNode[] lists) {
    PriorityQueue<ListNode> pq = new PriorityQueue<>((x, y) -> Integer.compare(x.val, y.val));
    for (ListNode n : lists) if (n != null) pq.offer(n);
    ListNode dummy = new ListNode(0), tail = dummy;
    while (!pq.isEmpty()) {
        ListNode n = pq.poll();
        tail.next = n; tail = n;
        if (n.next != null) pq.offer(n.next);
    }
    return dummy.next;
}
```
**追问**：另一种做法？分治，两两合并，复杂度相同。

### 29. 回文链表（LC 234）
**思路**：快慢指针找中点，反转后半段，再和前半段逐个比较。空间 O(1)。
```java
public boolean isPalindrome(ListNode head) {
    ListNode slow = head, fast = head;
    while (fast != null && fast.next != null) { slow = slow.next; fast = fast.next.next; }
    ListNode p = reverseList(slow), q = head;   // reverseList 见第 21 题
    while (p != null) {
        if (p.val != q.val) return false;
        p = p.next; q = q.next;
    }
    return true;
}
```

### 30. 排序链表（LC 148）
**思路**：归并排序。快慢指针找中点断开，分别排序后合并。
**复杂度**：时间 O(n log n)，递归栈空间 O(log n)。
```java
public ListNode sortList(ListNode head) {
    if (head == null || head.next == null) return head;
    ListNode slow = head, fast = head.next;       // fast 从 head.next 开始，偶数个时 slow 停在前半段末尾
    while (fast != null && fast.next != null) { slow = slow.next; fast = fast.next.next; }
    ListNode mid = slow.next;
    slow.next = null;                             // 断开
    return mergeTwoLists(sortList(head), sortList(mid));
}
```
**易错**：`fast` 从 `head` 开始时，两个节点的链表会无限递归。

### 31. 两数相加（LC 2）
**思路**：逐位相加，记录进位。循环条件要包括"还有进位"。
```java
public ListNode addTwoNumbers(ListNode l1, ListNode l2) {
    ListNode dummy = new ListNode(0), t = dummy;
    int carry = 0;
    while (l1 != null || l2 != null || carry != 0) {
        int s = carry + (l1 != null ? l1.val : 0) + (l2 != null ? l2.val : 0);
        carry = s / 10;
        t.next = new ListNode(s % 10);
        t = t.next;
        if (l1 != null) l1 = l1.next;
        if (l2 != null) l2 = l2.next;
    }
    return dummy.next;
}
```

### 32. 随机链表的复制（LC 138）
**思路**：哈希表存"原节点 → 新节点"，第一遍建新节点，第二遍连 next 和 random。
```java
public Node copyRandomList(Node head) {
    Map<Node, Node> map = new HashMap<>();
    for (Node p = head; p != null; p = p.next) map.put(p, new Node(p.val));
    for (Node p = head; p != null; p = p.next) {
        map.get(p).next = map.get(p.next);        // map.get(null) 返回 null，正好
        map.get(p).random = map.get(p.random);
    }
    return map.get(head);
}
```
**追问**：O(1) 空间？把新节点插在原节点后面（A→A'→B→B'），设置 random 后再拆开。

### 33. LRU 缓存（LC 146）——后端面试出现频率极高
**思路**：哈希表负责 O(1) 查找，双向链表负责维护使用顺序。最近用过的放表头，满了删表尾。
```java
class LRUCache {
    private class Node {
        int key, val; Node prev, next;
        Node(int k, int v) { key = k; val = v; }
    }
    private final int cap;
    private final Map<Integer, Node> map = new HashMap<>();
    private final Node head = new Node(0, 0), tail = new Node(0, 0);   // 哨兵，省去判空

    public LRUCache(int capacity) {
        cap = capacity;
        head.next = tail; tail.prev = head;
    }

    public int get(int key) {
        Node n = map.get(key);
        if (n == null) return -1;
        remove(n); addFirst(n);                   // 访问后变成最近使用
        return n.val;
    }

    public void put(int key, int value) {
        Node n = map.get(key);
        if (n != null) { n.val = value; remove(n); addFirst(n); return; }
        if (map.size() == cap) {                  // 淘汰最久未使用（表尾）
            Node last = tail.prev;
            remove(last);
            map.remove(last.key);
        }
        n = new Node(key, value);
        addFirst(n);
        map.put(key, n);
    }

    private void remove(Node n) { n.prev.next = n.next; n.next.prev = n.prev; }
    private void addFirst(Node n) { n.next = head.next; n.prev = head; head.next.prev = n; head.next = n; }
}
```
**追问**：Java 现成的？`LinkedHashMap` 构造时传 `accessOrder = true`，并重写 `removeEldestEntry`。面试一般要求手写。线程安全怎么做？加锁，或者分段。

---

## 五、栈与队列

### 34. 有效的括号（LC 20）
**思路**：遇到左括号就把对应的右括号压栈，遇到右括号就弹栈比较。
```java
public boolean isValid(String s) {
    Deque<Character> st = new ArrayDeque<>();
    for (char c : s.toCharArray()) {
        if (c == '(') st.push(')');
        else if (c == '[') st.push(']');
        else if (c == '{') st.push('}');
        else if (st.isEmpty() || st.pop() != c) return false;
    }
    return st.isEmpty();                  // 最后栈要空
}
```

### 35. 最小栈（LC 155）
**思路**：每次入栈时，把"当前值"和"到目前为止的最小值"一起存进去。
```java
class MinStack {
    private final Deque<int[]> st = new ArrayDeque<>();   // [值, 当前最小值]
    public void push(int x) { st.push(new int[]{x, st.isEmpty() ? x : Math.min(x, st.peek()[1])}); }
    public void pop() { st.pop(); }
    public int top() { return st.peek()[0]; }
    public int getMin() { return st.peek()[1]; }
}
```

### 36. 用栈实现队列（LC 232）
**思路**：两个栈。入队压进 in，出队时如果 out 为空，就把 in 全部倒进 out。每个元素最多被搬一次，均摊 O(1)。
```java
class MyQueue {
    private final Deque<Integer> in = new ArrayDeque<>(), out = new ArrayDeque<>();
    public void push(int x) { in.push(x); }
    public int pop() { peek(); return out.pop(); }
    public int peek() {
        if (out.isEmpty()) while (!in.isEmpty()) out.push(in.pop());
        return out.peek();
    }
    public boolean empty() { return in.isEmpty() && out.isEmpty(); }
}
```

### 37. 单调栈模板：每日温度（LC 739）
**思路**：栈里存下标，对应的值单调递减。当前元素比栈顶大时，栈顶就找到了"右边第一个更大的元素"。
**复杂度**：时间 O(n)，每个下标最多进出栈一次。
```java
public int[] dailyTemperatures(int[] t) {
    int[] res = new int[t.length];
    Deque<Integer> st = new ArrayDeque<>();
    for (int i = 0; i < t.length; i++) {
        while (!st.isEmpty() && t[i] > t[st.peek()]) {
            int j = st.pop();
            res[j] = i - j;               // i 是 j 右边第一个更高的
        }
        st.push(i);
    }
    return res;
}
```
**变形**：找"右边第一个更小"就把比较方向反过来；找"左边第一个更大"就从右往左遍历。

### 38. 柱状图中最大的矩形（LC 84）
**思路**：对每根柱子，以它为高的最大矩形，左右边界是两边第一个比它矮的柱子。用单调递增栈：弹出栈顶时，当前下标是右边界，新的栈顶是左边界。末尾补一个高度 0，把栈里剩下的全部弹出结算。
```java
public int largestRectangleArea(int[] h) {
    int n = h.length, best = 0;
    Deque<Integer> st = new ArrayDeque<>();
    for (int i = 0; i <= n; i++) {
        int cur = i == n ? 0 : h[i];
        while (!st.isEmpty() && cur < h[st.peek()]) {
            int height = h[st.pop()];
            int left = st.isEmpty() ? -1 : st.peek();
            best = Math.max(best, height * (i - left - 1));
        }
        st.push(i);
    }
    return best;
}
```
**追问**：LC 85 最大矩形？逐行累加高度，每一行都调用一次这个函数。

### 39. 滑动窗口最大值（LC 239）——单调队列
**思路**：双端队列存下标，对应的值单调递减，队头就是窗口最大值。新元素进来时，把比它小的都从队尾移除，因为它们以后不可能再是最大值。
**复杂度**：时间 O(n)。
```java
public int[] maxSlidingWindow(int[] nums, int k) {
    int[] res = new int[nums.length - k + 1];
    Deque<Integer> dq = new ArrayDeque<>();
    for (int i = 0; i < nums.length; i++) {
        if (!dq.isEmpty() && dq.peekFirst() <= i - k) dq.pollFirst();          // 队头已经出窗口
        while (!dq.isEmpty() && nums[dq.peekLast()] <= nums[i]) dq.pollLast();
        dq.offerLast(i);
        if (i >= k - 1) res[i - k + 1] = nums[dq.peekFirst()];
    }
    return res;
}
```

### 40. 字符串解码（LC 394）
**思路**：两个栈，一个存重复次数，一个存"进括号之前已经拼好的字符串"。遇到 `]` 就把当前串重复 k 次，接到前一个串后面。
```java
public String decodeString(String s) {
    Deque<Integer> nums = new ArrayDeque<>();
    Deque<StringBuilder> strs = new ArrayDeque<>();
    StringBuilder cur = new StringBuilder();
    int k = 0;
    for (char c : s.toCharArray()) {
        if (Character.isDigit(c)) k = k * 10 + (c - '0');     // 次数可能是多位数
        else if (c == '[') { nums.push(k); strs.push(cur); k = 0; cur = new StringBuilder(); }
        else if (c == ']') {
            StringBuilder prev = strs.pop();
            String part = cur.toString();
            for (int t = nums.pop(); t > 0; t--) prev.append(part);
            cur = prev;
        } else cur.append(c);
    }
    return cur.toString();
}
```

### 41. 逆波兰表达式求值（LC 150）
```java
public int evalRPN(String[] tokens) {
    Deque<Integer> st = new ArrayDeque<>();
    for (String t : tokens) {
        switch (t) {
            case "+" -> st.push(st.pop() + st.pop());
            case "-" -> { int b = st.pop(), a = st.pop(); st.push(a - b); }   // 注意顺序
            case "*" -> st.push(st.pop() * st.pop());
            case "/" -> { int b = st.pop(), a = st.pop(); st.push(a / b); }
            default -> st.push(Integer.parseInt(t));
        }
    }
    return st.pop();
}
```

---

## 六、二分查找

### 42. 二分模板（左闭右开，找第一个 ≥ target 的位置）
```java
int lowerBound(int[] a, int target) {
    int l = 0, r = a.length;                 // 区间 [l, r)
    while (l < r) {
        int mid = l + (r - l) / 2;           // 防溢出
        if (a[mid] < target) l = mid + 1;
        else r = mid;
    }
    return l;                                // 不存在时返回 a.length
}
```
- 第一个 > target：把条件改成 `a[mid] <= target`。
- 最后一个 ≤ target：`lowerBound(a, target + 1) - 1`。
- **记住一套就够**：区间开闭、循环条件、更新方式三者要配套，混用就会死循环或漏解。

### 43. 在排序数组中查找元素的第一个和最后一个位置（LC 34）
```java
public int[] searchRange(int[] nums, int target) {
    int l = lowerBound(nums, target);
    if (l == nums.length || nums[l] != target) return new int[]{-1, -1};
    return new int[]{l, lowerBound(nums, target + 1) - 1};
}
```
**易错**：target 是 `Integer.MAX_VALUE` 时 `target + 1` 会溢出，这种情况可以改写一个"找第一个 > target"的版本。

### 44. 搜索旋转排序数组（LC 33）
**思路**：每次二分，mid 左右两半一定有一半是有序的。判断 target 是否落在有序的那一半里。
```java
public int search(int[] a, int t) {
    int l = 0, r = a.length - 1;
    while (l <= r) {
        int m = (l + r) >>> 1;
        if (a[m] == t) return m;
        if (a[l] <= a[m]) {                                  // 左半有序
            if (a[l] <= t && t < a[m]) r = m - 1; else l = m + 1;
        } else {                                             // 右半有序
            if (a[m] < t && t <= a[r]) l = m + 1; else r = m - 1;
        }
    }
    return -1;
}
```

### 45. 寻找旋转排序数组中的最小值（LC 153）
**思路**：和右端点比较。`a[m] > a[r]` 说明最小值在右边。
```java
public int findMin(int[] a) {
    int l = 0, r = a.length - 1;
    while (l < r) {
        int m = (l + r) >>> 1;
        if (a[m] > a[r]) l = m + 1; else r = m;
    }
    return a[l];
}
```

### 46. 搜索二维矩阵 II（LC 240）
**思路**：从右上角开始。当前值比 target 大就往左，比 target 小就往下，每步排除一行或一列。
**复杂度**：O(m + n)。
```java
public boolean searchMatrix(int[][] m, int target) {
    int i = 0, j = m[0].length - 1;
    while (i < m.length && j >= 0) {
        if (m[i][j] == target) return true;
        if (m[i][j] > target) j--; else i++;
    }
    return false;
}
```
**对比 LC 74**：那题每行首元素都大于上一行末元素，可以把整个矩阵当成一维数组二分：下标 `mid` 对应 `m[mid / cols][mid % cols]`。

### 47. 寻找峰值（LC 162）
**思路**：`a[m] < a[m+1]` 说明右边一定有峰值，往右走。
```java
public int findPeakElement(int[] a) {
    int l = 0, r = a.length - 1;
    while (l < r) {
        int m = (l + r) >>> 1;
        if (a[m] < a[m + 1]) l = m + 1; else r = m;
    }
    return l;
}
```

### 48. x 的平方根（LC 69）
**思路**：找最大的 m 满足 `m * m <= x`。取 mid 时要向上取整，否则 `l = m` 会死循环。
```java
public int mySqrt(int x) {
    long l = 0, r = x;
    while (l < r) {
        long m = (l + r + 1) >>> 1;          // 向上取整
        if (m * m <= x) l = m; else r = m - 1;
    }
    return (int) l;
}
```

### 49. 二分答案：爱吃香蕉的珂珂（LC 875）
**思路**：答案（吃的速度）越大越容易满足条件，具有单调性。在答案范围里二分，每次检查"这个速度能不能按时吃完"。
**适用**："最小的最大值""最大的最小值"、能不能在限制内完成，例如 LC 410 分割数组、LC 1011 运送包裹。
```java
public int minEatingSpeed(int[] piles, int h) {
    int l = 1, r = 0;
    for (int p : piles) r = Math.max(r, p);
    while (l < r) {
        int m = (l + r) >>> 1;
        long hours = 0;
        for (int p : piles) hours += (p + m - 1) / m;    // 向上取整
        if (hours <= h) r = m;                           // 能吃完，试更小的速度
        else l = m + 1;
    }
    return l;
}
```

---

## 七、二叉树

> 树题的核心：**想清楚递归函数返回什么**，以及"当前节点要做什么"。大部分题都是后序遍历：先拿到左右子树的结果，再算当前节点。

### 50. 前中后序遍历：递归 + 迭代——必须熟练
```java
// 递归：调整 res.add 的位置就是前 / 中 / 后序
void dfs(TreeNode n, List<Integer> res) {
    if (n == null) return;
    // res.add(n.val);  前序
    dfs(n.left, res);
    res.add(n.val);     // 中序
    dfs(n.right, res);
    // res.add(n.val);  后序
}

// 前序迭代：根 → 左 → 右，右孩子先压栈
public List<Integer> preorder(TreeNode root) {
    List<Integer> res = new ArrayList<>();
    if (root == null) return res;
    Deque<TreeNode> st = new ArrayDeque<>();
    st.push(root);
    while (!st.isEmpty()) {
        TreeNode n = st.pop();
        res.add(n.val);
        if (n.right != null) st.push(n.right);
        if (n.left != null) st.push(n.left);
    }
    return res;
}

// 中序迭代：一路向左压栈，弹出访问，再转向右子树
public List<Integer> inorder(TreeNode root) {
    List<Integer> res = new ArrayList<>();
    Deque<TreeNode> st = new ArrayDeque<>();
    TreeNode cur = root;
    while (cur != null || !st.isEmpty()) {
        while (cur != null) { st.push(cur); cur = cur.left; }
        cur = st.pop();
        res.add(cur.val);
        cur = cur.right;
    }
    return res;
}

// 后序迭代：按"根 → 右 → 左"访问，结果倒过来就是"左 → 右 → 根"
public List<Integer> postorder(TreeNode root) {
    LinkedList<Integer> res = new LinkedList<>();
    if (root == null) return res;
    Deque<TreeNode> st = new ArrayDeque<>();
    st.push(root);
    while (!st.isEmpty()) {
        TreeNode n = st.pop();
        res.addFirst(n.val);
        if (n.left != null) st.push(n.left);
        if (n.right != null) st.push(n.right);
    }
    return res;
}
```

### 51. 层序遍历（LC 102）/ 右视图（LC 199）
**思路**：BFS，每轮先记下当前队列大小，正好是这一层的节点数。
```java
public List<List<Integer>> levelOrder(TreeNode root) {
    List<List<Integer>> res = new ArrayList<>();
    if (root == null) return res;
    Queue<TreeNode> q = new ArrayDeque<>();
    q.offer(root);
    while (!q.isEmpty()) {
        int size = q.size();
        List<Integer> level = new ArrayList<>(size);
        for (int i = 0; i < size; i++) {
            TreeNode n = q.poll();
            level.add(n.val);
            if (n.left != null) q.offer(n.left);
            if (n.right != null) q.offer(n.right);
        }
        res.add(level);
    }
    return res;
}
```
**变形**：右视图取每层最后一个；锯齿形（LC 103）把奇数层反转；每层最大值、平均值同理。

### 52. 二叉树的最大深度（LC 104）/ 翻转二叉树（LC 226）
```java
public int maxDepth(TreeNode root) {
    return root == null ? 0 : 1 + Math.max(maxDepth(root.left), maxDepth(root.right));
}

public TreeNode invertTree(TreeNode root) {
    if (root == null) return null;
    TreeNode left = invertTree(root.left);
    root.left = invertTree(root.right);
    root.right = left;
    return root;
}
```

### 53. 对称二叉树（LC 101）
**思路**：比较两棵子树是否互为镜像：外侧和外侧比，内侧和内侧比。
```java
public boolean isSymmetric(TreeNode root) {
    return root == null || mirror(root.left, root.right);
}
private boolean mirror(TreeNode a, TreeNode b) {
    if (a == null || b == null) return a == b;
    return a.val == b.val && mirror(a.left, b.right) && mirror(a.right, b.left);
}
```

### 54. 二叉树的直径（LC 543）
**思路**：递归函数返回"以当前节点为端点往下的最长深度"，顺便用 `左深度 + 右深度` 更新全局答案。
```java
private int diameter = 0;
public int diameterOfBinaryTree(TreeNode root) { depth(root); return diameter; }
private int depth(TreeNode n) {
    if (n == null) return 0;
    int l = depth(n.left), r = depth(n.right);
    diameter = Math.max(diameter, l + r);
    return Math.max(l, r) + 1;
}
```

### 55. 二叉树中的最大路径和（LC 124，Hard 但高频）
**思路**：和直径同一个套路。递归函数返回"从当前节点往下走一条路能得到的最大和"，负数贡献直接丢掉（取 0）；经过当前节点的路径和 = 自身 + 左贡献 + 右贡献。
```java
private int best = Integer.MIN_VALUE;
public int maxPathSum(TreeNode root) { gain(root); return best; }
private int gain(TreeNode n) {
    if (n == null) return 0;
    int l = Math.max(0, gain(n.left)), r = Math.max(0, gain(n.right));
    best = Math.max(best, n.val + l + r);          // 路径在这里"拐弯"
    return n.val + Math.max(l, r);                 // 返回给父节点只能选一边
}
```
**易错**：`best` 初值写成 0，全是负数的树会算错。

### 56. 最近公共祖先（LC 236）
**思路**：在左右子树里分别找 p、q。两边都找到了，当前节点就是答案；只有一边找到，答案就在那一边。
```java
public TreeNode lowestCommonAncestor(TreeNode root, TreeNode p, TreeNode q) {
    if (root == null || root == p || root == q) return root;
    TreeNode l = lowestCommonAncestor(root.left, p, q);
    TreeNode r = lowestCommonAncestor(root.right, p, q);
    if (l != null && r != null) return root;
    return l != null ? l : r;
}
```
**追问**：二叉搜索树的 LCA（LC 235）？利用大小关系：p、q 都比当前小就往左，都比当前大就往右，否则当前就是答案。

### 57. 验证二叉搜索树（LC 98）
**思路**：递归时带上取值范围，左子树的上界是当前值，右子树的下界是当前值。
```java
public boolean isValidBST(TreeNode root) { return check(root, Long.MIN_VALUE, Long.MAX_VALUE); }
private boolean check(TreeNode n, long lo, long hi) {
    if (n == null) return true;
    if (n.val <= lo || n.val >= hi) return false;
    return check(n.left, lo, n.val) && check(n.right, n.val, hi);
}
```
**易错**：只比较节点和自己的左右孩子是不够的，整棵左子树都要小于当前节点；边界用 `int` 时，节点值等于 `Integer.MIN_VALUE` 会误判，所以用 `long`。
**另一种做法**：中序遍历结果严格递增。

### 58. 二叉搜索树中第 K 小的元素（LC 230）
**思路**：中序遍历是升序，数到第 k 个就停。
```java
public int kthSmallest(TreeNode root, int k) {
    Deque<TreeNode> st = new ArrayDeque<>();
    TreeNode cur = root;
    while (true) {
        while (cur != null) { st.push(cur); cur = cur.left; }
        cur = st.pop();
        if (--k == 0) return cur.val;
        cur = cur.right;
    }
}
```

### 59. 从前序与中序遍历构造二叉树（LC 105）
**思路**：前序的第一个是根；在中序里找到根的位置，左边是左子树，右边是右子树。用哈希表存中序下标，避免每次线性查找。
```java
private final Map<Integer, Integer> idx = new HashMap<>();
private int pre = 0;
public TreeNode buildTree(int[] preorder, int[] inorder) {
    for (int i = 0; i < inorder.length; i++) idx.put(inorder[i], i);
    return build(preorder, 0, inorder.length - 1);
}
private TreeNode build(int[] preorder, int l, int r) {     // 中序区间 [l, r]
    if (l > r) return null;
    TreeNode root = new TreeNode(preorder[pre++]);
    int m = idx.get(root.val);
    root.left = build(preorder, l, m - 1);                  // 必须先建左子树，因为前序是根左右
    root.right = build(preorder, m + 1, r);
    return root;
}
```

### 60. 路径总和 III（LC 437）
**思路**：和第 11 题"和为 K 的子数组"一样，换成在树上做前缀和。往下递归时把当前前缀和加进计数，回溯时减掉。
```java
private final Map<Long, Integer> cnt = new HashMap<>();
public int pathSum(TreeNode root, int targetSum) {
    cnt.put(0L, 1);
    return dfs(root, 0, targetSum);
}
private int dfs(TreeNode n, long sum, int target) {
    if (n == null) return 0;
    sum += n.val;
    int res = cnt.getOrDefault(sum - target, 0);
    cnt.merge(sum, 1, Integer::sum);
    res += dfs(n.left, sum, target) + dfs(n.right, sum, target);
    cnt.merge(sum, -1, Integer::sum);                 // 回溯：离开这个节点
    return res;
}
```
**易错**：前缀和用 `long`，节点值很大时会溢出。

### 61. 二叉树的序列化与反序列化（LC 297）
**思路**：前序遍历，空节点写成 `#`。反序列化时按同样的顺序读。
```java
public String serialize(TreeNode root) {
    StringBuilder sb = new StringBuilder();
    ser(root, sb);
    return sb.toString();
}
private void ser(TreeNode n, StringBuilder sb) {
    if (n == null) { sb.append("#,"); return; }
    sb.append(n.val).append(',');
    ser(n.left, sb);
    ser(n.right, sb);
}
public TreeNode deserialize(String data) {
    Deque<String> q = new ArrayDeque<>(Arrays.asList(data.split(",")));
    return des(q);
}
private TreeNode des(Deque<String> q) {
    String s = q.poll();
    if (s.equals("#")) return null;
    TreeNode n = new TreeNode(Integer.parseInt(s));
    n.left = des(q);
    n.right = des(q);
    return n;
}
```

---

## 八、堆 / Top K

### 62. 数组中的第 K 个最大元素（LC 215）
**方法 1：小顶堆**，堆里只留 k 个元素，堆顶就是第 k 大。时间 O(n log k)，适合数据流和海量数据。
```java
public int findKthLargest(int[] nums, int k) {
    PriorityQueue<Integer> pq = new PriorityQueue<>();
    for (int x : nums) {
        pq.offer(x);
        if (pq.size() > k) pq.poll();
    }
    return pq.peek();
}
```
**方法 2：快速选择**，平均 O(n)。第 k 大就是排序后下标 `n - k` 的元素。
```java
public int quickSelect(int[] a, int k) {
    int target = a.length - k, l = 0, r = a.length - 1;
    while (true) {
        int p = partition(a, l, r);       // partition 见第 95 题快排
        if (p == target) return a[p];
        if (p < target) l = p + 1; else r = p - 1;
    }
}
```
**易错**：大量重复元素时，普通 partition 会退化到 O(n²)，可以改用三路划分，或者直接用堆。
**追问**：10 亿个数找 Top 100、内存放不下？分块读取，维护大小 100 的小顶堆；或者按哈希分到多个文件，每个文件求 Top 100 再合并（见第十五部分）。

### 63. 前 K 个高频元素（LC 347）
**方法 1：计数 + 小顶堆**（按频次），时间 O(n log k)。
```java
public int[] topKFrequent(int[] nums, int k) {
    Map<Integer, Integer> cnt = new HashMap<>();
    for (int x : nums) cnt.merge(x, 1, Integer::sum);
    PriorityQueue<int[]> pq = new PriorityQueue<>((a, b) -> Integer.compare(a[1], b[1]));   // [数, 频次]
    for (Map.Entry<Integer, Integer> e : cnt.entrySet()) {
        pq.offer(new int[]{e.getKey(), e.getValue()});
        if (pq.size() > k) pq.poll();
    }
    int[] res = new int[k];
    for (int i = 0; i < k; i++) res[i] = pq.poll()[0];
    return res;
}
```
**方法 2：桶排序**，频次作为下标，时间 O(n)。
```java
@SuppressWarnings("unchecked")
public int[] topKFrequentBucket(int[] nums, int k) {
    Map<Integer, Integer> cnt = new HashMap<>();
    for (int x : nums) cnt.merge(x, 1, Integer::sum);
    List<Integer>[] bucket = new List[nums.length + 1];
    for (Map.Entry<Integer, Integer> e : cnt.entrySet()) {
        int f = e.getValue();
        if (bucket[f] == null) bucket[f] = new ArrayList<>();
        bucket[f].add(e.getKey());
    }
    int[] res = new int[k];
    int i = 0;
    for (int f = nums.length; f > 0 && i < k; f--) {
        if (bucket[f] == null) continue;
        for (int x : bucket[f]) if (i < k) res[i++] = x;
    }
    return res;
}
```

### 64. 数据流的中位数（LC 295）
**思路**：大顶堆存较小的一半，小顶堆存较大的一半，两个堆的大小差不超过 1。
```java
class MedianFinder {
    private final PriorityQueue<Integer> low = new PriorityQueue<>(Collections.reverseOrder());   // 大顶堆
    private final PriorityQueue<Integer> high = new PriorityQueue<>();                            // 小顶堆
    public void addNum(int x) {
        low.offer(x);
        high.offer(low.poll());                         // 保证 low 的最大值 ≤ high 的最小值
        if (high.size() > low.size()) low.offer(high.poll());
    }
    public double findMedian() {
        return low.size() > high.size() ? low.peek() : (low.peek() + high.peek()) / 2.0;
    }
}
```

---

## 九、回溯

### 65. 回溯模板
```java
void backtrack(路径, 选择列表) {
    if (满足结束条件) { 结果.add(new ArrayList<>(路径)); return; }   // 一定要拷贝
    for (选择 : 选择列表) {
        if (剪枝条件) continue;
        做选择;
        backtrack(路径, 选择列表);
        撤销选择;
    }
}
```
三类问题怎么区分：
| 类型 | 区别 | 怎么控制 |
|---|---|---|
| 排列 | 顺序不同算不同答案 | `used[]` 数组，每次从 0 开始选 |
| 组合 / 子集 | 顺序不同算同一个答案 | 传 `start`，只往后选 |
| 有重复元素要去重 | 同一层不能选相同的值 | 先排序，同层跳过相同值 |

### 66. 全排列（LC 46）/ 全排列 II，有重复（LC 47）
```java
public List<List<Integer>> permuteUnique(int[] nums) {
    Arrays.sort(nums);                                  // 去重需要先排序；LC 46 不需要
    List<List<Integer>> res = new ArrayList<>();
    dfs(nums, new boolean[nums.length], new ArrayList<>(), res);
    return res;
}
private void dfs(int[] nums, boolean[] used, List<Integer> path, List<List<Integer>> res) {
    if (path.size() == nums.length) { res.add(new ArrayList<>(path)); return; }
    for (int i = 0; i < nums.length; i++) {
        if (used[i]) continue;
        // 同一层里，相同的值只选第一个（前一个相同的值没被选，说明它在本层已经用过）
        if (i > 0 && nums[i] == nums[i - 1] && !used[i - 1]) continue;   // LC 46 去掉这一行
        used[i] = true; path.add(nums[i]);
        dfs(nums, used, path, res);
        used[i] = false; path.remove(path.size() - 1);
    }
}
```

### 67. 子集（LC 78）/ 子集 II，有重复（LC 90）
```java
public List<List<Integer>> subsetsWithDup(int[] nums) {
    Arrays.sort(nums);
    List<List<Integer>> res = new ArrayList<>();
    dfs(nums, 0, new ArrayList<>(), res);
    return res;
}
private void dfs(int[] nums, int start, List<Integer> path, List<List<Integer>> res) {
    res.add(new ArrayList<>(path));                      // 每个节点都是一个子集
    for (int i = start; i < nums.length; i++) {
        if (i > start && nums[i] == nums[i - 1]) continue;   // 同层去重；LC 78 去掉这一行
        path.add(nums[i]);
        dfs(nums, i + 1, path, res);
        path.remove(path.size() - 1);
    }
}
```

### 68. 组合总和（LC 39）
**思路**：每个数可以重复选，所以递归时传 `i` 而不是 `i + 1`。先排序，超过剩余值就直接停。
```java
public List<List<Integer>> combinationSum(int[] candidates, int target) {
    Arrays.sort(candidates);
    List<List<Integer>> res = new ArrayList<>();
    dfs(candidates, 0, target, new ArrayList<>(), res);
    return res;
}
private void dfs(int[] c, int start, int remain, List<Integer> path, List<List<Integer>> res) {
    if (remain == 0) { res.add(new ArrayList<>(path)); return; }
    for (int i = start; i < c.length; i++) {
        if (c[i] > remain) break;                        // 排过序，后面更大，剪枝
        path.add(c[i]);
        dfs(c, i, remain - c[i], path, res);             // 可重复选：传 i
        path.remove(path.size() - 1);
    }
}
```
**变形 LC 40**（每个数只能用一次、有重复）：递归传 `i + 1`，并加上同层去重 `if (i > start && c[i] == c[i - 1]) continue;`。

### 69. 括号生成（LC 22）
**思路**：左括号数量小于 n 就可以加左括号；右括号数量小于左括号就可以加右括号。
```java
public List<String> generateParenthesis(int n) {
    List<String> res = new ArrayList<>();
    dfs(0, 0, n, new StringBuilder(), res);
    return res;
}
private void dfs(int open, int close, int n, StringBuilder sb, List<String> res) {
    if (sb.length() == 2 * n) { res.add(sb.toString()); return; }
    if (open < n) { sb.append('('); dfs(open + 1, close, n, sb, res); sb.deleteCharAt(sb.length() - 1); }
    if (close < open) { sb.append(')'); dfs(open, close + 1, n, sb, res); sb.deleteCharAt(sb.length() - 1); }
}
```

### 70. 电话号码的字母组合（LC 17）
```java
private static final String[] MAP = {"", "", "abc", "def", "ghi", "jkl", "mno", "pqrs", "tuv", "wxyz"};
public List<String> letterCombinations(String digits) {
    List<String> res = new ArrayList<>();
    if (digits.isEmpty()) return res;                    // 空输入返回空列表，不是 [""]
    dfs(digits, 0, new StringBuilder(), res);
    return res;
}
private void dfs(String d, int i, StringBuilder sb, List<String> res) {
    if (i == d.length()) { res.add(sb.toString()); return; }
    for (char c : MAP[d.charAt(i) - '0'].toCharArray()) {
        sb.append(c);
        dfs(d, i + 1, sb, res);
        sb.deleteCharAt(sb.length() - 1);
    }
}
```

### 71. 单词搜索（LC 79）
**思路**：从每个格子出发 DFS，访问过的格子临时改成 `#`，回溯时改回来。
```java
public boolean exist(char[][] board, String word) {
    for (int i = 0; i < board.length; i++)
        for (int j = 0; j < board[0].length; j++)
            if (dfs(board, word, i, j, 0)) return true;
    return false;
}
private boolean dfs(char[][] b, String w, int i, int j, int k) {
    if (k == w.length()) return true;
    if (i < 0 || j < 0 || i >= b.length || j >= b[0].length || b[i][j] != w.charAt(k)) return false;
    char t = b[i][j];
    b[i][j] = '#';                                       // 标记已访问
    boolean ok = dfs(b, w, i + 1, j, k + 1) || dfs(b, w, i - 1, j, k + 1)
              || dfs(b, w, i, j + 1, k + 1) || dfs(b, w, i, j - 1, k + 1);
    b[i][j] = t;                                         // 回溯
    return ok;
}
```

### 72. N 皇后（LC 51）
**思路**：一行放一个皇后，用三个数组记录列、主对角线（`r + c` 相同）、副对角线（`r - c` 相同）是否被占用。
```java
public List<List<String>> solveNQueens(int n) {
    List<List<String>> res = new ArrayList<>();
    place(0, n, new int[n], new boolean[n], new boolean[2 * n], new boolean[2 * n], res);
    return res;
}
private void place(int r, int n, int[] q, boolean[] col, boolean[] d1, boolean[] d2, List<List<String>> res) {
    if (r == n) {
        List<String> board = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            char[] row = new char[n];
            Arrays.fill(row, '.');
            row[q[i]] = 'Q';
            board.add(new String(row));
        }
        res.add(board);
        return;
    }
    for (int c = 0; c < n; c++) {
        if (col[c] || d1[r + c] || d2[r - c + n]) continue;   // r - c + n 保证下标非负
        q[r] = c;
        col[c] = d1[r + c] = d2[r - c + n] = true;
        place(r + 1, n, q, col, d1, d2, res);
        col[c] = d1[r + c] = d2[r - c + n] = false;
    }
}
```

---

## 十、图：DFS / BFS / 拓扑 / 并查集 / 最短路

### 73. 岛屿数量（LC 200）
**思路**：遇到一个 `'1'` 就计数一次，并把整片相连的陆地"淹掉"（改成 `'0'`），避免重复计数。
```java
public int numIslands(char[][] g) {
    int cnt = 0;
    for (int i = 0; i < g.length; i++)
        for (int j = 0; j < g[0].length; j++)
            if (g[i][j] == '1') { cnt++; sink(g, i, j); }
    return cnt;
}
private void sink(char[][] g, int i, int j) {
    if (i < 0 || j < 0 || i >= g.length || j >= g[0].length || g[i][j] != '1') return;
    g[i][j] = '0';
    sink(g, i + 1, j); sink(g, i - 1, j); sink(g, i, j + 1); sink(g, i, j - 1);
}
```
**追问**：网格很大时递归可能栈溢出？改成 BFS 队列，或者用并查集。

### 74. 腐烂的橘子（LC 994）——多源 BFS
**思路**：所有腐烂的橘子同时作为起点放进队列，按层扩散，层数就是分钟数。
```java
public int orangesRotting(int[][] g) {
    int m = g.length, n = g[0].length, fresh = 0;
    Queue<int[]> q = new ArrayDeque<>();
    for (int i = 0; i < m; i++)
        for (int j = 0; j < n; j++) {
            if (g[i][j] == 2) q.offer(new int[]{i, j});
            else if (g[i][j] == 1) fresh++;
        }
    int minutes = 0;
    int[][] dirs = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
    while (!q.isEmpty() && fresh > 0) {
        minutes++;
        for (int s = q.size(); s > 0; s--) {
            int[] p = q.poll();
            for (int[] d : dirs) {
                int x = p[0] + d[0], y = p[1] + d[1];
                if (x < 0 || y < 0 || x >= m || y >= n || g[x][y] != 1) continue;
                g[x][y] = 2;
                fresh--;
                q.offer(new int[]{x, y});
            }
        }
    }
    return fresh == 0 ? minutes : -1;
}
```

### 75. 课程表（LC 207 / 210）——拓扑排序
**思路**：统计每个节点的入度，入度为 0 的先放进队列。每弹出一个节点，就把它指向的节点入度减 1，减到 0 再入队。最后处理过的节点数小于 n，说明有环。
**后端类比**：任务依赖调度、Maven 依赖、Spring Bean 的循环依赖检测。
```java
public int[] findOrder(int n, int[][] prerequisites) {
    List<List<Integer>> g = new ArrayList<>();
    for (int i = 0; i < n; i++) g.add(new ArrayList<>());
    int[] indeg = new int[n];
    for (int[] p : prerequisites) { g.get(p[1]).add(p[0]); indeg[p[0]]++; }   // 先修 p[1] → p[0]
    Queue<Integer> q = new ArrayDeque<>();
    for (int i = 0; i < n; i++) if (indeg[i] == 0) q.offer(i);
    int[] order = new int[n];
    int k = 0;
    while (!q.isEmpty()) {
        int u = q.poll();
        order[k++] = u;
        for (int v : g.get(u)) if (--indeg[v] == 0) q.offer(v);
    }
    return k == n ? order : new int[0];                  // k < n 说明有环
}
```

### 76. 单词接龙（LC 127）——BFS 求最短步数
**思路**：每个单词是一个节点，只差一个字母的单词之间有边。从起点 BFS，逐位替换 26 个字母找邻居。
```java
public int ladderLength(String begin, String end, List<String> wordList) {
    Set<String> dict = new HashSet<>(wordList);
    if (!dict.contains(end)) return 0;
    Queue<String> q = new ArrayDeque<>();
    q.offer(begin);
    dict.remove(begin);
    int step = 1;
    while (!q.isEmpty()) {
        step++;
        for (int s = q.size(); s > 0; s--) {
            char[] w = q.poll().toCharArray();
            for (int i = 0; i < w.length; i++) {
                char old = w[i];
                for (char c = 'a'; c <= 'z'; c++) {
                    if (c == old) continue;
                    w[i] = c;
                    String next = new String(w);
                    if (dict.remove(next)) {             // 从字典删掉，等于标记已访问
                        if (next.equals(end)) return step;
                        q.offer(next);
                    }
                }
                w[i] = old;
            }
        }
    }
    return 0;
}
```

### 77. 并查集模板：省份数量（LC 547）
**适用**：动态合并集合、判断两个点是否连通、数连通块数量。
```java
private int[] parent;
private int find(int x) {
    while (parent[x] != x) {
        parent[x] = parent[parent[x]];   // 路径压缩
        x = parent[x];
    }
    return x;
}
public int findCircleNum(int[][] isConnected) {
    int n = isConnected.length, cnt = n;
    parent = new int[n];
    for (int i = 0; i < n; i++) parent[i] = i;
    for (int i = 0; i < n; i++)
        for (int j = i + 1; j < n; j++)
            if (isConnected[i][j] == 1) {
                int a = find(i), b = find(j);
                if (a != b) { parent[a] = b; cnt--; }    // 合并一次，连通块少一个
            }
    return cnt;
}
```
**变形**：冗余连接（LC 684）——合并时发现两个点已经连通，这条边就是多余的。

### 78. Dijkstra 最短路：网络延迟时间（LC 743）
**适用**：边权非负的单源最短路。每次从堆里取出当前距离最小的点，用它去更新邻居。
**复杂度**：O(E log V)。
```java
@SuppressWarnings("unchecked")
public int networkDelayTime(int[][] times, int n, int k) {
    List<int[]>[] g = new List[n + 1];
    for (int i = 1; i <= n; i++) g[i] = new ArrayList<>();
    for (int[] t : times) g[t[0]].add(new int[]{t[1], t[2]});          // [终点, 权重]
    int[] dist = new int[n + 1];
    Arrays.fill(dist, Integer.MAX_VALUE);
    dist[k] = 0;
    PriorityQueue<int[]> pq = new PriorityQueue<>((a, b) -> Integer.compare(a[1], b[1]));   // [点, 距离]
    pq.offer(new int[]{k, 0});
    while (!pq.isEmpty()) {
        int[] cur = pq.poll();
        int u = cur[0];
        if (cur[1] > dist[u]) continue;                  // 过期的记录，跳过
        for (int[] e : g[u]) {
            int v = e[0], nd = dist[u] + e[1];
            if (nd < dist[v]) { dist[v] = nd; pq.offer(new int[]{v, nd}); }
        }
    }
    int ans = 0;
    for (int i = 1; i <= n; i++) {
        if (dist[i] == Integer.MAX_VALUE) return -1;
        ans = Math.max(ans, dist[i]);
    }
    return ans;
}
```
**追问**：有负权边？用 Bellman-Ford。多源最短路、点很少（几百个）？用 Floyd，O(n³)。

---

## 十一、动态规划

### 79. DP 解题四步
1. **定义状态**：`dp[i]` 表示什么，用一句话写清楚。
2. **转移方程**：`dp[i]` 怎么由更小的状态算出来。
3. **初始值**：最小的子问题是什么。
4. **遍历顺序**：保证算 `dp[i]` 时，依赖的状态已经算好。

最后看能不能**压缩空间**：如果只依赖前一行或前几个值，就用滚动数组或几个变量代替。

### 80. 爬楼梯（LC 70）/ 打家劫舍（LC 198、213）
```java
// 爬楼梯：dp[i] = dp[i-1] + dp[i-2]
public int climbStairs(int n) {
    int a = 1, b = 1;                    // dp[0], dp[1]
    for (int i = 2; i <= n; i++) { int c = a + b; a = b; b = c; }
    return b;
}

// 打家劫舍：dp[i] = max(dp[i-1], dp[i-2] + nums[i])
public int rob(int[] nums) {
    int prev = 0, cur = 0;
    for (int x : nums) { int t = Math.max(cur, prev + x); prev = cur; cur = t; }
    return cur;
}

// 打家劫舍 II（围成一圈）：首尾不能同时偷，分成两种情况取最大
public int robCircle(int[] nums) {
    int n = nums.length;
    if (n == 1) return nums[0];
    return Math.max(robRange(nums, 0, n - 2), robRange(nums, 1, n - 1));
}
private int robRange(int[] nums, int l, int r) {
    int prev = 0, cur = 0;
    for (int i = l; i <= r; i++) { int t = Math.max(cur, prev + nums[i]); prev = cur; cur = t; }
    return cur;
}
```

### 81. 最大子数组和（LC 53）
**思路**：`dp[i]` 是以 i 结尾的最大和：要么接上前面，要么从自己重新开始。
```java
public int maxSubArray(int[] nums) {
    int cur = nums[0], best = nums[0];
    for (int i = 1; i < nums.length; i++) {
        cur = Math.max(nums[i], cur + nums[i]);
        best = Math.max(best, cur);
    }
    return best;
}
```

### 82. 乘积最大子数组（LC 152）
**思路**：负数会让最大和最小互换，所以同时维护以当前位置结尾的最大乘积和最小乘积。
```java
public int maxProduct(int[] nums) {
    int max = nums[0], min = nums[0], best = nums[0];
    for (int i = 1; i < nums.length; i++) {
        int x = nums[i];
        if (x < 0) { int t = max; max = min; min = t; }
        max = Math.max(x, max * x);
        min = Math.min(x, min * x);
        best = Math.max(best, max);
    }
    return best;
}
```

### 83. 最长递增子序列（LC 300）
**O(n²)**：`dp[i] = max(dp[j] + 1)`，其中 `j < i` 且 `nums[j] < nums[i]`。
**O(n log n)**：`tails[k]` 表示长度为 k+1 的递增子序列的最小结尾，每来一个数就二分找位置替换。
```java
public int lengthOfLIS(int[] nums) {
    int[] tails = new int[nums.length];
    int size = 0;
    for (int x : nums) {
        int l = 0, r = size;
        while (l < r) {
            int m = (l + r) >>> 1;
            if (tails[m] < x) l = m + 1; else r = m;
        }
        tails[l] = x;
        if (l == size) size++;
    }
    return size;
}
```
**易错**：`tails` 不是真正的最长子序列，只有长度是对的。

### 84. 零钱兑换（LC 322）/ 零钱兑换 II（LC 518）——完全背包
```java
// 最少硬币数：dp[v] = min(dp[v], dp[v - coin] + 1)
public int coinChange(int[] coins, int amount) {
    int[] dp = new int[amount + 1];
    Arrays.fill(dp, amount + 1);                          // 一个不可能达到的大值
    dp[0] = 0;
    for (int c : coins)
        for (int v = c; v <= amount; v++)                 // 正序：每种硬币可以用无限次
            dp[v] = Math.min(dp[v], dp[v - c] + 1);
    return dp[amount] > amount ? -1 : dp[amount];
}

// 组合数：外层硬币、内层金额，算的是组合（不计顺序）
public int change(int amount, int[] coins) {
    int[] dp = new int[amount + 1];
    dp[0] = 1;
    for (int c : coins)
        for (int v = c; v <= amount; v++)
            dp[v] += dp[v - c];
    return dp[amount];
}
```
**易错**：零钱兑换 II 如果外层是金额、内层是硬币，算出来的是**排列数**（LC 377 组合总和 IV 的做法）。

### 85. 分割等和子集（LC 416）——0-1 背包
**思路**：能不能挑出一些数，使和为总和的一半。每个数只能用一次，一维数组要**倒序**遍历容量。
```java
public boolean canPartition(int[] nums) {
    int sum = 0;
    for (int x : nums) sum += x;
    if (sum % 2 == 1) return false;
    int target = sum / 2;
    boolean[] dp = new boolean[target + 1];
    dp[0] = true;
    for (int x : nums)
        for (int v = target; v >= x; v--)                 // 倒序：保证每个数只用一次
            dp[v] |= dp[v - x];
    return dp[target];
}
```
**背包口诀**：0-1 背包倒序，完全背包正序；求组合数外层物品，求排列数外层容量。

### 86. 单词拆分（LC 139）
**思路**：`dp[i]` 表示前 i 个字符能否被拆分。枚举最后一个单词的起点 j。
```java
public boolean wordBreak(String s, List<String> wordDict) {
    Set<String> dict = new HashSet<>(wordDict);
    boolean[] dp = new boolean[s.length() + 1];
    dp[0] = true;
    for (int i = 1; i <= s.length(); i++)
        for (int j = 0; j < i; j++)
            if (dp[j] && dict.contains(s.substring(j, i))) { dp[i] = true; break; }
    return dp[s.length()];
}
```

### 87. 不同路径（LC 62）/ 最小路径和（LC 64）——网格 DP
```java
// 不同路径：dp[j] += dp[j-1]，一维滚动
public int uniquePaths(int m, int n) {
    int[] dp = new int[n];
    Arrays.fill(dp, 1);
    for (int i = 1; i < m; i++)
        for (int j = 1; j < n; j++)
            dp[j] += dp[j - 1];          // dp[j] 是上方，dp[j-1] 是左方
    return dp[n - 1];
}

// 最小路径和：直接在原数组上累加
public int minPathSum(int[][] g) {
    int m = g.length, n = g[0].length;
    for (int i = 0; i < m; i++)
        for (int j = 0; j < n; j++) {
            if (i == 0 && j == 0) continue;
            int up = i > 0 ? g[i - 1][j] : Integer.MAX_VALUE;
            int left = j > 0 ? g[i][j - 1] : Integer.MAX_VALUE;
            g[i][j] += Math.min(up, left);
        }
    return g[m - 1][n - 1];
}
```

### 88. 最长公共子序列（LC 1143）
**思路**：`dp[i][j]` 是 a 前 i 个字符和 b 前 j 个字符的 LCS。最后一个字符相同就都往前退一位加 1，否则取两种退法的最大值。
```java
public int longestCommonSubsequence(String a, String b) {
    int m = a.length(), n = b.length();
    int[][] dp = new int[m + 1][n + 1];
    for (int i = 1; i <= m; i++)
        for (int j = 1; j <= n; j++)
            dp[i][j] = a.charAt(i - 1) == b.charAt(j - 1)
                    ? dp[i - 1][j - 1] + 1
                    : Math.max(dp[i - 1][j], dp[i][j - 1]);
    return dp[m][n];
}
```

### 89. 编辑距离（LC 72）
**思路**：`dp[i][j]` 是把 a 前 i 个字符变成 b 前 j 个字符的最少操作数。字符相同不用操作；不同就取替换、删除、插入三种里的最小值再加 1。
```java
public int minDistance(String a, String b) {
    int m = a.length(), n = b.length();
    int[][] dp = new int[m + 1][n + 1];
    for (int i = 0; i <= m; i++) dp[i][0] = i;           // 删除 i 个
    for (int j = 0; j <= n; j++) dp[0][j] = j;           // 插入 j 个
    for (int i = 1; i <= m; i++)
        for (int j = 1; j <= n; j++)
            dp[i][j] = a.charAt(i - 1) == b.charAt(j - 1)
                    ? dp[i - 1][j - 1]
                    : 1 + Math.min(dp[i - 1][j - 1], Math.min(dp[i - 1][j], dp[i][j - 1]));   // 替换、删除、插入
    return dp[m][n];
}
```

### 90. 最长回文子串（LC 5）——中心扩展
**思路**：回文串的中心可能是一个字符，也可能是两个字符之间，一共 2n-1 个中心，从每个中心往两边扩展。
**复杂度**：时间 O(n²)，空间 O(1)，比 DP 写法更省空间、更好写。
```java
public String longestPalindrome(String s) {
    int start = 0, len = 0;
    for (int i = 0; i < s.length(); i++) {
        for (int[] c : new int[][]{{i, i}, {i, i + 1}}) {        // 奇数长度、偶数长度
            int l = c[0], r = c[1];
            while (l >= 0 && r < s.length() && s.charAt(l) == s.charAt(r)) { l--; r++; }
            if (r - l - 1 > len) { len = r - l - 1; start = l + 1; }
        }
    }
    return s.substring(start, start + len);
}
```

### 91. 股票系列（LC 121 / 122 / 309）
```java
// 121：只能买卖一次 → 记录历史最低价
public int maxProfit1(int[] prices) {
    int min = Integer.MAX_VALUE, best = 0;
    for (int p : prices) { min = Math.min(min, p); best = Math.max(best, p - min); }
    return best;
}

// 122：不限次数 → 所有上涨都吃到
public int maxProfit2(int[] prices) {
    int res = 0;
    for (int i = 1; i < prices.length; i++) res += Math.max(0, prices[i] - prices[i - 1]);
    return res;
}

// 309：含冷冻期 → 状态机：持有、刚卖出、空闲
public int maxProfitCooldown(int[] prices) {
    int hold = -prices[0], sold = 0, rest = 0;
    for (int i = 1; i < prices.length; i++) {
        int h = Math.max(hold, rest - prices[i]);   // 继续持有，或空闲时买入
        int s = hold + prices[i];                   // 今天卖出
        int r = Math.max(rest, sold);               // 空闲（包括冷冻期）
        hold = h; sold = s; rest = r;
    }
    return Math.max(sold, rest);
}
```
**追问**：最多 k 次交易（LC 188）？状态加一维"已经交易了几次"：`buy[j]`、`sell[j]` 分别表示第 j 次买入、卖出后的最大收益。

---

## 十二、贪心

> 贪心的关键是想清楚"每一步选当前最优，为什么不会影响全局最优"。区间类题目一般**按右端点排序**。

### 92. 跳跃游戏（LC 55）/ 跳跃游戏 II（LC 45）
```java
// 能否跳到最后：维护能到达的最远位置
public boolean canJump(int[] nums) {
    int far = 0;
    for (int i = 0; i < nums.length; i++) {
        if (i > far) return false;                 // 当前位置都到不了
        far = Math.max(far, i + nums[i]);
    }
    return true;
}

// 最少跳几次：按"层"跳，走到本层边界时跳一次
public int jump(int[] nums) {
    int steps = 0, end = 0, far = 0;
    for (int i = 0; i < nums.length - 1; i++) {    // 不用处理最后一个位置
        far = Math.max(far, i + nums[i]);
        if (i == end) { steps++; end = far; }
    }
    return steps;
}
```

### 93. 无重叠区间（LC 435）
**思路**：要删掉最少的区间，等价于保留最多不重叠的区间。按右端点排序，结束越早的越先选，给后面留更多空间。
```java
public int eraseOverlapIntervals(int[][] intervals) {
    Arrays.sort(intervals, (a, b) -> Integer.compare(a[1], b[1]));
    int removed = 0, end = Integer.MIN_VALUE;
    for (int[] x : intervals) {
        if (x[0] >= end) end = x[1];               // 不重叠，保留
        else removed++;
    }
    return removed;
}
```
**变形**：用最少的箭引爆气球（LC 452）是同一题，答案是保留下来的区间数。

### 94. 划分字母区间（LC 763）
**思路**：先记录每个字母最后出现的位置。遍历时不断扩展当前片段的右边界，走到右边界就切一刀。
```java
public List<Integer> partitionLabels(String s) {
    int[] last = new int[26];
    for (int i = 0; i < s.length(); i++) last[s.charAt(i) - 'a'] = i;
    List<Integer> res = new ArrayList<>();
    int start = 0, end = 0;
    for (int i = 0; i < s.length(); i++) {
        end = Math.max(end, last[s.charAt(i) - 'a']);
        if (i == end) { res.add(end - start + 1); start = i + 1; }
    }
    return res;
}
```

---

## 十三、排序（手写必会）

### 95. 快速排序
```java
public void quickSort(int[] a, int l, int r) {
    if (l >= r) return;
    int p = partition(a, l, r);
    quickSort(a, l, p - 1);
    quickSort(a, p + 1, r);
}
private int partition(int[] a, int l, int r) {
    int ri = l + ThreadLocalRandom.current().nextInt(r - l + 1);   // 随机 pivot，避免有序数组退化成 O(n²)
    swap(a, ri, r);
    int pivot = a[r], i = l;
    for (int j = l; j < r; j++) if (a[j] < pivot) swap(a, i++, j);
    swap(a, i, r);
    return i;
}
private void swap(int[] a, int i, int j) { int t = a[i]; a[i] = a[j]; a[j] = t; }
```

### 96. 归并排序（稳定；也用于链表排序、逆序对、外部排序）
```java
public void mergeSort(int[] a, int l, int r, int[] tmp) {
    if (l >= r) return;
    int m = (l + r) >>> 1;
    mergeSort(a, l, m, tmp);
    mergeSort(a, m + 1, r, tmp);
    int i = l, j = m + 1, k = l;
    while (i <= m && j <= r) tmp[k++] = a[i] <= a[j] ? a[i++] : a[j++];   // <= 保证稳定
    while (i <= m) tmp[k++] = a[i++];
    while (j <= r) tmp[k++] = a[j++];
    System.arraycopy(tmp, l, a, l, r - l + 1);
}
```
**变形：数组中的逆序对（剑指 51）**：合并时如果右边的 `a[j]` 先放进去，说明左边剩下的 `m - i + 1` 个数都比它大，逆序对加上这个数。

### 97. 堆排序
```java
public void heapSort(int[] a) {
    int n = a.length;
    for (int i = n / 2 - 1; i >= 0; i--) sift(a, i, n);   // 建大顶堆
    for (int i = n - 1; i > 0; i--) {
        swap(a, 0, i);                                     // 最大值放到末尾
        sift(a, 0, i);
    }
}
private void sift(int[] a, int i, int n) {                 // 下沉
    while (true) {
        int l = 2 * i + 1, big = i;
        if (l < n && a[l] > a[big]) big = l;
        if (l + 1 < n && a[l + 1] > a[big]) big = l + 1;
        if (big == i) return;
        swap(a, i, big);
        i = big;
    }
}
```

### 98. 排序算法对比
| 算法 | 平均 | 最坏 | 空间 | 稳定 |
|---|---|---|---|---|
| 快排 | O(n log n) | O(n²) | O(log n) | 否 |
| 归并 | O(n log n) | O(n log n) | O(n) | 是 |
| 堆排 | O(n log n) | O(n log n) | O(1) | 否 |
| 插入 | O(n²) | O(n²) | O(1) | 是（小数组很快） |
| 计数 / 桶 / 基数 | O(n + k) | O(n + k) | O(n + k) | 是 |

**追问：`Arrays.sort` 用的是什么？** 基本类型用双轴快排（Dual-Pivot Quicksort），小数组用插入排序；对象类型用 **TimSort**（归并 + 插入，稳定，对部分有序的数据很快）。对象为什么要稳定？对象可能先按一个字段排、再按另一个字段排，需要保留之前的相对顺序。

---

## 十四、位运算、数学与字符串

### 99. 位运算常用题
```java
// 只出现一次的数字（LC 136）：其他数都出现两次，全部异或
public int singleNumber(int[] nums) {
    int x = 0;
    for (int v : nums) x ^= v;           // a ^ a = 0，a ^ 0 = a
    return x;
}

// 位 1 的个数（LC 191）：每次去掉最低位的 1
public int hammingWeight(int n) {
    int cnt = 0;
    while (n != 0) { n &= n - 1; cnt++; }
    return cnt;
}

// 比特位计数（LC 338）：dp[i] = dp[i >> 1] + (i & 1)
public int[] countBits(int n) {
    int[] dp = new int[n + 1];
    for (int i = 1; i <= n; i++) dp[i] = dp[i >> 1] + (i & 1);
    return dp;
}

// 判断 2 的幂：n > 0 && (n & (n - 1)) == 0
```

### 100. 快速幂（LC 50）、最大公约数、质数筛
```java
// 快速幂：把指数按二进制拆开，O(log n)
public double myPow(double x, int n) {
    long e = n;                          // n = Integer.MIN_VALUE 时取反会溢出，所以转 long
    if (e < 0) { x = 1 / x; e = -e; }
    double res = 1;
    while (e > 0) {
        if ((e & 1) == 1) res *= x;
        x *= x;
        e >>= 1;
    }
    return res;
}

// 取模快速幂：笔试里求大数结果对 1e9+7 取模时常用
static long powMod(long a, long b, long mod) {
    long res = 1;
    a %= mod;
    while (b > 0) {
        if ((b & 1) == 1) res = res * a % mod;
        a = a * a % mod;
        b >>= 1;
    }
    return res;
}

// 最大公约数 / 最小公倍数
static int gcd(int a, int b) { return b == 0 ? a : gcd(b, a % b); }
static long lcm(int a, int b) { return (long) a / gcd(a, b) * b;  }   // 先除后乘，防溢出

// 埃氏筛：求 n 以内所有质数，O(n log log n)
static List<Integer> primes(int n) {
    boolean[] composite = new boolean[n + 1];
    List<Integer> res = new ArrayList<>();
    for (int i = 2; i <= n; i++) {
        if (composite[i]) continue;
        res.add(i);
        for (long j = (long) i * i; j <= n; j += i) composite[(int) j] = true;
    }
    return res;
}
```

### 101. 字符串相加（LC 415）/ 验证回文串（LC 125）
```java
// 大数相加：从末位开始逐位相加，最后反转
public String addStrings(String a, String b) {
    StringBuilder sb = new StringBuilder();
    int i = a.length() - 1, j = b.length() - 1, carry = 0;
    while (i >= 0 || j >= 0 || carry > 0) {
        int s = carry + (i >= 0 ? a.charAt(i--) - '0' : 0) + (j >= 0 ? b.charAt(j--) - '0' : 0);
        sb.append(s % 10);
        carry = s / 10;
    }
    return sb.reverse().toString();
}

// 验证回文串：只看字母和数字，忽略大小写
public boolean isPalindrome(String s) {
    int l = 0, r = s.length() - 1;
    while (l < r) {
        if (!Character.isLetterOrDigit(s.charAt(l))) { l++; continue; }
        if (!Character.isLetterOrDigit(s.charAt(r))) { r--; continue; }
        if (Character.toLowerCase(s.charAt(l)) != Character.toLowerCase(s.charAt(r))) return false;
        l++; r--;
    }
    return true;
}
```

### 102. KMP：找出字符串中第一个匹配项的下标（LC 28）
**思路**：`next[i]` 表示模式串前 i+1 个字符里，"最长的相同前缀和后缀"的长度。匹配失败时，模式串不用从头开始，跳到 `next[j - 1]` 继续比较。
**复杂度**：O(n + m)。
```java
public int strStr(String text, String pat) {
    int m = pat.length();
    if (m == 0) return 0;
    int[] next = new int[m];
    for (int i = 1, j = 0; i < m; i++) {                 // 构建 next 数组
        while (j > 0 && pat.charAt(i) != pat.charAt(j)) j = next[j - 1];
        if (pat.charAt(i) == pat.charAt(j)) j++;
        next[i] = j;
    }
    for (int i = 0, j = 0; i < text.length(); i++) {     // 匹配
        while (j > 0 && text.charAt(i) != pat.charAt(j)) j = next[j - 1];
        if (text.charAt(i) == pat.charAt(j)) j++;
        if (j == m) return i - m + 1;
    }
    return -1;
}
```
**笔试建议**：没要求手写时，直接用 `text.indexOf(pat)` 最省时间。

---

## 十五、海量数据与系统类算法题（后端特有）

| 题目 | 思路 |
|---|---|
| 10 亿个整数找 Top K | 小顶堆；或者哈希分片后各自求 Top K 再归并 |
| 两个 50 亿 URL 的大文件找共同 URL（内存 4GB） | 按 `hash(url) % 1000` 把两个文件分别切成 1000 个小文件，编号相同的小文件用 HashSet 求交集；允许误差时用布隆过滤器 |
| 40 亿个 QQ 号判断某个是否存在（内存 1GB） | Bitmap：2^32 bit = 512MB |
| 10 亿数据里频率最高的 100 个词 | 哈希分片 → 每个分片用 HashMap 计数 → 各自 Top 100 → 归并 |
| 海量数据排序（内存放不下） | 外部排序：分块排序写成临时文件，再用小顶堆多路归并 |
| 海量数据求中位数 | 按二进制高位分桶计数，确定中位数在哪个桶，再在桶内找 |
| 实现限流器 | 令牌桶 / 滑动窗口（见 Redis 题库的限流章节） |
| 实现 LRU / LFU | 哈希表 + 双向链表；LFU 再加一个"频次 → 双向链表"的映射 |
| 一致性哈希 | TreeMap 存虚拟节点，`ceilingEntry(hash)` 找顺时针方向的第一个节点 |
| 生成不重复的短码 | 自增 ID + 62 进制 + 混淆（见系统设计题库的短链题） |

### 103. 一致性哈希实现
```java
public class ConsistentHash<T> {
    private final TreeMap<Long, T> ring = new TreeMap<>();
    private final int virtualNodes;

    public ConsistentHash(Collection<T> nodes, int virtualNodes) {
        this.virtualNodes = virtualNodes;
        nodes.forEach(this::add);
    }

    public void add(T node) {
        for (int i = 0; i < virtualNodes; i++) ring.put(hash(node + "#" + i), node);   // 虚拟节点让数据分布更均匀
    }

    public void remove(T node) {
        for (int i = 0; i < virtualNodes; i++) ring.remove(hash(node + "#" + i));
    }

    public T get(String key) {
        if (ring.isEmpty()) return null;
        Map.Entry<Long, T> e = ring.ceilingEntry(hash(key));            // 顺时针第一个节点
        return e != null ? e.getValue() : ring.firstEntry().getValue();  // 超过最大值就回到环的起点
    }

    private static long hash(String s) {                                 // FNV-1a，比 String.hashCode 分布更均匀
        long h = 0xcbf29ce484222325L;
        for (byte b : s.getBytes(StandardCharsets.UTF_8)) { h ^= b; h *= 0x100000001b3L; }
        return h & Long.MAX_VALUE;
    }
}
```

### 104. 外部排序：多路归并
```java
/** k 个已经各自排好序的文件，归并成一个有序文件 */
public static void kWayMerge(List<Path> sortedChunks, Path out) throws IOException {
    record Head(long value, BufferedReader reader) {}
    PriorityQueue<Head> pq = new PriorityQueue<>(Comparator.comparingLong(Head::value));
    List<BufferedReader> readers = new ArrayList<>();
    try (BufferedWriter w = Files.newBufferedWriter(out)) {
        for (Path p : sortedChunks) {
            BufferedReader r = Files.newBufferedReader(p);
            readers.add(r);
            String line = r.readLine();
            if (line != null) pq.offer(new Head(Long.parseLong(line), r));
        }
        while (!pq.isEmpty()) {
            Head h = pq.poll();
            w.write(Long.toString(h.value()));
            w.newLine();
            String next = h.reader().readLine();
            if (next != null) pq.offer(new Head(Long.parseLong(next), h.reader()));
        }
    } finally {
        for (BufferedReader r : readers) r.close();
    }
}
```

---

## 十六、多线程手写题（后端特有，代码见并发题库）
- 三个线程交替打印 ABC：`ReentrantLock` + 三个 `Condition`，或者三个 `Semaphore` 依次传递许可。
- 生产者消费者 / 手写阻塞队列：`wait/notifyAll`，判断条件一定要用 `while`。
- 手写线程池：工作线程在循环里从阻塞队列取任务执行。
- 手写单例：双重检查锁（DCL），实例字段要加 `volatile`。
- 手写令牌桶限流、手写 LRU（第 33 题）。

---

## 十七、刷题路线（4 周）

| 周 | 内容 | 对应题号 |
|---|---|---|
| 第 1 周 | 笔试准备、数组哈希、双指针滑窗、链表 | 1 ~ 33 |
| 第 2 周 | 栈和队列、二分、二叉树 | 34 ~ 61 |
| 第 3 周 | 堆、回溯、图、贪心 | 62 ~ 78、92 ~ 94 |
| 第 4 周 | 动态规划、手写排序、位运算和数学、KMP、海量数据题 | 79 ~ 91、95 ~ 104 |

- 每道题限时 20 分钟，想不出来就看思路，然后**自己重写一遍**，隔 3 天再写一次。
- 每章先背模板（滑窗、二分、单调栈、回溯、拓扑、并查集、Dijkstra、背包），再做题。
- 笔试前一周只复习做过的题，重点是一眼认出题型、默写出代码、说清复杂度。
- 笔试时先写能过的暴力解拿部分分，有时间再优化。

---

## 十八、考前速记表（一题一句话）

| 题 | 核心一句话 |
|---|---|
| 两数之和 | 哈希表存值到下标，先查 target - x 再放 |
| 三数之和 | 排序 + 固定一个 + 双指针，三处去重 |
| 字母异位词分组 | 排序后的字符串当 key |
| 最长连续序列 | HashSet，只从 x-1 不存在的起点往后数 |
| 和为 K 的子数组 | 前缀和计数，初始 put(0, 1) |
| 除自身以外的乘积 | 左积 × 右积，两遍扫描 |
| 合并区间 | 按左端点排序，和结果最后一个比较 |
| 无重复字符最长子串 | 记录字符上次位置，左边界只往右跳 |
| 最小覆盖子串 | need 计数 + missing，覆盖后收缩 |
| 接雨水 | 双指针，矮的一边先结算 |
| 反转链表 | prev、cur、next 三指针 |
| K 个一组翻转 | 先数够 k 个，再反转并接回 |
| 环形链表入口 | 快慢相遇后一个回头，同速再相遇 |
| 倒数第 N 个 | dummy + 快指针先走 n+1 步 |
| 合并 K 个链表 | 小顶堆放各链表的头 |
| 排序链表 | 快慢指针找中点 + 归并 |
| LRU | 哈希表 + 双向链表，最近用的放头 |
| 每日温度 | 单调递减栈，存下标 |
| 柱状图最大矩形 | 单调递增栈，末尾补 0 |
| 滑动窗口最大值 | 单调递减双端队列，队头是最大值 |
| 字符串解码 | 次数栈 + 字符串栈 |
| 二分查找 | 左闭右开 lowerBound，一套用到底 |
| 旋转数组搜索 | 一半有序，判断 target 在不在有序那半 |
| 二分答案 | 答案有单调性，二分答案再检查是否可行 |
| 中序迭代 | 一路向左压栈，弹出访问，转向右子树 |
| 层序遍历 | 每轮先记下队列大小 |
| 直径 / 最大路径和 | 返回单边最大值，顺便用两边之和更新答案 |
| 最近公共祖先 | 左右都找到就是当前节点 |
| 验证 BST | 递归带上下界，用 long |
| 前序 + 中序建树 | 前序定根，中序分左右，哈希存下标 |
| 第 K 大 | 大小为 k 的小顶堆，或快速选择 |
| 数据流中位数 | 大顶堆 + 小顶堆，大小差不超过 1 |
| 全排列 | used 数组；去重要排序 + !used[i-1] |
| 子集 / 组合 | 传 start；去重 i > start 且等于前一个 |
| 组合总和 | 可重复选传 i，排序后超出就 break |
| N 皇后 | 列、r+c、r-c+n 三个占用数组 |
| 岛屿数量 | 遇到 1 计数并淹掉整片 |
| 腐烂的橘子 | 多源 BFS，按层计时 |
| 课程表 | 入度为 0 入队，处理数小于 n 有环 |
| 并查集 | find 路径压缩，合并一次连通块减一 |
| Dijkstra | 小顶堆取最近点，过期记录跳过 |
| 打家劫舍 | dp[i] = max(dp[i-1], dp[i-2] + x) |
| 最大子数组和 | 接上前面，或从自己重新开始 |
| 乘积最大子数组 | 同时维护最大和最小，负数时交换 |
| 最长递增子序列 | tails 数组 + 二分替换 |
| 零钱兑换 | 完全背包正序，初值 amount+1 |
| 分割等和子集 | 0-1 背包倒序 |
| 单词拆分 | dp[i]：枚举最后一个单词的起点 |
| 编辑距离 | 相同取左上；不同取三者最小 + 1 |
| 最长回文子串 | 2n-1 个中心往外扩 |
| 股票含冷冻期 | 持有、卖出、空闲三状态 |
| 跳跃游戏 | 维护最远可达；II 按层计数 |
| 无重叠区间 | 按右端点排序，结束早的先选 |
| 快排 | 随机 pivot + partition |
| 归并 | 合并时取等号保证稳定；顺便能数逆序对 |
| 快速幂 | 指数按二进制拆，转 long 防溢出 |
| KMP | next 数组 = 最长相同前后缀 |
