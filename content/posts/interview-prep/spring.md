---
title: "Spring / Spring Boot / Spring Cloud 面试题库：原理 + 环境搭建 + 场景设计 + Java 实现"
date: 2026-12-03
order: 250
summary: "Bean 生命周期、三级缓存、AOP、事务失效与传播、自动配置、Nacos/Sentinel/Gateway"
kind: qa
---

> 结构：主问 → 追问 → 答案。以 Spring 6 / Spring Boot 3 为准。

---

## 一、Spring 核心

### 1. IoC 和 DI 是什么？（初级）

**主问：** IoC 和 DI 是什么？
**答**：IoC（控制反转）是把对象的创建和依赖管理交给容器，DI（依赖注入）是实现方式：容器在创建 Bean 时把它依赖的对象注入进来。好处是解耦、便于测试和替换实现、统一管理生命周期。
- **追问：BeanFactory 和 ApplicationContext 区别？** BeanFactory 是基础容器，懒加载；ApplicationContext 继承它，额外提供国际化、事件发布、资源加载、自动注册 BeanPostProcessor，启动时预实例化单例 Bean。
- **追问：注入方式？推荐哪种？** 构造器注入（推荐：依赖不可变、不会是 null、便于测试、能暴露循环依赖）、Setter 注入（可选依赖）、字段注入（`@Autowired` 字段，不推荐）。
- **追问：`@Autowired` 和 `@Resource` 区别？** `@Autowired` 是 Spring 的，按类型注入，多个实现用 `@Qualifier` 或 `@Primary`；`@Resource` 是 JSR-250（Jakarta），默认按名称，找不到再按类型。

### 2. Bean 的生命周期？（必问）（中级）

**主问：** Bean 的生命周期？（必问）
1. **实例化**：通过构造器或工厂方法创建对象（`InstantiationAwareBeanPostProcessor` 可以干预）。
2. **属性填充**：依赖注入（`@Autowired` 由 `AutowiredAnnotationBeanPostProcessor` 处理）。
3. **Aware 回调**：`BeanNameAware`、`BeanFactoryAware`、`ApplicationContextAware`。
4. **BeanPostProcessor 前置处理**：`postProcessBeforeInitialization`（`@PostConstruct` 在这里执行）。
5. **初始化**：`InitializingBean.afterPropertiesSet()` → 自定义 `init-method`。
6. **BeanPostProcessor 后置处理**：`postProcessAfterInitialization`（**AOP 代理在这里生成**）。
7. 使用。
8. **销毁**：`@PreDestroy` → `DisposableBean.destroy()` → `destroy-method`。
- **追问：作用域？** singleton（默认）、prototype（每次获取新建，Spring 不管理销毁）、request、session、application。
- **追问：单例 Bean 线程安全吗？** 不保证。无状态 Bean（只有注入的依赖，没有可变成员变量）是安全的；有状态的用 ThreadLocal、prototype 或加锁。

### 3. 循环依赖怎么解决？三级缓存？（必问）（高级）

**主问：** 循环依赖怎么解决？三级缓存？（必问）
**三级缓存**：
| 缓存 | 存什么 |
|---|---|
| 一级 `singletonObjects` | 完全初始化好的 Bean |
| 二级 `earlySingletonObjects` | 提前暴露的早期 Bean（可能是代理） |
| 三级 `singletonFactories` | ObjectFactory，调用时生成早期引用（需要 AOP 就提前生成代理） |

**流程（A 依赖 B，B 依赖 A）**：创建 A → 实例化后把 A 的 ObjectFactory 放入三级缓存 → 填充属性需要 B → 创建 B → B 填充属性需要 A → 从三级缓存拿到 A 的早期引用（放入二级，删除三级）→ B 完成放入一级 → A 拿到 B 完成初始化放入一级。
- **追问：为什么要三级，二级不行吗？** 如果没有 AOP，二级就够了。三级的意义是**延迟生成代理**：正常情况下代理在初始化最后一步生成，只有真的发生循环依赖时才通过 ObjectFactory 提前生成代理，保证注入给 B 的是代理对象而不是原始对象。
- **追问：哪些循环依赖解决不了？** 构造器注入（实例化前就要依赖，没法提前暴露）、prototype 作用域、`@Async` 的 Bean（代理由另一个后置处理器生成，提前暴露的引用和最终对象不一致，会报错）。
- **追问：Spring Boot 2.6+ 怎么处理？** 默认禁止循环依赖（`spring.main.allow-circular-references=false`），启动报错。官方态度是循环依赖是设计问题，应该重构（提取公共逻辑、用事件、`@Lazy` 注入代理）。

### 4. AOP 原理？JDK 代理和 CGLIB？（中级）

