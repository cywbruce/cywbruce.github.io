---
title: "算法高频题：分类模板 + 高频题 + 追问 + Java 实现"
date: 2026-12-03
order: 520
summary: "按题型模板组织 40+ 高频题，海量数据题、一致性哈希、外部排序与刷题路线"
kind: guide
interview: false
---

> 后端面试手撕题以 LeetCode Hot 100 / 剑指 Offer 为主，难度集中在 Easy ~ Medium。本文按**题型模板**组织：先掌握模板，再刷对应题目。每道题给出：思路 → 复杂度 → 代码 → 常见追问。
>
> **今天就要笔试、刚开始刷题？** 先看[Java 算法笔试急救速成](/posts/interview-prep/algorithm-crash-course/)，按题型判断和核心模板快速过一遍，再回来做本篇完整题库。

---

## 一、答题方法

### 1. 面试手撕题怎么答？

**主问：** 面试手撕题怎么答？
1. **复述题目、确认边界**（空输入、重复元素、负数、溢出、数据规模）。
2. **先说暴力解**和复杂度，再说优化思路（面试官更看重思考过程）。
3. **说清楚复杂度**再动手写。
4. 写完**自己走一遍用例**（正常、边界），主动说出可能的 bug。
5. 被追问时：空间换时间、能否 O(1) 空间、数据量很大放不进内存怎么办（分治、外部排序、哈希分片）。

### 2. 根据数据规模判断复杂度

**主问：** 根据数据规模判断复杂度
| n 的范围 | 可接受复杂度 | 常用算法 |
|---|---|---|
| ≤ 20 | O(2^n)、O(n!) | 回溯、状态压缩 |
| ≤ 1000 | O(n²) | 二维 DP |
| ≤ 10^5 ~ 10^6 | O(n log n)、O(n) | 排序、二分、堆、双指针、哈希 |
| ≥ 10^9 | O(log n)、O(1) | 二分、数学 |

---

## 二、数组与哈希

### 1. 两数之和（LC 1）
- 思路：哈希表存 `值 → 下标`，遍历时查 `target - x` 是否存在。O(n) / O(n)。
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
- 追问：数组有序？→ 双指针 O(1) 空间。三数之和？→ 排序 + 固定一个 + 双指针（见下）。

