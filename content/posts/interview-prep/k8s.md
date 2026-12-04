---
title: "Kubernetes 面试题库：原理 + 集群搭建 + 场景设计 + YAML / Java 实现"
date: 2026-12-03
order: 260
summary: "架构与控制循环、探针与优雅终止、资源与调度、Service/Ingress、HPA/PDB，零停机发布"
kind: qa
---

> 结构：主问 → 追问 → 答案。以 Kubernetes 1.29+ 为准。

---

## 一、架构与核心概念

### 1. K8s 的整体架构？（初级）

**主问：** K8s 的整体架构？
**控制平面（Master）**
| 组件 | 职责 |
|---|---|
| kube-apiserver | 所有组件的唯一入口，REST API，认证鉴权准入，唯一直接读写 etcd 的组件 |
| etcd | 存储集群所有状态（Raft 强一致） |
| kube-scheduler | 为未调度的 Pod 选择节点 |
| kube-controller-manager | 各种控制器（Deployment、ReplicaSet、Node、Job 等），不断把实际状态调整为期望状态 |
| cloud-controller-manager | 对接云厂商（LB、磁盘、路由） |

**工作节点（Node）**
| 组件 | 职责 |
|---|---|
| kubelet | 管理本节点 Pod 生命周期，调用容器运行时（CRI），上报状态 |
| kube-proxy | 维护 Service 转发规则（iptables / IPVS） |
| 容器运行时 | containerd / CRI-O（1.24 起移除 dockershim） |
| CNI 插件 | Pod 网络（Calico、Flannel、Cilium） |

- **追问：K8s 的核心设计思想？** **声明式 API + 控制循环（Reconcile）**：用户声明期望状态，控制器通过 List-Watch 感知变化，持续对比实际状态并调整，最终一致。
- **追问：List-Watch 机制？** 组件启动时 List 全量资源，再 Watch 增量事件（HTTP 长连接 chunked）；client-go 的 **Informer** 在本地维护缓存（Indexer），事件放入 WorkQueue，控制器从队列取出处理，减少对 apiserver 的压力。resourceVersion 用于断线续传。

### 2. 创建一个 Deployment 的完整流程？（必问）（高级）

**主问：** 创建一个 Deployment 的完整流程？（必问）
1. `kubectl apply` → apiserver：认证（证书 / Token）→ 鉴权（RBAC）→ 准入控制（Mutating Webhook → Schema 校验 → Validating Webhook）→ 写入 etcd。
2. Deployment Controller Watch 到新 Deployment → 创建 ReplicaSet。
3. ReplicaSet Controller → 按副本数创建 Pod（此时 `nodeName` 为空）。
4. Scheduler Watch 到未调度 Pod → **过滤**（资源够不够、亲和性、污点）→ **打分**（资源均衡、镜像本地已有）→ 绑定（写 `nodeName`）。
5. 目标节点 kubelet Watch 到分配给自己的 Pod → 调用 CRI 创建 pause 容器（Sandbox，持有网络命名空间）→ CNI 分配 IP → 拉镜像 → 启动 init 容器 → 启动业务容器 → 执行探针。
6. kubelet 上报 Pod 状态；Endpoints / EndpointSlice Controller 把 Ready 的 Pod IP 加入 Service 后端；kube-proxy 更新转发规则。

### 3. Pod 是什么？为什么需要 pause 容器？（初级）

**主问：** Pod 是什么？为什么需要 pause 容器？
- Pod 是最小调度单元，一组共享**网络命名空间**（同一 IP、localhost 互通）和**存储卷**的容器。
- **pause 容器**：最先启动，持有 Network / IPC 命名空间，其他容器加入它的命名空间；业务容器重启不影响 Pod IP；还作为 PID 1 回收僵尸进程（开启共享 PID 命名空间时）。
- **追问：多容器 Pod 的模式？** Sidecar（日志收集、Envoy 代理，1.29 起原生 sidecar：`initContainers` + `restartPolicy: Always`）、Ambassador（代理外部访问）、Adapter（统一输出格式）。

### 4. Pod 生命周期和探针？（必问）（中级）