**主问：** AOP 原理？JDK 代理和 CGLIB？
- **原理**：`AnnotationAwareAspectJAutoProxyCreator`（一个 BeanPostProcessor）在 Bean 初始化后判断是否匹配切面，匹配就生成代理对象替换原 Bean。调用时代理按拦截器链（责任链）执行通知：Around → Before → 目标方法 → AfterReturning / AfterThrowing → After。
- **JDK 动态代理**：基于接口，`Proxy.newProxyInstance` + `InvocationHandler`。
- **CGLIB**：生成目标类的子类，覆盖方法；final 类和 final 方法无法代理。Spring Boot 2.0 起默认 `proxyTargetClass=true` 使用 CGLIB。
- **追问：同类内部调用 AOP 为什么失效？** `this.method()` 调的是原始对象，不经过代理。解决：注入自己（`@Lazy` 自注入）、`AopContext.currentProxy()`（需 `exposeProxy=true`）、把方法拆到另一个 Bean。
- **追问：多个切面执行顺序？** `@Order` 值小的在外层（先进后出）。

### 5. Spring 事务原理和失效场景？（必问）（中级）

**主问：** Spring 事务原理和失效场景？（必问）
**原理**：`@Transactional` 通过 AOP 代理，`TransactionInterceptor` 在方法前开启事务（从 DataSource 取连接、`setAutoCommit(false)`，绑定到 ThreadLocal——`TransactionSynchronizationManager`），方法正常返回提交，抛异常回滚。
**失效场景**：
| 场景 | 原因 |
|---|---|
| 同类内部方法调用 | 没走代理 |
| 方法不是 public（6.0 之前） | 代理只拦截 public（6.0 起 CGLIB 支持 protected / 包可见） |
| 方法是 final / static | CGLIB 无法覆盖 |
| 异常被 catch 吞掉 | 拦截器感知不到异常 |
| 抛出受检异常 | 默认只回滚 RuntimeException 和 Error，要写 `rollbackFor = Exception.class` |
| 类没有被 Spring 管理 | 自己 new 的对象 |
| 多线程 | 新线程拿不到 ThreadLocal 里的连接，是另一个事务 |
| 数据库引擎不支持 | MyISAM |
| 传播行为设置错 | `NOT_SUPPORTED`、`NEVER` |

### 6. 事务传播行为？（初级）

**主问：** 事务传播行为？
| 传播行为 | 说明 |
|---|---|
| REQUIRED（默认） | 有事务就加入，没有就新建 |
| REQUIRES_NEW | 挂起当前事务，新建独立事务（记录操作日志：主业务回滚日志也要保留） |
| NESTED | 嵌套事务，用 savepoint，子事务回滚不影响父事务；父回滚子也回滚 |
| SUPPORTS | 有就加入，没有就非事务 |
| NOT_SUPPORTED | 挂起事务，非事务执行 |
| MANDATORY | 必须在事务中，否则抛异常 |
| NEVER | 必须不在事务中 |
- **追问：A（REQUIRED）调用 B（REQUIRED），B 抛异常被 A catch 了，结果？** 抛 `UnexpectedRollbackException: Transaction silently rolled back`。因为 B 抛异常时已经把共享事务标记为 rollback-only，A 提交时发现标记只能回滚。想让 B 失败不影响 A，B 要用 REQUIRES_NEW 或 NESTED。
- **追问：REQUIRES_NEW 和 NESTED 区别？** REQUIRES_NEW 是完全独立的新事务（新连接），父回滚不影响已提交的子事务；NESTED 是同一个事务的 savepoint，父回滚子也回滚。

### 7. Spring MVC 请求处理流程？（初级）

**主问：** Spring MVC 请求处理流程？
`DispatcherServlet` → `HandlerMapping` 找到 Handler 和拦截器链 → `HandlerAdapter` 执行（参数解析 `HandlerMethodArgumentResolver`、`@RequestBody` 用 `HttpMessageConverter`）→ 拦截器 `preHandle` / `postHandle` / `afterCompletion` → 返回值处理（`@ResponseBody` 直接写 JSON，否则 ViewResolver 渲染视图）→ 异常交给 `HandlerExceptionResolver`（`@ControllerAdvice`）。
- **追问：Filter 和 Interceptor 区别？** Filter 是 Servlet 规范，在 DispatcherServlet 之前，作用于所有请求；Interceptor 是 Spring 的，在 DispatcherServlet 之后、Controller 前后，可以拿到 Handler 信息和 Spring Bean。

### 8. Spring 用了哪些设计模式？（中级）

**主问：** Spring 用了哪些设计模式？
工厂（BeanFactory）、单例（Bean）、代理（AOP）、模板方法（JdbcTemplate、RestTemplate）、观察者（ApplicationEvent）、适配器（HandlerAdapter）、责任链（拦截器链、Filter）、策略（Resource、实例化策略）、装饰器（BeanWrapper）。

