/**
 * dsh-gloss — host half.
 *
 * Registers two HTTP routes under `/api/gloss/` and resolves the model route
 * through a four-layer read-only probe. **Nothing here writes to the settings
 * service, the profile patch file, or any credential store.**
 *
 * Layers (all read-only):
 *   1. `body.model` supplied by the browser half (current session selection)
 *   2. `agentDefaultModel.currentSelection()`
 *   3. None available -> offline dictionary fallback
 *
 * The host never calls `agentDefaultModel.saveSelection()`.
 */
import { lookup, stats as dictStats } from './dict.js';
import { techLookup, techStats } from './techdict.js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * In-memory explain cache. A hovered term is usually re-read several times in
 * the same conversation; the model call costs ~2s, so caching a successful
 * result by (word + sentence) makes repeat hovers effectively instant. This is
 * process-local and read-only with respect to the user's config.
 */
const EXPLAIN_CACHE = new Map();
const EXPLAIN_CACHE_TTL = 10 * 60 * 1000; // 10 minutes
const EXPLAIN_CACHE_MAX = 300;

function explainCacheKey(word, sentence) {
  const s = `${word.toLowerCase()}\u0000${sentence}`;
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = ((h * 31) | 0) + s.charCodeAt(i);
  return (h >>> 0).toString(36);
}

function getExplainCache(key) {
  const hit = EXPLAIN_CACHE.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > EXPLAIN_CACHE_TTL) {
    EXPLAIN_CACHE.delete(key);
    return null;
  }
  return hit.value;
}

function putExplainCache(key, value) {
  if (!value || value.error || (!value.domain && !value.context)) return;
  EXPLAIN_CACHE.delete(key);
  EXPLAIN_CACHE.set(key, { at: Date.now(), value });
  while (EXPLAIN_CACHE.size > EXPLAIN_CACHE_MAX) {
    const oldest = EXPLAIN_CACHE.keys().next().value;
    if (oldest === undefined) break;
    EXPLAIN_CACHE.delete(oldest);
  }
}

// Local on-disk pre-translation cache of context-aware LLM results. Writes
// only into this plugin's own state under ~/.dsh (never the user's config).
// Lets the very first selection of a term show instantly instead of waiting
// ~1.5-2s for a model round-trip.
import { homedir } from 'node:os';
const PRETRANSLATE_PATH = join(homedir(), '.dsh', 'local-packages', 'dsh-gloss', 'pretranslate.json');
const PRETRANSLATE_MAX = 2000;
let PRETRANSLATE = null;
function loadPretranslate() {
  if (PRETRANSLATE) return PRETRANSLATE;
  PRETRANSLATE = new Map();
  try {
    const arr = JSON.parse(readFileSync(PRETRANSLATE_PATH, 'utf8'));
    if (Array.isArray(arr)) for (const it of arr) {
      if (it && it.k && it.context) PRETRANSLATE.set(it.k, { word: it.word, context: it.context, domain: it.domain || '' });
    }
  } catch { /* first run */ }
  return PRETRANSLATE;
}
function pretranslateKey(word, sentence) {
  return `${String(word).toLowerCase()}\u0000${String(sentence || '').slice(0, 320)}`;
}
function getPretranslate(word, sentence) {
  return loadPretranslate().get(pretranslateKey(word, sentence)) || null;
}
function rememberExplain(word, sentence, llm) {
  if (!llm || llm.error || !llm.context) return;
  const map = loadPretranslate();
  map.set(pretranslateKey(word, sentence), { word, context: String(llm.context).slice(0, 88), domain: llm.domain || '' });
  if (map.size > PRETRANSLATE_MAX) {
    while (map.size > PRETRANSLATE_MAX) map.delete(map.keys().next().value);
  }
  try {
    mkdirSync(join(homedir(), '.dsh', 'local-packages', 'dsh-gloss'), { recursive: true });
    writeFileSync(PRETRANSLATE_PATH, JSON.stringify([...map].map(([k, v]) => ({ k, ...v }))));
  } catch { /* best effort */ }
}

/**
 * Online dictionary cache (Youdao suggest). Keyed by lowercase word/phrase.
 * Process-local and read-only with respect to the user's config. Dictionary
 * definitions are stable, so a 24h TTL is plenty.
 */
const NET_CACHE = new Map();
const NET_CACHE_TTL = 24 * 60 * 60 * 1000;
const NET_CACHE_MAX = 500;

// Context-aware 2-4 character technical senses, learned from the context rule
// matcher and from successful short LLM refinements. Instance-local, no config
// writes. Key = word + '\0' + sentence (see ctxCacheKey).
const CTX_CACHE = new Map();
const CTX_CACHE_TTL = 24 * 60 * 60 * 1000;
const CTX_CACHE_MAX = 1200;
function ctxCacheKey(word, sentence) {
  return `${String(word).toLowerCase()}\u0000${String(sentence || '').slice(0, 320)}`;
}
function getCtxCache(word, sentence) {
  const key = ctxCacheKey(word, sentence);
  const hit = CTX_CACHE.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CTX_CACHE_TTL) { CTX_CACHE.delete(key); return null; }
  return hit.gloss;
}
function putCtxCache(word, sentence, gloss) {
  if (!gloss) return;
  const key = ctxCacheKey(word, sentence);
  CTX_CACHE.delete(key);
  CTX_CACHE.set(key, { at: Date.now(), gloss });
  while (CTX_CACHE.size > CTX_CACHE_MAX) {
    const oldest = CTX_CACHE.keys().next().value;
    if (oldest === undefined) break;
    CTX_CACHE.delete(oldest);
  }
}

/**
 * Online Chinese dictionary lookup via Youdao's free jsonapi endpoint — no API
 * key, no model, ~40-120ms. Returns a COMPLETE (untruncated) explanation plus a
 * standard IPA, with technical senses ranked first (that is what the user is
 * usually reading). Falls back to null so the caller can use the offline dict.
 *
 * @param {string} word
 * @param {AbortSignal} signal
 * @returns {Promise<{text: string, phone: string}|null>}
 */