**主问：** Pod 生命周期和探针？（必问）
- Phase：Pending → Running → Succeeded / Failed / Unknown。
- 重启策略：Always（Deployment 默认）、OnFailure（Job）、Never。
| 探针 | 失败后 | 用途 |
|---|---|---|
| **startupProbe** | 重启容器 | 启动慢的应用，成功前不执行另外两种探针 |
| **livenessProbe** | 重启容器 | 检测死锁、卡死 |
| **readinessProbe** | 从 Service Endpoints 摘除，不重启 | 检测是否能接流量（依赖未就绪、预热中） |
- 探针方式：httpGet、tcpSocket、exec、grpc。
- **追问：liveness 配错会怎样？** 依赖数据库的检查写在 liveness 里，数据库一抖动所有 Pod 被重启，雪崩。liveness 只检查进程自身是否健康，依赖检查放 readiness。`initialDelaySeconds` 太短会导致启动中的应用被反复重启（CrashLoopBackOff），用 startupProbe 解决。
- **追问：CrashLoopBackOff 怎么排查？** `kubectl describe pod` 看 Events 和 Last State（退出码），`kubectl logs --previous` 看上次崩溃日志。退出码 137 = 被 SIGKILL（常见 OOMKilled），1 = 应用错误，143 = SIGTERM。

### 5. 优雅终止流程？（中级）

**主问：** 优雅终止流程？
1. Pod 被删除 → 状态变为 Terminating，**同时**从 Endpoints 摘除（异步，有延迟）。
2. 执行 `preStop` 钩子（比如 `sleep 10`，等 kube-proxy / Ingress 把它从转发规则中移除）。
3. 向容器 PID 1 发送 **SIGTERM**，应用开始优雅停机（停止接收新请求、处理完在途请求）。
4. 超过 `terminationGracePeriodSeconds`（默认 30 秒）还没退出 → SIGKILL。
- **追问：为什么滚动发布时还会有少量 502？** 摘除 Endpoints 和 SIGTERM 几乎同时发生，转发规则还没更新应用就退出了。解决：preStop sleep 5~15 秒；应用正确处理 SIGTERM（Spring Boot `server.shutdown=graceful`）；容器 PID 1 必须是 Java 进程（用 `exec java ...` 或 tini，否则 shell 不转发信号）。

---

## 二、工作负载与调度

### 6. 常用控制器？（初级）

**主问：** 常用控制器？
| 控制器 | 用途 |
|---|---|
| Deployment | 无状态应用，管理 ReplicaSet，支持滚动更新和回滚 |
| StatefulSet | 有状态应用：稳定网络标识（`pod-0.svc`）、稳定存储（每个 Pod 一个 PVC）、有序启停 |
| DaemonSet | 每个节点一个 Pod（日志采集、监控 agent、CNI） |
| Job / CronJob | 一次性 / 定时任务 |
| HPA | 根据 CPU、内存、自定义指标自动扩缩副本 |
- **追问：Deployment 滚动更新参数？** `maxSurge`（最多多出几个，默认 25%）、`maxUnavailable`（最多不可用几个，默认 25%）。要零停机：`maxUnavailable: 0` + readiness 探针。回滚：`kubectl rollout undo deployment/x --to-revision=2`。
- **追问：StatefulSet 和 Deployment 的区别？** 见上表；StatefulSet 依赖 Headless Service 提供稳定 DNS；删除 StatefulSet 不会删除 PVC。适合 MySQL 主从、ZK、Kafka、ES。

### 7. 资源 requests 和 limits？QoS？（中级）

**主问：** 资源 requests 和 limits？QoS？
- **requests**：调度依据（节点可分配资源 - 已分配 requests ≥ 本 Pod requests 才能调度）。
- **limits**：运行上限。CPU 超了被 **限流（throttling，CFS 配额）**，不会被杀；内存超了被 **OOMKilled**。
| QoS | 条件 | 节点资源不足时 |
|---|---|---|
| Guaranteed | 所有容器 requests = limits | 最后被驱逐 |
| Burstable | 设置了 requests 但不等于 limits | 中间 |
| BestEffort | 都没设 | 最先被驱逐 |
- **追问：Java 应用在容器里怎么设？** JDK 10+ 能感知容器限制，用 `-XX:MaxRAMPercentage=70` 而不是写死 Xmx；内存 limit 留出堆外空间（见 JVM 题库场景 6）。CPU limit 太小会导致 GC 线程被限流，停顿变长，核心服务可以不设 CPU limit 只设 requests。

### 8. 调度相关机制？（高级）