---

## 二、Spring Boot

### 9. 自动配置原理？（必问）（高级）

**主问：** 自动配置原理？（必问）
1. `@SpringBootApplication` = `@SpringBootConfiguration` + `@ComponentScan` + `@EnableAutoConfiguration`。
2. `@EnableAutoConfiguration` 通过 `@Import(AutoConfigurationImportSelector.class)` 加载自动配置类。
3. 读取 `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`（Boot 2.7 之前是 `spring.factories`）里列出的配置类。
4. 每个配置类上有**条件注解**：`@ConditionalOnClass`（classpath 有某类）、`@ConditionalOnMissingBean`（用户没有自定义才生效）、`@ConditionalOnProperty`，满足才生效。
5. 配置属性通过 `@ConfigurationProperties` 绑定 `application.yml`。
- **追问：怎么让自定义的配置覆盖自动配置？** 自己定义同类型 Bean，自动配置上的 `@ConditionalOnMissingBean` 会让它不生效；或者 `exclude`。
- **追问：怎么看哪些自动配置生效了？** 启动加 `--debug`，看 Conditions Evaluation Report；或 Actuator `/actuator/conditions`。

### 10. Spring Boot 启动流程？（高级）

**主问：** Spring Boot 启动流程？
1. `new SpringApplication()`：推断应用类型（Servlet / Reactive）、加载 `ApplicationContextInitializer` 和 `ApplicationListener`、推断 main 类。
2. `run()`：
   - 发布 starting 事件；
   - 准备 Environment（加载配置文件、命令行参数、环境变量）；
   - 打印 Banner；
   - 创建 ApplicationContext；
   - prepareContext（执行 Initializer，注册主类）；
   - **refreshContext**（Spring 容器核心：BeanFactoryPostProcessor 处理配置类、注册 BeanPostProcessor、初始化单例 Bean、**启动内嵌 Tomcat**）；
   - 执行 `ApplicationRunner` / `CommandLineRunner`；
   - 发布 ready 事件。
- **追问：内嵌 Tomcat 什么时候启动？** `ServletWebServerApplicationContext.onRefresh()` 创建 WebServer，`finishRefresh` 阶段开始监听端口。

### 11. 配置文件加载优先级？（初级）

**主问：** 配置文件加载优先级？
命令行参数 > `SPRING_APPLICATION_JSON` > 系统属性 > 环境变量 > jar 包外 `application-{profile}.yml` > jar 包外 `application.yml` > jar 包内 profile 配置 > jar 包内 `application.yml` > `@PropertySource` > 默认值。即"外部覆盖内部，profile 覆盖默认"。

### 12. 怎么写一个 Starter？（中级）

**主问：** 怎么写一个 Starter？
1. `xxx-spring-boot-autoconfigure` 模块：`@AutoConfiguration` 配置类 + `@ConfigurationProperties` 属性类 + 条件注解。
2. 在 `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports` 注册配置类。
3. `xxx-spring-boot-starter` 模块只做依赖聚合。
（第六部分有完整代码）

---

## 三、Spring Cloud（微服务）

### 13. 微服务核心组件？（初级）

**主问：** 微服务核心组件？
| 能力 | Spring Cloud Alibaba | Spring Cloud Netflix / 官方 |
|---|---|---|
| 注册中心 | Nacos | Eureka（停更）、Consul |
| 配置中心 | Nacos Config | Spring Cloud Config |
| 负载均衡 | Spring Cloud LoadBalancer | Ribbon（停更） |
| 服务调用 | OpenFeign | OpenFeign |
| 熔断限流 | Sentinel | Resilience4j、Hystrix（停更） |
| 网关 | Spring Cloud Gateway | Zuul（停更） |
| 分布式事务 | Seata | — |
| 链路追踪 | SkyWalking | Micrometer Tracing + Zipkin |

### 14. Nacos 注册中心原理？AP 还是 CP？（高级）

**主问：** Nacos 注册中心原理？AP 还是 CP？
- 临时实例（默认）用 **Distro 协议（AP）**：客户端心跳续约（1.x 每 5 秒 HTTP 心跳；2.x gRPC 长连接），节点间异步复制，适合服务发现（宁可拿到旧数据也要可用）。
- 持久实例用 **Raft（CP）**：配置数据也走 Raft。
- 服务变更推送：2.x 通过 gRPC 长连接主动推送，客户端本地缓存服务列表，Nacos 挂了也能用缓存调用。
- **追问：和 Eureka、ZooKeeper 比？** Eureka 纯 AP，自我保护机制；ZK 是 CP，Leader 选举期间不可用，不适合服务发现。
- **追问：服务下线了调用方还在调用？** 客户端缓存未更新的窗口期。优雅下线：先从注册中心摘除，等待几秒（让调用方刷新），再停止进程；配合负载均衡重试。