const TECH_RE = /(计算机|网络|通信|人工智能|大语言模型|机器学习|深度学习|编程|数据|并发|算法|令牌|词元|缓存|吞吐|软件|硬件|分布式|数据库|操作系统|自然语言处理|编译|进程|线程|存储|架构|内存|函数|变量|映射|集合|抽象|封装|继承|接口|递归|迭代|排序|索引|协议|端口|内核|虚拟机|容器|服务器|客户端|微服务|中间件|流水线|模块|软件包|部署|回滚|事务|同步|异步|回调|闭包|泛型|字符串|布尔|整数|数组|列表|队列|哈希表|堆栈|指针|引用|哈希|解析|序列化|反序列化|幂等|限流|背压|熔断|降级|分片|副本|水合|渲染|组件|属性|状态|端点|有效载荷|套接字|数据包|带宽|超时|重试|代理|网关|握手|拥塞|向量|嵌入|梯度|过拟合|正则化|微调|提示词|幻觉|互斥|信号量|自旋锁|死锁|竞态|派生|守护进程|系统调用|中断|分页|淘汰|刷写|碎片|缓冲区|运行时|标识符|字面量|表达式|语句|迭代器|生成器|命名空间|构造函数|析构函数|不可变|范式|规范化|隔离性|一致性|持久性|原子性|主键|外键|镜像|制品|预发布|缺陷|调试|补丁|重构|依赖|仓库|提交|分支|合并|命令行|文档对象模型|请求|响应|会话|凭证|竞争条件|垃圾回收|负载均衡|多线程|多进程|临界区|调度|协程|执行单元|API|SDK|CLI|IDE|DOM|SSR|CSR|RAG|RPC|HTTP|TCP|UDP|DNS|TLS|SSL|JWT|JSON|YAML|SQL|Docker|K8s|Kubernetes|Git|GPU|CPU|RAM|ORM|CRUD|OOP)/;
const GENERIC_RE = /(医学|生物学|心理学|弗洛伊德|Freud|衣服|餐叉|岔路|螺纹)/;

// Reduce any dictionary sense to a compact 2-4 character technical core.
// The user wants "host -> 主机", never a sentence or a long explanation.
const SHORT_OVERRIDES = {
  '存储网站': '主机', '高速缓冲存储器': '缓存', '缓冲存储器': '缓冲区',
  '频带宽度': '带宽', '国际议定书': '协议', '电路断路器': '熔断器',
  '人工制品': '制品', '卷回': '回滚', '生产量': '吞吐量',
  '分支机构': '分支', '代理权': '代理', '反应': '响应',
  '要求': '请求', '反应/响应': '响应', '变量/变元': '变量',
  '使成为': '渲染', '成分': '组件', '组成部分': '组件',
  '争论': '参数', '连接件': '连接', '收集': '集合',
  '国际议定书': '协议', '平行': '并行', '连贯': '一致性',
  '探试的': '启发式', '门槛': '阈值', '稀疏': '稀疏',
  '主人': '主机', '宿主': '主机', '主机': '主机',
  '（计算机内存）易失的': '易失', '易失的': '易失',
  '存储量': '内存', '（计算机存储器的）存储量': '内存',
  '缓冲': '缓冲', '耙': '派生', '叉': '派生',
  '争议': '争用', '看法': '争用', '观点': '争用',
  '种族': '竞态', '赛跑': '竞态', '竞争': '争用',
  '收集品': '集合', '收藏品': '集合', '一堆': '集合',
  '范围': '作用域', '领域': '作用域', '背景': '上下文',
  '环境': '上下文', '对话': '会话', '密码': '密钥',
  '令牌': '令牌', '标记': '令牌', '请求': '请求',
  '回答': '响应', '回复': '响应', '回报': '返回',
  '参数': '参数', '变数': '变量', '功能': '函数',
  '职务': '函数', '常量': '常量', '字符串': '字符串',
  '整数': '整数', '布尔值': '布尔值', '布尔的': '布尔值',
  '映射': '映射', '集合': '集合', '流': '流',
  '数据流': '流', '超时': '超时', '重试': '重试',
  '代理': '代理', '网关': '网关', '端点': '端点',
  '有效载荷': '有效载荷', '套接字': '套接字', '数据包': '数据包',
  '握手': '握手', '拥塞': '拥塞', '延迟': '延迟',
  '吞吐量': '吞吐量', '带宽': '带宽', '缓存': '缓存',
  '缓冲区': '缓冲区', '堆': '堆', '栈': '栈',
  '指针': '指针', '引用': '引用', '锁': '锁',
  '互斥锁': '互斥锁', '信号量': '信号量', '死锁': '死锁',
  '竞态': '竞态', '线程': '线程', '进程': '进程',
  '协程': '协程', '内核': '内核', '中断': '中断',
  '系统调用': '系统调用', '分页': '分页', '刷写': '刷写',
  '淘汰': '淘汰', '碎片': '碎片', '序列化': '序列化',
  '反序列化': '反序列化', '解析': '解析', '编译': '编译',
  '运行时': '运行时', '标识符': '标识符', '字面量': '字面量',
  '表达式': '表达式', '语句': '语句', '迭代器': '迭代器',
  '生成器': '生成器', '命名空间': '命名空间', '构造函数': '构造函数',
  '析构函数': '析构函数', '不可变': '不可变', '可变': '可变',
  '隔离性': '隔离性', '一致性': '一致性', '持久性': '持久性',
  '原子性': '原子性', '主键': '主键', '外键': '外键',
  '索引': '索引', '模式': '模式', '迁移': '迁移',
  '镜像': '镜像', '制品': '制品', '部署': '部署',
  '构建': '构建', '流水线': '流水线', '回滚': '回滚',
  '缺陷': '缺陷', '调试': '调试', '补丁': '补丁',
  '重构': '重构', '依赖': '依赖', '模块': '模块',
  '仓库': '仓库', '提交': '提交', '分支': '分支',
  '合并': '合并', '变基': '变基', '接口': '接口',
  '抽象': '抽象', '封装': '封装', '继承': '继承',
  '多态': '多态', '回调': '回调', '闭包': '闭包',
  '泛型': '泛型', '重载': '重载', '覆盖': '覆盖',
  '状态': '状态', '属性': '属性', '组件': '组件',
  '渲染': '渲染', '水合': '水合', '中间件': '中间件',
  '微服务': '微服务', '单体应用': '单体', '限流': '限流',
  '背压': '背压', '熔断': '熔断', '降级': '降级',
  '可扩展': '可扩展', '并发': '并发', '并行': '并行',
  '同步': '同步', '异步': '异步', '幂等': '幂等',
  '事务': '事务', '查询': '查询', '连接': '连接',
  '锁竞争': '锁竞争', '争用': '争用', '可见性': '可见性',
  '重排序': '重排序', '垃圾回收': '垃圾回收', '词元': '词元',
  '嵌入': '嵌入', '注意力': '注意力', '推理': '推理',
  '训练': '训练', '梯度': '梯度', '过拟合': '过拟合',
  '正则化': '正则化', '提示词': '提示词', '微调': '微调',
  '幻觉': '幻觉', '向量': '向量', '批次': '批次',
  '训练轮次': '训练轮次', '上下文窗口': '上下文窗口'
};
function shortGloss(full, word) {
  const text = String(full || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const pm = text.match(/^(n|v|adj|adv|prep|conj|pron|int)\.\s*/);
  const body = pm ? text.slice(pm[0].length) : text;
  // Split on semicolons and sense separators while keeping each sense's core.
  const parts = body.split(/[；;]/).map((x) => x.trim()).filter(Boolean);
  const scored = parts.map((p) => ({
    p,
    score: (TECH_RE.test(p) ? 2 : 0) - (GENERIC_RE.test(p) ? 1 : 0)
  })).sort((a, b) => b.score - a.score);
  let best = scored[0]?.p || body;
  // Strip parenthetical notes, POS tail, and colon/comma elaborations.
  best = best.replace(/[（(][^）)]*[）)]/g, '').trim();
  best = best.split(/[：:，,、]/)[0].trim();
  best = best.replace(/^(n|v|adj|adv|prep|conj|pron|int)\.\s*/i, '').trim();
  best = best.replace(/[。.;；]$/, '').trim();
  if (SHORT_OVERRIDES[best]) best = SHORT_OVERRIDES[best];
  // Last-resort cap for unusual long senses.
  if (best.length > 5) best = best.slice(0, 4);
  // Built-in tech dictionary always wins for known terms.
  const tech = techLookup(String(word || '').toLowerCase());
  if (tech) {
    const core = String(tech.def).split(/[，,；;]/)[0].replace(/[（(][^）)]*[）)]/g, '').trim();
    if (core) return core;
  }
  return best;
}


