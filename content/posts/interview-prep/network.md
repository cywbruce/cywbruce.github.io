---
title: "计算机网络面试题库：原理 + 实验环境 + 场景排查 + Java 实现"
date: 2026-12-03
order: 410
summary: "三次握手四次挥手、TIME_WAIT/CLOSE_WAIT、拥塞控制、HTTP/2/3、TLS，线上网络排查"
kind: qa
---

> 结构：主问 → 追问 → 答案。重点：TCP、HTTP、HTTPS、DNS，以及线上网络问题排查。

---

## 一、分层模型

### 1. OSI 七层和 TCP/IP 四层？（初级）

**主问：** OSI 七层和 TCP/IP 四层？
| OSI | TCP/IP | 协议 / 设备 |
|---|---|---|
| 应用层、表示层、会话层 | 应用层 | HTTP、DNS、TLS、SMTP、FTP |
| 传输层 | 传输层 | TCP、UDP、QUIC（基于 UDP） |
| 网络层 | 网络层 | IP、ICMP、ARP（常归为链路层）、路由器 |
| 数据链路层、物理层 | 网络接口层 | 以太网、MAC、交换机 |
- **追问：在浏览器输入 URL 到页面显示发生了什么？**（必问）
  1. 解析 URL，检查 HSTS、浏览器缓存（强缓存命中直接返回）；
  2. **DNS 解析**：浏览器缓存 → 系统缓存（hosts）→ 本地 DNS 服务器递归 → 根 → 顶级域 → 权威 DNS；
  3. **TCP 三次握手**（HTTP/3 用 QUIC）；
  4. **TLS 握手**（HTTPS）；
  5. 发送 HTTP 请求（经过 CDN、负载均衡、网关、应用服务器）；
  6. 服务器返回响应（状态码、头、体）；
  7. 浏览器解析 HTML 构建 DOM、CSS 构建 CSSOM、执行 JS，生成渲染树 → 布局 → 绘制 → 合成；
  8. 连接复用（keep-alive）或四次挥手关闭。
  回答时可以按面试岗位侧重：后端讲 DNS、TCP、TLS、负载均衡、服务端处理；前端讲渲染。

---

## 二、TCP（重中之重）

### 2. TCP 和 UDP 区别？（初级）

**主问：** TCP 和 UDP 区别？
| | TCP | UDP |
|---|---|---|
| 连接 | 面向连接 | 无连接 |
| 可靠性 | 可靠（确认、重传、排序） | 不可靠 |
| 有序 | 有序 | 无序 |
| 流量 / 拥塞控制 | 有 | 无 |
| 传输方式 | 字节流（无边界，会粘包） | 报文（有边界） |
| 头部 | 20~60 字节 | 8 字节 |
| 场景 | HTTP、数据库、文件传输 | DNS、音视频、游戏、QUIC |

### 3. 三次握手？为什么是三次？（必问）（中级）

**主问：** 三次握手？为什么是三次？（必问）
```
客户端                         服务端（LISTEN）
  │ SYN, seq=x ───────────────>│           客户端 SYN_SENT
  │<─────────── SYN+ACK, seq=y, ack=x+1    服务端 SYN_RCVD（放入半连接队列）
  │ ACK, ack=y+1 ─────────────>│           双方 ESTABLISHED（服务端移入全连接队列，等 accept）
```
- **为什么不是两次？**
  1. 防止**历史连接**：旧的延迟 SYN 到达服务端，两次握手服务端就直接建立了连接（浪费资源）；三次握手时客户端收到不对的 SYN+ACK 会回 RST。
  2. 双方都要确认对方的**初始序列号**（ISN）：SYN 发出 ISN，需要对方 ACK 确认，两次只能确认一方。
- **为什么不是四次？** 服务端的 SYN 和 ACK 可以合并成一个包。
- **追问：ISN 为什么随机？** 防止旧连接的数据包被误认为新连接的；防止伪造序列号攻击。
- **追问：第三次握手丢了怎么办？** 服务端超时重传 SYN+ACK（默认 5 次，`tcp_synack_retries`）；客户端已经认为连接建立，发数据时携带 ACK，服务端收到也能建立连接。
- **追问：半连接队列和全连接队列？** SYN 队列（大小与 `tcp_max_syn_backlog` 相关）、Accept 队列（`min(backlog, somaxconn)`）。全连接队列满了，默认丢弃第三次握手的 ACK（`tcp_abort_on_overflow=0`），客户端以为连上了，发请求超时。`ss -lnt` 看 Recv-Q（当前队列长度）和 Send-Q（队列上限），`netstat -s | grep overflow` 看溢出次数。
- **追问：SYN Flood 攻击？** 大量伪造 IP 发 SYN 不回 ACK，打满半连接队列。防御：**SYN Cookie**（`tcp_syncookies=1`，队列满时不分配资源，把连接信息编码进 ISN，收到 ACK 再校验还原）、增大半连接队列、减少 SYN+ACK 重试次数、防火墙 / 高防。

