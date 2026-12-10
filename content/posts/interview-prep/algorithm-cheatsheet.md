---
title: "算法精简版：每类题一个骨架模板 + 怎么理解 + 典型题"
date: 2026-12-10
order: 518
summary: "把算法笔试压缩成 20 类：每类讲什么时候用、骨架模板、怎么理解、典型题，并配一道完整题解（代码、复杂度、易错点）"
kind: guide
interview: false
---

> 这篇是浓缩版，每类题讲五件事：**什么时候用 → 骨架模板 → 怎么理解 → 典型题 → 一道完整题解**。
> 先把骨架背熟，遇到题先认出是哪一类，再往骨架里填细节。
> 想看每道题的完整代码和手推过程：入门看[算法急救速成](/posts/interview-prep/algorithm-crash-course/)，刷题看[算法高频题完整版](/posts/interview-prep/algorithm/)（104 题）。

---

## 0. 先认题型：看到什么想到什么

| 题目信号 | 用什么 |
|---|---|
| 找一对数、计数、去重、判断是否出现过 | 哈希表 |
| 有序数组、两端往中间走 | 双指针 |
| **连续**子数组 / 子串，求最长或最短，元素非负 | 滑动窗口 |
| 子数组和等于 k、区间和、有负数 | 前缀和 + 哈希 |
| 有序数组找位置；"最小的最大值""最大的最小值" | 二分查找 / 二分答案 |
| 括号匹配、表达式、"下一个更大 / 更小" | 栈 / 单调栈 |
| 滑动窗口里的最大值 | 单调队列 |
| 第 k 大、前 k 个、动态中位数 | 堆 |
| 所有方案、排列、组合、子集 | 回溯 |
| 网格、连通块、能不能到达 | DFS / BFS |
| 最少步数（每步代价相同） | BFS |
| 依赖关系、先修课程、判断有环 | 拓扑排序 |
| 动态合并集合、判断是否连通 | 并查集 |
| 带权最短路 | Dijkstra |
| 区间安排、每步选当前最优 | 贪心（通常先排序） |
| 求最值或方案数，大问题由小问题组成 | 动态规划 |

**用数据范围反推复杂度**：n ≤ 20 用回溯；n ≤ 5000 用 O(n²)；n ≤ 10^5 要 O(n log n) 或 O(n)；n 到 10^9 只能 O(log n)。

---

## 1. 哈希表

**什么时候用**：要快速判断"某个值出现过没有"，或者统计次数。

**骨架**
```java
Map<Integer, Integer> map = new HashMap<>();
for (int i = 0; i < n; i++) {
    if (map.containsKey(需要的值)) { /* 找到答案 */ }
    map.put(当前值, i);                 // 先查再放，避免和自己配对
}
```

**怎么理解**：暴力解每次都要重新扫一遍找"另一半"，哈希表把"找"从 O(n) 变成 O(1)。

**典型题**：两数之和（LC 1）、字母异位词分组（LC 49，排序后的字符串当 key）、最长连续序列（LC 128，只从起点开始数）。

### 完整题解：两数之和（LC 1）
**题意**：数组里找两个不同下标，使它们的和等于 target，返回下标。`[2,7,11,15]`、target = 9，返回 `[0,1]`。

**套骨架**："需要的值"就是 `target - nums[i]`；哈希表存"值 → 下标"。

```java
public int[] twoSum(int[] nums, int target) {
    Map<Integer, Integer> idx = new HashMap<>();
    for (int i = 0; i < nums.length; i++) {
        Integer j = idx.get(target - nums[i]);   // 之前有没有出现过另一半
        if (j != null) return new int[]{j, i};
        idx.put(nums[i], i);                     // 查完再放
    }
    return new int[0];
}
```
**复杂度**：时间 O(n)，空间 O(n)。
**易错**：先放再查，target = 6、数组里有一个 3 时，会把同一个 3 用两次。

---

## 2. 双指针

**什么时候用**：数组有序，或者需要从两端往中间收缩；原地移动元素。

**骨架**
```java
int l = 0, r = n - 1;
while (l < r) {
    if (满足条件) { /* 记录答案 */ l++; r--; }
    else if (偏小) l++;
    else r--;
}
```

**怎么理解**：每次移动一个指针，都排除掉一批不可能是答案的组合，所以只要 O(n)。关键是想清楚"为什么可以放心移动这一边"。

**典型题**：三数之和（LC 15，排序 + 固定一个 + 双指针，注意去重）、盛最多水的容器（LC 11，移动矮的一边）、接雨水（LC 42，矮的一边先结算）、移动零（LC 283）。

### 完整题解：三数之和（LC 15）
**题意**：找出所有和为 0 的三元组，结果不能重复。`[-1,0,1,2,-1,-4]` 返回 `[[-1,-1,2],[-1,0,1]]`。

**套骨架**：排序后固定第一个数 `nums[i]`，剩下的就是在 i 右边找"两数之和 = -nums[i]"，用左右双指针。

```java
public List<List<Integer>> threeSum(int[] nums) {
    Arrays.sort(nums);
    List<List<Integer>> res = new ArrayList<>();
    for (int i = 0; i < nums.length - 2; i++) {
        if (nums[i] > 0) break;                          // 最小的都大于 0，不可能凑出 0
        if (i > 0 && nums[i] == nums[i - 1]) continue;   // 去重 1：第一个数不重复
        int l = i + 1, r = nums.length - 1;
        while (l < r) {
            int sum = nums[i] + nums[l] + nums[r];
            if (sum == 0) {
                res.add(List.of(nums[i], nums[l], nums[r]));
                while (l < r && nums[l] == nums[l + 1]) l++;   // 去重 2
                while (l < r && nums[r] == nums[r - 1]) r--;   // 去重 3
                l++; r--;
            } else if (sum < 0) l++;                     // 和太小，左指针右移让它变大
            else r--;
        }
    }
    return res;
}
```
**复杂度**：时间 O(n²)，排序 O(n log n) 被盖过。
**易错**：第一处去重写成 `nums[i] == nums[i + 1]`，会漏掉 `[-1,-1,2]` 这种答案。

---

## 3. 滑动窗口

**什么时候用**：求**连续**子数组 / 子串的最长或最短，并且窗口变大时条件只会越来越难满足（或越来越容易满足）。元素有负数时一般不能用。