**主问：** 调度相关机制？
- **nodeSelector / nodeAffinity**：调度到带特定标签的节点（required 硬性、preferred 软性）。
- **podAffinity / podAntiAffinity**：和某些 Pod 在一起 / 分开（同一服务的副本分散到不同节点或可用区，`topologyKey: kubernetes.io/hostname`）。
- **Taint / Toleration**：节点打污点（`NoSchedule`、`PreferNoSchedule`、`NoExecute`），只有容忍该污点的 Pod 能调度上去（GPU 节点、专用节点、Master 节点）。
- **topologySpreadConstraints**：按可用区均匀分布。
- **PriorityClass + 抢占**：高优先级 Pod 资源不足时可以驱逐低优先级 Pod。
- **追问：Pod 一直 Pending？** `kubectl describe` 看 Events：资源不足（Insufficient cpu）、没有满足亲和性的节点、污点不容忍、PVC 未绑定、镜像拉取前就卡在调度。

---

## 三、网络

### 9. K8s 网络模型？（中级）

**主问：** K8s 网络模型？
- 每个 Pod 有独立 IP；所有 Pod 之间不经过 NAT 直接通信；节点和 Pod 之间直接通信。
- 由 CNI 插件实现：
| 插件 | 方式 |
|---|---|
| Flannel | VXLAN overlay（封包），简单 |
| Calico | BGP 路由（无封包，性能好）或 IPIP / VXLAN，支持 NetworkPolicy |
| Cilium | eBPF，高性能、可替代 kube-proxy、L7 可观测 |
- **追问：同节点 Pod 通信？** veth pair 一端在 Pod 内、一端连到节点网桥（cni0）或直接路由。**跨节点**：overlay 封装 VXLAN 包经节点网络发出，或 BGP 直接路由。

### 10. Service 原理？（必问）（高级）

**主问：** Service 原理？（必问）
- Service 提供稳定的虚拟 IP（ClusterIP）和 DNS 名（`svc.ns.svc.cluster.local`），通过 label selector 选择后端 Pod。
- **类型**：ClusterIP（集群内，默认）、NodePort（每个节点开端口 30000-32767）、LoadBalancer（云厂商 LB）、ExternalName（CNAME）、**Headless**（`clusterIP: None`，DNS 直接返回 Pod IP，StatefulSet 用）。
- **kube-proxy 实现**：
  - **iptables**：DNAT 规则随机选择后端，规则数量随 Service 增加线性增长，规则多时更新慢；
  - **IPVS**：内核 LVS，哈希表 O(1)，支持多种负载均衡算法，大规模推荐；
  - **eBPF**（Cilium）：绕过 iptables。
- **追问：ClusterIP 能 ping 通吗？** iptables 模式下 ping 不通（只有针对端口的 DNAT 规则，没有真实网卡）；IPVS 模式下 IP 绑在 kube-ipvs0 上，可以 ping 通。
- **追问：Service 是长连接负载均衡吗？** kube-proxy 是 L4，连接级别负载均衡。gRPC / HTTP2 长连接会一直打到同一个 Pod，导致负载不均：用客户端负载均衡（Headless + 客户端解析多个 IP）或 Service Mesh（L7）。

### 11. Ingress 和 Gateway API？（中级）

**主问：** Ingress 和 Gateway API？
- Ingress：L7 HTTP 路由（按域名、路径转发到 Service），由 Ingress Controller 实现（Nginx Ingress、Traefik、云厂商 ALB）。
- Gateway API（GA 于 1.29 左右）：Ingress 的下一代，角色分离（GatewayClass、Gateway、HTTPRoute），支持流量切分、Header 匹配、gRPC / TCP 路由。
- **追问：灰度发布怎么做？** Nginx Ingress 的 canary 注解（按权重、Header、Cookie）；Gateway API 的 HTTPRoute `backendRefs` 权重；或 Argo Rollouts / Istio。

### 12. CoreDNS 和 DNS 解析问题？（高级）

**主问：** CoreDNS 和 DNS 解析问题？
- Pod 的 `/etc/resolv.conf` 指向 CoreDNS，`search` 域包含 `ns.svc.cluster.local svc.cluster.local cluster.local`，`ndots:5`。
- **追问：为什么访问外部域名慢？** `ndots:5` 导致 `api.example.com`（点数少于 5）先依次尝试拼接 search 域查询多次，失败后才查原始域名。解决：域名末尾加点（FQDN）、调小 ndots、NodeLocal DNSCache。