### 15. Feign 原理？（中级）

**主问：** Feign 原理？
`@EnableFeignClients` 扫描接口，为每个接口生成 JDK 动态代理；调用时解析方法上的注解组装 HTTP 请求，经过拦截器（传递 Token、traceId），通过 LoadBalancer 选实例，用 HTTP 客户端（默认 HttpURLConnection，生产换 OkHttp / Apache HttpClient 连接池）发送，再解码响应。
- **追问：超时和重试？** 配置 `connectTimeout`、`readTimeout`；重试要注意接口幂等（非幂等的 POST 不要重试）。

### 16. 熔断、降级、限流？（中级）

**主问：** 熔断、降级、限流？
- **限流**：控制进入的请求量（QPS、并发线程数），算法有令牌桶、漏桶、滑动窗口。
- **熔断**：下游失败率或慢调用比例超过阈值时打开断路器，直接快速失败，一段时间后半开试探，成功则关闭。状态：Closed → Open → Half-Open。
- **降级**：熔断或限流后返回兜底数据（默认值、缓存数据、"系统繁忙"）。
- **追问：为什么要熔断？** 防止**雪崩**：下游慢导致调用方线程全部阻塞，进而上游也被拖垮。
- **追问：Sentinel 和 Hystrix 区别？** Hystrix 基于线程池隔离（开销大），已停更；Sentinel 基于信号量和滑动窗口统计，支持控制台动态规则、热点参数限流、系统自适应保护。

### 17. Gateway 原理？（高级）

**主问：** Gateway 原理？
基于 WebFlux（Netty 非阻塞）。核心概念：Route（路由）、Predicate（匹配条件：路径、Header、时间）、Filter（GatewayFilter 单路由、GlobalFilter 全局：鉴权、限流、日志、灰度）。
- **追问：网关做什么？** 统一鉴权、限流、路由转发、协议转换、跨域、灰度发布、日志和链路追踪入口。
- **追问：GlobalFilter 里能写阻塞代码吗？** 不能，会阻塞 Netty 的事件循环线程。远程调用要用 WebClient 或放到 `boundedElastic` 线程池。

---

## 四、docker-compose 搭建微服务基础环境

```yaml
# docker-compose.yml：Nacos + Sentinel 控制台 + MySQL + Redis + Zipkin
services:
  mysql:
    image: mysql:8.0
    environment: { MYSQL_ROOT_PASSWORD: root123, MYSQL_DATABASE: demo }
    ports: ["3306:3306"]
  redis:
    image: redis:7.2
    ports: ["6379:6379"]
  nacos:
    image: nacos/nacos-server:v2.3.2
    environment:
      MODE: standalone            # 学习环境单机；集群模式需要外置 MySQL + 3 节点
      NACOS_AUTH_ENABLE: "false"
    ports: ["8848:8848", "9848:9848"]   # 9848 是 2.x gRPC 端口，必须映射，否则客户端连不上
  sentinel:
    image: bladex/sentinel-dashboard:1.8.8
    ports: ["8858:8858"]
  zipkin:
    image: openzipkin/zipkin:latest
    ports: ["9411:9411"]
```

```bash
docker compose up -d
# Nacos 控制台 http://localhost:8848/nacos  Sentinel http://localhost:8858（sentinel/sentinel）
```
- **追问：Nacos 集群模式？** 3 节点 + 外置 MySQL 存配置，`cluster.conf` 写三个节点地址，前面挂 Nginx / SLB；客户端连 VIP。
- **追问：9848 端口是干什么的？** Nacos 2.x 客户端用 gRPC 通信，端口 = 主端口 + 1000；服务间同步用 + 1001（9849）。

---

## 五、场景设计题

### 场景1：接口统一处理（返回体、异常、参数校验、日志、traceId）
- 统一返回体 `Result<T>` + `ResponseBodyAdvice` 自动包装。
- `@RestControllerAdvice` 全局异常：业务异常返回业务码，参数校验异常（`MethodArgumentNotValidException`）返回字段错误，未知异常打日志返回 500。
- `@Validated` + JSR-303 注解，分组校验（新增和修改规则不同）。
- Filter 生成 traceId 放入 MDC，日志输出 `%X{traceId}`，Feign 拦截器透传到下游。
- **追问：异步线程里 traceId 丢了？** 线程池用 `TaskDecorator` 复制 MDC（或用阿里 TTL）。

### 场景2：操作日志（主业务回滚日志也要保留）
- 自定义注解 `@OpLog` + AOP 记录操作人、参数、结果、耗时。
- 写日志的方法 `@Transactional(propagation = REQUIRES_NEW)`，或异步写（`@Async` / MQ）。
- **追问：为什么不在主事务里写？** 主事务回滚日志也跟着回滚，"谁在什么时候尝试了什么操作"就丢了。