**骨架**
```java
int l = 0;
for (int r = 0; r < n; r++) {
    加入 s[r];
    while (窗口不合法) {
        移出 s[l];
        l++;
    }
    更新答案(r - l + 1);              // 求最长：窗口合法时更新
}
// 求最短：把"更新答案"放进 while 里，满足条件时边更新边收缩
```

**怎么理解**：右指针负责扩张，左指针负责修复。两个指针都只往右走，每个元素最多进出窗口一次，所以是 O(n)。

**典型题**：无重复字符的最长子串（LC 3）、长度最小的子数组（LC 209）、找所有字母异位词（LC 438，固定长度窗口）、最小覆盖子串（LC 76）。

### 完整题解：无重复字符的最长子串（LC 3）
**题意**：找不含重复字符的最长连续子串的长度。`"abcabcbb"` 返回 3（`"abc"`）。

**套骨架**："窗口不合法"就是窗口里出现了重复字符。这里用一个数组记下每个字符上次出现的位置，左边界直接跳过去，不用 while 一格格挪。

```java
public int lengthOfLongestSubstring(String s) {
    int[] last = new int[128];               // last[c] = 字符 c 上次出现的位置 + 1，0 表示没出现过
    int best = 0;
    for (int l = 0, r = 0; r < s.length(); r++) {
        char c = s.charAt(r);
        l = Math.max(l, last[c]);            // 有重复就把左边界跳到重复字符后面
        best = Math.max(best, r - l + 1);
        last[c] = r + 1;
    }
    return best;
}
```
**复杂度**：时间 O(n)，空间 O(字符集大小)。
**易错**：写成 `l = last[c]` 不取最大值。`"abba"` 处理最后一个 a 时，左边界会退回到 1，窗口里又包含了两个 b。

---

## 4. 前缀和

**什么时候用**：反复求区间和；或者求"和为 k 的子数组个数"（数组可以有负数）。

**骨架**
```java
// 区间和：pre[i] 是前 i 个数的和，区间 [l, r] 的和 = pre[r + 1] - pre[l]
long[] pre = new long[n + 1];
for (int i = 0; i < n; i++) pre[i + 1] = pre[i] + a[i];

// 和为 k 的子数组个数
Map<Long, Integer> cnt = new HashMap<>();
cnt.put(0L, 1);                         // 别漏：代表从头开始的子数组
long sum = 0; int res = 0;
for (int x : a) {
    sum += x;
    res += cnt.getOrDefault(sum - k, 0);
    cnt.merge(sum, 1, Integer::sum);
}
```

**怎么理解**：区间和 = 两个前缀和相减。要找"和为 k 的区间"，就是找之前有多少个前缀和等于 `sum - k`。

**典型题**：和为 K 的子数组（LC 560）、路径总和 III（LC 437，树上的前缀和）、除自身以外的乘积（LC 238，前缀积 × 后缀积）。

### 完整题解：和为 K 的子数组（LC 560）
**题意**：数一数有多少个连续子数组的和等于 k，数组可能有负数。`[1,1,1]`、k = 2，返回 2。

**套骨架**：直接用骨架里第二段。以当前位置结尾、和为 k 的子数组个数，就是之前出现过多少次前缀和 `sum - k`。

```java
public int subarraySum(int[] nums, int k) {
    Map<Integer, Integer> cnt = new HashMap<>();
    cnt.put(0, 1);                           // 空前缀：让从下标 0 开始的子数组也能被数到
    int sum = 0, res = 0;
    for (int x : nums) {
        sum += x;
        res += cnt.getOrDefault(sum - k, 0); // 先统计
        cnt.merge(sum, 1, Integer::sum);     // 再登记当前前缀和
    }
    return res;
}
```
**手推** `[1,1,1]`、k = 2：前缀和依次是 1、2、3；到 2 时找 0，出现过 1 次；到 3 时找 1，出现过 1 次，合计 2。
**复杂度**：时间 O(n)，空间 O(n)。
**易错**：漏掉 `cnt.put(0, 1)`；先登记再统计，k = 0 时会把空区间也算进去。

---

## 5. 二分查找 / 二分答案

**什么时候用**：数组有序找位置；或者答案有单调性，即"答案取 x 可行，那比 x 大（或小）的也都可行"。

**骨架**（左闭右开，只背这一套）
```java
int l = 0, r = n;                       // 区间 [l, r)
while (l < r) {
    int m = l + (r - l) / 2;
    if (check(m)) r = m;                // m 满足条件，答案可能是 m 或更左
    else l = m + 1;                     // m 不满足，答案在右边
}
return l;                               // 第一个满足条件的位置
```

**怎么理解**：二分找的是"不满足 | 满足"的分界线。查找时 `check(m)` 是 `a[m] >= target`；二分答案时 `check(m)` 是"答案取 m 时能不能做到"。

**典型题**：查找首尾位置（LC 34）、搜索旋转排序数组（LC 33，有一半一定有序）、寻找峰值（LC 162）、爱吃香蕉的珂珂（LC 875，二分速度）、分割数组的最大值（LC 410）。

### 完整题解：爱吃香蕉的珂珂（LC 875，二分答案）
**题意**：几堆香蕉 `piles`，每小时最多吃 k 根，一小时内只吃一堆。要在 h 小时内吃完，求最小的 k。`[3,6,7,11]`、h = 8，返回 4。

**套骨架**：答案范围是 1 到最大那堆；`check(k)` 就是"速度为 k 时能不能在 h 小时内吃完"。速度越快越能吃完，满足单调性，找第一个满足的位置。

```java
public int minEatingSpeed(int[] piles, int h) {
    int l = 1, r = 0;
    for (int p : piles) r = Math.max(r, p);
    r++;                                     // 左闭右开：r 取不到，所以加 1
    while (l < r) {
        int m = l + (r - l) / 2;
        if (canFinish(piles, h, m)) r = m;   // 吃得完，答案可能是 m 或更小
        else l = m + 1;
    }
    return l;
}

private boolean canFinish(int[] piles, int h, int k) {
    long hours = 0;                          // 可能很大，用 long
    for (int p : piles) hours += (p + k - 1) / k;   // 向上取整
    return hours <= h;
}
```
**复杂度**：时间 O(n log max)。
**易错**：向上取整写成 `p / k + 1`，整除时会多算一小时；小时数用 `int` 累加可能溢出。

