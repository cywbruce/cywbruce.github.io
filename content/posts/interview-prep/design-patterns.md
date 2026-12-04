---
title: "设计模式面试题库：原则 + 23 种模式 + 框架源码中的应用 + 业务场景 + Java 实现"
date: 2026-12-03
order: 430
summary: "SOLID、23 种模式、框架源码中的应用，策略/责任链/状态机等业务实现"
kind: qa
---

> 结构：主问 → 追问 → 答案。面试重点不是背定义，而是：**为什么用、在框架哪里用了、在业务里怎么用**。设计模式没有集群环境，所以把"集群搭建"换成了"框架源码中的应用"。

---

## 一、设计原则

### 1. SOLID 原则？（初级）

**主问：** SOLID 原则？
| 原则 | 含义 | 例子 |
|---|---|---|
| **S** 单一职责 | 一个类只有一个引起它变化的原因 | Controller / Service / Repository 分层 |
| **O** 开闭原则 | 对扩展开放，对修改关闭 | 新增支付方式只加一个策略类 |
| **L** 里氏替换 | 子类可以替换父类而不破坏程序 | 正方形继承长方形违反了它 |
| **I** 接口隔离 | 不强迫依赖用不到的方法，接口要小 | 拆分 `Readable` / `Writable` |
| **D** 依赖倒置 | 依赖抽象而不是具体实现 | Service 依赖 `UserRepository` 接口，Spring 注入实现 |
- 其他：**迪米特法则**（最少知道，只和直接朋友通信）、**合成复用**（优先组合而不是继承）、DRY、KISS、YAGNI。
- **追问：为什么优先组合而不是继承？** 继承是强耦合（父类改动影响所有子类，破坏封装）、编译期确定、Java 单继承；组合可以运行时替换、更灵活。装饰器、策略、桥接都是组合的体现。

### 2. 设计模式分类？（初级）

**主问：** 设计模式分类？
- **创建型（5）**：单例、工厂方法、抽象工厂、建造者、原型 —— 关注对象怎么创建。
- **结构型（7）**：适配器、装饰器、代理、外观、桥接、组合、享元 —— 关注类和对象怎么组合。
- **行为型（11）**：策略、模板方法、观察者、责任链、命令、状态、迭代器、中介者、备忘录、访问者、解释器 —— 关注对象之间怎么协作。
- 面试高频：**单例、工厂、建造者、代理、装饰器、适配器、策略、模板方法、观察者、责任链、状态**。

---

## 二、创建型

### 3. 单例模式有几种写法？哪种最好？（必问）（中级）

**主问：** 单例模式有几种写法？哪种最好？（必问）
| 写法 | 线程安全 | 懒加载 | 说明 |
|---|---|---|---|
| 饿汉式 | 是 | 否 | 类加载时创建，简单 |
| 懒汉式（synchronized 方法） | 是 | 是 | 每次获取都加锁，性能差 |
| **双重检查锁（DCL）** | 是（需 volatile） | 是 | 见代码 |
| **静态内部类** | 是 | 是 | 利用类加载机制，推荐 |
| **枚举** | 是 | 否 | 防反射、防反序列化破坏，《Effective Java》推荐 |
- **追问：DCL 为什么要 volatile？** 防止指令重排导致其他线程拿到未初始化完成的对象（见并发题库主问 3）。
- **追问：为什么两次判空？** 第一次判空避免每次加锁（性能）；第二次判空防止多个线程同时通过第一次判空后重复创建。
- **追问：怎么破坏单例？怎么防？**
  - **反射**：`setAccessible(true)` 调用私有构造器 → 构造器里判断实例已存在就抛异常；枚举天然防反射（`Constructor.newInstance` 对枚举直接抛异常）。
  - **反序列化**：每次反序列化创建新对象 → 实现 `readResolve()` 返回单例；枚举天然防。
  - **克隆**：不实现 Cloneable 或重写 clone 抛异常。
- **追问：Spring 的单例和设计模式的单例一样吗？** 不一样。Spring 单例是**容器级别**（每个容器中一个 Bean 名称对应一个实例，同一个类可以定义多个 Bean），通过单例注册表（`singletonObjects` Map）实现；设计模式单例是 **ClassLoader 级别**全局唯一。
- **追问：JDK 里的单例？** `Runtime.getRuntime()`（饿汉）、`Desktop`。

### 4. 简单工厂、工厂方法、抽象工厂区别？（初级）

