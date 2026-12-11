---
title: "算法笔试基础 1–10 题解：题目、思路与 Java 答案"
date: 2026-12-03
order: 6
summary: "基础 1–10 的题意摘要、解题思路、完整 Java ACM 代码、复杂度与易错点，代码已编译并跑样例验证"
kind: qa
interview: false
---

> 社区题号非官方，仅用于搜索定位。下面题意按搜索关键词核对过，代码均为 ACM 模式完整 `Main` 类（ACM 模式的判题系统直接粘贴可跑）；核心代码模式只保留函数体、`return` 结果即可。
>
> 刷题顺序见 [50 题刷题清单](/posts/algorithm-exam/checklist-50/)，答题方法见 [急救速成 · 怎么应对算法笔试](/posts/algorithm-exam/crash-course/)。

## 通用读入模板（ACM 模式）

```java
BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
StringTokenizer st;
String next() throws IOException {
    while (st == null || !st.hasMoreTokens()) st = new StringTokenizer(br.readLine());
    return st.nextToken();
}
```

要点：`BufferedReader` 扛大输入，`StringTokenizer` 拆空白，`StringBuilder` 拼输出；`int` 求和先想一遍会不会爆，能上 `long` 就上。

---

## 1｜300 出租车计费（靠谱的车）

**题意**：计费表跳过所有含数字 4 的数（23→25，39→50，399→500）。给表面读数 N（1≤N≤888888888），求实际费用。

**思路**：跳过 4 后，本质上就是**九进制**表示：十进制数字 0-3 原样、5-9 减 1 映射到 0-8，按位权 9^k 累加。

```java
import java.io.BufferedReader;
import java.io.InputStreamReader;

public class Main {
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        String s = br.readLine().trim();
        long ans = 0, p = 1;
        for (int i = s.length() - 1; i >= 0; i--) {
            int d = s.charAt(i) - '0';
            if (d > 4) d--;        // 5..9 映射到 4..8，即跳过数字 4
            ans += d * p;
            p *= 9;
        }
        System.out.println(ans);
    }
}
```

**复杂度**：O(log N) 时间，O(1) 空间。
**易错**：别写成「把 4 替换掉了事」；表面读数本身不含 4；`p *= 9` 用 long。

---

## 2｜310 分割数组的最大差值

**题意**：数组切一刀成两个非空子数组，最大化两部分和的差的绝对值。n≤1e5，元素是 4 字节整数。

**思路**：总和 S，左前缀和 L，差值 = |S − 2L|。遍历切点 n−1 个即可。

```java
import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        StringTokenizer st = new StringTokenizer(br.readLine());
        int n = Integer.parseInt(st.nextToken());
        st = new StringTokenizer(br.readLine());
        long[] a = new long[n];
        long sum = 0;
        for (int i = 0; i < n; i++) {
            a[i] = Long.parseLong(st.nextToken());
            sum += a[i];
        }
        long left = 0, ans = 0;
        for (int i = 0; i < n - 1; i++) {   // 右数组至少留 1 个元素
            left += a[i];
            ans = Math.max(ans, Math.abs(sum - 2 * left));
        }
        System.out.println(ans);
    }
}
```

**复杂度**：O(n) 时间，O(n) 空间。
**易错**：`sum` 和 `left` 必须 long（1e5 × 2^31 会爆 int）；切点不能取到 n。

---

## 3｜371 增强的 strstr

**题意**：源串 hay 中找模式串 pat 首次出现的位置（0-based，找不到 −1）。pat 里 `[abc]` 表示该位置匹配 a/b/c 任一字符，可选段可出现多次、不嵌套；hay 不含 `[]`。长度 1~100。

**思路**：先把 pat 解析成「槽位数组」，每个槽位是一个可匹配字符集合（普通字符 = 单元素集合）；再在 hay 上滑窗逐位比对。

```java
import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        String[] in = br.readLine().trim().split("\\s+");
        String hay = in[0], pat = in[1];

        List<boolean[]> slots = new ArrayList<>();
        for (int i = 0; i < pat.length(); ) {
            boolean[] ok = new boolean[256];
            if (pat.charAt(i) == '[') {
                int j = pat.indexOf(']', i + 1);
                for (int k = i + 1; k < j; k++) ok[pat.charAt(k)] = true;
                i = j + 1;
            } else {
                ok[pat.charAt(i)] = true;
                i++;
            }
            slots.add(ok);
        }
        int m = slots.size();
        int ans = -1;
        for (int start = 0; start + m <= hay.length(); start++) {
            boolean match = true;
            for (int j = 0; j < m; j++) {
                if (!slots.get(j)[hay.charAt(start + j)]) { match = false; break; }
            }
            if (match) { ans = start; break; }
        }
        System.out.println(ans);
    }
}
```