---

## 6. 栈 / 单调栈

**什么时候用**：括号匹配、表达式、嵌套结构；找"左边 / 右边第一个更大 / 更小的元素"。

**骨架**（单调栈：找右边第一个更大）
```java
Deque<Integer> st = new ArrayDeque<>();   // 存下标
for (int i = 0; i < n; i++) {
    while (!st.isEmpty() && a[i] > a[st.peek()]) {
        int j = st.pop();
        ans[j] = i;                       // i 是 j 右边第一个更大的
    }
    st.push(i);
}
```

**怎么理解**：栈里存"还没找到答案的元素"，从底到顶保持单调。新元素一来，能结算的都结算掉。每个元素进出栈各一次，O(n)。找更小就把 `>` 换成 `<`。

**典型题**：有效的括号（LC 20）、每日温度（LC 739）、柱状图最大矩形（LC 84，末尾补 0）、字符串解码（LC 394，次数栈 + 字符串栈）、最小栈（LC 155）。

### 完整题解：每日温度（LC 739）
**题意**：对每一天，求还要等几天才会出现更高的温度，之后都没有就填 0。`[73,74,75,71,69,72,76,73]` 返回 `[1,1,4,2,1,1,0,0]`。

**套骨架**：就是"找右边第一个更大"，答案从"下标"改成"相差的天数"。

```java
public int[] dailyTemperatures(int[] t) {
    int[] res = new int[t.length];           // 默认是 0，找不到的不用再填
    Deque<Integer> st = new ArrayDeque<>();  // 存下标：结算时要算相差几天
    for (int i = 0; i < t.length; i++) {
        while (!st.isEmpty() && t[i] > t[st.peek()]) {
            int j = st.pop();
            res[j] = i - j;                  // 第 i 天是第 j 天之后第一个更暖的
        }
        st.push(i);
    }
    return res;
}
```
**复杂度**：时间 O(n)，每个下标进出栈各一次。
**易错**：栈里存温度而不是下标，结算时就算不出隔了几天；条件写成 `>=`，相等的温度也会被当成"更高"。

---

## 7. 单调队列

**什么时候用**：滑动窗口里求最大值 / 最小值。

**骨架**
```java
Deque<Integer> dq = new ArrayDeque<>();   // 存下标，值单调递减
for (int i = 0; i < n; i++) {
    if (!dq.isEmpty() && dq.peekFirst() <= i - k) dq.pollFirst();        // 过期的出队
    while (!dq.isEmpty() && a[dq.peekLast()] <= a[i]) dq.pollLast();     // 比我小的永远没机会了
    dq.offerLast(i);
    if (i >= k - 1) ans[i - k + 1] = a[dq.peekFirst()];                  // 队头就是最大值
}
```

**怎么理解**：一个数如果比后来的数小，又比后来的数先离开窗口，它就永远不可能是最大值，直接删掉。

**典型题**：滑动窗口最大值（LC 239）。

### 完整题解：滑动窗口最大值（LC 239）
**题意**：大小为 k 的窗口从左滑到右，输出每个窗口里的最大值。`[1,3,-1,-3,5,3,6,7]`、k = 3，返回 `[3,3,5,5,6,7]`。

**套骨架**：骨架本身就是这道题的完整解法，补上结果数组即可。

```java
public int[] maxSlidingWindow(int[] nums, int k) {
    int n = nums.length;
    int[] res = new int[n - k + 1];
    Deque<Integer> dq = new ArrayDeque<>();
    for (int i = 0; i < n; i++) {
        if (!dq.isEmpty() && dq.peekFirst() <= i - k) dq.pollFirst();         // 队头已经滑出窗口
        while (!dq.isEmpty() && nums[dq.peekLast()] <= nums[i]) dq.pollLast(); // 比新来的小，不可能再当最大值
        dq.offerLast(i);
        if (i >= k - 1) res[i - k + 1] = nums[dq.peekFirst()];                 // 窗口满了才开始记录
    }
    return res;
}
```
**手推**前 3 个数 `1,3,-1`：放 1；3 比 1 大，弹出 1 放入 3；-1 放在 3 后面。队头 3 就是第一个窗口的最大值。
**复杂度**：时间 O(n)，空间 O(k)。
**易错**：队列里存值而不是下标，就没法判断队头有没有滑出窗口。

---

## 8. 链表

**什么时候用**：所有链表题。两个固定技巧：**dummy 头节点**（头可能被删或改变时）、**快慢指针**（找中点、找环、倒数第 k 个）。

**骨架**
```java
// 反转：改指针前先存 next
ListNode prev = null, cur = head;
while (cur != null) { ListNode nx = cur.next; cur.next = prev; prev = cur; cur = nx; }

// 快慢指针
ListNode slow = head, fast = head;
while (fast != null && fast.next != null) { slow = slow.next; fast = fast.next.next; }

// dummy
ListNode dummy = new ListNode(0, head);
// ... 操作 ...
return dummy.next;
```

**怎么理解**：链表题难在指针顺序，不在算法。动手前在纸上画三四个节点，一步步改箭头。

**典型题**：反转链表（LC 206）、K 个一组翻转（LC 25）、环形链表入口（LC 142，相遇后一个回头同速走）、删除倒数第 N 个（LC 19）、合并 K 个有序链表（LC 23，小顶堆）、排序链表（LC 148，找中点 + 归并）、LRU 缓存（LC 146，哈希表 + 双向链表）。

### 完整题解：LRU 缓存（LC 146）
**题意**：实现一个容量固定的缓存，`get` 和 `put` 都要 O(1)。容量满了再放新的，淘汰最久没用过的那个。

**套骨架**：用哈希表在 O(1) 内找到节点；用双向链表维护使用顺序，表头是最近用过的，表尾是最久没用的。头尾各放一个 dummy 节点，插入、删除就不用判空。