**主问：** 简单工厂、工厂方法、抽象工厂区别？
- **简单工厂**：一个工厂类根据参数 `if/switch` 创建不同产品，新增产品要修改工厂（违反开闭）。例：`Calendar.getInstance()`、`LoggerFactory.getLogger()`。
- **工厂方法**：定义创建产品的接口，由子类决定创建哪个产品，新增产品新增工厂子类。例：Spring `FactoryBean`、集合的 `iterator()`。
- **抽象工厂**：创建**一系列相关产品**（产品族），比如 `MySQLFactory` 创建 MySQL 的 Connection、Statement；换产品族只需换工厂。例：JDBC 的 `Connection` 创建 `Statement`、`PreparedStatement`；Spring `BeanFactory`。
- **追问：业务里怎么用？** 通常用"简单工厂 + Spring Map 注入"代替 if-else（见场景 1），既简单又满足开闭。

### 5. 建造者模式？（初级）

**主问：** 建造者模式？
- 用于**构造参数多、有可选参数、需要校验**的复杂对象，链式调用可读性好，可以构建不可变对象。
- 例：`StringBuilder`、Lombok `@Builder`、OkHttp `Request.Builder`、Spring `UriComponentsBuilder`、`BeanDefinitionBuilder`、Elasticsearch Java Client 的 Lambda Builder、`HttpClient.newBuilder()`。
- **追问：和工厂模式区别？** 工厂关注"创建哪种对象"，一步得到；建造者关注"怎么一步步组装一个复杂对象"。
- **追问：和构造器重载（伸缩构造器）比？** 参数多时构造器参数顺序容易写错、可读性差；JavaBean setter 方式对象在构造过程中处于不一致状态、无法不可变。

### 6. 原型模式？深拷贝和浅拷贝？（初级）

**主问：** 原型模式？深拷贝和浅拷贝？
- 通过复制已有对象创建新对象（创建成本高时）。Java `Cloneable` + `clone()`。Spring 的 prototype 作用域名字来源于此（但实现是每次新建，不是克隆）。
- **浅拷贝**：只复制字段值，引用类型字段指向同一对象；**深拷贝**：递归复制引用对象。深拷贝方式：手动 clone 每个字段、序列化反序列化（JSON / Java 序列化）、拷贝构造器。
- **追问：BeanUtils.copyProperties 是深拷贝吗？** 浅拷贝。嵌套对象和集合共享引用，修改会互相影响。

---

## 三、结构型

### 7. 代理模式？静态代理、JDK 动态代理、CGLIB？（必问）（中级）

**主问：** 代理模式？静态代理、JDK 动态代理、CGLIB？（必问）
- 为对象提供一个代理来控制访问，在不修改目标的情况下增强（日志、事务、权限、远程调用、懒加载）。
| | 静态代理 | JDK 动态代理 | CGLIB |
|---|---|---|---|
| 生成时机 | 编译期手写 | 运行时 `Proxy.newProxyInstance` | 运行时 ASM 生成字节码 |
| 要求 | 每个类写一个代理 | 目标必须实现接口 | 生成子类，不能代理 final 类和方法 |
| 原理 | 组合 | 实现同样的接口，调用转发给 `InvocationHandler` | 继承目标类，`MethodInterceptor` 拦截 |
- **应用**：Spring AOP（`@Transactional`、`@Async`、`@Cacheable`）、MyBatis Mapper 接口（JDK 代理，`MapperProxy` 把方法调用转成 SQL 执行）、Feign / Dubbo 客户端（接口代理成远程调用）、Hibernate 懒加载。
- **追问：Spring 默认用哪种？** Spring Framework：有接口用 JDK，没有用 CGLIB；Spring Boot 2.0+ 默认 `proxyTargetClass=true` 统一用 CGLIB（避免注入实现类时报错）。
- **追问：代理和装饰器区别？** 结构几乎一样。意图不同：代理**控制访问**（客户端通常不知道代理存在，代理自己决定创建目标）；装饰器**增强功能**（客户端主动层层包装，可以叠加多个）。

### 8. 装饰器模式？（初级）

**主问：** 装饰器模式？
- 动态地给对象添加职责，比继承灵活，可以层层嵌套组合。
- 例：**Java IO** `new BufferedReader(new InputStreamReader(new FileInputStream(f)))`；`Collections.synchronizedList()`、`unmodifiableList()`；Spring `TransactionAwareCacheDecorator`、`BeanWrapper`；MyBatis 二级缓存（`LruCache`、`SynchronizedCache`、`LoggingCache` 层层装饰 `PerpetualCache`）；Dubbo SPI 的 Wrapper 类（见 Dubbo 题库主问 3）。

### 9. 适配器模式？（初级）

**主问：** 适配器模式？
- 把一个接口转换成客户端期望的另一个接口，让不兼容的类可以一起工作。
- 例：`Arrays.asList()`、`InputStreamReader`（字节流 → 字符流）；**Spring MVC `HandlerAdapter`**（不同类型的 Handler：`@RequestMapping` 方法、`HttpRequestHandler`、`Controller` 接口，统一由适配器调用）；Spring AOP `AdvisorAdapter`（把各种 Advice 适配成 `MethodInterceptor`）；SLF4J 适配 Log4j / Logback。
- **业务**：对接多个第三方（短信、支付、物流），每个厂商的 API 不同，写适配器统一成内部接口。