// Contextual cues that disambiguate generic polysemous tech words. Each cue is
// evaluated against the selected sentence (case-insensitive) and yields a compact
// 2-4 character Chinese technical term. Zero network/model latency.
const CONTEXT_CUES = [
  // host: harness/agent/daemon/plugin context => 宿主/主机
  { re: /(宿主|harness|agent|插件|进程|虚拟机|容器|daemon|kernel|服务端|客户端|host\s*\+|host\s*machine|运行|承载|启动|配置|环境|部署)/i, gloss: { host: '宿主', client: '客户端', server: '服务端' } },
  // collection: Java / container / data structures => 集合
  { re: /(java|hashmap|arraylist|list|set|map|容器|对象|迭代器|stream|泛型|集合|数据结构|存储一组|元素)/i, gloss: { collection: '集合', container: '容器', element: '元素' } },
  // contention: locks / concurrency / resources => 争用
  { re: /(锁|lock|线程|并发|互斥|共享|资源|阻塞|等待|上下文切换|mutex|并发控制|争用)/i, gloss: { contention: '争用', 'contention window': '争用', race: '竞态', deadlock: '死锁', mutex: '互斥锁', lock: '锁' } },
  // volatile: Java / C / memory model => 易失
  { re: /(内存|memory|变量|可见性|重排序|volatile|java|c\+\+|并发|线程|寄存器|缓存|编译)/i, gloss: { volatile: '易失' } },
  // memory: runtime / heap / allocation => 内存
  { re: /(堆|栈|heap|stack|分配|释放|垃圾回收|gc|对象|运行时|缓存|内存|指针|地址|泄漏|ram)/i, gloss: { memory: '内存', heap: '堆内存', stack: '栈' } },
  // condition: race condition / concurrency / branching => 条件/状态
  { re: /(race|竞态|并发|竞争|时序|同步|锁|if|while|分支|判断|条件|成立)/i, gloss: { condition: '条件', 'race condition': '竞态条件', conditional: '条件' } },
  // state: state machine / shared state / stateless => 状态
  { re: /(状态|state|无状态|有状态|共享|持久|会话|机|redux|react|store|变更)/i, gloss: { state: '状态', stateless: '无状态', stateful: '有状态' } },
  // context / scope: load / execution / lexical => 上下文/作用域
  { re: /(上下文|语境|窗口|token|模型|切换|加载|执行|context|prompt|请求)/i, gloss: { context: '上下文' } },
  { re: /(作用域|变量|函数|可见性|生命周期|scope|闭包|块级|全局|局部)/i, gloss: { scope: '作用域' } },
  // fork: process / git / branch => 派生/分叉
  { re: /(进程|process|unix|系统调用|pid|子进程|exec|派生)/i, gloss: { fork: '派生' } },
  { re: /(git|仓库|分支|branch|merge|提交|pull request|分叉)/i, gloss: { fork: '分叉' } },
  // override / final / promise / async / await etc.
  { re: /(子类|父类|继承|方法|重写|覆盖|override|多态|接口|实现)/i, gloss: { override: '重写', final: '最终', abstract: '抽象' } },
  { re: /(异步|async|await|promise|回调|future|then|非阻塞|并发)/i, gloss: { promise: '承诺对象', async: '异步', await: '等待' } },
  // cache / buffer / port / token / API / SDK etc.
  { re: /(缓存|cache|命中|未命中|失效|回源|淘汰|缓冲|redis|cdn)/i, gloss: { 'cache miss': '未命中', 'cache hit': '命中', cache: '缓存', buffer: '缓冲区' } },
  { re: /(端口|port|tcp|udp|监听|socket|网络|连接|接口)/i, gloss: { port: '端口' } },
  { re: /(认证|鉴权|令牌|jwt|bearer|session|凭证|密钥|登录|oauth)/i, gloss: { token: '令牌' } },
  { re: /(词元|token|大模型|llm|nlp|分词|上下文|提示词|嵌入)/i, gloss: { token: '词元' } },
  { re: /(接口|api|调用|请求|sdk|库|端点|http|rest|rpc)/i, gloss: { api: '接口', sdk: '工具包', endpoint: '端点', request: '请求', response: '响应' } },
  { re: /(渲染|ssr|csr|服务端|浏览器|html|dom|页面|组件|水合)/i, gloss: { ssr: '服务端渲染', csr: '客户端渲染', dom: '文档模型', render: '渲染' } },
  { re: /(部署|release|上线|预发布|staging|生产|环境|灰度|回滚)/i, gloss: { staging: '预发布', deploy: '部署', rollback: '回滚' } },
  { re: /(命令行|cli|终端|shell|bash|控制台)/i, gloss: { cli: '命令行' } },
  { re: /(开发环境|ide|编辑器|调试|构建|集成)/i, gloss: { ide: '集成开发环境' } },
  { re: /(注意力|attention|transformer|自注意力|模型|神经网络|位置)/i, gloss: { attention: '注意力', transformer: '变换器' } },
  { re: /(检索|rag|知识库|增强生成|向量|重排)/i, gloss: { rag: '检索增强' } },
  { re: /(协程|goroutine|go\s*语言|runtime|调度|轻量级)/i, gloss: { goroutine: '协程', coroutine: '协程' } },
  { re: /(窗口|上下文|context window|token|模型|输入|输出)/i, gloss: { 'context window': '上下文窗口' } },
  // Java / OOP / generic programming senses
  { re: /(java|对象|类|class|实例|方法|属性|字段|参数|变量|函数|返回值|继承|接口|泛型|数组|列表|链表|队列|栈)/i, gloss: {
      object: '对象', class: '类', function: '函数', argument: '实参', parameter: '参数',
      attribute: '属性', property: '属性', method: '方法', field: '字段',
      service: '服务', server: '服务器', client: '客户端', session: '会话',
      transaction: '事务', query: '查询', index: '索引', node: '节点',
      cluster: '集群', partition: '分区', replica: '副本', shard: '分片',
      pipeline: '流水线', commit: '提交', branch: '分支', merge: '合并',
      build: '构建', patch: '补丁', dependency: '依赖', module: '模块',
      package: '包', framework: '框架', runtime: '运行时', compiler: '编译器',
      parser: '解析器', pointer: '指针', atomic: '原子', semaphore: '信号量',
      deadlock: '死锁', daemon: '守护进程', kernel: '内核', signal: '信号',
      latency: '延迟', throughput: '吞吐量', bandwidth: '带宽', timeout: '超时',
      retry: '重试', throttle: '限流', 'load balancer': '负载均衡',
      'garbage collection': '垃圾回收', 'race condition': '竞态条件',
      collection: '集合', contention: '争用', condition: '条件', state: '状态'
  } }
];

