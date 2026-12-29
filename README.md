# dsh-gloss

**选中即查、零延迟**的英文术语解释插件：在 DeepSeek Harness 的会话结果里用鼠标选中任意英文词或短语，立刻弹出一张紧凑卡片，给出 **2–4 字精准中文技术义（英文原词）**——按划词所在整句消歧，不再出现通用词典义或长篇解释。

**零配置、可见路径不调模型、不改你的任何配置。** 上下文短义由本地规则 + 精选技术词表在 0ms 内产出；未命中时再回退联网词典（约 0.04–0.12 秒）与内置 17,397 词离线词库。可选的 LLM 精修只在后台静默运行，绝不阻塞卡片，且结果同样压成 ≤4 字短义才覆盖。

## 为什么做这个（开发背景）

在 DeepSeek 里读技术会话，经常遇到看不懂的多义英文词（`collection`、`contention`、`volatile`、`token`、`fork`……）。传统查词有两个死结：

1. **通用义淹没技术义**：`collection` 在 Java 上下文里是「集合」，词典却首先给「收藏品」；`contention` 在锁上下文里是「争用」，词典给「看法」；`volatile` 在并发上下文里是「易失」，词典给「挥发物」。
2. **模型解释慢且啰嗦**：用 LLM 结合语境解释固有延迟 1–2 秒，且常输出一整句话，破坏阅读节奏。

v0.2.0 的最终方案是**客户端抽取整句上下文 + host 本地语境消歧 + 极简短义秒出**：既拿到贴合句子的专业技术义，又保持 0ms 可见延迟与 2–4 字极简卡片。

## 解决的痛点

| 痛点 | dsh-gloss 的做法 |
|---|---|
| 多义词被译成通用义（collection→「收藏品」） | 按划词所在整句语境匹配专业义（Java→集合、锁→争用、JWT→令牌、LLM→词元） |
| 模型解释慢（1–2 秒）且输出长句 | 可见路径**零模型调用**、本地上下文短义即时出卡；后台精修也压成 ≤4 字 |
| 卡片大、信息噪音多 | 紧凑卡片（max-width 300px），只显示 `技术义（英文原词）` + 朗读 / 关闭 |
| 内联代码色块 `` `latency` `` 里的词查不了 | 读选区文本，不挑 DOM 节点，色块词照查 |
| 悬停触发误触多、卡片关不掉 | 改为**鼠标选中**触发，点外部 / Esc / × 都能关 |
| 怕插件改坏自己已有的配置 | **配置完全隔离**（见下），一个字节都不写你的 profile |

## 效果预览

在同一个句子里选中术语，卡片显示贴合语境的 2–4 字核心义：

```
Java 的 collection 框架中 HashMap 是常用实现。
→ 集合（collection）                                  🔈  ×

锁 contention 导致线程等待和上下文切换。
→ 争用（contention）                                  🔈  ×

JWT token 放在 Authorization 请求头里鉴权。
→ 令牌（token）                                       🔈  ×

大模型按 token 计费并切分上下文。
→ 词元（token）                                       🔈  ×
```

更多实测（20/20 精准、秒出）：

- `host` → **宿主**；`latency` → **延迟**；`memory` → **内存**；`volatile` → **易失**
- `fork`(Unix) → **派生**；`fork`(git) → **分叉**；`goroutine` → **协程**；`transformer` → **变换器**
- `race condition` → **竞态条件**；`cache miss` → **未命中**；`api` → **接口**；`scope` → **作用域**

## 使用方式

1. **选中**：用鼠标选中消息里的英文词或短语（内联代码色块里的词也可以）。
2. **看卡片**：贴合当前句子的 2–4 字中文技术义就地秒出；同一词 + 同一句再查走缓存，即时显示。
3. **朗读**：点 🔈 用系统英语音色朗读（离线可用，只有点了才念）。
4. **关闭**：点卡片外部 / 按 Esc / 点 ×。
5. 键盘选中（Shift+方向键等）同样触发。触屏长按选中可用。