### 10. 外观、桥接、组合、享元？（中级）

**主问：** 外观、桥接、组合、享元？
- **外观（Facade）**：为复杂子系统提供统一的简单入口。例：SLF4J 是日志的外观；Spring `JdbcTemplate`；业务里的聚合服务（下单接口内部调用库存、优惠券、支付）。
- **桥接（Bridge）**：抽象和实现分离，两个维度独立变化（避免类爆炸 m × n）。例：**JDBC**（`DriverManager` / `Connection` 抽象 + 各数据库 Driver 实现）；消息发送（消息类型：普通 / 加急 × 渠道：短信 / 邮件）。
- **组合（Composite）**：树形结构，叶子和容器统一对待。例：菜单树、组织架构、文件目录、Spring `CompositeCacheManager`、MyBatis 的 `SqlNode`（动态 SQL 的 `MixedSqlNode`）。
- **享元（Flyweight）**：共享细粒度对象减少内存。例：**`Integer.valueOf()` 缓存 -128~127**（所以 `Integer a = 127, b = 127; a == b` 为 true，128 为 false）、String 常量池、线程池、连接池。

---

## 四、行为型

### 11. 策略模式？（必问）（中级）

**主问：** 策略模式？（必问）
- 定义一系列算法，封装起来可以互相替换，消除大量 if-else。
- 例：`Comparator`、`ThreadPoolExecutor` 的拒绝策略 `RejectedExecutionHandler`、Spring `Resource`（ClassPath / File / URL）、`InstantiationStrategy`、Dubbo 负载均衡 `LoadBalance`、Spring Security 的认证 Provider。
- **业务**：支付方式、优惠计算（满减、折扣、立减）、会员等级定价、导出格式（Excel / CSV / PDF）。（代码见第七部分）
- **追问：策略模式和状态模式区别？** 结构相同。策略由**客户端选择**，策略之间相互独立；状态由**对象内部状态驱动**，状态之间会互相转换（状态对象知道下一个状态）。

### 12. 模板方法模式？（中级）

**主问：** 模板方法模式？
- 父类定义算法骨架（final 方法），把可变步骤延迟到子类实现（抽象方法 / 钩子方法）。
- 例：**`AbstractQueuedSynchronizer`**（`acquire` 骨架，子类实现 `tryAcquire`）、`AbstractList`、`HttpServlet.service()`（分派到 doGet / doPost）、**Spring `AbstractApplicationContext.refresh()`**（`onRefresh()`、`postProcessBeanFactory()` 留给子类）、`JdbcTemplate`（模板 + 回调的变体）、`RestTemplate`。
- **追问：模板方法和策略？** 模板方法用**继承**复用骨架，策略用**组合**替换整个算法。Spring 的 `XxxTemplate` 更多是"模板 + 回调（Callback）"，用组合代替继承。

### 13. 观察者模式（发布订阅）？（中级）

**主问：** 观察者模式（发布订阅）？
- 一对多依赖，被观察者状态变化时自动通知所有观察者。
- 例：**Spring 事件**（`ApplicationEvent` + `ApplicationListener` / `@EventListener`，`ApplicationEventMulticaster` 广播）、`PropertyChangeListener`、Guava `EventBus`、ZooKeeper Watcher、Nacos 配置监听、Reactor / RxJava。
- **追问：观察者模式和发布订阅区别？** 观察者：被观察者直接持有观察者列表，同步调用，耦合较紧；发布订阅：中间有消息代理（Broker / EventBus），发布者和订阅者互不知道对方，通常异步（MQ 是典型）。
- **业务**：用户注册后发券、发欢迎邮件、加积分 → 发布 `UserRegisteredEvent`，各监听器处理，新增功能不改注册代码。

### 14. 责任链模式？（必问）（中级）

**主问：** 责任链模式？（必问）
- 请求沿着处理者链传递，每个处理者决定处理或交给下一个。
- 例：**Servlet `FilterChain`**、**Spring MVC `HandlerInterceptor`**、**Spring Security `SecurityFilterChain`**、**Spring AOP 拦截器链**（`ReflectiveMethodInvocation.proceed()`）、Netty `ChannelPipeline`、Dubbo / Sentinel 的 Filter / Slot 链、MyBatis 插件（`InterceptorChain`）。
- **业务**：下单前校验（参数 → 风控 → 库存 → 优惠券）、审批流（组长 → 经理 → 总监，按金额决定审批到哪一级）、敏感词过滤。（代码见第七部分）
- **追问：两种实现方式？** 链表式（每个处理者持有 next，`if (canHandle) ... else next.handle()`）；集合 + 索引式（`FilterChain` 内部维护列表和当前位置，处理者调用 `chain.doFilter()` 继续，可以在前后都执行逻辑）。

