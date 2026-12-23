/**
 * dsh-gloss — built-in IT / programming terminology dictionary.
 *
 * General-purpose bilingual dictionaries map `thread` to "线", `fork` to
 * "叉子", `race` to "赛跑" — but in technical documents and code these mean
 * "线程", "派生进程", "竞态". This dictionary gives the precise technical
 * sense for the high-frequency terms a developer actually encounters, so a
 * selection can be explained correctly and instantly, with no model call.
 *
 * Entries are little more than a lookup table: fully offline, zero latency,
 * and safe to ship. Format: word | domain | precise Chinese technical meaning.
 */
const RAW = `
thread|并发|线程，CPU 调度的最小执行单元，同一进程内的线程共享内存空间
fork|操作系统|派生，通过复制当前进程创建新进程（Unix fork 系统调用）
process|操作系统|进程，程序的一次执行实例，拥有独立的地址空间和资源
race|并发|竞态，多个线程并发访问共享资源时结果依赖执行时序的现象（race condition 竞态条件）
deadlock|并发|死锁，多个进程或线程互相等待对方持有的资源而都无法继续的状态
mutex|并发|互斥锁，保证同一时刻只有一个线程访问共享资源的同步原语
semaphore|并发|信号量，通过计数器控制多个线程对共享资源访问权限的同步机制
lock|并发|锁，用于多线程同步、防止并发访问冲突的机制
spinlock|并发|自旋锁，获取不到锁时忙等而非睡眠的锁，适合极短临界区
atomic|并发|原子操作，不可被中断、要么全做要么全不做的最小操作单元
async|编程|异步，不阻塞当前流程、通过回调或 Promise 在完成后再处理结果的执行方式
await|编程|等待，暂停 async 函数执行直到 Promise 完成，但不阻塞线程
coroutine|并发|协程，可由用户态调度的轻量级执行单元，比线程更省资源
goroutine|并发|Go 语言中的轻量级协程，由 Go 运行时调度
daemon|系统|守护进程，在后台长期运行、无交互界面的服务进程
kernel|操作系统|内核，操作系统核心，管理进程、内存、设备等系统资源
signal|系统|信号，进程间异步通知机制（如 SIGKILL、SIGTERM）
syscall|操作系统|系统调用，用户态程序请求内核服务的编程接口
interrupt|系统|中断，硬件或软件发出的异步事件，触发 CPU 转去执行中断处理程序
buffer|存储|缓冲区，临时存放数据的内存区域，用于平滑速度差异或批量处理
cache|存储|缓存，为加速访问而保存的近期或高频数据的快速存储层
heap|数据结构|堆，一种可快速取最大/最小值的完全二叉树；也指程序动态分配内存的区域
stack|数据结构|栈，后进先出（LIFO）的线性结构；也指函数调用栈
pointer|编程|指针，保存内存地址的变量，通过该地址间接访问数据
reference|编程|引用，指向对象或值的别名，操作引用即操作原对象
allocation|存储|内存分配，为程序数据向系统申请存储空间的过程
fragmentation|存储|内存碎片，空闲内存被分割成小块导致无法分配大块连续空间的现象
paging|操作系统|分页，将内存划分为固定大小的页进行管理和虚拟内存映射的机制
flush|存储|刷写，将缓冲区中的数据强制写入目标存储或设备
eviction|存储|淘汰，缓存满时按策略移除部分条目以腾出空间的机制
latency|网络|延迟，从发出请求到收到响应所经过的时间
throughput|网络|吞吐量，单位时间内系统成功处理的数据量或请求数
bandwidth|网络|带宽，链路在单位时间内可传输数据的最大速率
packet|网络|数据包，网络中传输的基本数据单元，含头部和有效载荷
socket|网络|套接字，网络通信的编程端点，由 IP 地址和端口标识
handshake|网络|握手，通信双方在建连前协商参数、确认能力的过程（如 TCP 三次握手）
protocol|网络|协议，通信双方共同遵守的数据格式与交互规则
timeout|网络|超时，等待响应超过预设时限后判定失败并终止的机制
retry|网络|重试，请求失败后按策略重新发送的容错机制
congestion|网络|拥塞，网络流量超过处理能力导致延迟和丢包上升的状态
proxy|网络|代理，代表客户端转发请求的中介服务器
gateway|网络|网关，连接两个不同网络或协议体系的转发节点
load balancing|网络|负载均衡，将请求分发到多台服务器以分摊压力的技术
token|AI/NLP|词元，文本经分词后供模型处理的最小单位，可近似为词片段或字符块
embedding|AI|嵌入，将词、句子等映射为高维向量以表达语义的表示方式
attention|AI|注意力机制，让模型在处理序列时动态关注相关位置的机制
transformer|AI|Transformer，基于自注意力的神经网络架构，是大语言模型的基础
inference|AI|推理，使用已训练模型对新输入计算输出的过程
training|AI|训练，通过数据和优化算法调整模型参数以学习规律的过程
epoch|AI|训练轮次，完整遍历一次训练数据集的过程
batch|AI|批次，一次参数更新所使用的一组训练样本
gradient|AI|梯度，损失函数对参数的变化率，指示参数调整方向
overfitting|AI|过拟合，模型在训练集表现很好但在新数据上泛化能力差的现象
regularization|AI|正则化，约束模型复杂度以防止过拟合的技术
prompt|AI|提示词，输入给大语言模型以引导其产生期望输出的文本
context window|AI|上下文窗口，模型单次可处理的输入与输出 token 总数上限
fine-tuning|AI|微调，在预训练模型基础上用特定数据继续训练以适配具体任务
hallucination|AI|幻觉，模型生成看似合理但与事实或输入不符内容的现象
RAG|AI|检索增强生成，先从外部知识库检索相关材料再让模型据此生成答案的技术
vector|AI|向量，具有方向和大小的数值数组，用于表示嵌入和进行相似度计算
parameter|AI|参数，模型内部可学习的数值权重，训练中被优化
weight|AI|权重，神经网络连接上的可学习参数，决定输入信号的影响强度
activation|AI|激活函数，为神经网络引入非线性表达能力的函数（如 ReLU）
array|数据结构|数组，连续内存中存储同类型元素的线性结构，按下标随机访问
list|数据结构|列表，可动态增减的有序元素序列
queue|数据结构|队列，先进先出（FIFO）的线性结构
tree|数据结构|树，由节点和边构成的层次结构，每个节点有零或多个子节点
graph|数据结构|图，由顶点和边构成的结构，用于表达多对多关系
hash|算法|哈希，把任意长度输入映射为固定长度摘要的函数
hashmap|数据结构|哈希表，通过哈希函数把键映射到值、支持快速查找的结构
node|数据结构|节点，链表、树、图等结构中的基本组成单元
edge|数据结构|边，图中连接两个顶点的关系
traversal|算法|遍历，按某种顺序访问数据结构中每个元素的过程
recursion|算法|递归，函数调用自身的编程技巧，需有终止条件
sorting|算法|排序，把元素按特定顺序重新排列的操作
complexity|算法|复杂度，衡量算法运行时间或空间随输入规模增长的量级
object|OOP|对象，类实例化后的实体， encapsulation 封装了状态与行为
class|OOP|类，描述一类对象共同属性和方法的模板
instance|OOP|实例，由某个类创建出的具体对象
inheritance|OOP|继承，子类复用并扩展父类属性和方法的机制
polymorphism|OOP|多态，同一接口在不同对象上表现出不同行为的能力
encapsulation|OOP|封装，隐藏对象内部实现、仅通过公开接口访问的原则
interface|OOP|接口，定义一组方法契约而不实现具体逻辑的抽象类型
abstract|OOP|抽象，提取共性特征而忽略细节的建模方式；也指不可实例化的类
closure|编程|闭包，函数与其定义时所在词法环境的组合，可访问外部变量
callback|编程|回调，作为参数传入、在稍后某事件发生时被调用的函数
promise|编程|Promise，表示异步操作最终完成或失败及其结果的对象
generator|编程|生成器，可暂停和恢复执行、按需产出值的函数
decorator|编程|装饰器，在不修改原对象的前提下为其增加行为的语法或模式
generic|编程|泛型，把类型作为参数传递以复用代码的机制
overload|编程|重载，同名函数或方法根据参数类型/数量不同有不同实现
null|编程|空值，表示变量不指向任何有效对象的值
undefined|编程|未定义，变量已声明但尚未被赋值时的值
void|编程|无类型，表示函数不返回值的类型标注
static|编程|静态，属于类本身而非实例成员；或编译期确定的
final|编程|final，不可被继承或重新赋值的修饰符
const|编程|常量，声明后不可重新赋值的变量
transaction|数据库|事务，一组要么全部成功要么全部回滚的数据库操作单元
index|数据库|索引，为加速查询而建立的、基于某列值的数据结构
join|数据库|连接，依据关联条件把多张表的行组合成结果集的操作
primary key|数据库|主键，唯一标识表中每条记录的列或列组合
foreign key|数据库|外键，引用另一张表主键的列，用于建立表间关联
isolation|数据库|隔离性，事务并发执行时互不干扰的特性（ACID 的 I）
normalization|数据库|规范化，按范式组织表结构以减少冗余和异常的设计方法
query|数据库|查询，从数据库中请求符合特定条件数据的操作
schema|数据库|模式，数据库结构的形式化定义（表、字段、约束等）
migration|数据库|迁移，对数据库结构进行版本化变更的操作
replication|数据库|复制，把数据同步到多个副本以提高可用性和读性能
sharding|数据库|分片，按规则把数据水平拆分到多个数据库实例
DOM|前端|文档对象模型，把 HTML/XML 文档表示为可操作的树形对象结构
event|前端|事件，用户交互或状态变化产生的信号，可由监听器响应
listener|前端|监听器，注册到事件上、在事件触发时执行的回调函数
middleware|前端|中间件，在请求与响应处理流程中插入的通用处理层
state|前端|状态，驱动界面渲染的当前数据快照
props|前端|属性，父组件向子组件传递数据的只读输入
render|前端|渲染，根据状态计算并生成界面输出的过程
hook|前端|Hook，让函数组件使用状态和生命周期等能力的函数
component|前端|组件，可复用、独立的界面单元
bundle|前端|打包产物，把多个模块合并优化后生成的可部署文件
chunk|前端|代码块，打包时被拆分出的独立加载单元
lazy loading|前端|懒加载，在真正需要时才加载资源的优化策略
SSR|前端|服务端渲染，在服务器生成完整 HTML 再发送给浏览器的技术
CSR|前端|客户端渲染，由浏览器端 JavaScript 生成页面内容的技术
hydration|前端|水合，客户端 JavaScript 接管服务端渲染 HTML 并绑定事件的过程
build|DevOps|构建，把源代码转换为可运行产物（编译、打包等）的过程
deploy|DevOps|部署，把应用发布到运行环境使其可用的过程
container|DevOps|容器，封装应用及其依赖的轻量级隔离运行环境
image|DevOps|镜像，容器的只读模板，包含运行应用所需的文件系统
volume|DevOps|卷，容器外持久化存储，可挂载到容器中使用
pipeline|DevOps|流水线，把构建、测试、部署等步骤自动串联的流程
artifact|DevOps|制品，构建过程产出的可交付文件（如包、镜像）
rollback|DevOps|回滚，把已部署的版本回退到之前稳定状态的操作
staging|DevOps|预发布环境，上线前用于验证的、近似生产的中间环境
bug|通用|缺陷，程序中导致行为不符合预期的错误
debug|通用|调试，定位并修复程序错误的过程
patch|通用|补丁，对代码或系统做的小范围修复更新
refactor|通用|重构，在不改变外部行为的前提下改善代码结构
dependency|通用|依赖，当前模块或项目正常运行所需的外部包或组件
module|通用|模块，可独立组织、导入复用的代码单元
package|通用|包，按一定结构组织、可发布和安装的软件分发单元
API|通用|应用程序编程接口，供程序之间交互的约定与调用方式
SDK|通用|软件开发工具包，为特定平台开发提供的库、工具和文档集合
CLI|通用|命令行界面，通过文本命令与程序交互的方式
IDE|通用|集成开发环境，提供编辑、调试、构建等功能的开发软件
repo|通用|仓库，存放项目代码及其版本历史的存储位置
commit|通用|提交，把一次代码变更记录到版本历史中的操作
branch|通用|分支，从主线分出、可独立开发的版本线
merge|通用|合并，把不同分支的改动整合到一起的操作
rebase|通用|变基，把当前分支的提交移到另一基准之上以改写历史
endpoint|网络|端点，API 对外暴露的一个具体可访问地址或入口
payload|网络|有效载荷，数据包或请求中真正承载的正文内容
header|网络|头信息，请求或响应中携带元数据（如内容类型、认证信息）的部分
cookie|Web|会话凭证，服务端写入浏览器、随请求带回以识别用户身份的小段数据
session|Web|会话，服务端为一次用户交互维持的状态上下文
cache miss|存储|缓存未命中，请求的数据不在缓存中、需回源获取的情况
cache hit|存储|缓存命中，请求的数据已在缓存中、可直接返回的情况
idempotent|网络|幂等，同一操作多次执行与执行一次效果相同的性质
atomicity|数据库|原子性，事务中的操作要么全做要么全不做的特性（ACID 的 A）
consistency|数据库|一致性，事务执行前后数据都满足完整性约束的特性（ACID 的 C）
durability|数据库|持久性，事务提交后其结果永久保存的特性（ACID 的 D）
throughput bottleneck|性能|吞吐瓶颈，限制系统整体处理能力的性能短板
profiling|性能|性能分析，采集程序运行时的资源消耗以定位热点和瓶颈
concurrency|并发|并发，多个任务在同一时间段内交替执行的能力
parallelism|并发|并行，多个任务在同一时刻真正同时执行的能力
synchronization|并发|同步，协调多个线程执行顺序以保证正确性的机制
backpressure|并发|背压，消费者处理不过来时反向抑制生产者速度的流量控制机制
throttling|性能|限流，限制单位时间内请求数量以保护系统的措施
rate limit|性能|速率限制，对接口调用频率设定上限的策略
circuit breaker|架构|熔断器，依赖服务故障时快速失败、防止雪崩的保护模式
fallback|架构|降级，主方案失败时切换到备用方案以保证基本可用的策略
retry storm|架构|重试风暴，大量客户端同时重试导致故障服务雪崩的现象
graceful degradation|架构|优雅降级，系统压力过大时保留核心功能、关闭次要功能
scalability|架构|可扩展性，系统通过增加资源承载更大负载的能力
microservices|架构|微服务，把应用拆分为多个独立部署、松耦合的小服务
monolith|架构|单体架构，把应用所有功能打包为单一部署单元的结构
coupling|架构|耦合，模块之间相互依赖的程度
cohesion|架构|内聚，模块内部各元素彼此相关的紧密程度
abstraction|编程|抽象，隐藏复杂细节、只暴露必要接口的建模思想
specification|通用|规格说明，对系统或接口行为的形式化描述
deterministic|算法|确定性的，相同输入必定产生相同结果的性质
heuristic|算法|启发式，基于经验规则快速求近似解、不保证最优的方法
threshold|通用|阈值，触发某种行为或状态变化的临界值
context|编程|上下文，程序执行时所处的环境状态；也指语言模型处理输入时参考的前文信息（context window 上下文窗口）
scope|编程|作用域，变量或标识符在程序中可见、可访问的范围
function|编程|函数，封装一段可复用逻辑、接受输入并返回结果的代码单元
variable|编程|变量，用名称引用、可保存可变值的存储单元
argument|编程|实参，调用函数时实际传入的参数值（区别于形参 parameter）
return|编程|返回，函数执行结束后向调用者交回结果并退出当前调用
boolean|编程|布尔值，只有真(true)或假(false)两种取值的逻辑类型
string|编程|字符串，由一串字符组成的文本数据类型
integer|编程|整数，没有小数部分的数值类型
map|数据结构|映射，把键(key)关联到值(value)的键值对结构（也称字典/哈希表）
set|数据结构|集合，不含重复元素的无序数据结构
stream|编程|流，按顺序连续读写的数据序列，可逐段处理而无需整体载入内存
request|网络|请求，客户端向服务端发起的一次操作或数据索取（HTTP request）
response|网络|响应，服务端对客户端请求返回的结果（HTTP response）
identifier|编程|标识符，用来命名变量、函数、类等程序元素的名字
literal|编程|字面量，源代码中直接写出的固定值（如 42、"abc"）
expression|编程|表达式，由运算符和操作数组成、求值后产生结果的公式
statement|编程|语句，程序中最小的可执行单位，通常对应一行或一条指令
iterator|编程|迭代器，可逐个访问集合元素而无需暴露其内部表示的机制
generator|编程|生成器，能在迭代过程中按需产生值的函数或对象
namespace|编程|命名空间，用于隔离和组织标识符的命名范围，避免同名冲突
override|编程|覆盖/重写，子类重新定义父类同名方法以提供不同实现
overload|编程|重载，同一函数名根据参数不同对应多个实现的机制
inheritance|编程|继承，子类复用并扩展父类属性和方法的机制
encapsulation|编程|封装，隐藏对象内部实现、仅通过公开接口访问的机制
polymorphism|编程|多态，同一接口在不同对象上表现出不同行为的能力
interface|编程|接口，定义一组方法签名、由实现者遵守的契约
instance|编程|实例，类(类型)的一个具体对象
constructor|编程|构造函数，创建对象时调用、用于初始化其状态的特殊方法
destructor|编程|析构函数，对象销毁时调用、用于释放资源的特殊方法
immutable|编程|不可变的，创建后状态不能被修改的对象或数据
mutable|编程|可变的，创建后状态可以被修改的对象或数据
serialize|编程|序列化，把对象或数据结构转换为可存储/传输格式（如 JSON）的过程
deserialize|编程|反序列化，把序列化后的数据还原为对象或数据结构的过程
parse|编程|解析，按语法规则分析输入并构建结构化表示的过程
compile|编程|编译，把源代码一次性翻译成机器码或中间代码的过程
runtime|编程|运行时，程序正在执行的环境或阶段
throughput|性能|吞吐量，单位时间内系统处理的数据量或请求数
bandwidth|网络|带宽，网络链路在单位时间内可传输的最大数据量
latency|网络|延迟，从发出请求到收到响应所经过的时间
concurrency|并发|并发，多个任务在同一时间段内交替执行、共同推进的能力
parallelism|并发|并行，多个任务在同一时刻真正同时执行（通常依赖多核）
backpressure|并发|背压，下游处理不过来时向上游施加限速以避免过载的机制
idempotent|编程|幂等的，同一操作重复执行多次结果与执行一次相同的性质
transaction|数据库|事务，把多个操作打包为一个不可分割、要么全成功要么全回滚的执行单元
commit|数据库|提交，确认并持久化一个事务的更改
rollback|数据库|回滚，撤销事务中未提交的更改、恢复到之前状态
index|数据库|索引，为加速查询而建立的数据结构（也指数组下标）
query|数据库|查询，从数据存储中检索所需数据的请求
schema|数据库|模式，数据库或数据结构的形式化定义（字段、类型、约束）
migration|数据库|迁移，对数据库结构进行版本化变更的操作
denormalization|数据库|反规范化，为提高查询性能而有意引入数据冗余的设计
payload|网络|有效载荷，数据包或消息中真正承载的实质数据部分
endpoint|网络|端点，网络服务对外暴露的一个可访问地址或接口
middleware|架构|中间件，位于应用与底层系统之间、提供通用服务的软件层
microservice|架构|微服务，把应用拆分为多个独立部署、松耦合的小服务的架构风格
load balancing|架构|负载均衡，把请求分发到多个服务器以分散负载的技术
cache hit|存储|缓存命中，请求的数据已在缓存中、可直接返回的情况
cache miss|存储|缓存未命中，请求的数据不在缓存中、需回源获取的情况
`;

const TECH_DICT = new Map();
for (const line of RAW.split('\n')) {
  const trimmed = line.trim();
  if (!trimmed) continue;
  const parts = trimmed.split('|');
  if (parts.length < 3) continue;
  const [word, domain, def] = parts;
  if (!word || !def) continue;
  TECH_DICT.set(word.toLowerCase().trim(), {
    domain: domain.trim(),
    def: def.trim()
  });
}

/** Look up the precise technical meaning of a word. Returns null on miss. */
export function techLookup(word) {
  if (!word) return null;
  return TECH_DICT.get(String(word).toLowerCase().trim()) || null;
}

export function techStats() {
  return { entries: TECH_DICT.size };
}