---

## 四、存储与配置

### 13. PV、PVC、StorageClass？（中级）

**主问：** PV、PVC、StorageClass？
- **PV**：集群级存储资源（NFS、云盘、Ceph）。**PVC**：用户的存储申请（大小、访问模式）。**StorageClass**：动态供给，PVC 创建时自动创建 PV。
- 访问模式：RWO（单节点读写）、ROX、RWX（多节点读写，NFS / CephFS）、RWOP。
- 回收策略：Retain（保留，手动处理）、Delete（删除 PVC 时删除底层存储）。
- **追问：`volumeBindingMode: WaitForFirstConsumer`？** 延迟到 Pod 调度后再创建 PV，保证云盘和 Pod 在同一可用区。

### 14. ConfigMap 和 Secret？（初级）

**主问：** ConfigMap 和 Secret？
- ConfigMap 存配置，Secret 存敏感数据（只是 base64 编码，不是加密！需开启 etcd 加密或用 External Secrets / Vault）。
- 使用方式：环境变量（修改后不会热更新，需重启 Pod）、Volume 挂载（文件会在约 1 分钟内自动更新，但 `subPath` 挂载不会更新）。
- **追问：配置变更怎么让 Pod 自动重启？** 在 Deployment 模板注解里放配置的哈希（Helm 常用 `checksum/config`），配置变了模板变化触发滚动更新；或用 Reloader。

---

## 五、可用性与运维

### 15. HPA 原理？（高级）

**主问：** HPA 原理？
- 每 15 秒从 metrics-server（或 Prometheus Adapter 自定义指标）获取指标，`期望副本数 = ceil(当前副本数 × 当前指标 / 目标指标)`。
- 扩容快、缩容慢（默认缩容稳定窗口 5 分钟），防止抖动。
- **追问：HPA 前提？** Pod 必须设置 requests（CPU 利用率 = 使用量 / requests）。
- **追问：Java 应用用 CPU 扩容有什么问题？** 启动时 JIT 编译 CPU 很高，刚扩出来的 Pod 又触发扩容；可以按 QPS 等业务指标扩缩，或者配置 `behavior` 调整扩容速度。VPA 调整 requests；KEDA 按 Kafka 积压、队列长度事件驱动扩缩（包括缩到 0）。

### 16. PDB 和高可用？（中级）

**主问：** PDB 和高可用？
- **PodDisruptionBudget**：自愿中断（节点维护 `kubectl drain`、集群升级）时保证最少可用副本数（`minAvailable` / `maxUnavailable`）。
- 高可用清单：多副本 + podAntiAffinity 分散节点 / 可用区 + PDB + readiness 探针 + 优雅终止 + 资源 requests；控制平面 3 个 Master、etcd 3/5 节点。

### 17. etcd 相关？（高级）

**主问：** etcd 相关？
- Raft 强一致，奇数节点；所有集群状态都在 etcd，必须定期备份（`etcdctl snapshot save`）。
- 性能对磁盘延迟敏感（fsync），用 SSD；数据量建议 < 8GB；大量 Event、频繁更新的 CRD 会给 etcd 造成压力。
- **追问：etcd 挂了集群会怎样？** apiserver 无法读写，无法创建修改资源，但已运行的 Pod 继续运行（kubelet 本地管理），Service 转发规则已在节点上，流量基本不受影响。

### 18. RBAC？（中级）

**主问：** RBAC？
- Role / ClusterRole（权限：资源 + 动作）、RoleBinding / ClusterRoleBinding（绑定到 User、Group、ServiceAccount）。
- Pod 内应用访问 apiserver 用 ServiceAccount Token（自动挂载到 `/var/run/secrets/kubernetes.io/serviceaccount`，1.24+ 是有时效的投射 Token）。
- 最小权限原则；不需要访问 API 的 Pod 设置 `automountServiceAccountToken: false`。

---

## 六、搭建本地集群（kind 多节点 + docker-compose 周边）

K8s 集群本身不用 docker-compose 搭建，本地最方便的是 **kind**（Kubernetes in Docker，每个节点是一个容器）。