**复杂度**：O(|hay| × m)（m 为槽位数），长度仅 100，暴力足够。
**易错**：`[abc]` 占 **1 个槽位**不是 3 个；网上的一些题解把 `needle = inputs` 写错了，应该是 `inputs[1]`。

---

## 4｜397 最长子字符串的长度（字符成环找偶数）

**⚠️ 这题有两个版本，考场上看清题面里统计的是 `'o'` 还是 `'l'/'o'/'x'`。**

### 4A 版本一：只要求 `'o'` 出现偶数次

**思路**：整串 o 为偶数 → 答案就是 n；为奇数 → 从环里删掉任意一个 o，剩下 n−1 个连续字符必然满足条件。

```java
import java.io.BufferedReader;
import java.io.InputStreamReader;

public class Main {
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        String s = br.readLine().trim();
        int cnt = 0;
        for (int i = 0; i < s.length(); i++) if (s.charAt(i) == 'o') cnt++;
        System.out.println((cnt & 1) == 0 ? s.length() : s.length() - 1);
    }
}
```

### 4B 版本二：`l`、`o`、`x` 都要出现偶数次

**思路**：破环为 `s+s`；用 3 位状态压缩记录前缀中 l/o/x 的奇偶性（8 种状态）。两个前缀状态相同 → 中间子串三个字符都是偶数次。用 8 个队列维护每个状态最早出现的位置，窗口长度 ≤ n。

```java
import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        String s = br.readLine().trim();
        int n = s.length();
        @SuppressWarnings("unchecked")
        ArrayDeque<Integer>[] pos = new ArrayDeque[8];
        for (int i = 0; i < 8; i++) pos[i] = new ArrayDeque<>();
        pos[0].add(0);                       // 长度为 0 的前缀
        int state = 0, ans = 0;
        for (int j = 0; j < 2 * n; j++) {
            char c = s.charAt(j % n);
            if (c == 'l') state ^= 1;
            else if (c == 'o') state ^= 2;
            else if (c == 'x') state ^= 4;
            int idx = j + 1;
            ArrayDeque<Integer> dq = pos[state];
            while (!dq.isEmpty() && dq.peekFirst() < idx - n) dq.pollFirst();
            if (!dq.isEmpty()) ans = Math.max(ans, idx - dq.peekFirst());
            dq.add(idx);
        }
        System.out.println(ans);
    }
}
```

**复杂度**：O(n) 时间，O(n) 空间（n≤5e5）。
**易错**：窗口不能超过 n（否则同一段字符被算两遍）；示例 `looxdolx` 答案是 7，`bcbcbc` 是 6。

---

## 5｜412 学生排名 / 智能成绩表

**题意**：n 个学生、m 门课；最后给一个排名科目名，存在则按该科成绩降序，不存在则按总分降序；同分按姓名字典序。输出名字序列。

**思路**：把科目名映射到下标，排序时用一个 `col` 变量切换比较字段，比较器里统一处理同分字典序。

```java
import java.io.*;
import java.util.*;

public class Main {
    static class Stu {
        String name;
        int[] score;
        int total;
    }
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        StringTokenizer st = new StringTokenizer(br.readLine());
        int n = Integer.parseInt(st.nextToken());
        int m = Integer.parseInt(st.nextToken());
        String[] subj = br.readLine().trim().split("\\s+");
        Map<String, Integer> idx = new HashMap<>();
        for (int i = 0; i < m; i++) idx.put(subj[i], i);

        Stu[] a = new Stu[n];
        for (int i = 0; i < n; i++) {
            st = new StringTokenizer(br.readLine());
            Stu s = new Stu();
            s.name = st.nextToken();
            s.score = new int[m];
            for (int j = 0; j < m; j++) {
                s.score[j] = Integer.parseInt(st.nextToken());
                s.total += s.score[j];
            }
            a[i] = s;
        }
        String key = br.readLine().trim();
        Integer k = idx.get(key);
        final int col = (k == null ? -1 : k);
        Arrays.sort(a, (x, y) -> {
            int d = (col == -1 ? y.total - x.total : y.score[col] - x.score[col]);
            return d != 0 ? d : x.name.compareTo(y.name);
        });
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < n; i++) {
            if (i > 0) sb.append(' ');
            sb.append(a[i].name);
        }
        System.out.println(sb);
    }
}
```

**复杂度**：O(n log n) 时间，O(n·m) 空间。
**易错**：`zongfen` 这类不存在的科目名走总分分支；比较器必须写「同分按姓名」，别漏。

---

## 6｜423 项目排期（最快完成所有工作的天数）

**题意**：M 个任务（M<30）、N 个员工（N<10），每个任务一人独立完成，求最短完工天数。第一行工作量可能用空格或逗号分隔。