// A tiny, curated technical sense table for the most common developer terms.
// Gives a 2-4 character Chinese term instantly when offline/no dictionary sense
// is usable; context cues override it when the sentence points elsewhere.
const TECH_SHORT = {
  host: '主机', client: '客户端', server: '服务器', collection: '集合',
  contention: '争用', volatile: '易失', memory: '内存', condition: '条件',
  state: '状态', context: '上下文', scope: '作用域', fork: '派生', race: '竞态',
  thread: '线程', process: '进程', mutex: '互斥锁', lock: '锁', deadlock: '死锁',
  semaphore: '信号量', atomic: '原子', async: '异步', await: '等待',
  promise: '承诺对象', coroutine: '协程', goroutine: '协程', daemon: '守护进程',
  kernel: '内核', signal: '信号', interrupt: '中断', cache: '缓存',
  buffer: '缓冲区', port: '端口', token: '词元', api: '接口',
  sdk: '工具包', cli: '命令行', ide: '集成开发环境', dom: '文档模型',
  ssr: '服务端渲染', csr: '客户端渲染', rag: '检索增强',
  attention: '注意力', transformer: '变换器', 'context window': '上下文窗口',
  latency: '延迟', throughput: '吞吐量', bandwidth: '带宽', timeout: '超时',
  retry: '重试', throttle: '限流', 'cache miss': '未命中',
  'cache hit': '命中', 'garbage collection': '垃圾回收',
  'race condition': '竞态条件', 'load balancer': '负载均衡',
  object: '对象', class: '类', function: '函数', argument: '实参',
  parameter: '参数', attribute: '属性', property: '属性', method: '方法',
  field: '字段', service: '服务', session: '会话', transaction: '事务',
  query: '查询', index: '索引', node: '节点', cluster: '集群',
  partition: '分区', replica: '副本', shard: '分片', pipeline: '流水线',
  commit: '提交', branch: '分支', merge: '合并', build: '构建',
  patch: '补丁', dependency: '依赖', module: '模块', package: '包',
  framework: '框架', runtime: '运行时', compiler: '编译器', parser: '解析器',
  stack: '栈', heap: '堆', pointer: '指针', reference: '引用',
  staging: '预发布', final: '最终', override: '重写',
  request: '请求', response: '响应', endpoint: '端点', payload: '有效载荷',
  socket: '套接字', proxy: '代理', gateway: '网关', handshake: '握手',
  congestion: '拥塞', serialization: '序列化', deserialization: '反序列化',
  idempotent: '幂等', rollback: '回滚', deploy: '部署', debug: '调试',
  refactor: '重构', repository: '仓库', container: '容器',
  virtualization: '虚拟化', 'virtual machine': '虚拟机', microservice: '微服务',
  middleware: '中间件', 'message queue': '消息队列', observability: '可观测性',
  'thread pool': '线程池', 'connection pool': '连接池', 'rate limit': '限流',
  'circuit breaker': '熔断器', 'graceful shutdown': '优雅关闭'
};