```yaml
# kind-config.yaml：1 个控制平面 + 3 个工作节点
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
name: demo
nodes:
  - role: control-plane
    kubeadmConfigPatches:
      - |
        kind: InitConfiguration
        nodeRegistration:
          kubeletExtraArgs:
            node-labels: "ingress-ready=true"
    extraPortMappings:                 # 让宿主机 80/443 访问 Ingress
      - { containerPort: 80, hostPort: 80, protocol: TCP }
      - { containerPort: 443, hostPort: 443, protocol: TCP }
  - role: worker
    labels: { zone: a }
  - role: worker
    labels: { zone: b }
  - role: worker
    labels: { zone: c }
networking:
  kubeProxyMode: ipvs                  # 体验 IPVS 模式
```

```bash
brew install kind kubectl helm
kind create cluster --config kind-config.yaml
kubectl get nodes -o wide

# Ingress Controller
kubectl apply -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/main/deploy/static/provider/kind/deploy.yaml

# metrics-server（HPA 需要；kind 里要加 --kubelet-insecure-tls）
helm repo add metrics-server https://kubernetes-sigs.github.io/metrics-server/
helm install metrics-server metrics-server/metrics-server -n kube-system --set args={--kubelet-insecure-tls}

# 把本地构建的镜像加载进集群（不用推仓库）
docker build -t demo-app:1.0 .
kind load docker-image demo-app:1.0 --name demo
```

**周边：本地镜像仓库（docker-compose）**
```yaml
# docker-compose.yml
services:
  registry:
    image: registry:2
    ports: ["5001:5000"]
    volumes: ["./registry:/var/lib/registry"]
```
> 也可以用 minikube、k3d（k3s in Docker，更轻量）。生产用 kubeadm、或云厂商托管（EKS / ACK / TKE）。

- **追问：演示自愈？** `kubectl delete pod xxx`，ReplicaSet 立即补一个；`docker stop demo-worker`（停掉一个节点容器），约 5 分钟后（`node-monitor-grace-period` + 驱逐）Pod 在其他节点重建。

---

## 七、场景设计题

### 场景1：Spring Boot 应用上 K8s 的完整清单
- 镜像：多阶段构建、分层 jar（`layertools`）、非 root 用户、`exec java` 保证收到 SIGTERM。
- 资源：requests / limits、`MaxRAMPercentage`。
- 探针：startup（启动慢）、liveness（`/actuator/health/liveness`）、readiness（`/actuator/health/readiness`）。
- 优雅终止：preStop sleep + `server.shutdown=graceful` + `terminationGracePeriodSeconds`。
- 配置：ConfigMap / Secret，或者 Nacos。
- 高可用：多副本 + 反亲和 + PDB + HPA。
- 日志：输出到 stdout，DaemonSet（Filebeat / Fluent Bit）采集。
（完整 YAML 见第八部分）

### 场景2：零停机发布
1. 滚动更新 `maxUnavailable: 0, maxSurge: 1`；
2. readiness 探针通过才接流量（Spring Boot 的 readiness 在应用完全启动、预热后才 UP）；
3. 优雅终止（preStop + graceful shutdown）；
4. 数据库变更向前兼容（先加字段再发代码，不能直接删字段 / 改名）；
5. 更高要求用金丝雀（Argo Rollouts 按比例 + 指标自动判断回滚）或蓝绿。

### 场景3：Pod 频繁 OOMKilled
- `kubectl describe pod` 看 `Last State: OOMKilled`，退出码 137。
- 区分：JVM 堆 OOM（应用日志有 `OutOfMemoryError`，不会是 OOMKilled，除非设了 ExitOnOutOfMemoryError）vs 容器总内存超 limit（内核杀，堆外内存、线程栈、Metaspace）。
- 处理：调整 `MaxRAMPercentage`、限制直接内存、NMT 分析、适当增加 limit。

### 场景4：服务访问不通排查
1. `kubectl get pod -o wide` Pod 是否 Running & Ready；
2. `kubectl get endpoints svc-name` 后端是否有 IP（没有 → selector 标签不匹配或 readiness 未通过）；
3. 集群内 `kubectl run tmp --rm -it --image=nicolaka/netshoot -- bash`，`curl svc:port`、`nslookup svc`；
4. 直接 curl Pod IP（排除 Service 层）；
5. 检查 NetworkPolicy、容器监听地址（应用监听 127.0.0.1 而不是 0.0.0.0 会导致外部访问不到）、targetPort 是否正确；
6. Ingress：查看 Ingress Controller 日志、域名和路径规则。