### 场景3：事务提交后再发 MQ / 删缓存
- 问题：事务里发消息，消息发出去了事务却回滚了；或者事务还没提交下游就收到消息去查，查不到。
- 方案：`@TransactionalEventListener(phase = AFTER_COMMIT)` 监听事件，提交后再发送；或者 `TransactionSynchronizationManager.registerSynchronization` 注册 afterCommit 回调。
- **追问：提交后发送失败？** 还是会丢，要可靠就用本地消息表 / 事务消息。

### 场景4：多实现策略选择（支付方式：支付宝、微信、银联）
- 定义 `PayStrategy` 接口，每种实现是一个 Bean；注入 `Map<String, PayStrategy>`（key 是 Bean 名称），按类型取，去掉 if-else。
- 新增支付方式只加一个类，符合开闭原则。（代码见第六部分）

### 场景5：大促前配置热更新（开关、限流阈值）
- Nacos 配置 + `@RefreshScope` 或 `@ConfigurationProperties`（自动刷新）。
- **追问：`@RefreshScope` 原理？** 被标注的 Bean 是作用域代理，配置变更时发布 `RefreshEvent`，销毁缓存的 Bean，下次调用时用新配置重新创建。
- **追问：注意什么？** 有状态的 Bean（连接池、定时任务）不要随便 refresh；配置变更要灰度、可回滚。

### 场景6：服务雪崩（下游一个服务慢拖垮整条链路）
1. 所有远程调用都设超时（Feign、HTTP 客户端、数据库、Redis）。
2. 熔断：Sentinel 慢调用比例 > 50% 熔断 10 秒，返回降级数据。
3. 隔离：不同下游用不同线程池 / 信号量（舱壁模式）。
4. 限流：入口网关限流，核心接口和非核心接口分开。
5. 降级：大促时关闭非核心功能（推荐、评论）。

### 场景7：灰度发布
- Nacos 实例元数据打标签 `version=gray`，Gateway 按 Header / 用户 ID 白名单路由到灰度实例；下游通过 Feign 拦截器透传灰度标记，自定义 LoadBalancer 选同版本实例（全链路灰度）。

### 场景8：分布式事务
| 方案 | 一致性 | 适用 |
|---|---|---|
| Seata AT | 近似强一致（自动生成回滚 SQL，全局锁） | 内部系统、并发不高 |
| TCC | 强一致，业务实现 Try / Confirm / Cancel | 资金类 |
| Saga | 最终一致，长事务 + 补偿 | 流程长、跨系统 |
| 可靠消息（事务消息 / 本地消息表） | 最终一致 | 大部分电商异步场景 |
- **追问：TCC 的三个问题？** 空回滚（Try 没执行就收到 Cancel）、幂等（Confirm/Cancel 重复调用）、悬挂（Cancel 比 Try 先到，之后 Try 又执行）。用事务控制表记录状态解决。

---

## 六、Java 实现

### 6.1 统一返回 + 全局异常 + 参数校验
```java
public record Result<T>(int code, String msg, T data) {
    public static <T> Result<T> ok(T data) { return new Result<>(0, "ok", data); }
    public static <T> Result<T> fail(int code, String msg) { return new Result<>(code, msg, null); }
}

public class BizException extends RuntimeException {
    private final int code;
    public BizException(int code, String msg) { super(msg); this.code = code; }
    public int getCode() { return code; }
}

@RestControllerAdvice
@Slf4j
public class GlobalExceptionHandler {

    @ExceptionHandler(BizException.class)
    public Result<Void> biz(BizException e) {
        return Result.fail(e.getCode(), e.getMessage());
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public Result<Map<String, String>> valid(MethodArgumentNotValidException e) {
        Map<String, String> errors = new LinkedHashMap<>();
        e.getBindingResult().getFieldErrors().forEach(f -> errors.put(f.getField(), f.getDefaultMessage()));
        return new Result<>(400, "参数错误", errors);
    }

    @ExceptionHandler(Exception.class)
    public Result<Void> unknown(Exception e) {
        log.error("unhandled", e);
        return Result.fail(500, "系统繁忙");
    }
}

/** 没有手动包装 Result 的返回值自动包装 */
@RestControllerAdvice
public class ResultWrapper implements ResponseBodyAdvice<Object> {
    private final ObjectMapper json;
    public ResultWrapper(ObjectMapper json) { this.json = json; }

    @Override
    public boolean supports(MethodParameter p, Class<? extends HttpMessageConverter<?>> c) {
        return !p.getParameterType().equals(Result.class);
    }

    @Override
    @SneakyThrows
    public Object beforeBodyWrite(Object body, MethodParameter p, MediaType t,
                                  Class<? extends HttpMessageConverter<?>> c,
                                  ServerHttpRequest req, ServerHttpResponse resp) {
        if (body instanceof String) {
            // String 返回值走 StringHttpMessageConverter，直接返回对象会 ClassCastException
            resp.getHeaders().setContentType(MediaType.APPLICATION_JSON);
            return json.writeValueAsString(Result.ok(body));
        }
        return Result.ok(body);
    }
}

// 分组校验
public interface Create {}
public interface Update {}
public record UserReq(
        @Null(groups = Create.class) @NotNull(groups = Update.class) Long id,
        @NotBlank(groups = {Create.class, Update.class}) String name,
        @Email String email) {}

@PostMapping("/user")
public Long create(@RequestBody @Validated(Create.class) UserReq req) { return 1L; }
```