### 4. 四次挥手？TIME_WAIT？（必问）（中级）

**主问：** 四次挥手？TIME_WAIT？（必问）
```
主动关闭方                       被动关闭方
  │ FIN ──────────────────────>│   FIN_WAIT_1        → CLOSE_WAIT（通知应用）
  │<────────────────────── ACK │   FIN_WAIT_2
  │                            │   （被动方继续发送剩余数据）
  │<────────────────────── FIN │                     LAST_ACK
  │ ACK ──────────────────────>│   TIME_WAIT（2MSL） → CLOSED
  │ （2MSL 后）CLOSED
```
- **为什么四次？** TCP 全双工，每个方向单独关闭；被动方收到 FIN 时可能还有数据要发，所以 ACK 和 FIN 不能合并（没有数据时也可以合并成三次）。
- **TIME_WAIT 为什么等 2MSL（Linux 固定 60 秒）？**
  1. 保证最后一个 ACK 能到达：如果丢了，被动方重传 FIN，主动方还能响应；
  2. 让本连接所有旧报文在网络中消失，防止被同一四元组的新连接误收。
- **追问：服务器大量 TIME_WAIT 怎么办？** 说明服务器是主动关闭方（比如作为客户端大量调用下游短连接，或者 HTTP 服务端主动关闭）。危害：占用端口（客户端角色时端口耗尽，`Cannot assign requested address`）。解决：**使用长连接 / 连接池**（根本）、`tcp_tw_reuse=1`（作为客户端时复用 TIME_WAIT 端口，需开启时间戳）、扩大 `ip_local_port_range`。`tcp_tw_recycle` 在 NAT 环境下会出问题，4.12 内核已删除。
- **追问：大量 CLOSE_WAIT 说明什么？** 对方已经关闭，**本方应用没有调用 close()**：代码 bug（连接没关闭、异常路径没释放、连接池泄漏）。CLOSE_WAIT 不会自动消失，要修代码。这是排查题高频考点。
- **追问：FIN_WAIT_2 一直不消失？** 对方一直不发 FIN（应用没有 close）。Linux 用 `tcp_fin_timeout`（默认 60 秒）回收孤儿连接（主动方已调用 close 的情况）。

### 5. TCP 如何保证可靠传输？（中级）

**主问：** TCP 如何保证可靠传输？
1. **序列号 + 确认应答（ACK）**：按字节编号，累计确认。
2. **超时重传**：RTO 根据 RTT 动态计算；每次超时 RTO 翻倍。
3. **快速重传**：收到 3 个重复 ACK 立即重传，不等超时。
4. **SACK**（选择性确认）：告诉发送方收到了哪些乱序数据块，只重传缺的。
5. **校验和**。
6. **流量控制**（接收方）和**拥塞控制**（网络）。

### 6. 流量控制（滑动窗口）？（中级）

**主问：** 流量控制（滑动窗口）？
- 接收方在 ACK 里通告接收窗口（rwnd，剩余缓冲区大小），发送方未确认的数据不能超过窗口。
- **零窗口**：接收方缓冲区满通告 0，发送方停止发送，并定时发送**窗口探测**报文，防止"窗口更新包丢失"导致死锁。
- **追问：糊涂窗口综合征？** 每次只发很少字节浪费带宽。接收方窗口太小时通告 0；发送方用 **Nagle 算法**（有未确认数据时，小数据先攒着）。
- **追问：Nagle 和延迟 ACK 一起会怎样？** Nagle 等 ACK 才发下一个小包，接收方延迟 ACK（最多 40ms~200ms）才回 ACK → 互相等待，交互场景延迟 40ms。RPC、Redis、数据库连接都设置 `TCP_NODELAY` 关闭 Nagle。

### 7. 拥塞控制？（必问）（高级）