### 15. 状态模式？（中级）

**主问：** 状态模式？
- 对象行为随内部状态改变，每个状态一个类，状态转换逻辑封装在状态类里，替代大量 `switch(status)`。
- **业务**：订单状态机（待支付 → 已支付 → 已发货 → 已完成 / 已取消），每个状态只允许特定操作（待支付才能取消和支付，已发货才能确认收货）。框架：Spring StateMachine、COLA StateMachine。（代码见第七部分）

### 16. 命令、迭代器、中介者、备忘录、访问者、解释器？（高级）

**主问：** 命令、迭代器、中介者、备忘录、访问者、解释器？
| 模式 | 一句话 | 例子 |
|---|---|---|
| 命令 | 把请求封装成对象，支持排队、撤销、日志 | `Runnable` 提交到线程池、Redis AOF 记录命令、编辑器撤销 |
| 迭代器 | 顺序访问集合元素而不暴露内部结构 | `Iterator`、MyBatis `Cursor` |
| 中介者 | 对象之间通过中介通信，网状变星状 | MVC 的 Controller、聊天室服务器、Spring `ApplicationContext` |
| 备忘录 | 保存和恢复对象状态 | 撤销、游戏存档、事务回滚点（savepoint） |
| 访问者 | 不修改元素类，增加对元素的新操作 | ASM `ClassVisitor`、编译器 AST、Spring `BeanDefinitionVisitor` |
| 解释器 | 定义语法并解释 | Spring SpEL、正则表达式、规则引擎 |

---

## 五、框架源码中的设计模式汇总（高频追问："Spring 用了哪些设计模式？"）

| 框架 | 模式 | 位置 |
|---|---|---|
| **Spring** | 工厂 | `BeanFactory`、`FactoryBean` |
| | 单例 | Bean 默认 singleton，`DefaultSingletonBeanRegistry` |
| | 代理 | AOP、`@Transactional` |
| | 模板方法 | `AbstractApplicationContext.refresh()`、`JdbcTemplate` |
| | 观察者 | `ApplicationEvent` / `ApplicationListener` |
| | 适配器 | `HandlerAdapter`、`AdvisorAdapter` |
| | 责任链 | AOP 拦截器链、`HandlerExecutionChain` |
| | 策略 | `Resource`、`InstantiationStrategy` |
| | 装饰器 | `BeanWrapper`、`TransactionAwareCacheDecorator` |
| | 建造者 | `BeanDefinitionBuilder`、`UriComponentsBuilder` |
| **MyBatis** | 代理 | `MapperProxy` |
| | 建造者 | `SqlSessionFactoryBuilder`、`XMLConfigBuilder` |
| | 装饰器 | 二级缓存 Cache 装饰链 |
| | 责任链 | 插件 `InterceptorChain` |
| | 模板方法 | `BaseExecutor`（`doQuery` 由子类实现） |
| | 组合 | 动态 SQL `SqlNode` |
| **JDK** | 装饰器 | IO 流 |
| | 享元 | `Integer.valueOf`、String 常量池 |
| | 迭代器 | `Iterator` |
| | 模板方法 | AQS、`AbstractList` |
| | 策略 | `Comparator`、拒绝策略 |
| | 观察者 | `java.util.Observer`（已废弃）、`PropertyChangeSupport` |
| **Netty / Dubbo** | 责任链 | `ChannelPipeline`、Filter 链 |
| | 装饰器 | Dubbo SPI Wrapper |
| | 工厂 / 策略 | `ExtensionLoader`、`LoadBalance` |
| | 观察者 | `ChannelFuture` 的 Listener |

---

## 六、业务场景题

### 场景1：消除大量 if-else（支付方式 / 渠道 / 业务类型）
- **策略 + 工厂**：每种类型一个策略类，Spring 注入 `List<Strategy>` 转成 Map，按类型路由。新增类型只需新增一个类（开闭原则）。
- **追问：策略太多类爆炸？** 简单逻辑可以用枚举 + Lambda（`enum PayType { ALIPAY(o -> ...) }`）或 `Map<String, Function>`；复杂逻辑才用类。

### 场景2：订单状态流转混乱，到处是 `if (status == ...)`
- **状态模式 / 状态机**：定义状态、事件、转换（`from + event → to + action`），所有转换集中配置；数据库更新用 `UPDATE ... WHERE status = 旧状态` 保证并发安全（乐观锁），非法转换直接拒绝。

### 场景3：下单前的一系列校验，经常增删校验项
- **责任链**：每个校验器实现同一接口，`@Order` 排序，Spring 注入列表依次执行；新增校验加一个 Bean 即可。