```java
class LRUCache {
    private static class Node {
        int key, val;
        Node prev, next;
        Node(int k, int v) { key = k; val = v; }
    }

    private final int cap;
    private final Map<Integer, Node> map = new HashMap<>();
    private final Node head = new Node(0, 0), tail = new Node(0, 0);   // dummy

    public LRUCache(int capacity) {
        cap = capacity;
        head.next = tail;
        tail.prev = head;
    }

    public int get(int key) {
        Node n = map.get(key);
        if (n == null) return -1;
        moveToHead(n);                       // 用过一次，变成最近使用
        return n.val;
    }

    public void put(int key, int value) {
        Node n = map.get(key);
        if (n != null) {                     // 已存在：更新值，挪到表头
            n.val = value;
            moveToHead(n);
            return;
        }
        if (map.size() == cap) {             // 满了：删表尾
            Node last = tail.prev;
            remove(last);
            map.remove(last.key);            // 所以节点里要存 key
        }
        n = new Node(key, value);
        addToHead(n);
        map.put(key, n);
    }

    private void moveToHead(Node n) { remove(n); addToHead(n); }
    private void remove(Node n) { n.prev.next = n.next; n.next.prev = n.prev; }
    private void addToHead(Node n) {
        n.next = head.next;
        n.prev = head;
        head.next.prev = n;
        head.next = n;
    }
}
```
**复杂度**：`get`、`put` 都是 O(1)。
**易错**：节点里不存 key，淘汰表尾时就不知道该从哈希表里删哪个；`put` 一个已经存在的 key 时，只改了值，忘了挪到表头。

---

## 9. 堆

**什么时候用**：第 k 大、前 k 个、不断取当前最小 / 最大、动态中位数。

**骨架**（第 k 大）
```java
PriorityQueue<Integer> heap = new PriorityQueue<>();   // 默认小顶堆
for (int x : nums) {
    heap.offer(x);
    if (heap.size() > k) heap.poll();                  // 扔掉最小的，只留最大的 k 个
}
return heap.peek();                                     // 堆顶就是第 k 大
```

**怎么理解**：求第 k **大**用**小**顶堆，堆里只留 k 个，堆顶是门槛，比门槛小的进不来。时间 O(n log k)，数据量很大时也能边读边处理。

**典型题**：第 K 大的元素（LC 215）、前 K 个高频元素（LC 347，先计数再按次数入堆）、数据流的中位数（LC 295，大顶堆 + 小顶堆各存一半）、合并 K 个有序链表（LC 23）。

### 完整题解：前 K 个高频元素（LC 347）
**题意**：返回出现次数最多的 k 个数。`[1,1,1,2,2,3]`、k = 2，返回 `[1,2]`。

**套骨架**：先用哈希表计数，再套第 k 大的骨架，只是堆里比较的是"次数"而不是"值"。

```java
public int[] topKFrequent(int[] nums, int k) {
    Map<Integer, Integer> cnt = new HashMap<>();
    for (int x : nums) cnt.merge(x, 1, Integer::sum);

    // 小顶堆，按次数比较；堆里存 [数, 次数]
    PriorityQueue<int[]> heap = new PriorityQueue<>((a, b) -> Integer.compare(a[1], b[1]));
    for (Map.Entry<Integer, Integer> e : cnt.entrySet()) {
        heap.offer(new int[]{e.getKey(), e.getValue()});
        if (heap.size() > k) heap.poll();    // 扔掉次数最少的
    }

    int[] res = new int[k];
    for (int i = k - 1; i >= 0; i--) res[i] = heap.poll()[0];
    return res;
}
```
**复杂度**：时间 O(n log k)。
**易错**：比较器写成 `a[1] - b[1]`，次数很大时有溢出风险，养成用 `Integer.compare` 的习惯。
**追问**：要求 O(n)？用桶排序，把"次数"当数组下标，从大往小取。

---

## 10. 二叉树

**什么时候用**：所有树题。核心是**想清楚递归函数返回什么**。

**骨架**
```java
// 递归三问：1. 返回什么？2. 空节点返回什么？3. 左右结果怎么合并？
int dfs(TreeNode root) {
    if (root == null) return 0;           // 空节点
    int l = dfs(root.left);
    int r = dfs(root.right);
    // 需要的话，用 l 和 r 顺便更新全局答案
    return 用 l、r 和 root.val 算出当前结果;
}

// 层序遍历：每轮先记下这一层有几个
Queue<TreeNode> q = new ArrayDeque<>(); q.offer(root);
while (!q.isEmpty()) {
    for (int size = q.size(); size > 0; size--) {
        TreeNode n = q.poll();
        if (n.left != null) q.offer(n.left);
        if (n.right != null) q.offer(n.right);
    }
}
```

**怎么理解**：大部分题是后序：先拿到左右子树的结果，再算自己。"返回给父节点的值"和"要求的答案"不一样时，用全局变量记答案。二叉搜索树的中序遍历是升序。

**典型题**：最大深度（LC 104）、直径（LC 543）、最大路径和（LC 124）、最近公共祖先（LC 236）、验证 BST（LC 98，带上下界）、层序遍历（LC 102）、前序 + 中序建树（LC 105）。

### 完整题解：二叉树的最近公共祖先（LC 236）
**题意**：给两个节点 p、q，找它们最深的公共祖先。一个节点也可以是它自己的祖先。

**套骨架**（递归三问）：
1. 返回什么：在以 root 为根的子树里找到的 p、q 或它们的公共祖先，都没有就返回 null。
2. 空节点：返回 null。root 就是 p 或 q 时，直接返回 root。
3. 左右怎么合并：左右都找到了，说明 p、q 分在两边，root 就是答案；只有一边找到，就把那一边的结果往上传。

```java
public TreeNode lowestCommonAncestor(TreeNode root, TreeNode p, TreeNode q) {
    if (root == null || root == p || root == q) return root;
    TreeNode left = lowestCommonAncestor(root.left, p, q);
    TreeNode right = lowestCommonAncestor(root.right, p, q);
    if (left != null && right != null) return root;   // p、q 分别在两边
    return left != null ? left : right;               // 都在同一边，或者都没找到
}
```
**复杂度**：时间 O(n)，空间 O(树高)。
**易错**：root 等于 p 时还继续往下找。不需要：如果 q 在 p 下面，p 本身就是答案；如果不在，另一边会找到 q。
**变形**：二叉搜索树的 LCA（LC 235）可以用大小关系：p、q 都比 root 小就去左边，都比 root 大就去右边，否则 root 就是答案。

---

## 11. 回溯

**什么时候用**：要列出**所有**方案：排列、组合、子集、棋盘放置。数据规模很小。