### 6.2 traceId：MDC + 线程池传递 + Feign 透传
```java
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class TraceFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse resp, FilterChain chain)
            throws ServletException, IOException {
        String traceId = Optional.ofNullable(req.getHeader("X-Trace-Id"))
                .orElse(UUID.randomUUID().toString().replace("-", ""));
        MDC.put("traceId", traceId);
        resp.setHeader("X-Trace-Id", traceId);
        try { chain.doFilter(req, resp); } finally { MDC.clear(); }
    }
}

@Configuration
@EnableAsync
public class AsyncConfig {
    @Bean("bizExecutor")
    public ThreadPoolTaskExecutor bizExecutor() {
        var ex = new ThreadPoolTaskExecutor();
        ex.setCorePoolSize(8);
        ex.setMaxPoolSize(16);
        ex.setQueueCapacity(1000);
        ex.setThreadNamePrefix("biz-");
        ex.setRejectedExecutionHandler(new ThreadPoolExecutor.CallerRunsPolicy());
        ex.setTaskDecorator(r -> {                     // 把提交线程的 MDC 复制到执行线程
            Map<String, String> ctx = MDC.getCopyOfContextMap();
            return () -> {
                if (ctx != null) MDC.setContextMap(ctx);
                try { r.run(); } finally { MDC.clear(); }
            };
        });
        ex.setWaitForTasksToCompleteOnShutdown(true);   // 优雅停机
        ex.setAwaitTerminationSeconds(30);
        return ex;
    }
}

@Component
public class TraceFeignInterceptor implements RequestInterceptor {
    @Override
    public void apply(RequestTemplate t) {
        String traceId = MDC.get("traceId");
        if (traceId != null) t.header("X-Trace-Id", traceId);
    }
}
```
> logback pattern：`%d [%thread] [%X{traceId}] %-5level %logger - %msg%n`。生产推荐 Micrometer Tracing（自动传播，兼容 W3C traceparent）。

### 6.3 操作日志：注解 + AOP + REQUIRES_NEW
```java
@Target(ElementType.METHOD) @Retention(RetentionPolicy.RUNTIME)
public @interface OpLog {
    String value();   // 操作描述，如 "修改价格"
}

@Aspect
@Component
@RequiredArgsConstructor
@Slf4j
public class OpLogAspect {
    private final OpLogService opLogService;
    private final ObjectMapper json;

    @Around("@annotation(opLog)")
    public Object around(ProceedingJoinPoint pjp, OpLog opLog) throws Throwable {
        long start = System.currentTimeMillis();
        Object ret = null;
        Throwable err = null;
        try {
            ret = pjp.proceed();
            return ret;
        } catch (Throwable t) {
            err = t;
            throw t;
        } finally {
            try {
                opLogService.save(new OpLogRecord(opLog.value(),
                        pjp.getSignature().toShortString(),
                        json.writeValueAsString(pjp.getArgs()),
                        err == null ? "SUCCESS" : err.getMessage(),
                        System.currentTimeMillis() - start));
            } catch (Exception e) {
                log.warn("save op log fail", e);   // 日志失败不能影响主业务
            }
        }
    }
}

@Service
@RequiredArgsConstructor
public class OpLogService {
    private final OpLogMapper mapper;

    @Transactional(propagation = Propagation.REQUIRES_NEW)   // 独立事务：主业务回滚日志仍保留
    public void save(OpLogRecord r) { mapper.insert(r); }
}
```

### 6.4 事务提交后再发消息 / 删缓存
```java
public record OrderPaidEvent(String orderNo) {}

@Service
@RequiredArgsConstructor
public class PayService {
    private final OrderMapper orderMapper;
    private final ApplicationEventPublisher publisher;

    @Transactional(rollbackFor = Exception.class)
    public void paySuccess(String orderNo) {
        orderMapper.markPaid(orderNo);
        publisher.publishEvent(new OrderPaidEvent(orderNo));   // 此时还没提交
    }
}

@Component
@RequiredArgsConstructor
@Slf4j
public class OrderPaidListener {
    private final StringRedisTemplate redis;
    private final RocketMQTemplate mq;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)   // 提交成功才执行，回滚不执行
    public void onPaid(OrderPaidEvent e) {
        redis.delete("order:" + e.orderNo());
        mq.syncSend("order-paid", e.orderNo());
    }
}
```
> 注意：`AFTER_COMMIT` 里如果还要写数据库，必须用 `REQUIRES_NEW`，因为原事务已经提交，连接还绑定着但不会再提交。