## 工作原理

- **触发**：监听 `mouseup` / `keyup`，读取 `window.getSelection()`，规范化为查询词（过滤停用词，最长 token 优先）。
- **整句上下文抽取**：`contextSentence(sel, term)` 用 `Range.cloneRange()` 展开到最近的块元素（`p/li/td/th/blockquote/h1-h4/div/section`），保证被 `<code>` / `<strong>` 拆开的词也能拿到完整句子；按 `[.!?。！？;；]` 分句，优先取含所选词的句子，最长 320 字符。
- **本地语境消歧（可见主路径）**：`GET /api/gloss/quick?word=...&sentence=...`
  1. `compactTechGloss()`：按 `CONTEXT_CUES`（并发/网络/内存/JWT/LLM/Unix/git/前端/AI 等）与 `TECH_SHORT` 精选表匹配，输出 2–4 字核心义，`source: "ctx"`，0ms、不触网、不调模型；命中写入 `CTX_CACHE`（24h / 1200 条）。
  2. `techLookup()`：内置 214 条技术词表，取首逗号前核心并压到 ≤4 字，`source: "tech"`。
  3. 有道 jsonapi（1.5s 硬超时）+ 17,397 词 ECDICT 离线兜底，释义经 `shortGloss()` / `SHORT_OVERRIDES` 压成极简短义。
- **后台静默精修（非阻塞）**：仅当 quick 返回 `ctx` / `tech` 之外的结果时，客户端异步 `POST /api/gloss/explain { word, sentence, origin }`。host 直连用户 OpenAI 兼容网关（DSH llm adapter 回退），system prompt 要求只输出 2–4 个汉字核心术语，结果经 `compressShortSense()` 规整后写入 `EXPLAIN_CACHE` / `CTX_CACHE` / `pretranslate.json`；客户端只在返回 ≤6 字短义且与当前不同才更新卡片，绝不把长解释盖上去。
- **朗读**：`window.speechSynthesis` + 系统英语音色，零依赖、离线可用。
- **缓存**：`CTX_CACHE` 24h + `NET_CACHE` 24h + `EXPLAIN_CACHE` 10min + 浏览器 localStorage 7 天（缓存键含整句，按 `词\0整句` 隔离）。

## 配置隔离（重点）

`dsh-gloss` **绝不写入**以下位置：

- `~/.dsh/profiles/*/cordis.patch.yml`
- `~/.dsh/settings-legacy.yaml`、`settings.yaml.imported`
- `~/.dsh/prompt-inject.md`、`dsh-purge/`、`guard/`、`.credentials.yaml`

插件激活完全靠**包内自带的** `cordis.patch.yml`（`dsh.bundle.patch`），由安装在内存里合成，不会落到你的 profile 文件。插件没有声明 Config schema、没有设置页，也不会调用任何会触发 profile 重写的设置 API —— 对你已有的（包括破甲类）配置零改动。唯一的运行时持久化是 `~/.dsh/local-packages/dsh-gloss/pretranslate.json`（≤2000 条学习到的短义缓存），与 profile 配置无关。

## 与其他插件的区别