### 场景5：节点 NotReady
- `kubectl describe node` 看 Conditions：MemoryPressure、DiskPressure（镜像和日志占满磁盘）、PIDPressure、kubelet 停止上报。
- 登录节点：`systemctl status kubelet`、`journalctl -u kubelet`、containerd 状态、磁盘空间、证书过期（kubelet 证书默认 1 年）。
- 节点 NotReady 超过一定时间，节点上的 Pod 被打上 `NoExecute` 污点并驱逐重建。

### 场景6：多租户 / 多环境隔离
- Namespace 隔离 + ResourceQuota（限制命名空间总资源）+ LimitRange（默认 requests / limits）+ RBAC + NetworkPolicy（默认拒绝跨命名空间访问）。
- 强隔离（不同客户）用独立集群或虚拟集群（vcluster）。

### 场景7：有状态服务（MySQL、Redis 集群）要不要上 K8s？
- 可以，用 StatefulSet + PVC + Headless Service，更推荐 Operator（MySQL Operator、Redis Operator、Strimzi Kafka）处理主从切换、备份、扩容。
- 注意：本地盘性能好但 Pod 绑死节点；云盘可漂移但有延迟；核心数据库很多公司仍用云托管服务。

### 场景8：写一个 Operator / 控制器
- CRD 定义自定义资源（比如 `RedisCluster`），控制器 Watch 它和它管理的子资源，在 Reconcile 函数里对比期望和实际状态并创建、修改 StatefulSet、Service、ConfigMap。
- Go 用 kubebuilder / controller-runtime；Java 用 Java Operator SDK 或 fabric8。（Java 示例见第八部分）

---

## 八、YAML 与 Java 实现

### 8.1 Dockerfile（分层 + 非 root + 正确接收信号）
```dockerfile
FROM eclipse-temurin:21-jdk AS build
WORKDIR /app
COPY target/app.jar app.jar
RUN java -Djarmode=tools -jar app.jar extract --layers --launcher --destination extracted

FROM eclipse-temurin:21-jre
RUN useradd -r -u 1001 app
WORKDIR /app
# 依赖层很少变化，放前面以利用镜像缓存
COPY --from=build /app/extracted/dependencies/ ./
COPY --from=build /app/extracted/spring-boot-loader/ ./
COPY --from=build /app/extracted/snapshot-dependencies/ ./
COPY --from=build /app/extracted/application/ ./
USER 1001
ENV JAVA_OPTS="-XX:MaxRAMPercentage=70 -XX:+ExitOnOutOfMemoryError"
# exec 让 java 成为 PID 1，直接收到 SIGTERM
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS org.springframework.boot.loader.launch.JarLauncher"]
```

### 8.2 application.yml（探针和优雅停机）
```yaml
server:
  shutdown: graceful
spring:
  lifecycle:
    timeout-per-shutdown-phase: 20s
management:
  endpoint:
    health:
      probes:
        enabled: true            # 暴露 /actuator/health/liveness 和 /readiness
      group:
        readiness:
          include: readinessState,db,redis   # 依赖检查只放 readiness
  endpoints:
    web:
      exposure:
        include: health,info,prometheus
```

### 8.3 Deployment + Service + HPA + PDB + Ingress
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: order-service
  labels: { app: order-service }