**主问：** 拥塞控制？（必问）
- 发送窗口 = min(rwnd, cwnd)。cwnd 是发送方根据网络状况估计的拥塞窗口。
- **四个算法（Reno）**：
  1. **慢启动**：cwnd 从初始值（Linux 10 个 MSS）开始，每收到一个 ACK +1 → 每个 RTT 翻倍（指数增长），直到慢启动阈值 ssthresh；
  2. **拥塞避免**：超过 ssthresh 后每个 RTT +1（线性增长）；
  3. **超时重传**（严重拥塞）：ssthresh = cwnd / 2，cwnd 重置为 1，重新慢启动；
  4. **快速重传 + 快速恢复**（轻度拥塞，收到 3 个重复 ACK）：ssthresh = cwnd / 2，cwnd = ssthresh + 3，进入拥塞避免。
- **追问：CUBIC 和 BBR？** Linux 默认 CUBIC（基于丢包，三次函数增长，高带宽长延迟网络恢复快）；Google **BBR** 基于带宽和 RTT 测量，不以丢包作为拥塞信号，在有随机丢包的网络（跨国、移动网络）上吞吐明显更高。`sysctl net.ipv4.tcp_congestion_control=bbr`。

### 8. TCP 粘包拆包？（中级）

**主问：** TCP 粘包拆包？
TCP 是字节流没有边界；解决靠应用层协议定义边界：定长、分隔符、长度字段（见 Netty 题库主问 7）。UDP 不存在这个问题。

### 9. TCP keepalive 和 HTTP keep-alive？（中级）

**主问：** TCP keepalive 和 HTTP keep-alive？
- **TCP keepalive**：连接空闲 2 小时（`tcp_keepalive_time=7200`）后发送探测包，探测 9 次（每次 75 秒）无响应则断开。检测死连接，默认太慢，应用一般自己做心跳。
- **HTTP keep-alive**：HTTP 层的连接复用，一个 TCP 连接上发送多个 HTTP 请求（HTTP/1.1 默认开启）。
- 两者完全是不同层的东西。

### 10. SO_REUSEADDR、RST、半关闭等细节？（高级）

**主问：** SO_REUSEADDR、RST、半关闭等细节？
- `SO_REUSEADDR`：允许绑定处于 TIME_WAIT 的端口（服务重启时避免 `Address already in use`）。`SO_REUSEPORT`：多个 socket 绑定同一端口，内核负载均衡（Nginx 多 worker）。
- **RST**：连接到不存在的端口、对方进程崩溃后收到数据、设置 `SO_LINGER` 为 0 时 close 直接发 RST（跳过 TIME_WAIT）、全连接队列溢出且 `tcp_abort_on_overflow=1`。客户端看到 `Connection reset by peer`。
- `shutdown(SHUT_WR)`：半关闭，只关闭写方向，还能读。

---

## 三、HTTP

### 11. HTTP 常见状态码？（初级）

**主问：** HTTP 常见状态码？
| 码 | 含义 |
|---|---|
| 200 / 201 / 204 | 成功 / 已创建 / 无内容 |
| 301 / 302 / 304 / 307 / 308 | 永久重定向 / 临时重定向 / 未修改（协商缓存）/ 临时重定向不改方法 / 永久重定向不改方法 |
| 400 / 401 / 403 / 404 / 405 / 429 | 参数错误 / 未认证 / 无权限 / 不存在 / 方法不允许 / 请求太多 |
| 500 / 502 / 503 / 504 | 服务器错误 / 网关收到上游无效响应（上游挂了或连接被重置）/ 服务不可用（过载、维护）/ 网关等待上游超时 |
- **追问：502 和 504 区别？** 502：Nginx 连接上游被拒绝、被 RST、上游返回非法响应（比如应用进程挂了、上游主动关闭了 keep-alive 连接而 Nginx 复用了它）；504：上游处理太慢，超过 `proxy_read_timeout`。

### 12. GET 和 POST 区别？（初级）

**主问：** GET 和 POST 区别？
- 语义：GET 获取资源（安全、幂等、可缓存），POST 提交数据（不幂等）。
- 参数：GET 通常在 URL（长度受浏览器和服务器限制），POST 在请求体。
- 本质上都是 HTTP 请求，GET 也可以有 body（但不推荐），POST 也不比 GET 更"安全"（都是明文，HTTPS 才加密）。
- **追问：幂等方法？** GET、HEAD、PUT、DELETE、OPTIONS 是幂等的；POST、PATCH 不是。

### 13. HTTP 缓存？（初级）

**主问：** HTTP 缓存？
- **强缓存**（不发请求）：`Cache-Control: max-age=3600`（优先）、`Expires`（绝对时间，依赖客户端时钟）。`no-cache` = 每次都要协商；`no-store` = 不缓存。
- **协商缓存**（发请求，命中返回 304）：`ETag` / `If-None-Match`（内容哈希，优先）、`Last-Modified` / `If-Modified-Since`（秒级精度）。
- 静态资源最佳实践：文件名带内容哈希 + 长期强缓存（1 年）；HTML 用 no-cache。