### 场景4：注册成功后要做 N 件事（发券、积分、邮件、埋点），以后还会加
- **观察者**：发布领域事件，监听器各自处理；非核心的用 `@Async` 或 MQ 异步；需要在事务提交后执行用 `@TransactionalEventListener`（见 Spring 题库场景 3）。

### 场景5：对接多家第三方短信 / 物流 / 支付，接口各不相同
- **适配器**把各家 API 适配成统一的内部接口 + **策略 / 工厂**按配置选择厂商 + **装饰器**统一添加重试、限流、日志、降级（主厂商失败切换备用厂商）。

### 场景6：导出报表：数据查询、格式转换、上传、通知流程固定，但不同报表的查询和格式不同
- **模板方法**：抽象类定义 `export()` 骨架（final），子类实现 `queryData()`、`toRows()`；通用的上传和通知在父类完成。

### 场景7：复杂查询条件对象 / 请求对象构造
- **建造者**：构建不可变的查询对象，`build()` 时统一校验（比如时间范围不能超过 90 天）。

### 场景8：给已有服务统一加缓存、日志、重试，不想改原代码
- **代理（AOP）**：自定义注解 + 切面；或者 **装饰器**手动包装（对不由 Spring 管理的对象）。

---

## 七、Java 实现

### 7.1 单例：DCL、静态内部类、枚举
```java
// 双重检查锁
public class DclSingleton {
    private static volatile DclSingleton instance;      // volatile 防止重排序
    private DclSingleton() {
        if (instance != null) throw new IllegalStateException("禁止反射创建");
    }
    public static DclSingleton getInstance() {
        if (instance == null) {                          // 第一次检查：避免每次加锁
            synchronized (DclSingleton.class) {
                if (instance == null) {                  // 第二次检查：防止重复创建
                    instance = new DclSingleton();
                }
            }
        }
        return instance;
    }
    private Object readResolve() { return getInstance(); }   // 防反序列化破坏（需实现 Serializable 时）
}

// 静态内部类：类加载机制保证线程安全 + 懒加载
public class HolderSingleton {
    private HolderSingleton() {}
    private static class Holder { static final HolderSingleton INSTANCE = new HolderSingleton(); }
    public static HolderSingleton getInstance() { return Holder.INSTANCE; }
}

// 枚举：防反射、防反序列化
public enum EnumSingleton {
    INSTANCE;
    private final AtomicLong counter = new AtomicLong();
    public long next() { return counter.incrementAndGet(); }
}
```

### 7.2 策略 + 工厂：优惠计算
```java
public enum CouponType { FULL_REDUCTION, DISCOUNT, DIRECT }

public record Coupon(CouponType type, long threshold, long amount, int discountPercent) {}

public interface CouponStrategy {
    CouponType type();
    long calc(long orderAmount, Coupon c);      // 返回优惠金额（分）
}

@Component
public class FullReductionStrategy implements CouponStrategy {       // 满 100 减 20
    public CouponType type() { return CouponType.FULL_REDUCTION; }
    public long calc(long amt, Coupon c) { return amt >= c.threshold() ? c.amount() : 0; }
}

@Component
public class DiscountStrategy implements CouponStrategy {            // 打 8 折，最多减 50
    public CouponType type() { return CouponType.DISCOUNT; }
    public long calc(long amt, Coupon c) { return Math.min(amt * (100 - c.discountPercent()) / 100, c.amount()); }
}

@Component
public class DirectStrategy implements CouponStrategy {              // 立减
    public CouponType type() { return CouponType.DIRECT; }
    public long calc(long amt, Coupon c) { return Math.min(amt, c.amount()); }
}

@Component
public class CouponCalculator {
    private final Map<CouponType, CouponStrategy> strategies;

    public CouponCalculator(List<CouponStrategy> list) {              // Spring 注入所有实现 → 工厂
        this.strategies = list.stream().collect(Collectors.toMap(CouponStrategy::type, Function.identity()));
    }

    public long discount(long orderAmount, Coupon c) {
        CouponStrategy s = strategies.get(c.type());
        if (s == null) throw new IllegalArgumentException("不支持的券类型 " + c.type());
        return s.calc(orderAmount, c);
    }
}
```