function compactTechGloss(word, sentence) {
  const w = String(word || '').trim().toLowerCase();
  if (!w) return '';
  const s = String(sentence || '').slice(0, 320);
  const cached = getCtxCache(w, s);
  if (cached) return cached;
  const ctxHit = s ? contextGloss(w, s) : '';
  if (ctxHit) { putCtxCache(w, s, ctxHit); return ctxHit; }
  const base = TECH_SHORT[w] || shortGloss('', w);
  if (s && base) putCtxCache(w, s, base);
  return base || '';
}

function contextGloss(word, sentence) {
  const w = String(word || '').trim().toLowerCase();
  const s = String(sentence || '').slice(0, 320);
  if (!w || !s) return '';
  // Exact multi-word terms first (e.g. "race condition", "cache miss"), then
  // contextual cues in priority order. Zero network/model latency.
  for (const cue of CONTEXT_CUES) {
    if (!cue.re.test(s)) continue;
    for (const [key, value] of Object.entries(cue.gloss)) {
      if (key === w) return value;
    }
  }
  for (const cue of CONTEXT_CUES) {
    if (!cue.re.test(s)) continue;
    for (const [key, value] of Object.entries(cue.gloss)) {
      if (key.includes(' ') && new RegExp('\\b' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(s)) {
        return value;
      }
    }
  }
  return '';
}

// Compress a verbose LLM technical definition to its 2-4 character Chinese
// core term. Strips 'X 指/是/表示/：' prefixes, English headwords, parenthetical
// notes, and elaborated clauses. Keeps the domain's canonical term.
function compressShortSense(raw, word) {
  const w = String(word || '').trim();
  let t = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!t) return '';
  // Domain prefix ("Java 编程语言: ...", "并发编程: ...")
  t = t.replace(/^[A-Za-z0-9_.\-\/()\s\u4e00-\u9fff]+[:：]\s*/, '');
  // Restatement of headword ("host指...", "volatile是...")
  if (w) t = t.replace(new RegExp('^' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*(?:指|是|表示|即|为|系|:|：)?\\s*', 'i'), '');
  t = t.replace(/[（(][^）)]*[）)]/g, '');
  // Context-derived technical term is the highest-signal evidence when present.
  const ctxGloss = contextGloss(w, t);
  if (ctxGloss && ctxGloss.length <= 4 && (t.includes(ctxGloss) || /[一-鿿]/.test(ctxGloss))) return ctxGloss;
  const known = TECH_SHORT[w.toLowerCase()];
  if (known && /[\u4e00-\u9fff]/.test(known) && known.length <= 4) return known;
  const body = t.split(/[，,；;。：:、]/)[0]
    .replace(/(的)?(机制|现象|过程|概念|技术|系统|程序|组件|结构|对象|方式|方法|能力|状态|问题|情况|指令|修饰符|变量|容器|接口|运算|框架|模型|协议|环境|单元|处理器|设备|服务|库|工具|规范)$/, '')
    .replace(/^(一个|一种|一类|用于|通过|由|在|把|对|和|与|及)/, '')
    .trim();
  if (SHORT_OVERRIDES[body]) return SHORT_OVERRIDES[body];
  for (const k of Object.keys(TECH_SHORT)) {
    const v = TECH_SHORT[k];
    if (/[\u4e00-\u9fff]/.test(v) && v.length <= 4 && body.includes(v)) return v;
  }
  if (known && /[\u4e00-\u9fff]/.test(known) && known.length <= 4) return known;
  const m = body.match(/^[\u4e00-\u9fff]{2,4}/);
  if (m) return SHORT_OVERRIDES[m[0]] || m[0];
  return known && known.length <= 4 ? known : (body.slice(0, 4) || '');
}

function topEnglish(json) {
  const trs = json?.ee?.word?.trs ?? [];
  let best = '';
  for (const t of trs) {
    const pos = String(t?.pos ?? '');
    const i = t?.tr?.[0]?.l?.i;
    const str = Array.isArray(i) ? i.join(' ') : i;
    if (typeof str === 'string' && str.trim()) {
      if (!best || /^n/.test(pos)) best = str.trim();
      if (/^n/.test(pos)) break;
    }
  }
  if (!best) return '';
  best = best.replace(/[`'“”]/g, '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
  if (best.length > 76) {
    best = best.slice(0, 76);
    const cut = best.lastIndexOf(' ');
    best = best.slice(0, cut > 40 ? cut : 76) + '…';
  }
  return best;
}

async function netExplain(word, signal) {
  const url = 'https://dict.youdao.com/jsonapi?' + new URLSearchParams({
    q: word, doctype: 'json', jsonversion: '2'
  });
  const res = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0' },
    signal
  });
  if (!res.ok) throw new Error(`youdao http ${res.status}`);
  const json = await res.json();
  const words = json?.ec?.word;
  if (!Array.isArray(words) || !words.length) return null;
  const phone = String(words[0]?.usphone ?? words[0]?.ukphone ?? '');
  const defs = [];
  for (const w of words) {
    for (const trs of (w?.trs ?? [])) {
      for (const tr of (trs?.tr ?? [])) {
        let i = tr?.l?.i;
        if (Array.isArray(i)) i = i.join(' ');
        if (typeof i === 'string' && i.trim()) defs.push(i.trim());
      }
    }
  }
  const full = defs.join(' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  if (!full) return null;
  return { zh: shortGloss(full, word), en: topEnglish(json), phone };
}

/**
 * Shared prompt builder. Frames the term as a TECHNICAL glossary entry: the
 * dictionary headword is explicitly marked as a generic hint that must NOT be
 * literally translated. Verified against latency/token/throughput on the
 * user's gateway — outputs precise domain meanings instead of generic ones.
 */
function buildExplainMessages(prompt) {
  return [
    {
      role: 'system',
      content: '你是一个专业技术术语词典助手。像领域专家一样解释英文术语，只输出紧凑 JSON，不要任何多余文字或 markdown 代码块。'
    },
    {
      role: 'user',
      content: [
        `术语: ${prompt.word}`,
        `词典首义(通用义，仅作参考，切勿照搬直译): ${prompt.origin || '无'}`,
        `所在句子: "${prompt.sentence.slice(0, 240)}"`,
        '',
        '要求:',
        '- 判断该术语在这句话里所属的技术领域。',
        '- 只给出中文的专业术语核心名，2到4个汉字，不要解释、不要定义、不要标点、不要英文词。',
        '- 例: latency 不是"潜伏"而是"延迟"；token 在 NLP 中是"词元"，在鉴权中是"令牌"；collection 在 Java 中是"集合"；contention 在并发中是"争用"。',
        '- 上下文不足以判断领域时，domain 填 null，context 填该词最常用的技术术语名。',
        '- 只输出 JSON，格式: {"domain":"中文领域标签或null","context":"2到4个汉字的中文技术术语"}'
      ].join('\n')
    }
  ];
}

/**
 * Read the user's gateway configuration from the profile patch file — read-only.
 * We intentionally parse only the two config blocks we need (llm-pi-ai
 * providers + agent-default-model selection) with a tiny line scanner instead
 * of a YAML dependency, so a malformed unrelated block cannot break us and we
 * never rewrite the file. Returns null when nothing is configured.
 *
 * @param {any} ctx
 * @returns {{baseURL: string, apiKey: string, model: string, provider: string} | null}
 */
function readGatewayConfig(ctx) {
  try {
    const profileContext = ctx.get('profileContext', false);
    const patchPath = profileContext?.patchPath;
    if (!patchPath) return null;
    const text = readFileSync(patchPath, 'utf8');

    // Locate the llm-pi-ai provider block, then the named provider's baseURL.
    // The patch file is a YAML list of `{id, config}` entries.
    const blocks = text.split(/^- /m).slice(1);
    let providerId = null;
    let baseURL = null;
    let apiKeyEnv = null;
    let model = null;
    let defaultProvider = null;
    let defaultModel = null;

    for (const block of blocks) {
      const idMatch = block.match(/^id:\s*['"]?([^\s'"]+)/);
      const id = idMatch?.[1] ?? '';
      if (id === 'agent-default-model') {
        defaultProvider = block.match(/provider:\s*['"]?([^\s'"]+)/)?.[1] ?? null;
        defaultModel = block.match(/model:\s*['"]?([^\s'"]+)/)?.[1] ?? null;
      }
      if (id === 'llm-pi-ai' && defaultProvider) {
        // Find the sub-block for the selected provider (2-space indent under providers).
        const providerRe = new RegExp(`^\\s+${defaultProvider}:\\s*$`, 'm');
        if (providerRe.test(block)) {
          const start = block.search(providerRe);
          const rest = block.slice(start);
          baseURL = rest.match(/baseURL:\s*['"]?([^\s'"]+)/)?.[1] ?? null;
          apiKeyEnv = rest.match(/apiKeyEnv:\s*['"]?([^\s'"]+)/)?.[1] ?? null;
          const modelRe = rest.match(/^\s*- id:\s*['"]?([^\s'"]+)/m);
          model = modelRe?.[1] ?? defaultModel;
        }
      }
    }

    providerId = defaultProvider;
    if (!providerId || !baseURL) return null;
    const apiKey = apiKeyEnv ? (process.env[apiKeyEnv] ?? '') : '';
    return {
      provider: providerId,
      baseURL,
      apiKey,
      model: model || defaultModel || 'auto'
    };
  } catch {
    return null;
  }
}

/**
 * Call the user's OpenAI-compatible gateway directly and stream the answer.
 * We bypass DSH's pi-ai adapter because it routes reasoning-model `content`
 * into the thinking stream (reasoning_content) and our collectText only sees
 * text-delta -> empty response. Setting reasoning_effort:"none" makes the
 * gateway emit clean content immediately. Returns parsed domain/context.
 *
 * @param {{baseURL: string, apiKey: string, model: string}} gw
 * @param {{word: string, sentence: string, origin: string}} prompt
 * @param {AbortSignal} signal
 * @returns {Promise<{domain: string|null, context: string|null, error: string|null}>}
 */
async function gatewayExplain(gw, prompt, signal) {
  const url = `${gw.baseURL.replace(/\/+$/, '')}/chat/completions`;
  const headers = { 'content-type': 'application/json' };
  if (gw.apiKey) headers.authorization = `Bearer ${gw.apiKey}`;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model: gw.model,
      stream: true,
      max_tokens: 200,
      reasoning_effort: 'none',
      messages: buildExplainMessages(prompt)
    })
  });
  if (!res.ok) throw new Error(`gateway http ${res.status}`);
  if (!res.body) throw new Error('gateway no body');

  let raw = '';
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  for await (const bytes of res.body) {
    if (signal.aborted) break;
    buffer += decoder.decode(bytes, { stream: true });
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      try {
        const json = JSON.parse(data);
        const delta = json?.choices?.[0]?.delta;
        if (delta && typeof delta.content === 'string') raw += delta.content;
      } catch { /* skip non-json keepalive lines */ }
    }
  }
  return parseLlmJson(raw);
}

/**
 * Read a JSON body from a Node IncomingMessage with a hard size cap.
 * Mirrors the helper used by dsh-deepseek-account-platform (:248).
 *
 * @param {import("node:http").IncomingMessage} req
 * @param {number} limit
 * @returns {Promise<any>}
 */
async function readJsonBody(req, limit = 16384) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('payload too large'), { status: 413 });
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  return JSON.parse(text);
}

/**
 * Write a JSON response. Always emits CORS so the browser half can reach the
 * host from the same origin without a proxy.
 *
 * @param {import("node:http").ServerResponse} res
 * @param {number} status
 * @param {any} payload
 */
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'POST, GET, OPTIONS',
    'access-control-allow-headers': 'content-type'
  });
  res.end(body);
}

/**
 * Classify an error so the browser can pick the right UX without guessing.
 *
 * @param {unknown} error
 * @returns {'provider-missing' | 'timeout' | 'content-rejected' | 'unavailable'}
 */
function classify(error) {
  const text = String(error?.message ?? error ?? '');
  const lower = text.toLowerCase();
  if (lower.includes('timeout') || lower.includes('aborted') || lower.includes('abort')) return 'timeout';
  if (lower.includes('rejected') || lower.includes('content policy') || lower.includes('flagged')) return 'content-rejected';
  if (lower.includes('provider') || lower.includes('not found') || lower.includes('unknown model')) return 'provider-missing';
  return 'unavailable';
}

/**
 * Extract the plain-text payload from a streamed LLM response. The reference
 * plugin (dsh-session-title-llm) only collects text from `text-delta` chunks
 * and treats `finish.kind === "error"` as a terminal failure.
 *
 * @param {{ stream: (o:any) => AsyncIterable<any>, config: any }} call
 * @param {{word: string, sentence: string, origin: string}} prompt
 * @param {AbortSignal} signal
 * @returns {Promise<string>}
 */
async function collectText(call, prompt, signal) {
  let text = '';
  let sawError = false;
  const messages = buildExplainMessages(prompt);
  const options = { ...call.config, messages: [
    messages[0],
    { role: 'user', content: [{ type: 'text', text: messages[1].content }] }
  ], signal };
  for await (const chunk of call.stream(options)) {
    if (signal.aborted) break;
    if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text;
    if (chunk?.type === 'finish' && chunk.finish?.kind === 'error') sawError = true;
  }
  if (sawError) throw new Error('gloss: content rejected by provider');
  return text;
}

/**
 * Parse the LLM JSON payload defensively. Models occasionally wrap the object
 * in prose or a markdown fence, so we strip both before parsing.
 *
 * @param {string} raw
 * @returns {{domain: string|null, context: string|null, error: string|null}}
 */
function parseLlmJson(raw) {
  if (!raw) return { domain: null, context: null, error: 'empty response' };
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fence) text = fence[1].trim();
  const brace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (brace !== -1 && lastBrace > brace) text = text.slice(brace, lastBrace + 1);
  try {
    const parsed = JSON.parse(text);
    return {
      domain: typeof parsed?.domain === 'string' && parsed.domain.trim() ? parsed.domain.trim().slice(0, 40) : null,
      context: typeof parsed?.context === 'string' && parsed.context.trim() ? parsed.context.trim().slice(0, 8) : null,
      error: null
    };
  } catch (error) {
    return { domain: null, context: null, error: error?.message ?? 'bad json' };
  }
}

/**
 * Probe one model route with a tiny call. Returns the parsed domain/context
 * or null on any failure — the plugin degrades instead of throwing.
 *
 * @param {any} ctx
 * @param {{provider: string, model: string, reasoningEffort?: string}} route
 * @param {{word: string, sentence: string, origin: string}} prompt
 * @param {AbortSignal} signal
 * @returns {Promise<{domain: string|null, context: string|null, error: string|null} | null>}
 */
async function probeRoute(ctx, route, prompt, signal) {
  try {
    const llm = ctx.get('llm');
    if (!llm) return { domain: null, context: null, error: 'llm-unavailable' };
    const call = await llm.prepareCall({
      provider: route.provider,
      model: route.model,
      maxTokens: 320,
      ...(route.reasoningEffort ? { reasoningEffort: route.reasoningEffort } : {})
    }, signal);
    const raw = await collectText(call, prompt, signal);
    const parsed = parseLlmJson(raw);
    if (parsed.error) return parsed;
    return { domain: parsed.domain, context: parsed.context, error: null };
  } catch (error) {
    return { domain: null, context: null, error: `${classify(error)}: ${error?.message ?? error}` };
  }
}

/**
 * Resolve a route candidate to `{provider, model, reasoningEffort?}`.
 *
 * @param {any} ctx
 * @param {any} candidate
 * @returns {{provider: string, model: string, reasoningEffort?: string} | null}
 */
function resolveRoute(ctx, candidate) {
  if (!candidate || typeof candidate.provider !== 'string' || typeof candidate.model !== 'string') return null;
  if (!candidate.provider || !candidate.model) return null;
  return {
    provider: candidate.provider,
    model: candidate.model,
    ...(candidate.reasoningEffort ? { reasoningEffort: candidate.reasoningEffort } : {})
  };
}

/**
 * Host plugin body.
 *
 * @param {any} ctx
 */
function apply(ctx) {
  ctx.effect(() => {
    try {
      ctx.webServer.register({
        kind: 'prefix',
        path: '/api/gloss/explain',
        handler: async (req, res) => {
          if (req.method === 'OPTIONS') {
            sendJson(res, 204, {});
            return;
          }
          if (req.method !== 'POST') {
            sendJson(res, 405, { error: 'method not allowed' });
            return;
          }
          let body;
          try {
            body = await readJsonBody(req);
          } catch (error) {
            sendJson(res, 413, { error: 'payload too large' });
            return;
          }
          const word = String(body?.word ?? '').trim();
          const sentence = String(body?.sentence ?? '').trim();
          if (!word || word.length > 80 || sentence.length > 2000) {
            sendJson(res, 400, { error: 'invalid request' });
            return;
          }

          // Serve a previously successful result instantly (<1ms) instead of
          // paying the ~2s model round-trip again for the same term+sentence.
          const cacheKey = explainCacheKey(word, sentence);
          let llm = getExplainCache(cacheKey);
          let pre = null;
          if (!llm && sentence && (pre = getPretranslate(word, sentence))) {
            llm = { domain: pre.domain || null, context: pre.context, error: null };
          }

          const controller = new AbortController();
          const deadline = setTimeout(() => controller.abort(), 12000);
          try {
            const origin = typeof body?.origin === 'string' && body.origin.trim() ? body.origin.trim() : '';
            const prompt = { word, sentence, origin };

            if (!llm) {
              // Primary: the user's own OpenAI-compatible gateway, called directly.
              // DSH's pi-ai adapter swallows reasoning-model `content` into the
              // thinking stream, so we bypass it entirely for the fast path.
              const gw = readGatewayConfig(ctx);
              if (gw) {
                try {
                  llm = await gatewayExplain(gw, prompt, controller.signal);
                } catch (error) {
                  llm = { domain: null, context: null, error: `${classify(error)}: ${error?.message ?? error}` };
                }
              }
              // Fallback: DSH llm adapter routes (browser selection -> default).
              if (!llm || llm.error) {
                const browserRoute = resolveRoute(ctx, body?.model);
                const agentDefaultModel = ctx.get('agentDefaultModel', false);
                const defaultRoute = agentDefaultModel
                  ? resolveRoute(ctx, agentDefaultModel.currentSelection?.())
                  : null;
                for (const route of [browserRoute, defaultRoute]) {
                  if (!route) continue;
                  llm = await probeRoute(ctx, route, prompt, controller.signal);
                  if (llm && !llm.error) break;
                }
              }
              if (llm?.context) llm.context = compressShortSense(llm.context, word);
              putExplainCache(cacheKey, llm);
              if (sentence && llm && !llm.error && llm.context) putCtxCache(word, sentence, llm.context);
              if (!pre) rememberExplain(word, sentence, llm);
            }

            const dict = lookup(word);
            const response = {
              word,
              ipa: dict?.ipa ?? '',
              pos: dict?.pos ?? '',
              origin: origin || dict?.definition || '',
              domain: llm?.domain ?? null,
              context: llm?.context ? compressShortSense(llm.context, word) : null,
              source: llm && !llm.error ? 'llm' : 'dict',
              error: llm?.error ?? null
            };
            sendJson(res, 200, response);
          } catch (error) {
            const status = error?.status === 413 ? 413 : 500;
            sendJson(res, status, {
              error: 'gloss failed',
              reason: classify(error),
              detail: String(error?.message ?? error)
            });
          } finally {
            clearTimeout(deadline);
          }
        }
      });

      // Instant lookup. Online Chinese dictionary first (~80ms, technical
      // senses included), offline ECDICT as instant fallback. No model call.
      // IPA/pos come from the offline dictionary; the Chinese explanation
      // comes from Youdao. Result is cached in-process for 24h.
      ctx.webServer.register({
        kind: 'exact',
        path: '/api/gloss/quick',
        handler: async (req, res) => {
          const url = new URL(req.url, 'http://localhost');
          const word = (url.searchParams.get('word') ?? '').trim();
          const sentence = (url.searchParams.get('sentence') ?? '').trim();
          if (!word || word.length > 80) {
            sendJson(res, 400, { error: 'invalid request' });
            return;
          }
          const key = word.toLowerCase();
          const dict = lookup(key);

          // Priority 1: context-aware 2-4 character technical sense. Uses the
          // selected sentence plus local cue rules / learned short senses —
          // always instant, never waits for a model.
          const ctx = compactTechGloss(word, sentence);
          if (ctx) {
            sendJson(res, 200, {
              word,
              ipa: dict?.ipa ?? '',
              pos: dict?.pos ?? '',
              origin: ctx,
              en: '',
              source: 'ctx'
            });
            return;
          }

          // Priority 2: built-in IT/programming terminology (short core only).
          const tech = techLookup(key);
          if (tech) {
            const core = String(tech.def).split(/[，,；;]/)[0].replace(/[（(][^）)]*[）)]/g, '').trim();
            const short = core.length <= 4 ? core : core.slice(0, 4);
            sendJson(res, 200, {
              word,
              ipa: dict?.ipa ?? '',
              pos: dict?.pos ?? '',
              origin: short,
              en: '',
              source: 'tech'
            });
            return;
          }

          const cached = NET_CACHE.get(key);
          if (cached && Date.now() - cached.at <= NET_CACHE_TTL) {
            sendJson(res, 200, {
              word,
              ipa: cached.phone || dict?.ipa || '',
              pos: dict?.pos ?? '',
              origin: shortGloss(cached.zh, word),
              en: cached.en || '',
              source: 'net'
            });
            return;
          }

          // Online first with a hard timeout; fall back to offline on any error.
          const controller = new AbortController();
          const deadline = setTimeout(() => controller.abort(), 1500);
          let hit = null;
          let source = 'dict';
          try {
            hit = await netExplain(word, controller.signal);
            if (hit) {
              source = 'net';
              NET_CACHE.delete(key);
              NET_CACHE.set(key, { at: Date.now(), zh: hit.zh, en: hit.en, phone: hit.phone });
              while (NET_CACHE.size > NET_CACHE_MAX) {
                const oldest = NET_CACHE.keys().next().value;
                if (oldest === undefined) break;
                NET_CACHE.delete(oldest);
              }
            }
          } catch { /* offline fallback below */ } finally {
            clearTimeout(deadline);
          }
          sendJson(res, 200, {
            word,
            ipa: hit?.phone || dict?.ipa || '',
            pos: dict?.pos ?? '',
            origin: hit?.zh || shortGloss(dict?.definition, word) || '',
            en: hit?.en || '',
            source
          });
        }
      });

      ctx.webServer.register({
        kind: 'exact',
        path: '/api/gloss/health',
        handler: (_req, res) => {
          const dict = dictStats();
          sendJson(res, 200, {
            ok: true,
            dictEntries: dict.entries,
            dictFailure: dict.failure,
            techEntries: techStats().entries,
            hasAgentDefaultModel: Boolean(ctx.get('agentDefaultModel', false))
          });
        }
      });
    } catch (error) {
      // Route registration is best-effort. A duplicate path means another
      // plugin owns /api/gloss/ — degrade to offline-only instead of failing
      // the whole profile.
      ctx.logger?.warn?.(`dsh-gloss: route registration skipped: ${error?.message ?? error}`);
    }
  }, 'dsh-gloss.host');
}

export { apply };
export const inject = ['webServer'];
