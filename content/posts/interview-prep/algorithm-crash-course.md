---
title: "Java 算法笔试急救速成：题型判断、核心模板与经典题解"
date: 2026-12-09
order: 519
summary: "零刷题基础的临考指南：答题流程、Java ACM 输入模板、哈希/滑窗/DFS/BFS/贪心/DP 核心套路与经典题完整思路"
kind: guide
interview: false
---

> **先别试图一下午学完所有算法。** 笔试的目标是尽可能拿到确定的分：先读懂输入输出、先做能做的题、用熟悉的模板解决常见题，再检查边界。本文按「识别信号 → 套模板 → 做代表题」组织；想系统刷更多题，继续看[算法高频题完整指南](/posts/interview-prep/algorithm/)。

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

## 二、Java ACM 输入输出模板

笔试若给的是 `Main` 程序（ACM 模式），类名必须是 `Main`，不要写 `package`。这个模板按空白字符切分 token，适用于整数、单词等常见输入；若题目要求保留一整行（行内包含空格），改用 `BufferedReader.readLine()` 读取该行。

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

## 三、五个最常用的数组套路

### 1. 哈希表：两数之和

**题意：** 找到两个不同下标，使 `nums[i] + nums[j] == target`。暴力枚举是 `O(n²)`；把已见过的数和下标存起来，就能一次扫描完成。

```java
static int[] twoSum(int[] nums, int target) {
    Map<Long, Integer> index = new HashMap<>();
    for (int i = 0; i < nums.length; i++) {
        long need = (long) target - nums[i];
        if (index.containsKey(need)) {
            return new int[]{index.get(need), i};
        }
        index.put((long) nums[i], i);
    }
    return new int[0]; // 题目保证有解时不会走到这里
}
```

**关键点：** 先查再放，避免同一个元素被使用两次。时间 `O(n)`，空间 `O(n)`。

### 2. 滑动窗口：无重复字符的最长子串

**题意：** 找最长的、没有重复字符的连续子串。右指针不断扩张；字符重复时，把左边界移到上次出现位置之后。

```java
static int lengthOfLongestSubstring(String s) {
    int[] last = new int[Character.MAX_VALUE + 1];
    Arrays.fill(last, -1);
    int left = 0, best = 0;
    for (int right = 0; right < s.length(); right++) {
        char c = s.charAt(right);
        left = Math.max(left, last[c] + 1);
        last[c] = right;
        best = Math.max(best, right - left + 1);
    }
    return best;
}
```

每个字符只处理常数次，时间 `O(n)`；此写法按 Java `char`（UTF-16 代码单元）处理，常见英文/数字输入可直接使用。

### 3. 前缀和 + 哈希：和为 K 的子数组个数

设当前位置前缀和为 `sum`。若之前出现过 `sum - k`，两者之间的子数组和就是 `k`。**有负数时也成立**，而普通滑窗通常不成立。

```java
static long subarraySum(int[] nums, long k) {
    Map<Long, Long> count = new HashMap<>();
    count.put(0L, 1L);
    long sum = 0, answer = 0;
    for (int x : nums) {
        sum += x;
        answer += count.getOrDefault(sum - k, 0L);
        count.put(sum, count.getOrDefault(sum, 0L) + 1);
    }
    return answer;
}
```

时间、空间都是 `O(n)`。答案可能很多，使用 `long` 计数。

### 4. 二分查找：第一个大于等于 target 的位置

适用于**升序数组**。区间使用左闭右开 `[left, right)`：若 `nums[mid] < target`，答案只能在右侧。

```java
static int lowerBound(int[] nums, int target) {
    int left = 0, right = nums.length;
    while (left < right) {
        int mid = left + (right - left) / 2;
        if (nums[mid] < target) left = mid + 1;
        else right = mid;
    }
    return left; // 可等于 nums.length，表示所有元素都小于 target
}
```

时间 `O(log n)`。如果题目要判断是否存在，再检查 `left < nums.length && nums[left] == target`。

### 5. 区间贪心：合并重叠区间

先按起点排序；维护当前合并区间。新区间起点不超过当前终点就合并，否则结算当前区间并开始新区间。以下按**闭区间**处理，因此端点相接也算重叠。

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

排序 `O(n log n)`；不要用 `a[0] - b[0]` 写比较器，以免整数溢出。

