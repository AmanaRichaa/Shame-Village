//=============================================================================
// SV_DisplayFix.js
//=============================================================================
/*:
 * @target MZ
 * @plugindesc Display fixes for the English translation (wrap, fit, stability).
 * @author translation QA
 *
 * @help
 * Load this plugin LAST. No dependency; every behaviour has its own switch.
 *
 * - Dialogues keep their normal font size. Lines wider than the visible text
 *   area are wrapped between words (inserted line breaks), pages continue
 *   with the current style.
 * - One-line labels drawn with a maximum width are compressed by at most
 *   maxCompress, then drawn smaller instead of being squeezed further.
 *
 * @param msgWrap
 * @text Wrap dialogue lines
 * @type boolean
 * @default true
 *
 * @param toolBreaks
 * @text Translation line breaks
 * @desc off | overflowOnly | sentence | all  (how line breaks inside a single text line are treated)
 * @type select
 * @option off
 * @option overflowOnly
 * @option sentence
 * @option all
 * @default off
 *
 * @param msgRightMargin
 * @text Right margin (px)
 * @type number
 * @default 6
 *
 * @param widowMax
 * @text Widow word max length
 * @type number
 * @default 8
 *
 * @param keepStyleOnNewPage
 * @type boolean
 * @default true
 *
 * @param labelFit
 * @text Fit one-line labels
 * @type boolean
 * @default true
 *
 * @param maxCompress
 * @type number
 * @decimals 2
 * @default 0.25
 *
 * @param minScale
 * @type number
 * @decimals 2
 * @default 0.60
 *
 * @param nameInputLatin
 * @text Latin name input table
 * @type boolean
 * @default true
 *
 * @param tildeRender
 * @text Render full-width tilde as
 * @desc keep | ascii  (display only, data unchanged)
 * @type select
 * @option keep
 * @option ascii
 * @default ascii
 *
 * @param descExtra
 * @text Descender room (px)
 * @desc Extra client height for one-line windows (name box, help) and text pictures
 * @type number
 * @default 6
 *
 * @param nameBoxAsWritten
 * @text Name box shows the label written in the event
 * @type boolean
 * @default true
 *
 * @param centerCards
 * @text Centre ForceWaitMessage cards
 * @type boolean
 * @default true
 *
 * @param centerMessages
 * @text Centred messages
 * @desc JSON array of message keys ("Map039:EV1:P1#3", "CE68#0") whose lines are centred
 * @type string
 * @default ["Map039:EV1:P1#3","Map011:EV5:P3#15","Map011:EV5:P3#17","CE68#0"]
 *
 * @param pictureGuard
 * @text Picture load guard
 * @desc "x.png" picture names load "x"; a missing picture is shown empty (logged) instead of a load error
 * @type boolean
 * @default true
 *
 * @param debugLog
 * @type boolean
 * @default false
 */

