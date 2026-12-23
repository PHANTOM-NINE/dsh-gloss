window.__ModuleLoader__.load({
	id: "dsh-gloss",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react_jsx_runtime = require("react/jsx-runtime");
		let react = require("react");

		//#region gloss-card CSS
		const CSS = `
.gloss-card{position:fixed;z-index:2147483647;max-width:300px;min-width:150px;
  padding:6px 26px 6px 10px;border-radius:8px;background:var(--dsw-alias-bg-layer-1,#fff);
  color:var(--dsw-alias-label-primary,#1f2328);font-size:12px;line-height:18px;
  box-shadow:0 4px 16px rgba(0,0,0,.16);border:.5px solid var(--dsw-alias-border-l4,#e5e7eb)}
.gloss-main{word-break:break-word}
.gloss-en{color:var(--dsw-alias-label-caption,#656d76)}
.gloss-hint{margin-top:4px;color:var(--dsw-alias-label-caption,#656d76);font-size:11px;line-height:15px}
.gloss-speak{position:absolute;right:20px;top:4px;cursor:pointer;border:0;background:transparent;color:inherit;font-size:12px;line-height:14px}
.gloss-close{position:absolute;right:5px;top:4px;cursor:pointer;border:0;background:transparent;color:var(--dsw-alias-label-caption,#656d76);font-size:12px;line-height:14px}
`;
		const CSS_TAG = "dsh-gloss-card";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=\"" + CSS_TAG + "\"]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-gloss";
			tag.dataset.pluginCss = CSS_TAG;
			tag.textContent = CSS;
			document.head.appendChild(tag);
		}
		//#endregion

		// v3: selection-triggered, offline dictionary only. No model call — the
		// card opens in milliseconds. Bumping the cache prefix drops v2 entries.
		const STORE_KEY = "dsh-gloss:v10:";
		const STORE_LIMIT = 500;
		const STORE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
		const STOPWORDS = new Set(("the a an of and or to in on at by for with is are was were be been it its this that these those as from but not no nor into over under again more most some such only own same so than too very can will just don should now via per etc").split(/\s+/));

		function readCache(word) {
			try {
				if (typeof localStorage === "undefined") return null;
				const raw = localStorage.getItem(STORE_KEY + word);
				if (!raw) return null;
				const parsed = JSON.parse(raw);
				if (Date.now() - (parsed.at ?? 0) > STORE_TTL_MS) return null;
				return parsed.result;
			} catch { return null; }
		}

		function writeCache(word, result) {
			try {
				if (typeof localStorage === "undefined") return;
				localStorage.setItem(STORE_KEY + word, JSON.stringify({ at: Date.now(), result }));
				const keys = Object.keys(localStorage).filter((k) => k.startsWith(STORE_KEY));
				while (keys.length > STORE_LIMIT) {
					const oldest = keys.shift();
					if (oldest) localStorage.removeItem(oldest);
				}
			} catch { /* storage full or blocked — degrade silently */ }
		}

		/**
		 * Turn a raw text selection into one lookup term. Supports a single word
		 * (the common case) or a short phrase — for a phrase we look up its
		 * longest non-stopword token. Inline-code selections work naturally here
		 * because we read the selection text, not the DOM node type.
		 */
		function normalizeSelection(raw) {
			if (!raw) return null;
			const text = raw.replace(/\s+/g, " ").trim();
			if (text.length < 2 || text.length > 80) return null;
			if (!/^[\p{L}\p{M}]+([\s'’\-][\p{L}\p{M}]+)*$/u.test(text)) return null;
			const parts = text.split(/[\s'’\-]+/).filter(Boolean);
			if (!parts.length || parts.length > 6) return null;
			// Keep the WHOLE phrase: most technical terms are multi-word
			// ("race condition", "garbage collection"). The host resolves whole
			// phrases correctly; splitting to the longest token destroyed the
			// technical sense (condition -> generic "状况/条件"). Strip only
			// leading/trailing stopwords.
			let lo = 0, hi = parts.length - 1;
			while (lo <= hi && STOPWORDS.has(parts[lo].toLowerCase())) lo += 1;
			while (hi >= lo && STOPWORDS.has(parts[hi].toLowerCase())) hi -= 1;
			if (lo > hi) return null;
			const phrase = parts.slice(lo, hi + 1).join(" ");
			if (phrase.length < 2 || phrase.length > 80 || /^\d+$/.test(phrase)) return null;
			return phrase;
		}

		function inExcluded(node) {
			const el = node && (node.nodeType === 1 ? node : node.parentElement);
			if (!el || !el.closest) return false;
			// Inline <code> is intentionally NOT excluded — technical terms live there.
			return Boolean(el.closest("pre,input,textarea,[contenteditable='true']"));
		}

		function rectOfSelection() {
			const sel = window.getSelection();
			if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
			const rect = sel.getRangeAt(0).getBoundingClientRect();
			if (!rect || (rect.width === 0 && rect.height === 0)) return null;
			return { x: rect.left + rect.width / 2, y: rect.bottom };
		}

		/**
		 * Extract the sentence surrounding the selected term from the live DOM.
		 * This is the key to disambiguation: "collection" in a Java paragraph is
		 * a collection container, not "收藏品"; "contention" near locks is "锁竞争",
		 * not "看法". We walk the selection's parent text node first, then fall
		 * back to the closest block element (p/li/div/td...). Never reads files
		 * or config — purely the text currently on screen.
		 */
		function contextSentence(sel, term) {
			try {
				if (!sel || sel.rangeCount === 0) return "";
				const node = sel.anchorNode;
				if (!node) return "";
				const el = node.nodeType === 1 ? node : node.parentElement;
				const block = el && el.closest ? el.closest("p,li,td,th,blockquote,h1,h2,h3,h4,div,section") : null;
				let text = "";
				if (block) {
					// Expand the selection range to the whole block via Range.cloneRange()
					// so text split across inline <code>/<strong> tags is kept intact.
					const range = sel.getRangeAt(0).cloneRange();
					range.selectNodeContents(block);
					text = range.toString();
				} else {
					text = document.body?.innerText || "";
				}
				text = text.replace(/\s+/g, " ").trim();
				if (!text) return "";
				const parts = text.split(/(?<=[.!?。！？;；])\s*/).filter(Boolean);
				const needle = term.toLowerCase().replace(/\s+/g, " ");
				let best = "";
				for (const p of parts) {
					if (p.toLowerCase().includes(needle)) { best = p; break; }
				}
				if (!best) {
					// Multi-word term may be split by inline markup; match its head word.
					const head = needle.split(" ")[0];
					for (const p of parts) {
						if (head.length > 2 && new RegExp("\\b" + head.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(p)) { best = p; break; }
					}
				}
				if (!best && parts.length) best = parts[0];
				if (!best) best = text;
				return best.slice(0, 320);
			} catch { return ""; }
		}

		function pickVoice() {
			try {
				if (typeof speechSynthesis === "undefined" || !speechSynthesis.getVoices) return null;
				const voices = speechSynthesis.getVoices();
				const preferred = ["Samantha", "Daniel", "Google US English"];
				for (const name of preferred) {
					const hit = voices.find((v) => (v.name ?? "").includes(name));
					if (hit) return hit;
				}
				return voices.find((v) => (v.lang ?? "").toLowerCase().startsWith("en")) ?? null;
			} catch { return null; }
		}

		function GlossOverlay() {
			const cardRef = react.useRef(null);
			const [result, setResult] = react.useState(null);
			const [error, setError] = react.useState(null);
			const tokenRef = react.useRef(0);
			const controllerRef = react.useRef(null);
			const voiceRef = react.useRef(null);
			const posRef = react.useRef({ x: 0, y: 0 });

			const hide = () => {
				tokenRef.current += 1;
				controllerRef.current?.abort();
				setResult(null);
				setError(null);
			};

			react.useEffect(() => {
				const onSelect = () => {
					const sel = window.getSelection();
					if (!sel || sel.isCollapsed) return;
					const term = normalizeSelection(sel.toString());
					if (!term) return;
					if (inExcluded(sel.anchorNode)) return;
					const rect = rectOfSelection();
					if (!rect) return;
					posRef.current = rect;

					const key = term.toLowerCase();
					const sentence = contextSentence(sel, term);
					const ck = (key + "\u0000" + sentence.slice(0, 320)).toLowerCase();
					const cached = readCache(ck);
					if (cached) {
						tokenRef.current += 1;
						setResult(cached);
						setError(null);
						return;
					}

					controllerRef.current?.abort();
					const controller = new AbortController();
					controllerRef.current = controller;
					const token = ++tokenRef.current;
					setResult(null);
					setError(null);

					// Instant context-aware short gloss — local rules + curated
					// technical table, zero model latency on the visible path.
					const lookup = (word, ctx) => {
						const url = "/api/gloss/quick?word=" + encodeURIComponent(word)
							+ (ctx ? "&sentence=" + encodeURIComponent(ctx) : "");
						return fetch(url, { signal: controller.signal })
							.then((res) => res.ok ? res.json() : null)
							.catch(() => null);
					};
					// Background refinement never delays the card: it only
					// silently upgrades an uncertain gloss to a 2-4 char term
					// and warms the host's context cache for next time.
					const refine = (word, ctx, shown) => {
						if (!ctx) return;
						fetch("/api/gloss/explain", {
							method: "POST",
							headers: { "Content-Type": "application/json" },
							body: JSON.stringify({ word, sentence: ctx, origin: shown.origin || "" }),
							signal: controller.signal
						}).then((res) => res.ok ? res.json() : null)
							.then((d) => {
								if (token !== tokenRef.current || !d || d.source !== "llm") return;
								const term = String(d.context || "").trim();
								if (!term || term.length > 6 || term === shown.origin) return;
								const updated = { ...shown, origin: term, source: "llm" };
								setResult(updated);
								writeCache(ck, updated);
							})
							.catch(() => {});
					};
					const show = (data, word) => {
						if (token !== tokenRef.current) return false;
						if (data && (data.origin || data.ipa)) {
							const shown = { word, origin: data.origin || "", ipa: data.ipa || "" };
							setResult(shown);
							writeCache(ck, shown);
							if (data.source !== "ctx" && data.source !== "tech") refine(word, sentence, shown);
							return true;
						}
						return false;
					};
					const words = term.split(/\s+/).filter((p) => !STOPWORDS.has(p.toLowerCase()));
					const quickFallback = () => {
						if (words.length <= 1) { setError("词库暂未收录此词"); return; }
						const sorted = [...words].sort((a, b) => b.length - a.length);
						lookup(sorted[0].toLowerCase(), sentence).then((fb) => {
							if (token !== tokenRef.current) return;
							if (!show(fb, sorted[0])) setError("词库暂未收录此词");
						});
					};
					lookup(key, sentence).then((data) => {
						if (token !== tokenRef.current) return;
						if (!show(data, term)) quickFallback();
					});
				};

				const onPointerDown = (event) => {
					const card = cardRef.current;
					if (card && !card.contains(event.target)) {
						setResult(null);
						setError(null);
					}
				};
				const onKeyDown = (event) => {
					if (event.key === "Escape") hide();
				};

				window.addEventListener("mouseup", onSelect);
				window.addEventListener("keyup", onSelect);
				window.addEventListener("pointerdown", onPointerDown, true);
				window.addEventListener("keydown", onKeyDown);
				return () => {
					controllerRef.current?.abort();
					window.removeEventListener("mouseup", onSelect);
					window.removeEventListener("keyup", onSelect);
					window.removeEventListener("pointerdown", onPointerDown, true);
					window.removeEventListener("keydown", onKeyDown);
				};
			}, []);

			react.useLayoutEffect(() => {
				const el = cardRef.current;
				if (!el) return;
				const { x, y } = posRef.current;
				const w = el.offsetWidth || 240;
				const h = el.offsetHeight || 100;
				el.style.left = `${Math.max(8, Math.min(x - w / 2, window.innerWidth - w - 8))}px`;
				el.style.top = `${Math.max(8, Math.min(y + 8, window.innerHeight - h - 8))}px`;
			}, [result, error]);

			const speak = () => {
				if (typeof speechSynthesis === "undefined") return;
				const voice = voiceRef.current ?? pickVoice();
				voiceRef.current = voice;
				const utter = new SpeechSynthesisUtterance(result?.word ?? "");
				if (voice) utter.voice = voice;
				utter.lang = "en-US";
				utter.rate = 0.9;
				speechSynthesis.speak(utter);
			};

			if (!result && !error) return null;

			return (0, react_jsx_runtime.jsx)("div", {
				ref: cardRef,
				className: "gloss-card",
				style: { left: "-9999px", top: "-9999px" },
				children: [
					result?.origin
						? (0, react_jsx_runtime.jsxs)("div", {
							className: "gloss-main",
							children: [
								result.origin,
								result.word
									? (0, react_jsx_runtime.jsxs)("span", { className: "gloss-en", children: ["（", result.word, "）"] })
									: null
							]
						})
						: null,
					result?.word && typeof speechSynthesis !== "undefined"
						? (0, react_jsx_runtime.jsx)("button", { className: "gloss-speak", title: "朗读", onClick: speak, children: "🔈" })
						: null,
					(result?.word || error)
						? (0, react_jsx_runtime.jsx)("button", { className: "gloss-close", title: "关闭", onClick: hide, children: "×" })
						: null,
					error && !result
						? (0, react_jsx_runtime.jsx)("div", { className: "gloss-hint", children: error })
						: null
				]
			});
		}

		function apply(ctx) {
			try {
				ctx.slots.inject("shell.overlay", () => ctx.slots.register({
					name: "shell.overlay",
					id: "gloss",
					order: 90,
					locale: "gloss",
					inject: () => ({})
				}, GlossOverlay));
			} catch (error) {
				console.warn("dsh-gloss: overlay slot skipped:", error?.message ?? error);
			}
		}

		exports.apply = apply;
		exports.inject = ["slots"];
		return module.exports;
	}
});