**骨架**
```java
void backtrack(int start, List<Integer> path) {
    if (满足结束条件) { res.add(new ArrayList<>(path)); return; }   // 必须复制
    for (int i = start; i < n; i++) {
        if (剪枝条件) continue;
        path.add(nums[i]);               // 做选择
        backtrack(i + 1, path);          // 进入下一层
        path.remove(path.size() - 1);    // 撤销选择
    }
}
```

**怎么理解**：把所有选择画成一棵树，回溯就是在树上走一遍：往下是做选择，往回是撤销选择。

| 类型 | 怎么控制 | 什么时候存结果 |
|---|---|---|
| 子集 | 传 `start`，下一层传 `i + 1` | 每个节点都存 |
| 组合 | 传 `start`；元素可重复选时下一层传 `i` | 满足条件时存 |
| 排列 | 用 `used[]`，每层从 0 开始 | 路径长度等于 n 时存 |
| 有重复元素 | 先排序，同一层跳过相同的值 | — |

**典型题**：子集（LC 78）、全排列（LC 46）、组合总和（LC 39）、括号生成（LC 22）、单词搜索（LC 79）、N 皇后（LC 51）。

### 完整题解：组合总和（LC 39）
**题意**：候选数没有重复，每个数可以重复选，找出所有和为 target 的组合。`[2,3,6,7]`、target = 7，返回 `[[2,2,3],[7]]`。

**套骨架**：组合题传 `start`；因为可以重复选，下一层传 `i` 而不是 `i + 1`；结束条件是剩余值为 0。

```java
public List<List<Integer>> combinationSum(int[] candidates, int target) {
    Arrays.sort(candidates);                 // 排序后才能剪枝
    List<List<Integer>> res = new ArrayList<>();
    backtrack(candidates, 0, target, new ArrayList<>(), res);
    return res;
}

private void backtrack(int[] c, int start, int remain, List<Integer> path, List<List<Integer>> res) {
    if (remain == 0) {
        res.add(new ArrayList<>(path));
        return;
    }
    for (int i = start; i < c.length; i++) {
        if (c[i] > remain) break;            // 剪枝：后面的数更大，也不可能
        path.add(c[i]);
        backtrack(c, i, remain - c[i], path, res);   // 传 i：同一个数还能再选
        path.remove(path.size() - 1);
    }
}
```
**复杂度**：指数级，取决于有多少种组合，回溯题一般不要求精确分析。
**易错**：下一层传成 `0`，会得到 `[2,2,3]`、`[2,3,2]`、`[3,2,2]` 这样重复的组合。
**变形**：每个数只能用一次、候选数有重复（LC 40）？下一层传 `i + 1`，同时加上同层去重 `if (i > start && c[i] == c[i - 1]) continue;`。

---

## 12. DFS / BFS（网格和图）

**什么时候用**：DFS 数连通块、判断可达；BFS 求最少步数（每步代价相同）。

**骨架**
```java
int[][] dirs = {{1,0},{-1,0},{0,1},{0,-1}};

// DFS：淹没整片
void dfs(int i, int j) {
    if (越界 || grid[i][j] != '1') return;
    grid[i][j] = '0';                      // 标记已访问
    for (int[] d : dirs) dfs(i + d[0], j + d[1]);
}

// BFS：按层扩展，层数就是步数
Queue<int[]> q = new ArrayDeque<>();
q.offer(起点); 标记起点;
int step = 0;
while (!q.isEmpty()) {
    for (int size = q.size(); size > 0; size--) {
        int[] p = q.poll();
        if (p 是终点) return step;
        for (int[] d : dirs) {
            int x = p[0] + d[0], y = p[1] + d[1];
            if (合法且没访问过) { 标记; q.offer(new int[]{x, y}); }   // 入队时就标记
        }
    }
    step++;
}
```

**怎么理解**：BFS 先处理距离 0 的点、再处理距离 1 的点……所以第一次到达终点时一定是最短的。**入队时就标记**，否则同一个点会被重复加入。

**典型题**：岛屿数量（LC 200）、腐烂的橘子（LC 994，多源 BFS：所有起点一起入队）、单词接龙（LC 127）、网格最短路（LC 1091）。

### 完整题解：腐烂的橘子（LC 994，多源 BFS）
**题意**：网格里 0 是空格，1 是新鲜橘子，2 是烂橘子。每分钟烂橘子会让上下左右的新鲜橘子变烂。求全部烂掉要几分钟，做不到返回 -1。

**套骨架**：BFS 按层扩展，一层就是一分钟。区别在于**起点有很多个**：一开始把所有烂橘子都放进队列。

```java
public int orangesRotting(int[][] grid) {
    int m = grid.length, n = grid[0].length, fresh = 0;
    Queue<int[]> q = new ArrayDeque<>();
    for (int i = 0; i < m; i++)
        for (int j = 0; j < n; j++) {
            if (grid[i][j] == 2) q.offer(new int[]{i, j});   // 所有起点一起入队
            else if (grid[i][j] == 1) fresh++;
        }

    int[][] dirs = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
    int minutes = 0;
    while (!q.isEmpty() && fresh > 0) {
        minutes++;
        for (int size = q.size(); size > 0; size--) {        // 处理完这一层，才算过了一分钟
            int[] p = q.poll();
            for (int[] d : dirs) {
                int x = p[0] + d[0], y = p[1] + d[1];
                if (x < 0 || y < 0 || x >= m || y >= n || grid[x][y] != 1) continue;
                grid[x][y] = 2;                              // 入队时就标记
                fresh--;
                q.offer(new int[]{x, y});
            }
        }
    }
    return fresh == 0 ? minutes : -1;
}
```
**复杂度**：时间、空间都是 O(m × n)。
**易错**：循环条件里没有 `fresh > 0`。最后一层橘子烂完后队列还不空，会多算一分钟。

---

## 13. 拓扑排序

**什么时候用**：有依赖关系的任务排顺序；判断有向图有没有环。

**骨架**
```java
int[] indeg = new int[n];
// 建图：边 u → v 时 indeg[v]++
Queue<Integer> q = new ArrayDeque<>();
for (int i = 0; i < n; i++) if (indeg[i] == 0) q.offer(i);
int done = 0;
while (!q.isEmpty()) {
    int u = q.poll(); done++;
    for (int v : g.get(u)) if (--indeg[v] == 0) q.offer(v);
}
return done == n;                          // 小于 n 说明有环
```

**怎么理解**：入度为 0 就是"没有前置依赖"，可以先做。做完一个，就把它指向的任务的依赖数减 1。