### 14. HTTP/1.0、1.1、2、3 区别？（必问）（中级）

**主问：** HTTP/1.0、1.1、2、3 区别？（必问）
| 版本 | 特点 |
|---|---|
| 1.0 | 每个请求一个 TCP 连接 |
| 1.1 | 默认长连接、管道化（基本不用）、Host 头、分块传输、更多缓存控制。**队头阻塞**：一个连接上请求要排队，浏览器对同一域名开 6 个连接 |
| 2 | **二进制分帧、多路复用**（一个连接上并发多个 Stream）、**HPACK 头部压缩**、服务端推送（已废弃）、优先级。但仍有 **TCP 层队头阻塞**（一个包丢了整个连接的所有 Stream 都要等重传） |
| 3 | 基于 **QUIC（UDP）**：每个 Stream 独立，无 TCP 队头阻塞；**0-RTT / 1-RTT 建连**（TLS 1.3 内置）；**连接迁移**（用 Connection ID 而不是四元组，手机 WiFi 切 4G 不断连）；用户态实现拥塞控制，迭代快 |
- **追问：HTTP/2 一个连接就够了，为什么 gRPC 还有负载均衡问题？** 长连接只连到一个后端，L4 负载均衡无法按请求分发，需要 L7（Envoy）或客户端负载均衡（见 K8s 题库主问 10）。

### 15. Cookie、Session、Token、JWT？（初级）

**主问：** Cookie、Session、Token、JWT？
- **Cookie**：浏览器存储，自动随请求发送，属性：`HttpOnly`（JS 不可读，防 XSS 窃取）、`Secure`（只在 HTTPS 发送）、`SameSite`（Strict / Lax / None，防 CSRF）、Domain、Path、Max-Age。
- **Session**：服务端存储用户状态，Cookie 里只存 sessionId；分布式下要集中存储（Redis）。
- **JWT**：`header.payload.signature`，服务端无状态校验签名；缺点：无法主动失效（配合黑名单 / 短过期 + Refresh Token）、payload 只是 base64 编码不能放敏感信息、体积大。

### 16. 跨域（CORS）？（初级）

**主问：** 跨域（CORS）？
- 同源策略：协议、域名、端口都相同才同源。浏览器限制跨源请求的**响应读取**（请求其实发出去了）。
- **简单请求**（GET / POST / HEAD，常见头，Content-Type 是 form 或 text/plain）：直接发，服务端返回 `Access-Control-Allow-Origin`。
- **预检请求**（PUT / DELETE、自定义头、`application/json`）：先发 OPTIONS，服务端返回允许的方法、头、`Access-Control-Max-Age`（缓存预检结果）。
- 带 Cookie：前端 `withCredentials`，服务端 `Allow-Credentials: true` 且 Allow-Origin 不能是 `*`。
- 其他方案：Nginx 反向代理（同源）、JSONP（只支持 GET，已过时）。

---

## 四、HTTPS 与安全

### 17. HTTPS 握手过程？（必问）（高级）

**主问：** HTTPS 握手过程？（必问）
**TLS 1.2（ECDHE）**：
1. ClientHello：TLS 版本、支持的加密套件、客户端随机数；
2. ServerHello：选定套件、服务端随机数；Certificate：证书链；ServerKeyExchange：ECDHE 公钥（用私钥签名）；ServerHelloDone；
3. 客户端验证证书（链到受信任根 CA、域名匹配、有效期、吊销状态），验证 ServerKeyExchange 签名；发送 ClientKeyExchange（自己的 ECDHE 公钥）；双方用 ECDHE 算出预主密钥，结合两个随机数生成会话密钥；
4. ChangeCipherSpec + Finished（双方各一次），之后用对称加密通信。
共 **2-RTT**。

**TLS 1.3**：
- 握手 **1-RTT**：ClientHello 直接带上 key_share（猜测的 ECDHE 参数），服务端回复后即可算出密钥，证书也加密传输；
- 会话恢复支持 **0-RTT**（有重放攻击风险，只用于幂等请求）；
- 删除了 RSA 密钥交换、CBC 等不安全算法，只保留支持**前向安全**的 (EC)DHE。