spec:
  replicas: 3
  revisionHistoryLimit: 5
  strategy:
    type: RollingUpdate
    rollingUpdate: { maxSurge: 1, maxUnavailable: 0 }     # 零停机
  selector:
    matchLabels: { app: order-service }
  template:
    metadata:
      labels: { app: order-service }
      annotations:
        prometheus.io/scrape: "true"
        prometheus.io/path: /actuator/prometheus
        prometheus.io/port: "8080"
    spec:
      terminationGracePeriodSeconds: 45
      affinity:
        podAntiAffinity:                                   # 副本分散到不同节点
          preferredDuringSchedulingIgnoredDuringExecution:
            - weight: 100
              podAffinityTerm:
                topologyKey: kubernetes.io/hostname
                labelSelector: { matchLabels: { app: order-service } }
      topologySpreadConstraints:                           # 按可用区均匀分布
        - maxSkew: 1
          topologyKey: zone
          whenUnsatisfiable: ScheduleAnyway
          labelSelector: { matchLabels: { app: order-service } }
      containers:
        - name: app
          image: demo-app:1.0
          ports: [{ name: http, containerPort: 8080 }]
          env:
            - name: SPRING_PROFILES_ACTIVE
              value: prod
            - name: DB_PASSWORD
              valueFrom: { secretKeyRef: { name: order-secret, key: db-password } }
          envFrom:
            - configMapRef: { name: order-config }
          resources:
            requests: { cpu: "500m", memory: "1Gi" }
            limits:   { memory: "1Gi" }                    # 核心服务不设 CPU limit，避免 GC 被限流
          startupProbe:
            httpGet: { path: /actuator/health/liveness, port: http }
            periodSeconds: 5
            failureThreshold: 30                            # 最多等 150 秒启动
          livenessProbe:
            httpGet: { path: /actuator/health/liveness, port: http }
            periodSeconds: 10
            failureThreshold: 3
          readinessProbe:
            httpGet: { path: /actuator/health/readiness, port: http }
            periodSeconds: 5
            failureThreshold: 2
          lifecycle:
            preStop:
              exec: { command: ["sh", "-c", "sleep 10"] }   # 等转发规则摘除
          securityContext:
            runAsNonRoot: true
            readOnlyRootFilesystem: true
            allowPrivilegeEscalation: false
          volumeMounts:
            - { name: tmp, mountPath: /tmp }
      volumes:
        - name: tmp
          emptyDir: {}
---
apiVersion: v1
kind: Service
metadata: { name: order-service }
spec:
  selector: { app: order-service }
  ports: [{ name: http, port: 80, targetPort: http }]
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata: { name: order-service }
spec:
  scaleTargetRef: { apiVersion: apps/v1, kind: Deployment, name: order-service }
  minReplicas: 3
  maxReplicas: 20
  metrics:
    - type: Resource
      resource: { name: cpu, target: { type: Utilization, averageUtilization: 60 } }
  behavior:
    scaleUp:
      stabilizationWindowSeconds: 60                      # 避免启动时 JIT 高 CPU 引起连锁扩容
      policies: [{ type: Percent, value: 100, periodSeconds: 60 }]
    scaleDown:
      stabilizationWindowSeconds: 300
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata: { name: order-service }
spec:
  minAvailable: 2
  selector: { matchLabels: { app: order-service } }
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: order-service
spec:
  ingressClassName: nginx
  rules:
    - host: order.local
      http:
        paths:
          - path: /
            pathType: Prefix
            backend: { service: { name: order-service, port: { name: http } } }
```

### 8.4 金丝雀（Nginx Ingress 按 Header + 权重）
```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: order-service-canary
  annotations:
    nginx.ingress.kubernetes.io/canary: "true"
    nginx.ingress.kubernetes.io/canary-by-header: "X-Gray"     # 带 X-Gray: always 的请求进灰度
    nginx.ingress.kubernetes.io/canary-weight: "10"            # 其余流量 10% 进灰度
spec:
  ingressClassName: nginx
  rules:
    - host: order.local
      http:
        paths:
          - path: /
            pathType: Prefix
            backend: { service: { name: order-service-v2, port: { number: 80 } } }
```

### 8.5 NetworkPolicy：只允许网关访问订单服务
```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: order-allow-gateway }
spec:
  podSelector: { matchLabels: { app: order-service } }
  policyTypes: [Ingress]
  ingress:
    - from:
        - podSelector: { matchLabels: { app: gateway } }
        - namespaceSelector: { matchLabels: { kubernetes.io/metadata.name: ingress-nginx } }
      ports: [{ port: 8080 }]
```
> NetworkPolicy 需要 CNI 支持（Calico / Cilium）；kind 默认的 kindnet 不支持。

### 8.6 Java：用 fabric8 客户端操作集群 + Informer
```xml
<dependency>
  <groupId>io.fabric8</groupId>
  <artifactId>kubernetes-client</artifactId>
  <version>6.13.1</version>