**典型题**：课程表（LC 207 / 210）。

### 完整题解：课程表 II（LC 210）
**题意**：n 门课，`prerequisites[i] = [a, b]` 表示学 a 之前要先学 b。返回一种可行的学习顺序，做不到返回空数组。

**套骨架**：边方向是 b → a（先 b 后 a），所以 `indeg[a]++`。出队的顺序就是学习顺序。

```java
public int[] findOrder(int n, int[][] prerequisites) {
    List<List<Integer>> g = new ArrayList<>();
    for (int i = 0; i < n; i++) g.add(new ArrayList<>());
    int[] indeg = new int[n];
    for (int[] p : prerequisites) {
        g.get(p[1]).add(p[0]);               // 先修课 p[1] → 课程 p[0]
        indeg[p[0]]++;
    }

    Queue<Integer> q = new ArrayDeque<>();
    for (int i = 0; i < n; i++) if (indeg[i] == 0) q.offer(i);

    int[] order = new int[n];
    int k = 0;
    while (!q.isEmpty()) {
        int u = q.poll();
        order[k++] = u;
        for (int v : g.get(u)) if (--indeg[v] == 0) q.offer(v);
    }
    return k == n ? order : new int[0];      // 有环时总有课程的入度降不到 0
}
```
**复杂度**：时间 O(V + E)。
**易错**：边的方向建反了。建图前先想清楚"谁依赖谁"，箭头从"必须先做的"指向"后做的"。

---

## 14. 并查集

**什么时候用**：不断合并集合、判断两个点是否连通、数连通块个数。

**骨架**
```java
int[] parent = new int[n];
for (int i = 0; i < n; i++) parent[i] = i;

int find(int x) {
    while (parent[x] != x) { parent[x] = parent[parent[x]]; x = parent[x]; }   // 路径压缩
    return x;
}
boolean union(int a, int b) {
    int ra = find(a), rb = find(b);
    if (ra == rb) return false;            // 本来就连通
    parent[ra] = rb;
    return true;                           // 合并成功，连通块数减 1
}
```

**怎么理解**：每个集合选一个"代表"，判断两个点是否连通，就看它们的代表是否相同。

**典型题**：省份数量（LC 547）、冗余连接（LC 684，合并时发现已连通的那条边就是多余的）、岛屿数量（也可以用并查集做）。

### 完整题解：冗余连接（LC 684）
**题意**：一棵 n 个节点的树多加了一条边，变成有一个环的图。找出那条多余的边，有多个答案时返回输入里最后出现的那条。

**套骨架**：按顺序把边的两个端点合并。合并时发现两个点**已经连通**，这条边就会构成环，它就是答案。

```java
private int[] parent;

public int[] findRedundantConnection(int[][] edges) {
    int n = edges.length;
    parent = new int[n + 1];                 // 节点编号从 1 开始
    for (int i = 1; i <= n; i++) parent[i] = i;
    for (int[] e : edges) {
        if (!union(e[0], e[1])) return e;    // 已经连通，这条边多余
    }
    return new int[0];
}

private int find(int x) {
    while (parent[x] != x) {
        parent[x] = parent[parent[x]];       // 路径压缩：顺便把节点挂到祖父上
        x = parent[x];
    }
    return x;
}

private boolean union(int a, int b) {
    int ra = find(a), rb = find(b);
    if (ra == rb) return false;
    parent[ra] = rb;
    return true;
}
```
**复杂度**：近似 O(n)。
**易错**：节点从 1 开始编号时，`parent` 数组开成 `n` 会越界；合并写成 `parent[a] = b`（直接改节点），而不是改它们的根。

---

## 15. Dijkstra 最短路

**什么时候用**：边权不全相同、且都非负的单源最短路。

**骨架**
```java
int[] dist = new int[n]; Arrays.fill(dist, Integer.MAX_VALUE); dist[src] = 0;
PriorityQueue<int[]> pq = new PriorityQueue<>((a, b) -> Integer.compare(a[1], b[1]));   // [点, 距离]
pq.offer(new int[]{src, 0});
while (!pq.isEmpty()) {
    int[] cur = pq.poll();
    int u = cur[0];
    if (cur[1] > dist[u]) continue;        // 过期记录，跳过
    for (int[] e : g.get(u)) {             // e = [邻居, 边权]
        int nd = dist[u] + e[1];
        if (nd < dist[e[0]]) { dist[e[0]] = nd; pq.offer(new int[]{e[0], nd}); }
    }
}
```

**怎么理解**：每次从堆里取出"目前离起点最近"的点，它的最短距离已经确定，再用它去更新邻居。BFS 是所有边权都为 1 时的特例。

**典型题**：网络延迟时间（LC 743）、最小体力消耗路径（LC 1631）。

### 完整题解：网络延迟时间（LC 743）
**题意**：n 个节点（编号 1 到 n），`times[i] = [u, v, w]` 表示信号从 u 传到 v 要 w 时间。从节点 k 发出信号，求所有节点都收到要多久，有节点收不到返回 -1。

**套骨架**：就是 Dijkstra 求从 k 出发的最短距离，答案是所有最短距离里的最大值。