- **追问：为什么用非对称 + 对称？** 非对称加密慢，只用于密钥交换和身份认证；对称加密（AES-GCM、ChaCha20）用于传输数据。
- **追问：RSA 密钥交换和 ECDHE 的区别？前向安全？** RSA 交换：客户端用服务端公钥加密预主密钥发送，私钥泄露后可以解密以前所有截获的流量；ECDHE：每次会话临时生成密钥对，私钥只用于签名，私钥泄露也无法解密历史流量（前向安全）。
- **追问：证书怎么验证？** 用 CA 的公钥验证证书上的签名（CA 用私钥对证书内容哈希签名）；逐级向上验证到浏览器 / 操作系统内置的根证书。
- **追问：中间人攻击怎么防？** 攻击者没有合法 CA 签发的该域名证书，浏览器会报警；抓包工具（Charles / Fiddler）能抓 HTTPS 是因为用户手动信任了它的根证书。App 可以做**证书锁定（Certificate Pinning）**。

### 18. 常见 Web 攻击？（中级）

**主问：** 常见 Web 攻击？
| 攻击 | 原理 | 防御 |
|---|---|---|
| XSS | 注入恶意脚本在用户浏览器执行 | 输出编码 / 转义、CSP、HttpOnly Cookie |
| CSRF | 诱导已登录用户访问恶意页面，浏览器自动带 Cookie 发起请求 | SameSite Cookie、CSRF Token、校验 Referer / Origin |
| SQL 注入 | 拼接 SQL | 预编译参数（MyBatis `#{}` 而不是 `${}`） |
| SSRF | 让服务器去请求内网地址 | 校验 URL、禁止内网 IP、DNS 重绑定防护 |
| DDoS | 大流量 / 大量连接 | 高防、CDN、限流、SYN Cookie |
| 重放攻击 | 截获合法请求重复发送 | 时间戳 + nonce + 签名（见系统设计题 9） |

---

## 五、DNS、IP 与其他

### 19. DNS 解析过程？（初级）

**主问：** DNS 解析过程？
- 递归查询（客户端 → 本地 DNS）+ 迭代查询（本地 DNS → 根 → .com → example.com 权威）。
- 记录类型：A（IPv4）、AAAA（IPv6）、CNAME（别名，CDN 常用）、MX、NS、TXT（域名验证、SPF）、SRV。
- DNS 主要用 UDP 53（响应超过 512 字节或区域传送用 TCP）。
- **追问：DNS 劫持怎么办？** HTTPDNS（App 直接通过 HTTP 请求 DNS 服务获取 IP，绕过运营商 Local DNS）、DoH / DoT。
- **追问：Java 的 DNS 缓存？** JVM 默认缓存成功解析结果（开启安全管理器时永久，否则 30 秒，`networkaddress.cache.ttl`），服务 IP 变化时注意。

### 20. CDN 原理？（中级）

**主问：** CDN 原理？
- 用户请求域名 → CNAME 到 CDN 域名 → CDN 的智能 DNS（GSLB）根据用户 IP 返回最近的边缘节点 → 边缘节点有缓存就直接返回，没有就回源。
- **追问：更新了静态资源用户还是旧的？** 文件名带哈希；或者调用 CDN 刷新 / 预热接口。

### 21. ARP、ICMP、NAT？（中级）

**主问：** ARP、ICMP、NAT？
- **ARP**：根据 IP 获取 MAC（局域网广播请求，单播应答），有 ARP 缓存；ARP 欺骗攻击。
- **ICMP**：差错报告和查询，`ping`（Echo Request / Reply）、`traceroute`（逐步增加 TTL，收到 Time Exceeded 获取每一跳）。
- **NAT**：私有 IP 转换为公网 IP，NAPT 用端口区分内网主机；导致外部无法主动访问内网（P2P 需要 NAT 穿透：STUN / TURN）。

### 22. 负载均衡 L4 和 L7？（高级）

**主问：** 负载均衡 L4 和 L7？
| | L4（LVS、云 NLB） | L7（Nginx、Envoy、云 ALB） |
|---|---|---|
| 依据 | IP + 端口 | HTTP 内容（URL、Header、Cookie） |
| 性能 | 极高（内核转发，DR 模式响应不经过 LB） | 较低（要解析协议） |
| 功能 | 简单转发 | 路由、重写、灰度、TLS 卸载、限流、重试 |
- LVS 三种模式：NAT（请求响应都经过 LB）、DR（改 MAC，响应直接返回客户端，性能最好，要求同网段）、TUN（IP 隧道）。
- 常见架构：DNS → LVS（L4）→ Nginx 集群（L7）→ 应用。

---

## 六、实验环境：docker-compose 观察 TCP 和 HTTP