[`hover-glossary`](https://www.npmjs.com/package/hover-glossary) 也是显示英文释义，但它靠**悬停 + 纯本地词库**：只有通用本义，没有联网释义、没有技术义排序、断词库就没结果。`dsh-gloss` 用**选中即查 + 整句语境消歧 + 2–4 字极简技术义**，同时保留离线兜底和朗读——而且完全不碰你的配置。

## 安装

```bash
dsh plugin install @phantom-nine/dsh-gloss
```

本地开发安装：在桌面 profile 目录执行

```bash
pnpm add "dsh-gloss@file:/path/to/dsh-gloss"
```

然后重启 DeepSeek Harness。

## 数据来源

- 联网释义：[有道词典 jsonapi](https://dict.youdao.com/)（免费公共接口，无需 key）。
- 离线词库：[ECDICT](https://github.com/skywind3000/ECDICT)（MIT，8.6k star），筛出牛津核心词、高频前 2 万词、CET-4/6、GK、KY 考试词汇，共 17,397 词（约 406 KB gzip）。详见 `NOTICE`。
- 内置术语表：`lib/techdict.js`（214 条高频 IT/并发/网络/AI 术语核心义）。

## 许可证

MIT。

---
---

# English

**Select-to-look-up, zero-latency** English terminology glosses inside DeepSeek Harness: select any English word or phrase in a conversation and a compact card instantly shows its **precise 2–4 character Chinese technical sense (English original)** — disambiguated from the surrounding sentence, with no generic dictionary senses or long explanations.

**Zero configuration. No model calls on the visible path. No changes to your config.** Context-aware short glosses are produced in 0 ms by local cue rules + a curated technical table; misses fall back to a free online dictionary (~0.04–0.12 s) and a bundled 17,397-word offline lexicon. Optional LLM refinement runs silently in the background, never blocks the card, and only overrides with a ≤4-character short term.

## Why it exists

Reading technical conversations in DeepSeek means hitting ambiguous English terms (`collection`, `contention`, `volatile`, `token`, `fork`…). Traditional lookup has two dead ends:

1. **Generic senses bury the technical one**: `collection` in Java is "集合 (collection)", not "收藏品"; `contention` near locks is "争用", not "看法"; `volatile` in concurrency is "易失", not "挥发物".
2. **Model explanations are slow and verbose**: an LLM with context takes 1–2 s and usually returns a full sentence, breaking reading flow.

v0.2.0 solves both with **client-side sentence extraction + host-side local context disambiguation + ultra-short glosses**: accurate technical meaning for the sentence at hand, 0 ms visible latency, and a 2–4 character card.

## Problems it solves

| Problem | What dsh-gloss does |
|---|---|
| Polysemous words get generic meanings (`collection` → "collectibles") | Sentence-level context cues pick the technical sense (Java→集合, locks→争用, JWT→令牌, LLM→词元) |
| Model explanations are slow (1–2 s) and verbose | **Zero model calls on the visible path**; background refinement also compresses to ≤4 chars |
| Large card with noisy information | Compact card (max-width 300 px), only `technical term (English original)` + speak / close |
| Words inside inline-code chips `` `latency` `` can't be looked up | Reads selection text, not the DOM node — chip words work |
| Hover triggers misfire and cards won't close | **Selection**-based trigger; click-away / Esc / × all close it |
| Worry a plugin will break your existing config | **Full config isolation** (below) — not a byte written to your profile |

## What it shows

Select a term in its sentence, and the card shows the context-matched 2–4 character core sense:

```
Java 的 collection 框架中 HashMap 是常用实现。
→ 集合（collection）                                  🔈  ×

JWT token 放在 Authorization 请求头里鉴权。
→ 令牌（token）                                       🔈  ×

大模型按 token 计费并切分上下文。
→ 词元（token）                                       🔈  ×
```

Verified examples (20/20 exact, instant):

- `host` → 宿主; `latency` → 延迟; `memory` → 内存; `volatile` → 易失
- `fork` (Unix) → 派生; `fork` (git) → 分叉; `goroutine` → 协程; `transformer` → 变换器
- `race condition` → 竞态条件; `cache miss` → 未命中; `api` → 接口; `scope` → 作用域

## How to use

1. **Select** an English word or phrase in a message (words inside inline-code chips work too).
2. **Read the card**: the context-matched 2–4 character Chinese technical sense appears instantly; repeat lookups of the same word + sentence are cache-instant.
3. **Speak**: click 🔈 for a system English voice (offline, only speaks when clicked).
4. **Close**: click outside / Esc / ×.
5. Keyboard selection (Shift+arrows) also triggers it; touch long-press selection works.

## How it works

- **Trigger**: listens on `mouseup` / `keyup`, reads `window.getSelection()`, normalizes to a query word (stopwords filtered, longest token first).
- **Sentence extraction**: `contextSentence(sel, term)` expands the selection range to the closest block element (`p/li/td/th/blockquote/h1-h4/div/section`) via `Range.cloneRange()`, so words split across `<code>` / `<strong>` keep their full sentence; splits on `[.!?。！？;；]`, prefers the sentence containing the term, max 320 chars.
- **Local context disambiguation (visible main path)**: `GET /api/gloss/quick?word=...&sentence=...`
  1. `compactTechGloss()`: matches `CONTEXT_CUES` (concurrency/network/memory/JWT/LLM/Unix/git/frontend/AI…) and the curated `TECH_SHORT` table, returns a 2–4 char core sense with `source: "ctx"` — 0 ms, no network, no model; cached in `CTX_CACHE` (24 h / 1200 entries).
  2. `techLookup()`: built-in 214-entry technical glossary, core clause compressed to ≤4 chars, `source: "tech"`.
  3. Youdao `jsonapi` (1.5 s hard timeout) + 17,397-word ECDICT offline fallback, compressed by `shortGloss()` / `SHORT_OVERRIDES`.
- **Silent background refinement (non-blocking)**: only when quick returns something other than `ctx` / `tech`, the client asynchronously POSTs `/api/gloss/explain { word, sentence, origin }`. The host calls the user's OpenAI-compatible gateway directly (DSH llm adapter fallback) with a system prompt demanding only 2–4 Chinese characters; the result is normalized by `compressShortSense()` and stored in `EXPLAIN_CACHE` / `CTX_CACHE` / `pretranslate.json`. The card is updated only if the refined term is ≤6 chars and differs — a long sentence can never overwrite the short gloss.
- **Speech**: `window.speechSynthesis` with a system English voice — zero dependencies, offline.
- **Caching**: `CTX_CACHE` 24 h + `NET_CACHE` 24 h + `EXPLAIN_CACHE` 10 min + 7-day localStorage LRU (cache key includes the sentence as `word\0sentence`).

## Config isolation (important)

`dsh-gloss` **never writes** to:

- `~/.dsh/profiles/*/cordis.patch.yml`
- `~/.dsh/settings-legacy.yaml` or `settings.yaml.imported`
- `~/.dsh/prompt-inject.md`, `dsh-purge/`, `guard/`, `.credentials.yaml`

Activation comes entirely from the **bundled** `cordis.patch.yml` (`dsh.bundle.patch`), composed in memory by the installer. The plugin declares no Config schema and no settings page, and never calls any API that rewrites the profile — zero changes to your existing (including jailbreak-style) config. The only runtime persistence is `~/.dsh/local-packages/dsh-gloss/pretranslate.json` (≤2000 learned short glosses), unrelated to profile config.

## Comparison with hover-glossary

[`hover-glossary`](https://www.npmjs.com/package/hover-glossary) also shows English definitions, but via **hover + a local-only lexicon**: generic senses only, no online definitions, no technical-sense ranking, and nothing when the lexicon misses. `dsh-gloss` uses **select-to-look-up + sentence-level disambiguation + ultra-short technical senses**, keeps an offline fallback plus pronunciation — and never touches your config.

## Install

```bash
dsh plugin install @phantom-nine/dsh-gloss
```

For local development, in the desktop profile directory:

```bash
pnpm add "dsh-gloss@file:/path/to/dsh-gloss"
```

Then restart DeepSeek Harness.

## Data sources

- Online definitions: [Youdao Dictionary jsonapi](https://dict.youdao.com/) (free public endpoint, no key).
- Offline lexicon: [ECDICT](https://github.com/skywind3000/ECDICT) (MIT, 8.6k stars), filtered to Oxford core, top-20k frequency, and CET-4/6, GK, KY exam vocabulary — 17,397 entries (~406 KB gzip). See `NOTICE`.
- Built-in glossary: `lib/techdict.js` (214 high-frequency IT/concurrency/network/AI core senses).

## License

MIT.