## 四、DFS / BFS：网格与最短路

### DFS 经典题：岛屿数量

遍历网格，遇到陆地就发现一个新岛屿，再用 DFS 把这块连通的陆地全部标记为已访问。下面用显式栈，避免大网格递归过深导致栈溢出。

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

每个格子最多访问一次，时间 `O(rows × cols)`。如果题目不允许修改输入，就另建 `boolean[][] visited`。

### BFS 经典题：网格最短路

**题意约定：** `0` 可走、`1` 是墙，从左上到右下，每次上下左右走一格，返回最少步数；不可达返回 `-1`。无权图找最少步数优先 BFS，因为它按距离一层层扩展。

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

时间、空间都是 `O(rows × cols)`。若题目把起点算作第 1 步，按题意在返回时加 `1`；先看清它问的是“边数”还是“经过的格子数”。

## 五、动态规划 DP：先定义状态，再写转移

每道 DP 题写代码前先回答四个问题：

1. `dp[i]` 表示什么？
2. 最后一步从哪些状态转移过来？
3. 初始值是什么？
4. 计算顺序能否保证依赖已经算好？

### 经典题：打家劫舍

不能偷相邻房屋，求最多金额。令 `prev2` 是前 `i-2` 间的最优值，`prev1` 是前 `i-1` 间的最优值：第 `i` 间要么不偷（`prev1`），要么偷（`prev2 + 当前金额`）。

```java
static long rob(int[] nums) {
    long prev2 = 0, prev1 = 0;
    for (int money : nums) {
        long current = Math.max(prev1, prev2 + money);
        prev2 = prev1;
        prev1 = current;
    }
    return prev1;
}
```

时间 `O(n)`，空间 `O(1)`。这段代码默认金额非负；题目若允许负数且必须至少选一间，需要重新定义初始状态。

### 经典题：零钱兑换（最少硬币数）

每种硬币可重复使用。令 `dp[x]` 表示凑出金额 `x` 的最少硬币数；尝试最后使用的每种硬币 `coin`，转移为 `dp[x - coin] + 1`。

```java
static int coinChange(int[] coins, int amount) {
    int impossible = amount + 1;
    int[] dp = new int[amount + 1];
    Arrays.fill(dp, impossible);
    dp[0] = 0;
    for (int x = 1; x <= amount; x++) {
        for (int coin : coins) {
            if (coin <= x && dp[x - coin] != impossible) {
                dp[x] = Math.min(dp[x], dp[x - coin] + 1);
            }
        }
    }
    return dp[amount] == impossible ? -1 : dp[amount];
}
```

时间 `O(amount × coins.length)`，空间 `O(amount)`。若改成 **0/1 背包**（每件物品只能用一次），一维容量循环通常要从大到小；完全背包则通常从小到大，循环方向是高频考点。

### 一眼识别：最大子数组和

以 `current` 表示“必须以当前位置结尾”的最大和：要么从前一个最优连续段延续，要么从当前元素重新开始。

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

时间 `O(n)`，空间 `O(1)`。题目保证数组非空；如果可能为空，先按题意定义空数组答案。

## 六、考场最后速记

- **哈希**：先查需要的值，再记录当前值；计数用 `getOrDefault`。
- **窗口**：扩右、修复条件、更新答案；左边界只向右走。
- **前缀和**：区间和 `prefix[right] - prefix[left]`；和为 K 统计 `prefix - K`。
- **DFS**：访问标记要及时做，防止重复入栈/递归；大数据网格用迭代栈。
- **BFS**：入队时标记已访问；无权最短路用队列，不能随便换成 DFS。
- **贪心**：先排序，再说明局部选择为何安全；不是“看起来合理”就一定正确。
- **DP**：状态含义、转移、初值、顺序四件事写在草稿上。
- **Java**：结果/累加可能溢出就用 `long`；大输入不用 `Scanner`；比较器避免减法。
- **时间不够**：先保证输入输出、基础边界和一两个简单题正确；不要在一道难题上耗完整场。

更多题型和进阶题解见[算法高频题：分类模板 + 高频题 + Java 实现](/posts/interview-prep/algorithm/)，机考专题见[华为 OD 50 题清单](/posts/huawei-od/checklist-50/)。