```yaml
# docker-compose.yml：Nginx 反向代理 + 两个后端 + 抓包容器
services:
  backend1:
    image: hashicorp/http-echo
    command: ["-text=backend-1", "-listen=:8080"]
  backend2:
    image: hashicorp/http-echo
    command: ["-text=backend-2", "-listen=:8080"]
  nginx:
    image: nginx:1.27
    ports: ["8080:80", "8443:443"]
    volumes:
      - ./nginx.conf:/etc/nginx/nginx.conf:ro
      - ./certs:/etc/nginx/certs:ro
    depends_on: [backend1, backend2]
  netshoot:                            # 网络排查工具箱：tcpdump、ss、curl、dig、iperf3、mtr
    image: nicolaka/netshoot
    command: sleep infinity
    network_mode: "service:nginx"      # 共享 nginx 的网络命名空间，抓它的包
    cap_add: [NET_ADMIN, NET_RAW]
```

```nginx
# nginx.conf
events {}
http {
  upstream backend {
    server backend1:8080;
    server backend2:8080;
    keepalive 32;                       # 到上游的长连接池（避免 Nginx 产生大量 TIME_WAIT）
  }
  server {
    listen 80;
    listen 443 ssl;
    http2 on;
    ssl_certificate     /etc/nginx/certs/server.crt;
    ssl_certificate_key /etc/nginx/certs/server.key;
    ssl_protocols TLSv1.2 TLSv1.3;
    location / {
      proxy_pass http://backend;
      proxy_http_version 1.1;           # 上游长连接必须 1.1 且清空 Connection 头
      proxy_set_header Connection "";
      proxy_connect_timeout 1s;
      proxy_read_timeout 5s;            # 超过返回 504
    }
  }
}
```

```bash
mkdir certs && openssl req -x509 -nodes -newkey rsa:2048 -days 365 \
  -keyout certs/server.key -out certs/server.crt -subj "/CN=localhost"
docker compose up -d

# 1. 抓三次握手、四次挥手
docker compose exec netshoot tcpdump -i any -nn 'tcp port 80' -S
curl http://localhost:8080/                       # 另一个终端执行

# 2. 观察 TLS 握手
curl -kv --tlsv1.3 https://localhost:8443/        # 看 TLS 版本和加密套件
openssl s_client -connect localhost:8443 -tls1_2

# 3. 连接状态统计
docker compose exec netshoot ss -tan state time-wait | wc -l
docker compose exec netshoot ss -lnt              # 看 accept 队列 Recv-Q / Send-Q

# 4. 504 实验：停掉后端或让后端变慢
docker compose stop backend1 backend2 && curl -i http://localhost:8080/   # 502
```

---

## 七、场景排查题

### 场景1：服务器大量 CLOSE_WAIT，接口越来越慢最后不可用
- `ss -tanp | grep CLOSE_WAIT | awk '{print $5}' | sort | uniq -c` 看对端是谁。
- 原因：对方关闭了连接，本方代码没有关闭：HTTP 客户端响应体没关闭（`response.close()` / 没有消费完 entity 导致连接无法归还连接池）、数据库连接泄漏、异常分支没有 finally。
- jstack 看是否大量线程卡在获取连接池连接。修复代码，用 try-with-resources。

### 场景2：调用下游接口偶发 `Connection reset by peer`
- 常见原因：**客户端连接池里的空闲连接已经被服务端（或中间的 LB / NAT 网关）超时关闭**，客户端复用它发请求，收到 RST。
- 解决：客户端连接池的空闲超时 < 服务端 keep-alive 超时（比如服务端 60s，客户端 30s）；开启连接存活检查（`validateAfterInactivity`）；对幂等请求重试。

### 场景3：接口偶发 40ms / 200ms 延迟
- Nagle + 延迟 ACK：设置 `TCP_NODELAY`。
- DNS 解析慢（K8s ndots 问题）；
- TCP 重传（`netstat -s | grep retrans`，抓包看重传）；
- 慢启动：空闲后 cwnd 重置（`tcp_slow_start_after_idle=0`）。

### 场景4：客户端报 `Cannot assign requested address`
- 本机作为客户端端口耗尽（大量 TIME_WAIT 短连接）。用长连接 / 连接池、`tcp_tw_reuse`、扩大端口范围、增加目标 IP。

### 场景5：服务刚上线时连接超时，`ss -lnt` Recv-Q 接近 Send-Q
- 全连接队列满：应用 accept 太慢（线程池满、启动中、GC 停顿）。调大 `somaxconn` 和应用 backlog（Tomcat `accept-count`），解决应用处理慢的根因。