### 7.3 责任链：下单校验
```java
public record OrderContext(long userId, long skuId, int count, String couponId, Map<String, Object> attrs) {}

public interface OrderValidator {
    void validate(OrderContext ctx);            // 不通过抛 BizException
}

@Component @Order(1)
public class ParamValidator implements OrderValidator {
    public void validate(OrderContext c) { if (c.count() <= 0 || c.count() > 99) throw new BizException(400, "数量非法"); }
}

@Component @Order(2) @RequiredArgsConstructor
public class RiskValidator implements OrderValidator {
    private final RiskClient risk;
    public void validate(OrderContext c) { if (risk.isBlack(c.userId())) throw new BizException(403, "账号存在风险"); }
}

@Component @Order(3) @RequiredArgsConstructor
public class StockValidator implements OrderValidator {
    private final StockClient stock;
    public void validate(OrderContext c) { if (stock.get(c.skuId()) < c.count()) throw new BizException(409, "库存不足"); }
}

@Component @Order(4) @RequiredArgsConstructor
public class CouponValidator implements OrderValidator {
    private final CouponClient coupon;
    public void validate(OrderContext c) {
        if (c.couponId() != null && !coupon.usable(c.userId(), c.couponId())) throw new BizException(400, "优惠券不可用");
    }
}

@Service
@RequiredArgsConstructor
public class OrderValidationChain {
    private final List<OrderValidator> validators;        // Spring 按 @Order 排序注入
    public void check(OrderContext ctx) { validators.forEach(v -> v.validate(ctx)); }
}
```

**Filter 风格（可以在前后执行逻辑）**
```java
public interface Handler { void handle(Request req, Chain chain); }

public final class Chain {
    private final List<Handler> handlers;
    private int pos = 0;
    public Chain(List<Handler> handlers) { this.handlers = handlers; }
    public void proceed(Request req) {
        if (pos < handlers.size()) handlers.get(pos++).handle(req, this);
    }
}

// 计时 Handler：调用 chain.proceed 前后都能执行逻辑，和 Servlet Filter / AOP 拦截器一样
public class TimingHandler implements Handler {
    public void handle(Request req, Chain chain) {
        long t = System.nanoTime();
        try { chain.proceed(req); }
        finally { System.out.println("cost " + (System.nanoTime() - t) / 1000 + "us"); }
    }
}
```

### 7.4 状态模式：订单状态机
```java
public enum OrderStatus { UNPAID, PAID, SHIPPED, COMPLETED, CANCELED }
public enum OrderEvent { PAY, CANCEL, SHIP, CONFIRM }

/** 每个状态一个类：只实现自己允许的事件，其他事件默认拒绝 */
public interface OrderState {
    OrderStatus status();
    default OrderStatus on(OrderEvent e) {
        throw new BizException(409, "状态 " + status() + " 不允许操作 " + e);
    }
}

public class UnpaidState implements OrderState {
    public OrderStatus status() { return OrderStatus.UNPAID; }
    public OrderStatus on(OrderEvent e) {
        return switch (e) {
            case PAY -> OrderStatus.PAID;
            case CANCEL -> OrderStatus.CANCELED;
            default -> OrderState.super.on(e);
        };
    }
}
public class PaidState implements OrderState {
    public OrderStatus status() { return OrderStatus.PAID; }
    public OrderStatus on(OrderEvent e) { return e == OrderEvent.SHIP ? OrderStatus.SHIPPED : OrderState.super.on(e); }
}
public class ShippedState implements OrderState {
    public OrderStatus status() { return OrderStatus.SHIPPED; }
    public OrderStatus on(OrderEvent e) { return e == OrderEvent.CONFIRM ? OrderStatus.COMPLETED : OrderState.super.on(e); }
}
public class FinalState implements OrderState {          // 已完成 / 已取消：终态，任何事件都拒绝
    private final OrderStatus s;
    public FinalState(OrderStatus s) { this.s = s; }
    public OrderStatus status() { return s; }
}

@Service
@RequiredArgsConstructor
public class OrderStateMachine {
    private final OrderMapper orderMapper;
    private final ApplicationEventPublisher publisher;
    private static final Map<OrderStatus, OrderState> STATES = Map.of(
            OrderStatus.UNPAID, new UnpaidState(),
            OrderStatus.PAID, new PaidState(),
            OrderStatus.SHIPPED, new ShippedState(),
            OrderStatus.COMPLETED, new FinalState(OrderStatus.COMPLETED),
            OrderStatus.CANCELED, new FinalState(OrderStatus.CANCELED));

    @Transactional
    public OrderStatus fire(String orderNo, OrderEvent event) {
        OrderStatus from = orderMapper.getStatus(orderNo);
        OrderStatus to = STATES.get(from).on(event);                       // 非法转换在这里抛异常
        // 乐观锁：并发时只有一个转换能成功（比如支付回调和超时取消同时到达）
        if (orderMapper.updateStatus(orderNo, from, to) == 0) {             // UPDATE ... WHERE order_no=? AND status=?
            throw new BizException(409, "订单状态已变化，请重试");
        }
        publisher.publishEvent(new OrderStatusChanged(orderNo, from, to, event));   // 观察者：后续动作解耦
        return to;
    }

    public record OrderStatusChanged(String orderNo, OrderStatus from, OrderStatus to, OrderEvent event) {}
}
```