```java
public int networkDelayTime(int[][] times, int n, int k) {
    List<List<int[]>> g = new ArrayList<>();
    for (int i = 0; i <= n; i++) g.add(new ArrayList<>());
    for (int[] t : times) g.get(t[0]).add(new int[]{t[1], t[2]});   // [邻居, 边权]

    int[] dist = new int[n + 1];
    Arrays.fill(dist, Integer.MAX_VALUE);
    dist[k] = 0;
    PriorityQueue<int[]> pq = new PriorityQueue<>((a, b) -> Integer.compare(a[1], b[1]));
    pq.offer(new int[]{k, 0});

    while (!pq.isEmpty()) {
        int[] cur = pq.poll();
        int u = cur[0];
        if (cur[1] > dist[u]) continue;      // 同一个点可能入堆多次，只处理最新的
        for (int[] e : g.get(u)) {
            int nd = dist[u] + e[1];
            if (nd < dist[e[0]]) {
                dist[e[0]] = nd;
                pq.offer(new int[]{e[0], nd});
            }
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
**复杂度**：时间 O(E log V)。
**易错**：少了"过期记录跳过"那一行，结果不会错，但同一个点会被重复展开，数据大时会超时。

---

## 16. 贪心

**什么时候用**：每一步都选当前最优，并且能说清楚"这样选不会让最终结果变差"。区间题通常先排序。

**骨架**
```java
Arrays.sort(items, 按某个关键字);            // 区间题：选最多不重叠区间按右端点排序；合并区间按左端点排序
for (item : items) {
    if (能选) { 选它; 更新状态; }
}
```

**怎么理解**：贪心最容易错。写之前先找一个反例试试；说不清为什么局部最优能推出全局最优，就换成动态规划。比如硬币 `[1, 3, 4]` 凑 6，每次拿最大的会得到 4+1+1，正确答案是 3+3。

**典型题**：跳跃游戏（LC 55 / 45，维护最远能到的位置）、合并区间（LC 56）、无重叠区间（LC 435，按右端点排序，结束早的先选）、划分字母区间（LC 763）、买卖股票 II（LC 122，所有上涨都吃到）。

### 完整题解：跳跃游戏 II（LC 45）
**题意**：`nums[i]` 是从位置 i 最多能跳几格，保证能跳到最后。求最少跳几次。`[2,3,1,1,4]` 返回 2（0 → 1 → 4）。

**套骨架**：把"跳一次能到的范围"看成一层，像 BFS 一样一层一层往外扩。`end` 是当前这一跳能到的最远边界，`far` 是下一跳能到的最远位置。走到 `end` 时，就必须再跳一次。

```java
public int jump(int[] nums) {
    int steps = 0, end = 0, far = 0;
    for (int i = 0; i < nums.length - 1; i++) {   // 不用处理最后一格：到了就结束
        far = Math.max(far, i + nums[i]);         // 这一层里能跳到的最远处
        if (i == end) {                           // 走到这一跳的边界了
            steps++;
            end = far;
        }
    }
    return steps;
}
```
**手推** `[2,3,1,1,4]`：i=0，far=2，到边界，跳一次，end=2；i=1，far=4；i=2，到边界，再跳一次，end=4。共 2 次。
**为什么贪心是对的**：每一跳都把下一跳能覆盖的范围扩到最大，不会比其他跳法更差。
**易错**：循环写到 `nums.length`，最后一格正好是边界时会多算一次。

---

## 17. 动态规划

**什么时候用**：求最大值、最小值或方案数，并且大问题的答案能由小问题的答案推出来。

**骨架**（四步）
```java
// 1. 定义状态：dp[i] 表示 ______（一定要能用一句话说清）
// 2. 转移方程：dp[i] 由哪些更小的状态推出来？看"最后一步"有几种选择
// 3. 初始值：最小的子问题是多少？不可能的状态用一个特殊值表示
// 4. 遍历顺序：保证算 dp[i] 时它依赖的状态已经算好
int[] dp = new int[n + 1];
dp[0] = 初始值;
for (int i = 1; i <= n; i++) {
    dp[i] = 由 dp[i - 1]、dp[i - 2] ... 推出;
}
return dp[n];
```

**怎么理解**：DP 就是"记住算过的小问题，不重复算"。写转移方程时，站在**最后一步**想：最后一个元素选还是不选？最后用的是哪个硬币？最后两个字符相不相同？列出每种情况，取最大、最小或者加起来。

**四类常见 DP**

| 类型 | 状态定义 | 转移 | 典型题 |
|---|---|---|---|
| 线性 DP | `dp[i]`：前 i 个 / 以 i 结尾 | 看第 i 个选不选 | 爬楼梯（LC 70）、打家劫舍（LC 198）、最大子数组和（LC 53）、最长递增子序列（LC 300） |
| 背包 | `dp[v]`：容量为 v 时的最优值 | `dp[v] = max/min(dp[v], dp[v - w] + 价值)` | 零钱兑换（LC 322）、分割等和子集（LC 416）、零钱兑换 II（LC 518） |
| 网格 / 双串 | `dp[i][j]`：走到 (i, j)，或 a 前 i 个和 b 前 j 个 | 从上、左、左上转移 | 不同路径（LC 62）、最长公共子序列（LC 1143）、编辑距离（LC 72） |
| 状态机 | `dp[i][状态]`：第 i 天处于某个状态 | 状态之间互相转换 | 买卖股票含冷冻期（LC 309）、打家劫舍 II（LC 213） |

**背包口诀**：0-1 背包（每个只能用一次）容量**倒序**；完全背包（可以重复用）容量**正序**。求组合数外层遍历物品，求排列数外层遍历容量。

**双串 DP 的固定写法**
```java
int[][] dp = new int[m + 1][n + 1];       // 多开一行一列，下标 0 代表空串
for (int i = 1; i <= m; i++)
    for (int j = 1; j <= n; j++)
        dp[i][j] = a.charAt(i - 1) == b.charAt(j - 1)
                ? dp[i - 1][j - 1] + 1                       // 最后一个字符相同
                : Math.max(dp[i - 1][j], dp[i][j - 1]);      // 不同：丢掉其中一个