### 场景6：网页打开很慢怎么定位？
1. 浏览器 DevTools Network 看时间分布：DNS、TCP 连接、TLS、TTFB（等待服务器首字节）、内容下载；
2. TTFB 长 → 服务端慢（看链路追踪）；连接时间长 → 网络 / 跨地域；DNS 长 → DNS 问题；下载长 → 资源大（压缩、CDN）。
3. 命令行：`curl -w "dns:%{time_namelookup} connect:%{time_connect} tls:%{time_appconnect} ttfb:%{time_starttransfer} total:%{time_total}\n" -o /dev/null -s URL`。

### 场景7：设计一个文件下载断点续传
- HTTP `Range: bytes=1000-` 请求，服务端返回 `206 Partial Content` + `Content-Range`；配合 ETag / `If-Range` 保证文件没变。

---

## 八、Java 实现

### 8.1 BIO Socket 服务端（理解阻塞模型和 backlog）
```java
public class BioServer {
    public static void main(String[] args) throws IOException {
        ExecutorService pool = Executors.newFixedThreadPool(100);
        try (ServerSocket ss = new ServerSocket()) {
            ss.setReuseAddress(true);                       // SO_REUSEADDR：重启时可绑定 TIME_WAIT 端口
            ss.bind(new InetSocketAddress(9000), 1024);     // backlog：全连接队列大小（受 somaxconn 限制）
            while (true) {
                Socket s = ss.accept();                      // 阻塞，从全连接队列取连接
                s.setTcpNoDelay(true);
                s.setSoTimeout(30_000);                      // 读超时
                pool.execute(() -> handle(s));
            }
        }
    }

    static void handle(Socket s) {
        try (s; var in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
             var out = new PrintWriter(new OutputStreamWriter(s.getOutputStream(), StandardCharsets.UTF_8), true)) {
            String line;
            while ((line = in.readLine()) != null) out.println("echo: " + line);   // 换行作为消息边界
        } catch (SocketTimeoutException e) {
            // 空闲超时，关闭连接（try-with-resources 保证 close，不会留下 CLOSE_WAIT）
        } catch (IOException e) {
            // Connection reset 等
        }
    }
}
```

### 8.2 NIO + Selector 服务端（理解多路复用）
```java
public class NioServer {
    public static void main(String[] args) throws IOException {
        Selector selector = Selector.open();
        ServerSocketChannel server = ServerSocketChannel.open();
        server.bind(new InetSocketAddress(9001), 1024);
        server.configureBlocking(false);
        server.register(selector, SelectionKey.OP_ACCEPT);

        while (true) {
            selector.select();                                         // 底层 epoll_wait
            Iterator<SelectionKey> it = selector.selectedKeys().iterator();
            while (it.hasNext()) {
                SelectionKey key = it.next();
                it.remove();                                           // 必须移除，否则下次还会处理
                try {
                    if (key.isAcceptable()) {
                        SocketChannel ch = server.accept();
                        ch.configureBlocking(false);
                        ch.setOption(StandardSocketOptions.TCP_NODELAY, true);
                        ch.register(selector, SelectionKey.OP_READ, ByteBuffer.allocate(1024));
                    } else if (key.isReadable()) {
                        SocketChannel ch = (SocketChannel) key.channel();
                        ByteBuffer buf = (ByteBuffer) key.attachment();
                        int n = ch.read(buf);
                        if (n == -1) {                                 // 对方关闭（收到 FIN），本方也要关闭
                            key.cancel();
                            ch.close();
                            continue;
                        }
                        buf.flip();
                        ch.write(buf);                                 // echo（简化：未处理写不完的情况）
                        buf.clear();
                    }
                } catch (IOException e) {
                    key.cancel();
                    key.channel().close();
                }
            }
        }
    }
}
```
> `read` 返回 -1 时不关闭 Channel，就会在服务端留下 CLOSE_WAIT —— 这正是场景 1 的根因在代码层面的体现。