### 7.5 观察者：领域事件
```java
public record UserRegistered(long userId, String email) {}

@Service
@RequiredArgsConstructor
public class RegisterService {
    private final UserMapper userMapper;
    private final ApplicationEventPublisher publisher;

    @Transactional
    public long register(String email) {
        long id = userMapper.insert(email);
        publisher.publishEvent(new UserRegistered(id, email));     // 注册逻辑不知道后面有哪些动作
        return id;
    }
}

@Component
@Slf4j
public class RegisterListeners {
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Async("bizExecutor")
    public void sendCoupon(UserRegistered e) { log.info("send new-user coupon to {}", e.userId()); }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Async("bizExecutor")
    public void sendWelcomeMail(UserRegistered e) { log.info("send welcome mail to {}", e.email()); }
    // 新增功能：再加一个监听方法，RegisterService 不用改
}
```

### 7.6 模板方法：报表导出
```java
public abstract class AbstractExporter<T> {

    /** 模板方法：final 固定流程 */
    public final String export(ExportReq req) {
        validate(req);
        List<T> data = queryData(req);                         // 子类实现
        List<List<String>> rows = toRows(data);                // 子类实现
        byte[] file = writeExcel(header(), rows);              // 通用
        String url = upload(req.taskId() + ".xlsx", file);     // 通用
        afterExport(req, url);                                 // 钩子：子类可选覆盖
        return url;
    }

    protected void validate(ExportReq req) {
        if (Duration.between(req.start(), req.end()).toDays() > 90) throw new BizException(400, "最多导出 90 天");
    }
    protected abstract List<String> header();
    protected abstract List<T> queryData(ExportReq req);
    protected abstract List<List<String>> toRows(List<T> data);
    protected void afterExport(ExportReq req, String url) {}   // 钩子方法

    private byte[] writeExcel(List<String> header, List<List<String>> rows) { /* EasyExcel / POI */ return new byte[0]; }
    private String upload(String name, byte[] file) { /* 对象存储 */ return "https://oss/" + name; }
}

@Component
public class OrderExporter extends AbstractExporter<OrderDTO> {
    protected List<String> header() { return List.of("订单号", "金额", "状态"); }
    protected List<OrderDTO> queryData(ExportReq req) { return List.of(); }
    protected List<List<String>> toRows(List<OrderDTO> d) {
        return d.stream().map(o -> List.of(o.orderNo(), String.valueOf(o.amount()), o.status())).toList();
    }
    @Override protected void afterExport(ExportReq req, String url) { /* 发站内信通知下载 */ }
}
```

### 7.7 适配器 + 装饰器：多厂商短信
```java
/** 内部统一接口 */
public interface SmsSender {
    String name();
    void send(String phone, String templateId, Map<String, String> params);
}

/** 适配器：把阿里云 SDK 适配成内部接口（厂商 SDK 的方法名、参数结构各不相同） */
@Component
@RequiredArgsConstructor
public class AliyunSmsAdapter implements SmsSender {
    private final AliyunSmsClient client;                     // 第三方 SDK
    public String name() { return "aliyun"; }
    public void send(String phone, String tpl, Map<String, String> params) {
        AliyunResult r = client.sendSms(new AliyunSendRequest(phone, "签名", tpl, toJson(params)));
        if (!"OK".equals(r.code())) throw new SmsException(name() + ":" + r.message());
    }
    private String toJson(Map<String, String> m) { return m.toString(); }
}

@Component
@RequiredArgsConstructor
public class TencentSmsAdapter implements SmsSender {
    private final TencentSmsClient client;
    public String name() { return "tencent"; }
    public void send(String phone, String tpl, Map<String, String> params) {
        client.send(new String[]{"+86" + phone}, tpl, params.values().toArray(String[]::new));
    }
}

/** 装饰器：在不修改适配器的前提下叠加重试、故障切换 */
public class FailoverSmsSender implements SmsSender {
    private final List<SmsSender> delegates;                  // 主 → 备
    public FailoverSmsSender(List<SmsSender> delegates) { this.delegates = delegates; }
    public String name() { return "failover"; }
    public void send(String phone, String tpl, Map<String, String> params) {
        RuntimeException last = null;
        for (SmsSender s : delegates) {
            try { s.send(phone, tpl, params); return; }
            catch (RuntimeException e) { last = e; }          // 换下一个厂商
        }
        throw last;
    }
}

public class LoggingSmsSender implements SmsSender {
    private final SmsSender delegate;
    public LoggingSmsSender(SmsSender d) { this.delegate = d; }
    public String name() { return delegate.name(); }
    public void send(String phone, String tpl, Map<String, String> params) {
        long t = System.currentTimeMillis();
        try { delegate.send(phone, tpl, params); }
        finally { LoggerFactory.getLogger("sms").info("sms {} {} cost={}ms", phone.replaceAll("(\\d{3})\\d{4}(\\d{4})", "$1****$2"), tpl, System.currentTimeMillis() - t); }
    }
}

@Configuration
public class SmsConfig {
    @Bean @Primary
    public SmsSender smsSender(AliyunSmsAdapter aliyun, TencentSmsAdapter tencent) {
        return new LoggingSmsSender(new FailoverSmsSender(List.of(aliyun, tencent)));   // 层层装饰
    }
}
```

