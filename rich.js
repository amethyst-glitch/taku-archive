// 見た目のまま編集できる文章の欄（0.38〜）と、キーボードの上に出る B・I・U のツールボックス
//   保存する形はこれまでどおりの記号（**太字** *斜体* __下線__）。画面では装飾した見た目のまま書ける
//   textarea の代わりに使えるよう、.value で記号つきの文字を読み書きでき、書き換えると input が起きる
import { h, richText } from './util.js';

/* ---------------- 記号 ⇔ 見た目 ---------------- */

// 記号つきの文字 → 欄の中身（URL はリンクにせず文字のまま）
function render(el, md) {
  el.replaceChildren(...richText(md, { links: false }));
  // 最後の改行は、そのままだと画面に空の行が出ないので、表示のためだけの <br> を足す（保存には含めない）
  if (md.endsWith('\n')) el.append(h('br'));
  el.classList.toggle('rich-empty', !md);
}

const BLOCK = new Set(['DIV', 'P', 'LI', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE']);
const bolded = (st, tag) => tag === 'B' || tag === 'STRONG' || /^(bold|bolder|[6-9]00)$/.test(st.fontWeight || '');
const unbolded = st => /^(normal|lighter|[1-5]00)$/.test(st.fontWeight || '');
const italic = (st, tag) => tag === 'I' || tag === 'EM' || st.fontStyle === 'italic';
const underlined = (st, tag) => tag === 'U' || /underline/.test(`${st.textDecoration || ''} ${st.textDecorationLine || ''}`);

// 欄の中身を「文字と装飾のかたまり」の並びにする
function runsOf(root) {
  const out = [];
  const endsNL = () => !out.length || out[out.length - 1].t.endsWith('\n');
  const walk = (n, f) => {
    if (n.nodeType === 3) { if (n.data) out.push({ t: n.data.replace(/ /g, ' ').replace(/​/g, ''), ...f }); return; }
    if (n.nodeType !== 1) return;
    const tag = n.tagName;
    if (tag === 'BR') { out.push({ t: '\n', br: true }); return; }
    const st = n.style || {};
    const g = {
      b: unbolded(st) ? false : f.b || bolded(st, tag),
      i: f.i || italic(st, tag),
      u: f.u || underlined(st, tag),
    };
    const block = BLOCK.has(tag);
    if (block && !endsNL()) out.push({ t: '\n' });
    for (const c of n.childNodes) walk(c, g);
  };
  for (const c of root.childNodes) walk(c, { b: false, i: false, u: false });
  // いちばん最後の <br> は、空の行を見せるためのもので、改行としては数えない
  for (let k = out.length - 1; k >= 0; k--) {
    if (out[k].br) { out.splice(k, 1); break; }
    if (out[k].t) break;
  }
  return out;
}

// かたまりの並び → 記号つきの文字。斜体は1行の中だけなので、改行ごとに装飾を閉じて開き直す
const ORDER = ['i', 'b', 'u'];
const MARK = { i: '*', b: '**', u: '__' };
export function toMarkdown(root) {
  const pieces = [];
  for (const r of runsOf(root)) {
    r.t.split('\n').forEach((t, n) => {
      if (n > 0) pieces.push({ t: '\n', nl: true });
      if (!t) return;
      const blank = !t.trim();   // 空白だけのところには装飾を付けない
      pieces.push({ t, b: !blank && r.b, i: !blank && r.i, u: !blank && r.u });
    });
  }
  let s = '';
  const stack = [];
  // 「*」の記号どうしが続くと（例：***）どこで区切るか読み違えるので、あいだに見えない区切り（U+200B）をはさむ
  const add = mk => { if (s.endsWith('*') && mk.startsWith('*')) s += '\u200b'; s += mk; };
  const closeAll = () => { while (stack.length) add(MARK[stack.pop()]); };
  for (const p of pieces) {
    if (p.nl) { closeAll(); s += '\n'; continue; }
    const want = ORDER.filter(k => p[k]);
    let keep = 0;
    while (keep < stack.length && want.includes(stack[keep])) keep++;
    while (stack.length > keep) add(MARK[stack.pop()]);
    for (const k of want) if (!stack.includes(k)) { stack.push(k); add(MARK[k]); }
    s += p.t;
  }
  closeAll();
  return s;
}

/* ---------------- 文章の欄 ---------------- */

// opts: value, rows（最低の行数）, placeholder, label（読み上げ用）, cls, id, dataset, onInput(v)
export function richArea({ value = '', rows = 2, placeholder = '', label = '', cls = '', id = null, dataset = null, onInput = null } = {}) {
  const el = h('div', {
    class: 'rich-ed' + (cls ? ' ' + cls : ''), contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true',
    'aria-label': label || placeholder || null, 'data-ph': placeholder || null, id, dataset, spellcheck: 'true',
    style: { '--rows': Math.max(1, rows) },
  });
  let cur = '';
  Object.defineProperty(el, 'value', {
    get: () => cur,
    set: v => { cur = String(v ?? ''); render(el, cur); },
  });
  el.value = value;
  // ほかの input の処理より先に、いまの中身を記号つきの文字にしておく
  el.addEventListener('input', () => {
    cur = toMarkdown(el);
    el.classList.toggle('rich-empty', !cur);
    onInput?.(cur);
  });
  // 改行は段落ではなく <br> に（ブラウザによって <div> で区切られるのを避ける）
  el.addEventListener('beforeinput', e => {
    if (e.inputType !== 'insertParagraph' || e.isComposing) return;   // 日本語の変換中の Enter は変換の確定なので触らない
    e.preventDefault();
    if (!document.execCommand('insertLineBreak')) document.execCommand('insertHTML', false, '<br>');
  });
  // 貼り付けは文字だけ（よそのページの色や大きさを持ち込まない）
  el.addEventListener('paste', e => {
    e.preventDefault();
    const t = (e.clipboardData || window.clipboardData)?.getData('text/plain') || '';
    document.execCommand('insertText', false, t.replace(/\r\n?/g, '\n'));
  });
  el.addEventListener('drop', e => {
    const t = e.dataTransfer?.getData('text/plain');
    if (t == null) return;
    e.preventDefault();
    const pos = document.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (pos) { const sel = getSelection(); sel.removeAllRanges(); sel.addRange(pos); }
    document.execCommand('insertText', false, t);
  });
  // 欄を開いたとき、文の最後から書き足せるように
  el.focusEnd = () => {
    el.focus();
    const r = document.createRange(); r.selectNodeContents(el); r.collapse(false);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  };
  el.addEventListener('focus', () => showTools(el));
  el.addEventListener('blur', () => hideToolsSoon(el));
  return el;
}

/* ---------------- ツールボックス（キーボードの上） ---------------- */

const TOOLS = [['bold', 'B', '太字'], ['italic', 'I', '斜体'], ['underline', 'U', '下線']];
let bar = null, target = null, savedRange = null, hideTimer = 0;

function ensureBar() {
  if (bar) return bar;
  const keep = e => e.preventDefault();   // 押しても文章の欄からフォーカスと選択が外れないように
  bar = h('div', { class: 'rich-tools', role: 'toolbar', 'aria-label': '文字の装飾', hidden: true },
    TOOLS.map(([cmd, l, name]) => h('button', {
      class: `rich-tool rt-${l.toLowerCase()}`, type: 'button', 'aria-label': name, title: name, 'aria-pressed': 'false',
      dataset: { cmd }, onpointerdown: keep, onmousedown: keep,
      onclick: () => apply(cmd),
    }, l)));
  document.body.append(bar);
  const vv = window.visualViewport;
  vv?.addEventListener('resize', place);
  vv?.addEventListener('scroll', place);
  window.addEventListener('resize', place);
  document.addEventListener('selectionchange', () => {
    if (!target || document.activeElement !== target) return;
    const sel = getSelection();
    if (sel.rangeCount && target.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
    paintState();
  });
  return bar;
}

// 画面の下（キーボードが出ているときはキーボードのすぐ上）に置く
function place() {
  if (!bar || bar.hidden) return;
  const vv = window.visualViewport;
  const hidden = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
  bar.style.transform = hidden ? `translateY(${-hidden}px)` : '';
}

function paintState() {
  if (!bar) return;
  for (const b of bar.querySelectorAll('[data-cmd]')) {
    let on = false;
    try { on = document.queryCommandState(b.dataset.cmd); } catch { /* 古いブラウザ */ }
    b.setAttribute('aria-pressed', String(on));
  }
}

function apply(cmd) {
  if (!target) return;
  if (document.activeElement !== target) {
    target.focus();
    if (savedRange) { const sel = getSelection(); sel.removeAllRanges(); sel.addRange(savedRange); }
  }
  try { document.execCommand('styleWithCSS', false, false); } catch { /* 対応していないブラウザ */ }
  document.execCommand(cmd);   // 変わると欄の input が起き、記号つきの文字で保存される
  paintState();
}

function showTools(el) {
  clearTimeout(hideTimer);
  ensureBar();
  target = el;
  bar.hidden = false;
  document.body.classList.add('rich-tools-on');
  place();
  paintState();
}
function hideToolsSoon(el) {
  clearTimeout(hideTimer);
  // ほかの文章の欄へ移るときは消さない
  hideTimer = setTimeout(() => {
    if (document.activeElement?.classList?.contains('rich-ed')) return;
    if (target === el) target = null;
    if (bar) { bar.hidden = true; bar.style.transform = ''; }
    document.body.classList.remove('rich-tools-on');
  }, 120);
}