### 6.5 策略模式：注入 Map 消除 if-else
```java
public interface PayStrategy {
    String channel();
    PayResult pay(PayOrder order);
}

@Component
public class AlipayStrategy implements PayStrategy {
    public String channel() { return "ALIPAY"; }
    public PayResult pay(PayOrder o) { /* 调支付宝 */ return new PayResult(true, "alipay-xxx"); }
}

@Component
public class WechatStrategy implements PayStrategy {
    public String channel() { return "WECHAT"; }
    public PayResult pay(PayOrder o) { /* 调微信 */ return new PayResult(true, "wx-xxx"); }
}

@Service
public class PayRouter {
    private final Map<String, PayStrategy> strategies;

    public PayRouter(List<PayStrategy> list) {   // Spring 注入所有实现
        this.strategies = list.stream().collect(Collectors.toMap(PayStrategy::channel, s -> s));
    }

    public PayResult pay(String channel, PayOrder order) {
        PayStrategy s = strategies.get(channel);
        if (s == null) throw new BizException(400, "不支持的支付方式: " + channel);
        return s.pay(order);
    }
}
```

### 6.6 自定义 Starter：分布式锁 starter
```java
// 模块 lock-spring-boot-autoconfigure
@ConfigurationProperties(prefix = "demo.lock")
public record LockProperties(@DefaultValue("lock:") String prefix,
                             @DefaultValue("30s") Duration leaseTime) {}

@Target(ElementType.METHOD) @Retention(RetentionPolicy.RUNTIME)
public @interface DistributedLock {
    String key();               // SpEL，如 "#orderNo"
    long waitMillis() default 0;
}

@Aspect
@RequiredArgsConstructor
public class DistributedLockAspect {
    private final StringRedisTemplate redis;
    private final LockProperties props;
    private final ExpressionParser parser = new SpelExpressionParser();
    private final ParameterNameDiscoverer names = new DefaultParameterNameDiscoverer();
    private static final DefaultRedisScript<Long> UNLOCK = new DefaultRedisScript<>(
            "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end", Long.class);

    @Around("@annotation(lock)")
    public Object around(ProceedingJoinPoint pjp, DistributedLock lock) throws Throwable {
        Method m = ((MethodSignature) pjp.getSignature()).getMethod();
        var ctx = new MethodBasedEvaluationContext(null, m, pjp.getArgs(), names);
        String key = props.prefix() + parser.parseExpression(lock.key()).getValue(ctx);
        String token = UUID.randomUUID().toString();

        long deadline = System.currentTimeMillis() + lock.waitMillis();
        while (!Boolean.TRUE.equals(redis.opsForValue().setIfAbsent(key, token, props.leaseTime()))) {
            if (System.currentTimeMillis() >= deadline) throw new IllegalStateException("获取锁失败: " + key);
            Thread.sleep(50);
        }
        try {
            return pjp.proceed();
        } finally {
            redis.execute(UNLOCK, List.of(key), token);   // 只删自己的锁
        }
    }
}

@AutoConfiguration(after = RedisAutoConfiguration.class)
@ConditionalOnClass(StringRedisTemplate.class)
@ConditionalOnProperty(prefix = "demo.lock", name = "enabled", havingValue = "true", matchIfMissing = true)
@EnableConfigurationProperties(LockProperties.class)
public class LockAutoConfiguration {
    @Bean
    @ConditionalOnMissingBean
    public DistributedLockAspect distributedLockAspect(StringRedisTemplate redis, LockProperties props) {
        return new DistributedLockAspect(redis, props);
    }
}
```
```
# src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports
com.demo.lock.LockAutoConfiguration
```
```java
// 使用方
@DistributedLock(key = "#orderNo", waitMillis = 3000)
public void pay(String orderNo) { ... }
```
> 这个简化版没有看门狗续期，业务超过 leaseTime 锁会提前释放；生产用 Redisson。

### 6.7 Sentinel 熔断降级 + Feign
```yaml
spring:
  cloud:
    nacos: { discovery: { server-addr: localhost:8848 } }
    sentinel: { transport: { dashboard: localhost:8858 } }
    openfeign:
      client:
        config:
          default: { connect-timeout: 1000, read-timeout: 3000 }
feign:
  sentinel:
    enabled: true
```