### 2. 三数之和（LC 15）
- 排序后固定 i，左右双指针找和为 `-nums[i]`；**去重**是关键：i 跳过相同值，找到后 l、r 跳过相同值。O(n²)。
```java
public List<List<Integer>> threeSum(int[] nums) {
    Arrays.sort(nums);
    List<List<Integer>> res = new ArrayList<>();
    for (int i = 0; i < nums.length - 2; i++) {
        if (nums[i] > 0) break;                          // 最小的都大于 0，不可能为 0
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

### 3. 最长连续序列（LC 128）
- HashSet，只从序列起点（`x - 1` 不在集合中）开始向后数。O(n)。
```java
public int longestConsecutive(int[] nums) {
    Set<Integer> set = new HashSet<>();
    for (int x : nums) set.add(x);
    int best = 0;
    for (int x : set) {
        if (set.contains(x - 1)) continue;               // 不是起点
        int y = x;
        while (set.contains(y + 1)) y++;
        best = Math.max(best, y - x + 1);
    }
    return best;
}
```

### 4. 和为 K 的子数组（LC 560）——前缀和 + 哈希
- `sum[j] - sum[i] = k` → 遍历时统计之前出现过多少个 `sum - k`。O(n)。
```java
public int subarraySum(int[] nums, int k) {
    Map<Integer, Integer> cnt = new HashMap<>();
    cnt.put(0, 1);                                       // 前缀和为 0 出现 1 次（从头开始的子数组）
    int sum = 0, res = 0;
    for (int x : nums) {
        sum += x;
        res += cnt.getOrDefault(sum - k, 0);
        cnt.merge(sum, 1, Integer::sum);
    }
    return res;
}
```
- 追问：为什么不能用滑动窗口？有负数，窗口和不具备单调性。

---

## 三、双指针与滑动窗口

### 滑动窗口模板
```java
int left = 0;
for (int right = 0; right < n; right++) {
    // 1. 把 s[right] 加入窗口
    while (窗口不满足条件) {
        // 2. 把 s[left] 移出窗口
        left++;
    }
    // 3. 更新答案（窗口 [left, right] 满足条件）
}
```

### 5. 无重复字符的最长子串（LC 3）
```java
public int lengthOfLongestSubstring(String s) {
    int[] last = new int[128];                           // 字符上次出现位置 + 1
    int best = 0;
    for (int l = 0, r = 0; r < s.length(); r++) {
        char c = s.charAt(r);
        l = Math.max(l, last[c]);                        // 重复了就把左边界跳到上次出现位置之后
        best = Math.max(best, r - l + 1);
        last[c] = r + 1;
    }
    return best;
}
```

### 6. 最小覆盖子串（LC 76，Hard 但高频）
```java
public String minWindow(String s, String t) {
    int[] need = new int[128];
    for (char c : t.toCharArray()) need[c]++;
    int missing = t.length(), start = 0, minLen = Integer.MAX_VALUE;
    for (int l = 0, r = 0; r < s.length(); r++) {
        if (need[s.charAt(r)]-- > 0) missing--;          // 这个字符是需要的
        while (missing == 0) {                           // 窗口覆盖了 t，尝试收缩
            if (r - l + 1 < minLen) { minLen = r - l + 1; start = l; }
            if (++need[s.charAt(l++)] > 0) missing++;    // 移出一个必需字符
        }
    }
    return minLen == Integer.MAX_VALUE ? "" : s.substring(start, start + minLen);
}
```

### 7. 盛最多水的容器（LC 11）/ 接雨水（LC 42）
- 盛水：左右指针，每次移动较矮的一边（移动高的一边面积不可能变大）。
- 接雨水：双指针维护 `leftMax`、`rightMax`，较小的一侧可以确定当前格子的水量。O(n) / O(1)。
```java
public int trap(int[] h) {
    int l = 0, r = h.length - 1, lmax = 0, rmax = 0, res = 0;
    while (l < r) {
        if (h[l] < h[r]) {                               // 左边低：左边能接多少只取决于 lmax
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

---

## 四、链表（后端面试最高频之一）

### 8. 反转链表（LC 206）——必须秒写
```java
public ListNode reverseList(ListNode head) {
    ListNode prev = null, cur = head;
    while (cur != null) {
        ListNode next = cur.next;
        cur.next = prev;
        prev = cur;
        cur = next;
    }
    return prev;
}
// 递归版：ListNode p = reverseList(head.next); head.next.next = head; head.next = null; return p;
```
- 追问：反转区间 [m, n]（LC 92）？K 个一组反转（LC 25，见下）？

### 9. K 个一组翻转链表（LC 25）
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
        ListNode first = groupPrev.next;                 // 反转前的第一个，反转后变成本组最后一个
        groupPrev.next = kth;
        groupPrev = first;
    }
    return dummy.next;
}
```

### 10. 环形链表（LC 141 / 142）
- 快慢指针：快 2 步慢 1 步，相遇则有环。找入口：相遇后一个指针回到头，两个都每次 1 步，再次相遇处是入口（数学推导：a = c + (n-1)·环长）。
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

### 11. 合并两个有序链表（LC 21）/ 合并 K 个有序链表（LC 23）
- K 个：小顶堆存每个链表的头，每次弹出最小的接到结果上。O(N log k)。
```java
public ListNode mergeKLists(ListNode[] lists) {
    PriorityQueue<ListNode> pq = new PriorityQueue<>(Comparator.comparingInt(n -> n.val));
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
- 追问：另一种做法？分治两两合并，同样 O(N log k)。

### 12. 其他链表高频
- 删除倒数第 N 个节点（LC 19）：快指针先走 N 步，dummy 节点处理删除头节点。
- 相交链表（LC 160）：两指针走完自己的链表后切到对方链表，相遇点即交点。
- 回文链表（LC 234）：快慢指针找中点 + 反转后半段比较。
- 排序链表（LC 148）：归并排序（找中点断开 + 合并），O(n log n)。
- **LRU 缓存（LC 146）**：哈希表 + 双向链表，见操作系统题库 7.5 —— **后端面试出现频率极高**。

---

## 五、栈与队列

### 13. 有效的括号（LC 20）
```java
public boolean isValid(String s) {
    Deque<Character> st = new ArrayDeque<>();
    for (char c : s.toCharArray()) {
        if (c == '(') st.push(')');
        else if (c == '[') st.push(']');
        else if (c == '{') st.push('}');
        else if (st.isEmpty() || st.pop() != c) return false;
    }
    return st.isEmpty();
}
```

### 14. 单调栈：每日温度（LC 739）/ 柱状图中最大矩形（LC 84）
- 单调栈用于"下一个更大 / 更小元素"。栈里存下标，保持单调递减（找下一个更大）。
```java
public int[] dailyTemperatures(int[] t) {
    int[] res = new int[t.length];
    Deque<Integer> st = new ArrayDeque<>();
    for (int i = 0; i < t.length; i++) {
        while (!st.isEmpty() && t[i] > t[st.peek()]) {
            int j = st.pop();
            res[j] = i - j;                              // i 是 j 右边第一个更高的
        }
        st.push(i);
    }
    return res;
}
```

### 15. 最小栈（LC 155）/ 用栈实现队列（LC 232）
- 最小栈：辅助栈同步存当前最小值。
- 两个栈实现队列：入队压 in 栈，出队时 out 栈为空才把 in 全部倒过去（均摊 O(1)）。

### 16. 滑动窗口最大值（LC 239）——单调队列
```java
public int[] maxSlidingWindow(int[] nums, int k) {
    int[] res = new int[nums.length - k + 1];
    Deque<Integer> dq = new ArrayDeque<>();              // 存下标，对应值单调递减
    for (int i = 0; i < nums.length; i++) {
        while (!dq.isEmpty() && dq.peekFirst() <= i - k) dq.pollFirst();      // 移出窗口
        while (!dq.isEmpty() && nums[dq.peekLast()] <= nums[i]) dq.pollLast(); // 比当前小的永远不会是最大值
        dq.offerLast(i);
        if (i >= k - 1) res[i - k + 1] = nums[dq.peekFirst()];
    }
    return res;
}
```

---

## 六、二分查找

### 二分模板（左闭右开，找第一个 ≥ target 的位置）
```java
int lowerBound(int[] a, int target) {
    int l = 0, r = a.length;                             // [l, r)
    while (l < r) {
        int mid = l + (r - l) / 2;                       // 防溢出
        if (a[mid] < target) l = mid + 1;
        else r = mid;
    }
    return l;                                            // 不存在时返回 a.length
}
```
- 找最后一个 ≤ target：`lowerBound(target + 1) - 1`。

### 17. 搜索旋转排序数组（LC 33）
- 每次二分，`mid` 的某一半一定有序，判断 target 是否在有序的那一半。
```java
public int search(int[] a, int t) {
    int l = 0, r = a.length - 1;
    while (l <= r) {
        int m = (l + r) >>> 1;
        if (a[m] == t) return m;
        if (a[l] <= a[m]) {                              // 左半有序
            if (a[l] <= t && t < a[m]) r = m - 1; else l = m + 1;
        } else {                                         // 右半有序
            if (a[m] < t && t <= a[r]) l = m + 1; else r = m - 1;
        }
    }
    return -1;
}
```

### 18. 其他二分
- 在排序数组中查找元素的第一个和最后一个位置（LC 34）：两次 lowerBound。
- 寻找峰值（LC 162）、搜索二维矩阵（LC 74 / 240）。
- **二分答案**：x 的平方根（LC 69）、Koko 吃香蕉（LC 875）、分割数组最大值（LC 410）—— 答案有单调性时二分答案再验证。

---

## 七、树

### 19. 二叉树遍历（前中后序递归 + 迭代、层序）——必须熟练
```java
// 中序迭代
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

// 层序（LC 102）
public List<List<Integer>> levelOrder(TreeNode root) {
    List<List<Integer>> res = new ArrayList<>();
    if (root == null) return res;
    Queue<TreeNode> q = new ArrayDeque<>();
    q.offer(root);
    while (!q.isEmpty()) {
        int size = q.size();                             // 当前层节点数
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
- 变种：锯齿形层序（LC 103）、右视图（LC 199）、每层最大值。

### 20. 树的递归套路：最大深度、直径、路径和
```java
// 二叉树的直径（LC 543）：后序遍历，返回深度的同时更新全局答案
int diameter = 0;
public int diameterOfBinaryTree(TreeNode root) { depth(root); return diameter; }
private int depth(TreeNode n) {
    if (n == null) return 0;
    int l = depth(n.left), r = depth(n.right);
    diameter = Math.max(diameter, l + r);
    return Math.max(l, r) + 1;
}
// 同样套路：二叉树最大路径和（LC 124）：返回 max(0, 子树贡献)，答案 = val + 左贡献 + 右贡献
```

### 21. 最近公共祖先（LC 236）
```java
public TreeNode lowestCommonAncestor(TreeNode root, TreeNode p, TreeNode q) {
    if (root == null || root == p || root == q) return root;
    TreeNode l = lowestCommonAncestor(root.left, p, q);
    TreeNode r = lowestCommonAncestor(root.right, p, q);
    if (l != null && r != null) return root;             // p、q 分别在两侧
    return l != null ? l : r;
}
```

### 22. 二叉搜索树
- 验证 BST（LC 98）：中序遍历严格递增，或递归传上下界（注意用 long 防止 Integer 边界）。
- BST 第 K 小（LC 230）：中序第 k 个。
- 有序数组转 BST（LC 108）、从前序与中序构造二叉树（LC 105，用哈希表存中序下标）。
- 序列化与反序列化二叉树（LC 297）：前序 + 空节点标记。

---

## 八、堆 / Top K

### 23. 数组中的第 K 个最大元素（LC 215）
- 方法 1：大小为 k 的**小顶堆**，O(n log k)，适合海量数据流。
- 方法 2：快速选择（partition），平均 O(n)；随机选择 pivot 避免退化。
```java
public int findKthLargest(int[] nums, int k) {
    PriorityQueue<Integer> pq = new PriorityQueue<>();   // 小顶堆，堆顶是第 k 大
    for (int x : nums) {
        pq.offer(x);
        if (pq.size() > k) pq.poll();
    }
    return pq.peek();
}
```
- 追问：**10 亿个数找 Top 100，内存放不下？** 分块读取 + 维护大小为 100 的小顶堆；或者按哈希分到多个文件，各自求 Top 100 再合并（MapReduce 思想）。这是后端面试经典的"海量数据题"。

### 24. 前 K 个高频元素（LC 347）
- HashMap 计数 + 小顶堆（按频次）保留 k 个；或桶排序 O(n)。

### 25. 数据流的中位数（LC 295）
- 大顶堆存较小的一半，小顶堆存较大的一半，保持大小差 ≤ 1。
```java
class MedianFinder {
    PriorityQueue<Integer> low = new PriorityQueue<>(Comparator.reverseOrder());   // 大顶堆
    PriorityQueue<Integer> high = new PriorityQueue<>();                            // 小顶堆
    public void addNum(int x) {
        low.offer(x);
        high.offer(low.poll());                          // 保证 low 的最大值 ≤ high 的最小值
        if (high.size() > low.size()) low.offer(high.poll());
    }
    public double findMedian() {
        return low.size() > high.size() ? low.peek() : (low.peek() + high.peek()) / 2.0;
    }
}
```

---

## 九、回溯

### 回溯模板
```java
void backtrack(路径, 选择列表) {
    if (满足结束条件) { 结果.add(new ArrayList<>(路径)); return; }
    for (选择 : 选择列表) {
        if (剪枝) continue;
        做选择;
        backtrack(路径, 选择列表);
        撤销选择;
    }
}
```

### 26. 全排列（LC 46）/ 子集（LC 78）/ 组合总和（LC 39）
```java
// 全排列
public List<List<Integer>> permute(int[] nums) {
    List<List<Integer>> res = new ArrayList<>();
    dfs(nums, new boolean[nums.length], new ArrayList<>(), res);
    return res;
}
private void dfs(int[] nums, boolean[] used, List<Integer> path, List<List<Integer>> res) {
    if (path.size() == nums.length) { res.add(new ArrayList<>(path)); return; }
    for (int i = 0; i < nums.length; i++) {
        if (used[i]) continue;
        used[i] = true; path.add(nums[i]);
        dfs(nums, used, path, res);
        used[i] = false; path.remove(path.size() - 1);
    }
}

// 子集：每个位置开始往后选，start 参数避免重复
private void subsets(int[] nums, int start, List<Integer> path, List<List<Integer>> res) {
    res.add(new ArrayList<>(path));
    for (int i = start; i < nums.length; i++) {
        path.add(nums[i]);
        subsets(nums, i + 1, path, res);
        path.remove(path.size() - 1);
    }
}
```
- 追问：有重复元素（LC 47 / 90）？先排序，同层跳过相同值：`if (i > start && nums[i] == nums[i-1]) continue;`。
- 其他：括号生成（LC 22）、N 皇后（LC 51）、单词搜索（LC 79）、电话号码字母组合（LC 17）。

---

## 十、图与 BFS / DFS

### 27. 岛屿数量（LC 200）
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
    g[i][j] = '0';                                       // 淹没，避免重复访问
    sink(g, i + 1, j); sink(g, i - 1, j); sink(g, i, j + 1); sink(g, i, j - 1);
}
```
- 追问：网格很大递归栈溢出？改用 BFS 队列；或并查集。

### 28. 课程表（LC 207 / 210）——拓扑排序
- 后端常见类比：任务依赖调度、Spring Bean 依赖、Maven 依赖的循环检测。
```java
public int[] findOrder(int n, int[][] pre) {
    List<List<Integer>> g = new ArrayList<>();
    for (int i = 0; i < n; i++) g.add(new ArrayList<>());
    int[] indeg = new int[n];
    for (int[] p : pre) { g.get(p[1]).add(p[0]); indeg[p[0]]++; }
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

### 29. 其他
- 腐烂的橘子（LC 994）：多源 BFS。
- 单词接龙（LC 127）：BFS 最短路径。
- 并查集：省份数量（LC 547）、冗余连接（LC 684）。
- 最短路：Dijkstra（堆优化）—— 一般不会要求手写，知道原理即可。

---

## 十一、动态规划

### DP 四步
1. **定义状态** `dp[i]` 的含义；2. **转移方程**；3. **初始值**；4. **遍历顺序**；最后考虑**空间优化**（滚动数组）。

### 30. 爬楼梯（LC 70）/ 打家劫舍（LC 198）
```java
public int rob(int[] nums) {
    int prev = 0, cur = 0;                               // dp[i] = max(dp[i-1], dp[i-2] + nums[i])
    for (int x : nums) { int t = Math.max(cur, prev + x); prev = cur; cur = t; }
    return cur;
}
```

### 31. 最大子数组和（LC 53）
```java
public int maxSubArray(int[] nums) {
    int cur = nums[0], best = nums[0];
    for (int i = 1; i < nums.length; i++) {
        cur = Math.max(nums[i], cur + nums[i]);          // 要么接上前面，要么重新开始
        best = Math.max(best, cur);
    }
    return best;
}
```

### 32. 最长递增子序列（LC 300）
- O(n²)：`dp[i] = max(dp[j] + 1), j < i 且 nums[j] < nums[i]`。
- O(n log n)：`tails[k]` = 长度为 k+1 的递增子序列的最小结尾，二分替换。
```java
public int lengthOfLIS(int[] nums) {
    int[] tails = new int[nums.length];
    int size = 0;
    for (int x : nums) {
        int l = 0, r = size;
        while (l < r) { int m = (l + r) >>> 1; if (tails[m] < x) l = m + 1; else r = m; }
        tails[l] = x;
        if (l == size) size++;
    }
    return size;
}
```

### 33. 背包问题
- **0-1 背包**：分割等和子集（LC 416）。一维 dp **倒序**遍历容量（每个物品只用一次）。
- **完全背包**：零钱兑换（LC 322）、完全平方数（LC 279）。一维 dp **正序**遍历容量。
```java
// 零钱兑换：最少硬币数
public int coinChange(int[] coins, int amount) {
    int[] dp = new int[amount + 1];
    Arrays.fill(dp, amount + 1);                         // 不可能的大值
    dp[0] = 0;
    for (int c : coins)
        for (int v = c; v <= amount; v++)                // 正序：每种硬币可用无限次
            dp[v] = Math.min(dp[v], dp[v - c] + 1);
    return dp[amount] > amount ? -1 : dp[amount];
}

// 分割等和子集：0-1 背包
public boolean canPartition(int[] nums) {
    int sum = Arrays.stream(nums).sum();
    if (sum % 2 == 1) return false;
    boolean[] dp = new boolean[sum / 2 + 1];
    dp[0] = true;
    for (int x : nums)
        for (int v = sum / 2; v >= x; v--)               // 倒序：每个数只用一次
            dp[v] |= dp[v - x];
    return dp[sum / 2];
}
```

### 34. 二维 DP：最长公共子序列（LC 1143）/ 编辑距离（LC 72）
```java
public int minDistance(String a, String b) {
    int m = a.length(), n = b.length();
    int[][] dp = new int[m + 1][n + 1];                  // dp[i][j]：a 前 i 个变成 b 前 j 个的最少操作
    for (int i = 0; i <= m; i++) dp[i][0] = i;
    for (int j = 0; j <= n; j++) dp[0][j] = j;
    for (int i = 1; i <= m; i++)
        for (int j = 1; j <= n; j++)
            dp[i][j] = a.charAt(i - 1) == b.charAt(j - 1)
                    ? dp[i - 1][j - 1]
                    : 1 + Math.min(dp[i - 1][j - 1], Math.min(dp[i - 1][j], dp[i][j - 1]));   // 替换、删除、插入
    return dp[m][n];
}
```

### 35. 股票系列（LC 121 / 122 / 309）
- 121（一次交易）：记录历史最低价。
- 122（不限次数）：所有上涨都吃到。
- 状态机 DP：`hold`、`sold`、`cooldown` 三个状态转移。

### 36. 其他高频 DP
- 不同路径（LC 62）、最小路径和（LC 64）、单词拆分（LC 139）、最长回文子串（LC 5，中心扩展更简单）、乘积最大子数组（LC 152，同时维护最大和最小）。

---

## 十二、排序（手写必会）

### 37. 快速排序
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

### 38. 归并排序（稳定，链表排序 / 逆序对 / 外部排序）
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

### 39. 排序算法对比
| 算法 | 平均 | 最坏 | 空间 | 稳定 |
|---|---|---|---|---|
| 快排 | O(n log n) | O(n²) | O(log n) | 否 |
| 归并 | O(n log n) | O(n log n) | O(n) | 是 |
| 堆排 | O(n log n) | O(n log n) | O(1) | 否 |
| 插入 | O(n²) | O(n²) | O(1) | 是（小数组快） |
| 计数 / 桶 / 基数 | O(n + k) | | O(n + k) | 是 |
- **追问：`Arrays.sort` 用的什么？** 基本类型：双轴快排（Dual-Pivot Quicksort），小数组用插入排序；对象类型：**TimSort**（归并 + 插入，稳定，对部分有序数据很快）。为什么对象要稳定？对象可能按多个字段先后排序，需要保持之前的相对顺序。

---

## 十三、海量数据与系统类算法题（后端特有）

| 题目 | 思路 |
|---|---|
| 10 亿个整数找 Top K | 小顶堆；或哈希分片后各自 Top K 再归并 |
| 两个 50 亿 URL 的大文件找共同 URL（内存 4GB） | 按 `hash(url) % 1000` 分别切成 1000 个小文件，对应编号的小文件用 HashSet 求交集；允许误差用布隆过滤器 |
| 40 亿个 QQ 号判断是否存在（内存 1GB） | Bitmap：2^32 bit = 512MB |
| 找出 10 亿数据中出现频率最高的 100 个词 | 哈希分片 → 每个分片 HashMap 计数 → 各自 Top 100 → 归并 |
| 海量数据排序（内存放不下） | 外部排序：分块排序写临时文件 + 多路归并（小顶堆） |
| 求中位数（数据放不下） | 按二进制高位分桶计数，确定中位数所在的桶，再在桶内找 |
| 实现限流器 | 令牌桶 / 滑动窗口（见 Redis 题库 6.8） |
| 实现 LRU / LFU | 哈希 + 双向链表；LFU 用哈希 + 频次到双向链表的映射 |
| 一致性哈希 | TreeMap 存虚拟节点，`ceilingEntry(hash)` 找顺时针第一个节点 |
| 生成不重复的短码 | 自增 ID + 62 进制 + 混淆（见系统设计题 1） |

### 40. 一致性哈希实现
```java
public class ConsistentHash<T> {
    private final TreeMap<Long, T> ring = new TreeMap<>();
    private final int virtualNodes;

    public ConsistentHash(Collection<T> nodes, int virtualNodes) {
        this.virtualNodes = virtualNodes;
        nodes.forEach(this::add);
    }

    public void add(T node) {
        for (int i = 0; i < virtualNodes; i++) ring.put(hash(node + "#" + i), node);   // 虚拟节点让数据更均匀
    }

    public void remove(T node) {
        for (int i = 0; i < virtualNodes; i++) ring.remove(hash(node + "#" + i));
    }

    public T get(String key) {
        if (ring.isEmpty()) return null;
        Map.Entry<Long, T> e = ring.ceilingEntry(hash(key));           // 顺时针第一个节点
        return e != null ? e.getValue() : ring.firstEntry().getValue(); // 超过最大值则回到环首
    }

    private static long hash(String s) {                                // FNV-1a，比 String.hashCode 分布更均匀
        long h = 0xcbf29ce484222325L;
        for (byte b : s.getBytes(StandardCharsets.UTF_8)) { h ^= b; h *= 0x100000001b3L; }
        return h & Long.MAX_VALUE;
    }
}
```

### 41. 外部排序：多路归并
```java
/** 已经分块排序好的 k 个文件，归并成一个有序文件 */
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

## 十四、多线程手写题（后端特有，见并发题库）
- 三个线程交替打印 ABC（并发题库 7.4）
- 生产者消费者 / 手写阻塞队列（并发题库 7.5）
- 手写线程池（核心：工作线程循环从阻塞队列取任务）
- 手写单例 DCL（设计模式题库 7.1）
- 手写简易令牌桶、手写 LRU

---

## 十五、刷题路线（4 周）
| 周 | 内容 | 题量 |
|---|---|---|
| 第 1 周 | 数组、哈希、双指针、滑动窗口、链表 | 25 |
| 第 2 周 | 栈、队列、二分、树（遍历和递归套路） | 25 |
| 第 3 周 | 堆、回溯、图（BFS / DFS / 拓扑） | 20 |
| 第 4 周 | 动态规划、排序手写、海量数据题、多线程手写题 | 25 |
- 每道题限时 20 分钟，想不出看题解，**隔 3 天重写一遍**；面试前一周只复习做过的题，重点是能讲清思路和复杂度。