**思路**：最小化最大负载 → **二分答案 + 回溯验证**。任务降序放，验证时把任务逐个塞进 N 个桶，跳过相同负载的桶（对称性剪枝），空桶只试第一个。

```java
import java.io.*;
import java.util.*;

public class Main {
    static int[] task;
    static int n;

    static boolean can(int limit) { return dfs(0, new int[n], limit); }

    static boolean dfs(int i, int[] load, int limit) {
        if (i == task.length) return true;
        int t = task[i];
        Set<Integer> tried = new HashSet<>();
        for (int j = 0; j < n; j++) {
            if (load[j] + t > limit) continue;
            if (!tried.add(load[j])) continue;     // 负载相同的桶等价（含空桶），只试一个
            load[j] += t;
            if (dfs(i + 1, load, limit)) return true;
            load[j] -= t;
        }
        return false;
    }

    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        String[] parts = br.readLine().trim().split("[,\\s]+");
        int[] a = new int[parts.length];
        int sum = 0, max = 0;
        for (int i = 0; i < parts.length; i++) {
            a[i] = Integer.parseInt(parts[i]);
            sum += a[i];
            max = Math.max(max, a[i]);
        }
        n = Integer.parseInt(br.readLine().trim());
        Arrays.sort(a);
        task = new int[a.length];
        for (int i = 0, j = a.length - 1; i < a.length; i++, j--) task[i] = a[j];
        int l = Math.max(max, (sum + n - 1) / n), r = sum;
        while (l < r) {
            int mid = (l + r) >>> 1;
            if (can(mid)) r = mid; else l = mid + 1;
        }
        System.out.println(l);
    }
}
```

**复杂度**：二分 O(log sum) 轮，每轮回溯最坏指数级，但 M<30 加剪枝可通过。
**易错**：输入分隔符要同时兼容空格和逗号；下界是 `max(最大单任务, ceil(sum/n))`，不是单纯 sum/n。

---

## 7｜428 连续字母长度

**题意**：大写字母串，对每个字母只取它**最长的一段连续出现长度**，把这些长度降序排，求第 k 大；不足 k 个输出 −1。

**思路**：线性扫描更新每个字母的 max run，收集非零值排序取第 k 个。

```java
import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        String s = br.readLine().trim();
        int k = Integer.parseInt(br.readLine().trim());
        int[] best = new int[26];
        int cur = 1;
        for (int i = 1; i <= s.length(); i++) {
            if (i < s.length() && s.charAt(i) == s.charAt(i - 1)) {
                cur++;
            } else {
                int id = s.charAt(i - 1) - 'A';
                best[id] = Math.max(best[id], cur);
                cur = 1;
            }
        }
        List<Integer> v = new ArrayList<>();
        for (int x : best) if (x > 0) v.add(x);
        if (k > v.size()) { System.out.println(-1); return; }
        v.sort(Comparator.reverseOrder());
        System.out.println(v.get(k - 1));
    }
}
```

**复杂度**：O(|s| + 26 log 26) 时间，O(1) 额外空间。
**易错**：同一字母的短段**不参与**排序（`AAAAHHHBBCDHHHH` k=3 答案是 2，不是 1）；k 超界输出 −1。

---

## 8｜451 手机 App 防沉迷系统

**题意**：按顺序注册 N 个 App（名称、优先级 1~5、起止时间 HH:MM）。区间左闭右开 `[start, end)`，start≥end 注册失败。新 App 与已注册区间冲突时：优先级更高 → 注销旧的；优先级 ≤ 旧的 → 新 App 注册失败。最后查询时间点，输出生效的 App 名或 `NA`。

**思路**：暴力模拟注册过程（N≤100）。注册新 App 时先扫全部已注册项：若冲突且对方优先级 ≥ 自己 → 直接失败；否则记下要注销的。确认能注册后再统一删除、加入。查询时找覆盖该时刻且优先级最高的。

```java
import java.io.*;
import java.util.*;

public class Main {
    static class App {
        String name;
        int pri, s, e;
        App(String name, int pri, int s, int e) {
            this.name = name; this.pri = pri; this.s = s; this.e = e;
        }
        boolean overlap(App o) { return s < o.e && o.s < e; }
    }
    static int min(String t) {
        String[] p = t.split(":");
        return Integer.parseInt(p[0]) * 60 + Integer.parseInt(p[1]);
    }
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        int n = Integer.parseInt(br.readLine().trim());
        List<App> reg = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            StringTokenizer st = new StringTokenizer(br.readLine());
            String name = st.nextToken();
            int pri = Integer.parseInt(st.nextToken());
            int s = min(st.nextToken());
            int e = min(st.nextToken());
            if (s >= e) continue;
            App cur = new App(name, pri, s, e);
            boolean blocked = false;
            List<App> kill = new ArrayList<>();
            for (App a : reg) {
                if (a.overlap(cur)) {
                    if (a.pri >= pri) { blocked = true; break; }
                    kill.add(a);
                }
            }
            if (blocked) continue;
            reg.removeAll(kill);
            reg.add(cur);
        }
        int q = min(br.readLine().trim());
        App best = null;
        for (App a : reg) {
            if (a.s <= q && q < a.e && (best == null || a.pri > best.pri)) best = a;
        }
        System.out.println(best == null ? "NA" : best.name);
    }
}
```