### 8.3 HTTP 客户端连接池正确配置（避免 Connection reset 和 CLOSE_WAIT）
```java
// Apache HttpClient 5
PoolingHttpClientConnectionManager cm = PoolingHttpClientConnectionManagerBuilder.create()
        .setMaxConnTotal(200)
        .setMaxConnPerRoute(50)
        .setDefaultConnectionConfig(ConnectionConfig.custom()
                .setConnectTimeout(Timeout.ofSeconds(1))
                .setSocketTimeout(Timeout.ofSeconds(3))
                .setValidateAfterInactivity(TimeValue.ofSeconds(5))     // 空闲 5 秒后复用前校验
                .setTimeToLive(TimeValue.ofMinutes(5))
                .build())
        .build();

CloseableHttpClient http = HttpClients.custom()
        .setConnectionManager(cm)
        .evictIdleConnections(TimeValue.ofSeconds(30))                  // 小于服务端 keep-alive 超时
        .evictExpiredConnections()
        .setDefaultRequestConfig(RequestConfig.custom()
                .setConnectionRequestTimeout(Timeout.ofMilliseconds(500))   // 从池里取连接的超时
                .build())
        .setRetryStrategy(new DefaultHttpRequestRetryStrategy(2, TimeValue.ofMilliseconds(100)))  // 默认只重试幂等方法
        .build();

// 使用：必须消费或关闭响应体，连接才能归还连接池
String body = http.execute(new HttpGet("http://localhost:8080/"), resp -> EntityUtils.toString(resp.getEntity()));
```

### 8.4 用 JDK HttpClient 测各阶段耗时（HTTP/2）
```java
HttpClient client = HttpClient.newBuilder()
        .version(HttpClient.Version.HTTP_2)             // HTTPS 下通过 ALPN 协商 h2，否则降级 1.1
        .connectTimeout(Duration.ofSeconds(2))
        .build();

for (int i = 0; i < 3; i++) {
    long t = System.nanoTime();
    HttpResponse<String> r = client.send(HttpRequest.newBuilder(URI.create("https://www.example.com/"))
            .timeout(Duration.ofSeconds(5)).build(), HttpResponse.BodyHandlers.ofString());
    System.out.printf("#%d %s %dms%n", i, r.version(), (System.nanoTime() - t) / 1_000_000);
}
// 第一次包含 DNS + TCP + TLS，后面复用连接明显更快 —— 解释连接池和长连接的价值
```

### 8.5 断点续传下载（Range）
```java
public static void resumeDownload(String url, Path file) throws Exception {
    long existing = Files.exists(file) ? Files.size(file) : 0;
    HttpRequest req = HttpRequest.newBuilder(URI.create(url))
            .header("Range", "bytes=" + existing + "-")
            .build();
    HttpResponse<InputStream> resp = HttpClient.newHttpClient().send(req, HttpResponse.BodyHandlers.ofInputStream());
    boolean partial = resp.statusCode() == 206;                             // 服务端支持断点续传
    try (InputStream in = resp.body();
         OutputStream out = Files.newOutputStream(file, partial
                 ? new OpenOption[]{StandardOpenOption.CREATE, StandardOpenOption.APPEND}
                 : new OpenOption[]{StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING})) {
        in.transferTo(out);
    }
}
```

### 8.6 服务端：Spring Boot / Tomcat 网络相关配置
```yaml
server:
  tomcat:
    accept-count: 1024          # 全连接队列（backlog）
    max-connections: 8192       # 最大连接数（NIO）
    threads: { max: 200, min-spare: 20 }
    keep-alive-timeout: 60s     # 应大于上游 Nginx / LB 到它的空闲超时
    connection-timeout: 5s
  http2:
    enabled: true
  compression:
    enabled: true
    min-response-size: 2KB
```

### 8.7 亮点
| 点 | 能讲什么 |
|---|---|
| `bind(addr, backlog)` / `accept-count` | 全连接队列 |
| `read == -1` 时 close | CLOSE_WAIT 根因 |
| `TCP_NODELAY` | Nagle + 延迟 ACK 的 40ms |
| 客户端空闲超时 < 服务端 keep-alive | Connection reset |
| 必须消费 / 关闭响应体 | 连接池泄漏 |
| Nginx `keepalive` + `proxy_http_version 1.1` | 反向代理到上游的 TIME_WAIT |
| 多次请求耗时对比 | DNS + TCP + TLS 建连成本 |
| Range / 206 | 断点续传 |

---

## 九、答题模板
1. **TCP 握手挥手**：为什么三次 / 四次、半连接全连接队列、TIME_WAIT 和 CLOSE_WAIT。
2. **可靠传输**：重传、滑动窗口、拥塞控制（慢启动、拥塞避免、快速恢复、BBR）。
3. **HTTP**：状态码、缓存、1.1 / 2 / 3 演进。
4. **HTTPS**：TLS 1.2 / 1.3 握手、前向安全、证书验证。
5. **排查**：ss / netstat / tcpdump / curl -w，按现象定位到连接、协议或应用。