</dependency>
```
```java
public class K8sDemo {
    public static void main(String[] args) throws Exception {
        try (KubernetesClient k8s = new KubernetesClientBuilder().build()) {   // 集群内自动用 ServiceAccount
            // 1. 查询
            k8s.pods().inNamespace("default").withLabel("app", "order-service").list().getItems()
               .forEach(p -> System.out.println(p.getMetadata().getName() + " " + p.getStatus().getPhase()));

            // 2. 扩缩容
            k8s.apps().deployments().inNamespace("default").withName("order-service").scale(5);

            // 3. Informer：List-Watch + 本地缓存，事件驱动
            SharedIndexInformer<Pod> informer = k8s.pods().inNamespace("default").inform(new ResourceEventHandler<>() {
                public void onAdd(Pod p) { System.out.println("ADD " + p.getMetadata().getName()); }
                public void onUpdate(Pod o, Pod n) {
                    if (!Objects.equals(o.getStatus().getPhase(), n.getStatus().getPhase()))
                        System.out.println("UPDATE " + n.getMetadata().getName() + " -> " + n.getStatus().getPhase());
                }
                public void onDelete(Pod p, boolean unknown) { System.out.println("DELETE " + p.getMetadata().getName()); }
            }, 30_000L);                                                      // 30 秒 resync
            Thread.sleep(Long.MAX_VALUE);
        }
    }
}
```
> 需要的 RBAC：给 ServiceAccount 绑定 pods 的 get/list/watch、deployments/scale 的 update 权限。

### 8.7 Java Operator：简易 Reconcile（Java Operator SDK）
```java
// CRD：kind: AppConfig，spec.replicas、spec.image；控制器负责创建对应的 Deployment
@Group("demo.io") @Version("v1")
public class AppConfig extends CustomResource<AppConfigSpec, AppConfigStatus> implements Namespaced {}
public record AppConfigSpec(String image, int replicas) {}
public class AppConfigStatus { public int readyReplicas; }

@ControllerConfiguration
public class AppConfigReconciler implements Reconciler<AppConfig> {

    @Override
    public UpdateControl<AppConfig> reconcile(AppConfig cr, Context<AppConfig> ctx) {
        KubernetesClient k8s = ctx.getClient();
        String ns = cr.getMetadata().getNamespace();
        String name = cr.getMetadata().getName();

        Deployment desired = new DeploymentBuilder()
                .withNewMetadata().withName(name).withNamespace(ns)
                    .addToLabels("app", name)
                    .withOwnerReferences(new OwnerReferenceBuilder()       // 级联删除：删 CR 时删 Deployment
                        .withApiVersion(cr.getApiVersion()).withKind(cr.getKind())
                        .withName(name).withUid(cr.getMetadata().getUid()).withController(true).build())
                .endMetadata()
                .withNewSpec().withReplicas(cr.getSpec().replicas())
                    .withNewSelector().addToMatchLabels("app", name).endSelector()
                    .withNewTemplate()
                        .withNewMetadata().addToLabels("app", name).endMetadata()
                        .withNewSpec().addNewContainer().withName("app").withImage(cr.getSpec().image()).endContainer().endSpec()
                    .endTemplate()
                .endSpec().build();

        // 声明式：Server-Side Apply，期望状态和实际状态由 apiserver 合并
        Deployment actual = k8s.apps().deployments().inNamespace(ns).resource(desired).serverSideApply();

        AppConfigStatus st = new AppConfigStatus();
        st.readyReplicas = actual.getStatus() == null || actual.getStatus().getReadyReplicas() == null
                ? 0 : actual.getStatus().getReadyReplicas();
        cr.setStatus(st);
        return UpdateControl.patchStatus(cr).rescheduleAfter(Duration.ofSeconds(30));   // 周期性再对账
    }
}
```

### 8.8 亮点
| 点 | 能讲什么 |
|---|---|
| `exec java` + preStop + graceful | 优雅终止、信号传递 |
| startup / liveness / readiness 分工 | 探针配错导致雪崩 |
| 不设 CPU limit、`MaxRAMPercentage` | CFS 限流、容器内存 |
| `maxUnavailable: 0` | 零停机滚动 |
| 反亲和 + 拓扑分布 + PDB | 高可用 |
| HPA behavior | Java 启动高 CPU 的连锁扩容 |
| Informer | List-Watch、本地缓存 |
| Operator + OwnerReference + SSA | 声明式控制循环、级联删除 |

---

## 九、答题模板
1. **架构**：apiserver / etcd / scheduler / controller / kubelet / kube-proxy，声明式 + 控制循环。
2. **Pod**：pause 容器、探针、优雅终止。
3. **调度和资源**：requests / limits / QoS、亲和性、污点。
4. **网络**：CNI、Service（iptables / IPVS）、Ingress、DNS。
5. **运维**：HPA、PDB、排查（Pending、CrashLoopBackOff、OOMKilled、网络不通）。