### 7.8 JDK 动态代理手写（理解 AOP / MyBatis Mapper）
```java
public interface UserMapper { String findName(long id); }

/** 类似 MyBatis MapperProxy：接口没有实现类，调用被翻译成"执行 SQL" */
public class MapperProxy implements InvocationHandler {
    private final Map<String, String> sqls = Map.of("findName", "SELECT name FROM user WHERE id = ?");

    @SuppressWarnings("unchecked")
    public static <T> T create(Class<T> iface) {
        return (T) Proxy.newProxyInstance(iface.getClassLoader(), new Class<?>[]{iface}, new MapperProxy());
    }

    @Override
    public Object invoke(Object proxy, Method m, Object[] args) {
        if (m.getDeclaringClass() == Object.class) {            // toString / hashCode / equals 不拦截
            try { return m.invoke(this, args); } catch (Exception e) { throw new RuntimeException(e); }
        }
        String sql = sqls.get(m.getName());
        System.out.println("execute: " + sql + " params=" + Arrays.toString(args));
        return "user-" + args[0];                               // 模拟查询结果
    }

    public static void main(String[] args) {
        UserMapper mapper = MapperProxy.create(UserMapper.class);
        System.out.println(mapper.findName(1L));
    }
}
```

### 7.9 建造者：不可变查询对象 + 校验
```java
public final class OrderQuery {
    private final Long userId;
    private final List<String> statuses;
    private final LocalDate start, end;
    private final int page, size;

    private OrderQuery(Builder b) {
        this.userId = b.userId; this.statuses = List.copyOf(b.statuses);
        this.start = b.start; this.end = b.end; this.page = b.page; this.size = b.size;
    }
    public static Builder builder() { return new Builder(); }

    public static final class Builder {
        private Long userId;
        private final List<String> statuses = new ArrayList<>();
        private LocalDate start = LocalDate.now().minusDays(30), end = LocalDate.now();
        private int page = 0, size = 20;

        public Builder userId(long id) { this.userId = id; return this; }
        public Builder status(String s) { this.statuses.add(s); return this; }
        public Builder between(LocalDate s, LocalDate e) { this.start = s; this.end = e; return this; }
        public Builder page(int p, int sz) { this.page = p; this.size = sz; return this; }

        public OrderQuery build() {                              // 统一校验，构建后不可变
            if (end.isBefore(start)) throw new IllegalArgumentException("结束时间早于开始时间");
            if (ChronoUnit.DAYS.between(start, end) > 90) throw new IllegalArgumentException("时间范围不能超过 90 天");
            if (size > 100) throw new IllegalArgumentException("每页最多 100 条");
            return new OrderQuery(this);
        }
    }
}

// OrderQuery q = OrderQuery.builder().userId(1001).status("PAID").between(d1, d2).page(0, 20).build();
```

### 7.10 亮点
| 代码点 | 能讲什么 |
|---|---|
| DCL + volatile + readResolve | 单例的线程安全和防破坏 |
| 注入 `List<Strategy>` 转 Map | 策略 + 工厂、开闭原则 |
| `@Order` 校验链 / Chain.proceed | 两种责任链实现，和 Filter / AOP 对应 |
| 状态类 + 乐观锁更新 | 状态模式、并发安全的状态流转 |
| `@TransactionalEventListener` | 观察者、事务提交后执行 |
| final 模板 + 钩子 | 模板方法 |
| 适配器 + 故障切换装饰器 | 多厂商对接、组合优于继承 |
| 手写 MapperProxy | JDK 动态代理、MyBatis 原理 |
| Builder.build() 校验 | 不可变对象 |

---

## 八、答题模板
1. **先说意图**：这个模式解决什么问题（一句话）。
2. **再说结构**：有哪些角色，怎么协作（能画 UML 更好）。
3. **框架实例**：JDK / Spring / MyBatis / Netty 里哪里用了（最能体现深度）。
4. **业务实例**：自己项目里怎么用（策略消除 if-else、责任链校验、状态机、事件解耦）。
5. **对比和取舍**：和相似模式的区别（代理 vs 装饰器、策略 vs 状态、模板方法 vs 策略），什么时候不该用（过度设计）。