**复杂度**：O(N²) 时间，O(N) 空间。
**易错**：结束时刻**不**包含；同优先级后注册的直接失败；「先确认能注册再注销旧的」——不能在扫描途中就删。

---

## 9｜460 模拟目录管理功能

**题意**：命令序列，支持 `mkdir x`、`cd x`、`cd ..`、`pwd`。目录名仅小写字母、≤10 字符，只支持单级路径；无效命令忽略。根目录初始为 `/`。**只输出最后一条命令的运行结果**（只有 pwd 有输出）。

**思路**：目录树节点（父指针 + 子目录 Map），维护当前节点；pwd 沿父链回溯拼路径。

```java
import java.io.*;
import java.util.*;

public class Main {
    static class Node {
        String name;
        Node parent;
        Map<String, Node> children = new HashMap<>();
        Node(String name, Node parent) { this.name = name; this.parent = parent; }
    }
    static boolean valid(String s) {
        if (s.length() < 1 || s.length() > 10) return false;
        for (int i = 0; i < s.length(); i++)
            if (s.charAt(i) < 'a' || s.charAt(i) > 'z') return false;
        return true;
    }
    static String pwd(Node cur) {
        LinkedList<String> path = new LinkedList<>();
        for (Node p = cur; p.parent != null; p = p.parent) path.addFirst(p.name);
        if (path.isEmpty()) return "/";
        return "/" + String.join("/", path) + "/";
    }
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        Node root = new Node("", null);
        Node cur = root;
        String out = "", line;
        while ((line = br.readLine()) != null) {
            line = line.trim();
            if (line.isEmpty()) continue;
            out = "";
            String[] p = line.split("\\s+");
            if (p[0].equals("pwd") && p.length == 1) {
                out = pwd(cur);
            } else if (p[0].equals("mkdir") && p.length == 2 && valid(p[1])) {
                cur.children.putIfAbsent(p[1], new Node(p[1], cur));
            } else if (p[0].equals("cd") && p.length == 2) {
                if (p[1].equals("..")) {
                    if (cur.parent != null) cur = cur.parent;
                } else if (valid(p[1]) && cur.children.containsKey(p[1])) {
                    cur = cur.children.get(p[1]);
                }
            }
        }
        System.out.println(out);
    }
}
```

**复杂度**：O(命令数 × 路径深度)，命令行数 ≤100。
**易错**：路径形如 `/abc/`（结尾带斜杠），根目录是 `/`；`mkdir` 已存在时静默忽略；非法命令不报错只忽略。

---

## 10｜468 可以处理的最大任务数

**题意**：任务 i 可在 `[si, ei]` 任一天完成，一天只能做一个任务，求最多完成几个。n≤1e5，1≤si≤ei≤1e5。

**思路**：经典「最多会议数」贪心。按开始日排序，逐日推进：把所有 si≤day 的任务结束日塞进小根堆，弹掉 ei<day 的过期任务，堆非空就做结束最早的那个。

```java
import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        StringTokenizer st = new StringTokenizer(br.readLine());
        int n = Integer.parseInt(st.nextToken());
        int[][] t = new int[n][2];
        int maxE = 0;
        for (int i = 0; i < n; i++) {
            st = new StringTokenizer(br.readLine());
            t[i][0] = Integer.parseInt(st.nextToken());
            t[i][1] = Integer.parseInt(st.nextToken());
            maxE = Math.max(maxE, t[i][1]);
        }
        Arrays.sort(t, (a, b) -> a[0] != b[0] ? a[0] - b[0] : a[1] - b[1]);
        PriorityQueue<Integer> pq = new PriorityQueue<>();
        int p = 0, ans = 0;
        for (int day = 1; day <= maxE; day++) {
            while (p < n && t[p][0] <= day) pq.offer(t[p++][1]);
            while (!pq.isEmpty() && pq.peek() < day) pq.poll();
            if (!pq.isEmpty()) { pq.poll(); ans++; }
        }
        System.out.println(ans);
    }
}
```

**复杂度**：O((n + maxE) log n) 时间，O(n) 空间。
**易错**：任务是区间**任意一天**做，不是必须在 si；先清过期再选；`day` 从 1 起（si 最小为 1）。

---