```

**空间优化**：只依赖前一个或前两个状态时，用几个变量代替数组；只依赖上一行时，用一维数组滚动。

### 完整题解：编辑距离（LC 72）
**题意**：把 word1 变成 word2，每次可以插入、删除或替换一个字符，求最少操作数。`"horse"` → `"ros"` 返回 3。

**套骨架**（四步）：
1. **状态**：`dp[i][j]` 表示把 word1 的前 i 个字符变成 word2 的前 j 个字符，最少要几步。
2. **转移**：看最后一个字符。
   - 相同：不用操作，`dp[i][j] = dp[i-1][j-1]`。
   - 不同：三种操作取最小，再加 1。替换 `dp[i-1][j-1]`，删掉 word1 的最后一个 `dp[i-1][j]`，在 word1 末尾插入 word2 的最后一个 `dp[i][j-1]`。
3. **初始值**：`dp[i][0] = i`（删光），`dp[0][j] = j`（全部插入）。
4. **顺序**：i、j 都从小到大，依赖的左边、上边、左上都已经算好。

```java
public int minDistance(String a, String b) {
    int m = a.length(), n = b.length();
    int[][] dp = new int[m + 1][n + 1];
    for (int i = 0; i <= m; i++) dp[i][0] = i;
    for (int j = 0; j <= n; j++) dp[0][j] = j;
    for (int i = 1; i <= m; i++) {
        for (int j = 1; j <= n; j++) {
            if (a.charAt(i - 1) == b.charAt(j - 1)) {
                dp[i][j] = dp[i - 1][j - 1];
            } else {
                dp[i][j] = 1 + Math.min(dp[i - 1][j - 1],              // 替换
                               Math.min(dp[i - 1][j], dp[i][j - 1]));  // 删除、插入
            }
        }
    }
    return dp[m][n];
}
```
**手推表**（`"horse"` → `"ros"`，行是 word1 前缀，列是 word2 前缀）：

| | "" | r | o | s |
|---|---:|---:|---:|---:|
| "" | 0 | 1 | 2 | 3 |
| h | 1 | 1 | 2 | 3 |
| o | 2 | 2 | 1 | 2 |
| r | 3 | 2 | 2 | 2 |
| s | 4 | 3 | 3 | 2 |
| e | 5 | 4 | 4 | **3** |

**复杂度**：时间、空间都是 O(m × n)；只依赖上一行，可以压缩成一维。
**易错**：`dp` 下标和字符串下标差 1，比较字符要写 `charAt(i - 1)`；忘了初始化第一行和第一列。

---

## 18. 排序

**什么时候用**：面试常要求手写快排、归并；很多题先排序再处理。

**骨架**（快排 partition）
```java
int partition(int[] a, int l, int r) {
    swap(a, l + rand.nextInt(r - l + 1), r);   // 随机 pivot，防止有序数组退化成 O(n²)
    int pivot = a[r], i = l;
    for (int j = l; j < r; j++) if (a[j] < pivot) swap(a, i++, j);
    swap(a, i, r);
    return i;                                  // pivot 的最终位置
}
```

**怎么理解**：快排是"先分区再递归"，归并是"先递归再合并"。归并稳定，还能顺便数逆序对；快排的 partition 还能用来做"第 k 大"（快速选择，平均 O(n)）。

**典型题**：排序数组（LC 912）、第 K 大（LC 215，快速选择）、数组中的逆序对（剑指 51，归并时计数）、排序链表（LC 148）。

### 完整题解：手写快速排序（LC 912）
**题意**：把数组升序排好，面试常要求手写。

**套骨架**：partition 把 pivot 放到最终位置，左边都比它小、右边都不比它小，然后对两边递归。

```java
public int[] sortArray(int[] nums) {
    quickSort(nums, 0, nums.length - 1);
    return nums;
}

private final Random rand = new Random();

private void quickSort(int[] a, int l, int r) {
    if (l >= r) return;                      // 0 个或 1 个元素，已经有序
    int p = partition(a, l, r);
    quickSort(a, l, p - 1);
    quickSort(a, p + 1, r);
}

private int partition(int[] a, int l, int r) {
    swap(a, l + rand.nextInt(r - l + 1), r); // 随机选一个当 pivot，换到最右边
    int pivot = a[r], i = l;                 // [l, i) 区间里都是比 pivot 小的
    for (int j = l; j < r; j++) {
        if (a[j] < pivot) swap(a, i++, j);
    }
    swap(a, i, r);                           // pivot 放到它最终的位置
    return i;
}

private void swap(int[] a, int i, int j) { int t = a[i]; a[i] = a[j]; a[j] = t; }
```
**复杂度**：平均 O(n log n)，最坏 O(n²)；随机 pivot 让最坏情况几乎不会出现。
**易错**：固定拿最后一个当 pivot，数组已经有序时会退化成 O(n²)；大量重复元素时也会变慢，可以改成三路划分（小于、等于、大于 pivot 各一段）。
**顺带**：第 K 大（LC 215）就是只递归 pivot 所在的那一边（快速选择），平均 O(n)。

---

## 19. 位运算和数学

**常用技巧**
```java
x ^ x == 0, x ^ 0 == x          // 异或：成对出现的数会抵消
x & (x - 1)                     // 去掉最低位的 1，可用来数 1 的个数
n > 0 && (n & (n - 1)) == 0     // 判断 2 的幂
gcd(a, b) = b == 0 ? a : gcd(b, a % b)
```

**快速幂**：把指数按二进制拆开，O(log n)。题目要求对 1e9+7 取模时，每一步乘法后都取模，乘之前先转成 `long`。

**典型题**：只出现一次的数字（LC 136）、位 1 的个数（LC 191）、比特位计数（LC 338）、Pow(x, n)（LC 50）。

### 完整题解：Pow(x, n)（LC 50，快速幂）
**题意**：计算 x 的 n 次方，n 可能是负数，也可能是 `Integer.MIN_VALUE`。

**思路**：把 n 写成二进制，比如 13 = 1101₂，`x^13 = x^8 · x^4 · x^1`。每轮把 x 平方一次，依次得到 x、x²、x⁴、x⁸……n 的二进制某一位是 1，就把当前的 x 乘进结果。

```java
public double myPow(double x, int n) {
    long e = n;                              // 转成 long：-Integer.MIN_VALUE 在 int 里会溢出
    if (e < 0) {
        x = 1 / x;
        e = -e;
    }
    double res = 1;
    while (e > 0) {
        if ((e & 1) == 1) res *= x;          // 这一位是 1，乘上
        x *= x;                              // x → x² → x⁴ → x⁸ ...
        e >>= 1;
    }
    return res;
}
```
**复杂度**：时间 O(log n)。
**易错**：直接写 `n = -n`，n 是 `Integer.MIN_VALUE` 时取反会溢出，结果还是负数。
**笔试里的取模版本**：把 `double` 换成 `long`，每次乘法后 `% MOD`，例如 `res = res * x % MOD`。

---

## 20. 最后一页：考前只看这里

1. **先认题型**，再套骨架；认不出来就从暴力解想"重复做了什么"：重复查找用哈希，重复求区间和用前缀和，重复走同一个位置要加访问标记或记忆化。
2. **ACM 模式**：类名 `Main`，不写 `package`；大输入用 `BufferedReader`；最后 `flush()`。
3. **溢出**：求和、乘积、计数默认 `long`；比较器写 `Integer.compare(a, b)`，不写 `a - b`。
4. **边界**：空输入、只有一个元素、全部相同、有负数、最大数据量。
5. **时间不够**：先交能过部分用例的暴力解，再优化；不要在一道题上耗完整场。