(() => {
    "use strict";
    const PLUGIN = "SV_DisplayFix";
    const raw = PluginManager.parameters(PLUGIN) || {};
    const DEF = {
        msgWrap: "true",
        toolBreaks: "off",
        msgRightMargin: "6",
        widowMax: "8",
        keepStyleOnNewPage: "true",
        labelFit: "true",
        maxCompress: "0.25",
        minScale: "0.60",
        nameInputLatin: "true",
        tildeRender: "ascii",
        descExtra: "6",
        nameBoxAsWritten: "true",
        centerCards: "true",
        centerMessages: '["Map039:EV1:P1#3","Map011:EV5:P3#15","Map011:EV5:P3#17","CE68#0"]',
        pictureGuard: "true",
        debugLog: "false"
    };
    const P = {};
    for (const k in DEF) P[k] = raw[k] !== undefined && raw[k] !== "" ? raw[k] : DEF[k];
    const bool = v => String(v) === "true";
    const C = {
        msgWrap: bool(P.msgWrap),
        toolBreaks: String(P.toolBreaks),
        rightMargin: Number(P.msgRightMargin) || 0,
        widowMax: Number(P.widowMax) || 0,
        keepStyle: bool(P.keepStyleOnNewPage),
        labelFit: bool(P.labelFit),
        maxCompress: Math.min(0.5, Math.max(0, Number(P.maxCompress) || 0)),
        minScale: Math.min(1, Math.max(0.3, Number(P.minScale) || 0.6)),
        nameInputLatin: bool(P.nameInputLatin),
        tildeRender: String(P.tildeRender),
        descExtra: Math.max(0, Number(P.descExtra) || 0),
        nameBoxAsWritten: bool(P.nameBoxAsWritten),
        pictureGuard: bool(P.pictureGuard),
        centerCards: bool(P.centerCards),
        centerMessages: (() => {
            try {
                return JSON.parse(P.centerMessages);
            } catch (e) {
                return [];
            }
        })(),
        debug: bool(P.debugLog)
    };
    const SV = (window.SV_DisplayFix = { config: C, log: [] });
    const dlog = (...a) => {
        if (C.debug) console.log("[SV_DisplayFix]", ...a);
    };

    //-------------------------------------------------------------------------
    // Private measuring canvas (never a game window)
    //-------------------------------------------------------------------------
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 8;
    const ctx = canvas.getContext("2d");
    const cache = new Map();
    const fontString = (face, size, bold, italic) => (italic ? "Italic " : "") + (bold ? "bold " : "") + size + "px " + face;
    SV.measure = function(text, face, size, bold, italic) {
        const font = fontString(face, size, bold, italic);
        const key = font + "\u0000" + text;
        const hit = cache.get(key);
        if (hit !== undefined) return hit;
        ctx.font = font;
        const w = ctx.measureText(text).width;
        // cache only once the game fonts are loaded
        if (FontManager.isReady()) {
            if (cache.size > 50000) cache.clear();
            cache.set(key, w);
        }
        return w;
    };

    //-------------------------------------------------------------------------
    // Graphemes (Chromium 85: no Intl.Segmenter)
    //-------------------------------------------------------------------------
    const RX_EXTEND = /[̀-ͯ᪰-᫿᷀-᷿⃐-⃿︠-︯︀-️‌‍]|\ud83c[\udffb-\udfff]|\udb40[\udc20-\udc7f]/;
    const isRI = cp => cp >= 0x1f1e6 && cp <= 0x1f1ff;
    SV.graphemes = function(s) {
        const cps = Array.from(s);
        const out = [];
        for (let i = 0; i < cps.length; i++) {
            const c = cps[i];
            const prev = out.length ? out[out.length - 1] : null;
            if (prev !== null && (RX_EXTEND.test(c) || /\p{M}/u.test(c) || prev.endsWith("‍"))) {
                out[out.length - 1] += c;
            } else if (prev !== null && isRI(c.codePointAt(0)) && Array.from(prev).length === 1 && isRI(prev.codePointAt(0))) {
                out[out.length - 1] += c;
            } else {
                out.push(c);
            }
        }
        return out;
    };

    //-------------------------------------------------------------------------
    // Character classes
    //-------------------------------------------------------------------------
    const isCJK = c => /[぀-ヿ㐀-鿿豈-﫿ｦ-ﾟ]/.test(c);
    const NO_START = "、。，．・：；？！ー～」』）】〉》〕｝ぁぃぅぇぉっゃゅょァィゥェォッャュョ…!?,.:;)]}”’";
    const NO_END = "「『（【〈《〔｛([{“‘";
    const isLetter = c => /[\p{L}\p{N}]/u.test(c);

    //-------------------------------------------------------------------------
    // Tokenizer over the CONVERTED text (\x1b codes), mirroring the engine
    //-------------------------------------------------------------------------
    const RX_CODE = /^[$.|^!><{}\\]|^[A-Z]+/i;
    function tokenize(text) {
        const toks = [];
        let i = 0;
        while (i < text.length) {
            const c = text[i];
            if (c === "\x1b") {
                const m = RX_CODE.exec(text.slice(i + 1));
                let raw = "\x1b";
                let code = "";
                let param = null;
                if (m) {
                    code = m[0].toUpperCase();
                    raw += m[0];
                    const rest = text.slice(i + raw.length);
                    const pm = /^\[[^\]\n\x1b]*\]/.exec(rest);
                    if (pm && /^[A-Z]+$/.test(code)) {
                        raw += pm[0];
                        param = pm[0].slice(1, -1);
                    }
                }
                toks.push({ t: "esc", raw, code, param });
                i += raw.length;
            } else if (c === "\n") {
                toks.push({ t: "nl", raw: c });
                i++;
            } else if (c === "\f") {
                toks.push({ t: "ff", raw: c });
                i++;
            } else {
                // a run of normal characters up to the next control char
                let j = i;
                while (j < text.length && text[j] !== "\x1b" && text[j] !== "\n" && text[j] !== "\f") j++;
                for (const g of SV.graphemes(text.slice(i, j))) toks.push({ t: "ch", raw: g });
                i = j;
            }
        }
        return toks;
    }

    //-------------------------------------------------------------------------
    // Line layout
    //-------------------------------------------------------------------------
    // style: {size, face, bold, italic}
    function applyStyle(tok, st, win) {
        if (tok.t !== "esc") return 0;
        switch (tok.code) {
            case "FS":
                if (tok.param !== null && /^\d+$/.test(tok.param)) st.size = parseInt(tok.param);
                return 0;
            case "{":
                if (st.size <= 96) st.size += 12;
                return 0;
            case "}":
                if (st.size >= 24) st.size -= 12;
                return 0;
            case "I":
                return ImageManager.standardIconWidth + 4;
            default:
                return 0;
        }
    }
    const charW = (g, st) => SV.measure(g, st.face, st.size, st.bold, st.italic);

    // Returns {text, breaks:Set(index in new text of inserted \n), changed, widowsCreated}
    SV.wrapConverted = function(text, win, startX, availRight) {
        const toks = tokenize(text);
        if (toks.some(t => t.t === "esc" && (t.code === "PX" || t.code === "PY"))) {
            return { text, breaks: new Set(), changed: false, skipped: "PX/PY" };
        }
        const c = win.contents;
        const st0 = { size: c.fontSize, face: c.fontFace, bold: !!c.fontBold, italic: !!c.fontItalic };
        // width of every token under the running style
        const st = Object.assign({}, st0);
        for (const tk of toks) {
            if (tk.t === "esc") tk.w = applyStyle(tk, st, win);
            else if (tk.t === "ch") tk.w = charW(tk.raw, st);
            else tk.w = 0;
            tk.size = st.size;
        }
        // break candidates: index k means "line may end before toks[k]"; type space consumes spaces
        const isSpace = k => toks[k] && toks[k].t === "ch" && toks[k].raw === " ";
        const prevCh = k => {
            for (let q = k - 1; q >= 0; q--) {
                if (toks[q].t === "ch") return toks[q].raw;
                if (toks[q].t !== "esc") return null;
            }
            return null;
        };
        const nextCh = k => {
            for (let q = k; q < toks.length; q++) {
                if (toks[q].t === "ch") return toks[q].raw;
                if (toks[q].t !== "esc") return null;
            }
            return null;
        };
        const canBreakBefore = k => {
            const tk = toks[k];
            if (!tk) return false;
            if (isSpace(k)) return "space";
            const a = prevCh(k);
            const b = nextCh(k);
            if (a === null || b === null || b === " ") return false;
            // keep escape codes with the following word: only break right before a code run start
            if (k > 0 && toks[k - 1].t === "esc") return false;
            if (a === "-" && isLetter(b) && k >= 2) {
                const aa = prevCh(k - 1);
                if (aa && isLetter(aa)) return "after";
            }
            if ((a === "…" || a === ".") && isLetter(b)) {
                // after an ellipsis ("..." or "…") directly followed by a letter
                let q = k - 1;
                let dots = 0;
                while (q >= 0 && toks[q].t === "ch" && (toks[q].raw === "." || toks[q].raw === "…")) {
                    dots += toks[q].raw === "…" ? 3 : 1;
                    q--;
                }
                if (dots >= 3) return "after";
            }
            if (toks[k - 1] && toks[k - 1].t === "esc" && toks[k - 1].code === "I" && isLetter(b)) return "after";
            if ((isCJK(a) || isCJK(b)) && !NO_START.includes(b) && !NO_END.includes(a)) return "after";
            return false;
        };
        const out = []; // tokens with inserted breaks
        const breaksAt = []; // indices in toks where we break (line ends before), and consumed spaces count
        let i = 0;
        let x = startX;
        let lineStart = 0;
        let lineGraphemes = 0;
        let best = null;
        const cuts = new Map(); // toks index -> {skip: number of spaces to drop}
        while (i < toks.length) {
            const tk = toks[i];
            if (tk.t === "nl" || tk.t === "ff") {
                x = startX;
                lineStart = i + 1;
                lineGraphemes = 0;
                best = null;
                i++;
                continue;
            }
            const kind = i > lineStart ? canBreakBefore(i) : false;
            if (kind && lineGraphemes >= 1) {
                let skip = 0;
                if (kind === "space") while (isSpace(i + skip)) skip++;
                best = { at: i, skip, x };
            }
            const w = tk.w || 0;
            if (tk.t !== "esc" && !(tk.t === "ch" && tk.raw === " ") && x + w > availRight) {
                let at;
                let skip = 0;
                if (best && best.at > lineStart) {
                    at = best.at;
                    skip = best.skip;
                } else if (lineGraphemes >= 3) {
                    at = i; // long word: cut between graphemes
                } else {
                    // zone too narrow (< 3 chars): do not break
                    x += w;
                    if (tk.t === "ch") lineGraphemes++;
                    i++;
                    continue;
                }
                cuts.set(at, { skip });
                i = at + skip;
                lineStart = i;
                x = startX;
                lineGraphemes = 0;
                best = null;
                continue;
            }
            x += w;
            if (tk.t === "ch") lineGraphemes++;
            i++;
        }
        if (!cuts.size) return { text, breaks: new Set(), changed: false };
        // widow control: a paragraph we split must not end on one short word alone
        if (C.widowMax > 0) widowPass(toks, cuts, startX, availRight, canBreakBefore, isSpace);
        // rebuild
        let s = "";
        const breaks = new Set();
        for (let k = 0; k < toks.length; k++) {
            const cut = cuts.get(k);
            if (cut) {
                breaks.add(s.length);
                s += "\n";
                k += cut.skip;
                if (k >= toks.length) break;
            }
            s += toks[k].raw;
        }
        return { text: s, breaks, changed: true };
    };

    function lineWidth(toks, from, to, startX) {
        let x = startX;
        for (let k = from; k < to; k++) x += toks[k].w || 0;
        return x;
    }
    function trimRight(toks, from, to) {
        while (to > from && toks[to - 1].t === "ch" && toks[to - 1].raw === " ") to--;
        return to;
    }
    function widowPass(toks, cuts, startX, availRight, canBreakBefore, isSpace) {
        // paragraphs: between hard newlines
        const hard = [];
        toks.forEach((t, k) => {
            if (t.t === "nl" || t.t === "ff") hard.push(k);
        });
        hard.push(toks.length);
        let pStart = 0;
        for (const pEnd of hard) {
            const pc = [...cuts.keys()].filter(k => k > pStart && k < pEnd).sort((a, b) => a - b);
            if (pc.length) {
                const lastCut = pc[pc.length - 1];
                const lastStart = lastCut + cuts.get(lastCut).skip;
                const lastText = toks
                    .slice(lastStart, pEnd)
                    .filter(t => t.t === "ch")
                    .map(t => t.raw)
                    .join("")
                    .trim();
                if (lastText.length && !lastText.includes(" ") && lastText.length <= C.widowMax) {
                    // previous line start
                    const prevStart = pc.length > 1 ? pc[pc.length - 2] + cuts.get(pc[pc.length - 2]).skip : pStart;
                    // find the last break candidate before lastCut on the previous line
                    for (let k = lastCut - 1; k > prevStart + 1; k--) {
                        const kind = canBreakBefore(k);
                        if (!kind) continue;
                        let skip = 0;
                        if (kind === "space") while (isSpace(k + skip)) skip++;
                        const newLast = lineWidth(toks, k + skip, trimRight(toks, k + skip, pEnd), startX);
                        const prevText = toks
                            .slice(prevStart, k)
                            .filter(t => t.t === "ch")
                            .map(t => t.raw)
                            .join("")
                            .trim();
                        if (newLast <= availRight && prevText.length >= 3) {
                            cuts.delete(lastCut);
                            cuts.set(k, { skip });
                        }
                        break;
                    }
                }
            }
            pStart = pEnd + 1;
        }
    }

    //-------------------------------------------------------------------------
    // Translation line breaks inside one 401 string (decision: toolBreaks)
    //-------------------------------------------------------------------------
    const SOFT = "​"; // marker placed right after a line break that came from inside one text line
    const _GM_add = Game_Message.prototype.add;
    Game_Message.prototype.add = function(text) {
        if (C.msgWrap && C.toolBreaks !== "off" && typeof text === "string" && text.includes("\n")) {
            text = text.replace(/\n(?!\n)/g, "\n" + SOFT);
        }
        return _GM_add.call(this, text);
    };
    const SENT_END = /[.!?…～~"”')）」』】\]]$/;
    function resolveSoftBreaks(text, mode, overflowLines) {
        if (!text.includes(SOFT)) return text;
        let lineNo = 0;
        let out = "";
        for (let k = 0; k < text.length; k++) {
            const c = text[k];
            if (c === "\n" && text[k + 1] === SOFT) {
                const before = out.replace(/\x1b[A-Z]+(\[[^\]]*\])?/gi, "").trimEnd();
                const after = text.slice(k + 2);
                const nextIsBlank = after.startsWith("\n") || after.length === 0;
                let join = false;
                if (!nextIsBlank && before.length && !before.endsWith("\n")) {
                    if (mode === "all") join = true;
                    else if (mode === "sentence") join = !SENT_END.test(before);
                    else if (mode === "overflowOnly") join = overflowLines && overflowLines.has(lineNo);
                }
                k++; // skip marker
                if (join) {
                    // one space at the join point only; indentation elsewhere is untouched
                    out = out.replace(/ +$/, "") + " ";
                    while (text[k + 1] === " ") k++;
                } else {
                    out += "\n";
                }
                lineNo++;
                continue;
            }
            if (c === "\n") lineNo++;
            out += c;
        }
        return out;
    }

    SV.SOFT = SOFT;
    SV.resolveSoftBreaks = resolveSoftBreaks;

    //-------------------------------------------------------------------------
    // Window_Message: wrap at start (after every plugin), keep style on new page
    //-------------------------------------------------------------------------
    Window_Message.prototype.svAvailRight = function() {
        // visible client area of the contents (contents sprite offset and clipping)
        // contents x is visible while 0 <= x + contentsSprite.x - origin.x <= innerWidth
        const sx = this._contentsSprite ? this._contentsSprite.x : 0;
        const ox = this.origin ? this.origin.x : 0;
        const visW = Math.min(this.contents ? this.contents.width : this.innerWidth, this.innerWidth + ox - sx);
        return visW - C.rightMargin;
    };
    SV.prepareMessageText = function(win, textState) {
        let text = textState.text;
        const startX = textState.startX;
        const avail = win.svAvailRight();
        win.resetFontSettings();
        if (C.toolBreaks === "overflowOnly" && text.includes(SOFT)) {
            // lines (between all breaks) that need wrapping when soft breaks are kept
            // a kept line overflows when wrapping it on its own inserts a break
            const kept = text.split("\n" + SOFT).join("\n");
            const over = new Set();
            kept.split("\n").forEach((ln, idx) => {
                win.resetFontSettings();
                if (SV.wrapConverted(ln, win, startX, avail).changed) over.add(idx);
            });
            win.resetFontSettings();
            text = resolveSoftBreaks(text, "overflowOnly", over);
        } else if (text.includes(SOFT)) {
            text = resolveSoftBreaks(text, C.toolBreaks, null);
        }
        const centre = (C.centerCards && win._forceWaitCount > 0) || $gameMessage._svCenter;
        if (centre) text = text.replace(/(^|\n)((?:\x1b[A-Z]+(?:\[[^\]]*\])?)*)　+/gi, "$1$2");
        let breaks = new Set();
        if (C.msgWrap) {
            win.resetFontSettings();
            const r = SV.wrapConverted(text, win, startX, avail);
            text = r.text;
            breaks = r.breaks;
        }
        win.resetFontSettings();
        textState.text = text;
        textState._svBreaks = breaks;
        if (centre) SV.centerText(win, textState);
        win.resetFontSettings();
        textState.height = win.calcTextHeight(textState);
    };
    const _WM_startMessage = Window_Message.prototype.startMessage;
    Window_Message.prototype.startMessage = function() {
        _WM_startMessage.apply(this, arguments);
        const ts = this._textState;
        if (ts && ts.index === 0) {
            try {
                SV.prepareMessageText(this, ts);
            } catch (e) {
                console.error(e);
            }
        }
    };
    // \> survives an automatic line break
    const _WM_processNewLine = Window_Message.prototype.processNewLine;
    Window_Message.prototype.processNewLine = function(textState) {
        const keep = this._lineShowFast && textState._svBreaks && textState._svBreaks.has(textState.index - 1);
        _WM_processNewLine.apply(this, arguments);
        if (keep) this._lineShowFast = true;
    };
    // continuation page keeps colour / size / outline
    const _WM_newPage = Window_Message.prototype.newPage;
    Window_Message.prototype.newPage = function(textState) {
        const cont = C.keepStyle && textState && textState.index > 0 && this.contents;
        let saved = null;
        if (cont) {
            const c = this.contents;
            saved = { fontSize: c.fontSize, textColor: c.textColor, outlineColor: c.outlineColor, outlineWidth: c.outlineWidth, fontBold: c.fontBold, fontItalic: c.fontItalic, paintOpacity: c.paintOpacity };
        }
        _WM_newPage.apply(this, arguments);
        if (saved) {
            Object.assign(this.contents, saved);
            textState.height = this.calcTextHeight(textState);
        }
    };

    //-------------------------------------------------------------------------
    // One-line labels: compression <= maxCompress, then smaller font
    //-------------------------------------------------------------------------
    SV.fitDepth = 0;
    const _drawText = Bitmap.prototype.drawText;
    Bitmap.prototype.drawText = function(text, x, y, maxWidth, lineHeight, align) {
        if (!C.labelFit || SV.fitDepth > 0 || this._svNoFit || maxWidth === undefined || maxWidth === null || !(maxWidth > 0) || maxWidth >= 0xfffffff) {
            return _drawText.apply(this, arguments);
        }
        const s = String(text);
        const w = this.measureTextWidth(s);
        if (w <= maxWidth + 0.5) return _drawText.apply(this, arguments);
        // a label that must be fitted keeps 2px each side for the outline
        if (maxWidth > 12) {
            x += 2;
            maxWidth -= 4;
        }
        if (w * (1 - C.maxCompress) <= maxWidth) {
            SV.fitDepth++;
            try {
                return _drawText.call(this, s, x, y, maxWidth, lineHeight, align);
            } finally {
                SV.fitDepth--;
            }
        }
        const size0 = this.fontSize;
        const min = Math.max(8, Math.floor(size0 * C.minScale));
        let size = size0;
        let ww = w;
        while (size > min) {
            size--;
            this.fontSize = size;
            ww = this.measureTextWidth(s);
            if (ww * (1 - C.maxCompress) <= maxWidth) break;
        }
        SV.fitDepth++;
        try {
            if (ww * (1 - C.maxCompress) > maxWidth) SV.log.push({ ev: "labelTooLong", s, maxWidth, size0, size });
            return _drawText.call(this, s, x, y, maxWidth, lineHeight, align);
        } finally {
            SV.fitDepth--;
            this.fontSize = size0;
        }
    };

    //-------------------------------------------------------------------------
    // Name input: Latin table (the game locale is ja_JP)
    //-------------------------------------------------------------------------
    if (C.nameInputLatin) {
        Window_NameInput.prototype.table = function() {
            return [Window_NameInput.LATIN1, Window_NameInput.LATIN2];
        };
        Window_NameEdit.prototype.charWidth = function() {
            return this.textWidth("A");
        };
    }
    // "Page" / "OK" (and any multi-character key) use the whole key face (cursor box)
    const _WNI_drawItem = Window_NameInput.prototype.drawItem;
    Window_NameInput.prototype.drawItem = function(index) {
        const character = this.table()[this._page][index];
        if (C.labelFit && character && Array.from(character).length > 1) {
            const rect = this.itemRect(index);
            const line = this.itemLineRect(index);
            this.drawText(character, rect.x + 2, line.y, rect.width - 4, "center");
            return;
        }
        _WNI_drawItem.apply(this, arguments);
    };

    //-------------------------------------------------------------------------
    // Latin descenders (g j p q y) need more than 36px at fontSize 36:
    // one-line windows get a taller client area (frame unchanged), the text
    // picture gets a taller bitmap.
    //-------------------------------------------------------------------------
    if (C.descExtra > 0) {
        // classes by name: Window_Destination is local to DestinationWindow.js
        const DESC_CLASSES = new Set(["Window_NameBox", "Window_Help", "Window_Destination"]);
        const base = Object.getOwnPropertyDescriptor(Window.prototype, "innerHeight");
        Object.defineProperty(Window_Base.prototype, "innerHeight", {
            get: function() {
                const h = base.get.call(this);
                if (h > 0 && DESC_CLASSES.has(this.constructor.name)) return Math.min(h + C.descExtra, h + this._padding - 2);
                return h;
            },
            configurable: true
        });
        const _SP_updateBitmap = Sprite_Picture.prototype.updateBitmap;
        Sprite_Picture.prototype.updateBitmap = function() {
            _SP_updateBitmap.apply(this, arguments);
            const b = this.bitmap;
            if (b && b.mzkp_isTextPicture && !b._svTall && this.mzkp_text) {
                const tw = new Window_Base(new Rectangle());
                const size = tw.textSizeEx(this.mzkp_text);
                tw.padding = 0;
                tw.move(0, 0, size.width + 4, size.height + C.descExtra);
                tw.createContents();
                tw.drawTextEx(this.mzkp_text, 0, 0, 0);
                const nb = tw.contents;
                tw.contents = null;
                tw.destroy();
                nb.mzkp_isTextPicture = true;
                nb._svTall = true;
                b.destroy();
                this.bitmap = nb;
            }
        };
    }

    //-------------------------------------------------------------------------
    // Name box: show the speaker label written in the event (decision)
    // TRP_SkitMZ shows $dataActors[fileName].name, so two labels sharing a
    // bust ("Girl in a Sundress" / "Kotone") display the same name.
    //-------------------------------------------------------------------------
    if (C.nameBoxAsWritten && typeof Game_Message.prototype.speakerName === "function") {
        const _GM_setSpeakerName = Game_Message.prototype.setSpeakerName;
        Game_Message.prototype.setSpeakerName = function(name) {
            this._svWrittenSpeaker = name;
            return _GM_setSpeakerName.apply(this, arguments);
        };
        const _GM_speakerName = Game_Message.prototype.speakerName;
        Game_Message.prototype.speakerName = function() {
            const shown = _GM_speakerName.apply(this, arguments);
            const w = this._svWrittenSpeaker;
            if (w && shown && w !== shown && SV.skitLabels && SV.skitLabels.has(w)) return w;
            return shown;
        };
        // display labels declared in TRP_SkitMZ_Config (name field)
        try {
            const p = PluginManager.parameters("TRP_SkitMZ_Config");
            const list = JSON.parse(p.SkitActorSettings || "[]").map(s => JSON.parse(s));
            SV.skitLabels = new Set(list.map(s => s.name).filter(n => n && !/[぀-ヿ㐀-鿿]/.test(n)));
        } catch (e) {
            SV.skitLabels = new Set();
        }
    }

    //-------------------------------------------------------------------------
    // Centred lines (decision): ForceWaitMessage cards and the narration
    // lines the original centred with full-width spaces.
    //-------------------------------------------------------------------------
    SV.centerKeys = new Set(C.centerMessages);
    const _GI_command101 = Game_Interpreter.prototype.command101;
    Game_Interpreter.prototype.command101 = function(params) {
        // key first: the original advances _index over the 401 lines it reads
        const key = SV.centerKeys.size ? SV.messageKey(this) : null;
        const r = _GI_command101.apply(this, arguments);
        if (r && key && SV.centerKeys.has(key)) $gameMessage._svCenter = true;
        return r;
    };
    SV.messageKey = function(it) {
        const list = it._list;
        const idx = it._index;
        for (const ce of $dataCommonEvents) {
            if (ce && ce.list === list) return "CE" + ce.id + "#" + idx;
        }
        if ($dataMap && it._mapId === $gameMap.mapId()) {
            const ev = $dataMap.events[it._eventId];
            if (ev) {
                const p = ev.pages.findIndex(pg => pg.list === list);
                if (p >= 0) return "Map" + String(it._mapId).padStart(3, "0") + ":EV" + ev.id + ":P" + (p + 1) + "#" + idx;
            }
        }
        return null;
    };
    const _GM_clear = Game_Message.prototype.clear;
    Game_Message.prototype.clear = function() {
        _GM_clear.apply(this, arguments);
        this._svCenter = false;
    };
    SV.centerText = function(win, textState) {
        // strip full-width padding used for centring, then centre every line
        const avail = win.svAvailRight();
        const lines = textState.text.split("\n");
        win.resetFontSettings();
        const out = [];
        const st = { size: win.contents.fontSize };
        for (let ln of lines) {
            ln = ln.replace(/^((?:\x1b[A-Z]+(?:\[[^\]]*\])?)*)　+/i, "$1");
            const toks = tokenize(ln);
            let w = 0;
            for (const tk of toks) {
                if (tk.t === "esc") w += applyStyle(tk, st, win);
                else if (tk.t === "ch") w += SV.measure(tk.raw, win.contents.fontFace, st.size, false, false);
            }
            const x = Math.max(textState.startX, Math.floor((avail + C.rightMargin - w) / 2));
            out.push(w > 0 ? "\x1bPX[" + x + "]" + ln : ln);
        }
        textState.text = out.join("\n");
    };

    //-------------------------------------------------------------------------
    // Stability guard (pictures only): "HCG/x.png" loads "HCG/x"; a picture that
    // cannot be loaded becomes an empty bitmap (logged) instead of a load error
    // thrown at the next scene change. Only unreachable events need it today.
    //-------------------------------------------------------------------------
    if (C.pictureGuard) {
        const _IM_loadPicture = ImageManager.loadPicture;
        ImageManager.loadPicture = function(filename) {
            if (typeof filename === "string" && /\.png$/i.test(filename)) filename = filename.slice(0, -4);
            return _IM_loadPicture.call(this, filename);
        };
        const _BM_onError = Bitmap.prototype._onError;
        Bitmap.prototype._onError = function() {
            if (this._url && this._url.startsWith("img/pictures/")) {
                SV.log.push({ ev: "missingPicture", url: this._url });
                console.warn("[SV_DisplayFix] missing picture, shown empty:", this._url);
                this._loadingState = "none";
                return;
            }
            return _BM_onError.apply(this, arguments);
        };
    }

    //-------------------------------------------------------------------------
    // Optional: full-width tilde drawn as ASCII (display only)
    //-------------------------------------------------------------------------
    if (C.tildeRender === "ascii") {
        const _cec = Window_Base.prototype.convertEscapeCharacters;
        Window_Base.prototype.convertEscapeCharacters = function(text) {
            return _cec.call(this, text).replace(/～/g, "~");
        };
    }
})();