```java
@FeignClient(name = "stock-service", fallbackFactory = StockClientFallback.class)
public interface StockClient {
    @GetMapping("/stock/{skuId}")
    Integer stock(@PathVariable("skuId") long skuId);
}

@Component
@Slf4j
public class StockClientFallback implements FallbackFactory<StockClient> {
    @Override
    public StockClient create(Throwable cause) {
        return skuId -> {
            log.warn("stock-service degrade, sku={}", skuId, cause);
            return -1;   // 兜底：前端显示"库存查询中"
        };
    }
}

// 代码方式定义熔断规则（生产放 Nacos 动态推送）
@Configuration
public class SentinelRules {
    @PostConstruct
    public void init() {
        DegradeRule slow = new DegradeRule("GET:http://stock-service/stock/{skuId}")
                .setGrade(RuleConstant.DEGRADE_GRADE_RT)
                .setCount(500)                  // 超过 500ms 算慢调用
                .setSlowRatioThreshold(0.5)     // 慢调用比例 50%
                .setMinRequestAmount(10)
                .setStatIntervalMs(10000)
                .setTimeWindow(10);             // 熔断 10 秒后半开
        DegradeRuleManager.loadRules(List.of(slow));
    }
}
```

### 6.8 Gateway 全局鉴权过滤器
```java
@Component
@RequiredArgsConstructor
public class AuthGlobalFilter implements GlobalFilter, Ordered {

    private final ReactiveStringRedisTemplate redis;   // 必须用响应式客户端，不能阻塞
    private static final List<String> WHITE = List.of("/auth/login", "/public/");

    @Override
    public Mono<Void> filter(ServerWebExchange ex, GatewayFilterChain chain) {
        String path = ex.getRequest().getURI().getPath();
        if (WHITE.stream().anyMatch(path::startsWith)) return chain.filter(ex);

        String token = ex.getRequest().getHeaders().getFirst(HttpHeaders.AUTHORIZATION);
        if (token == null) return unauthorized(ex);

        return redis.opsForValue().get("session:" + token)
                .flatMap(uid -> chain.filter(ex.mutate()
                        .request(r -> r.header("X-User-Id", uid))   // 透传用户 ID 给下游
                        .build()))
                .switchIfEmpty(Mono.defer(() -> unauthorized(ex)));
    }

    private Mono<Void> unauthorized(ServerWebExchange ex) {
        ex.getResponse().setStatusCode(HttpStatus.UNAUTHORIZED);
        return ex.getResponse().setComplete();
    }

    @Override public int getOrder() { return -100; }
}
```

### 6.9 演示：事务失效和 rollback-only
```java
@Service
@RequiredArgsConstructor
public class TxDemoService {
    private final UserMapper mapper;
    @Lazy @Autowired private TxDemoService self;   // 自注入代理，解决内部调用失效

    public void outerWrong() {
        this.inner();          // 不走代理，inner 上的 @Transactional 失效
    }
    public void outerRight() {
        self.inner();          // 走代理，事务生效
    }

    @Transactional
    public void inner() { mapper.insert("a"); throw new RuntimeException("boom"); }

    // rollback-only 演示
    @Transactional
    public void a() {
        mapper.insert("a");
        try { self.b(); } catch (Exception ignore) {}
        // 提交时抛 UnexpectedRollbackException：b 已把共享事务标记为 rollback-only
    }
    @Transactional
    public void b() { throw new RuntimeException("b fail"); }
    // 把 b 改成 @Transactional(propagation = Propagation.NESTED) 或 REQUIRES_NEW 就能让 a 正常提交
}
```

### 6.10 代码亮点
| 代码点 | 能讲什么 |
|---|---|
| `ResponseBodyAdvice` 处理 String | 消息转换器的坑 |
| `TaskDecorator` 传 MDC | ThreadLocal 跨线程 |
| OpLog `REQUIRES_NEW` | 传播行为的实际用途 |
| `@TransactionalEventListener(AFTER_COMMIT)` | 事务提交后再发消息、删缓存 |
| 注入 `List<PayStrategy>` | 策略模式 + 开闭原则 |
| 自定义 Starter + `@ConditionalOnMissingBean` | 自动配置原理 |
| Sentinel 慢调用熔断 + fallbackFactory | 防雪崩 |
| Gateway 用 Reactive Redis | 不能阻塞 Netty 线程 |
| 自注入 + rollback-only | 事务失效和传播行为 |

---

## 七、答题模板
1. **IoC**：生命周期、三级缓存、扩展点（BeanPostProcessor）。
2. **AOP**：代理方式、内部调用失效。
3. **事务**：原理、失效场景、传播行为。
4. **Boot**：自动配置、启动流程、Starter。
5. **Cloud**：注册中心 AP/CP、熔断限流、网关、分布式事务。
