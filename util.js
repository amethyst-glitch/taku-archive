// 小さな道具箱
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) {
        if (sv == null) continue;
        if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv;
      }
    }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function splitTags(str) {
  return String(str || '').split(/[,、，\n]/).map(s => s.trim()).filter(Boolean);
}

// 「2011-06-20」「2011/6/20」「2011.6.20」を 2011-06-20 にそろえる（読めなければ null）
export function normDate(d) {
  const m = String(d ?? '').trim().match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (!m) return null;
  const [y, mo, da] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, da));
  if (t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== da) return null;
  return `${m[1]}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
}

export function fmtDate(d) {
  if (!d) return '';
  const iso = normDate(d);
  if (!iso) return String(d);   // 日付として読めないものは、書いてあるまま出す
  const [y, m, day] = iso.split('-');
  return `${y}/${Number(m)}/${Number(day)}`;
}

export function fmtDateTime(ts) {
  const d = new Date(ts);
  if (isNaN(d)) return '';
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function fmtSize(n) {
  if (!n) return '';
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)}KB`;
  return `${(n / 1024 / 1024).toFixed(1)}MB`;
}

export const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 保存できない環境では無視 */ } },
};

// 開け閉めの状態を覚える（端末ごと）。保存できない環境でも、アプリを開いているあいだはメモリで覚えておく
const openMemo = {};
export function openState(key) {
  const all = () => (openMemo[key] ??= store.get(key, {}) || {});
  return {
    get: (id, def) => (id in all() ? !!all()[id] : def),
    set: (id, open) => { all()[id] = open ? 1 : 0; store.set(key, all()); },
  };
}

export function toast(msg, ms = 2600) {
  let box = document.getElementById('toast');
  if (!box) { box = h('div', { id: 'toast', role: 'status' }); document.body.append(box); }
  box.textContent = msg;
  box.classList.add('show');
  clearTimeout(box._t);
  box._t = setTimeout(() => box.classList.remove('show'), ms);
}

// 文章の中のURLをリンクに、**太字** *斜体* __下線__ を装飾にする（format=false ならURLだけ、links=false ならURLはそのまま文字）
// HTMLとして解釈せず、文字のまま組み立てるので安全です
// 斜体は1行の中だけ。斜体の中に **太字** を入れられる（***太字の斜体*** も読める）
const URL_RE = String.raw`(https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+)`;
const ITALIC_RE = String.raw`\*((?:\*\*[^\n]+?\*\*|[^*\n])+?)\*(?!\*)`;   // 閉じの * のすぐ後に * が続くときは、太字の記号の一部とみなす
const BOLD_RE = String.raw`\*\*([\s\S]+?)\*\*`;
const UNDER_RE = String.raw`__([\s\S]+?)__`;
export function richText(text, { format = true, links = true } = {}) {
  const s = String(text ?? '');
  const parts = [links ? URL_RE : '((?!))'];   // URL を使わないときも、かっこの番号がずれないよう決して当たらない組を置く
  if (format) parts.push(ITALIC_RE, BOLD_RE, UNDER_RE);
  if (!links && !format) return s ? [s] : [];
  const re = new RegExp(parts.join('|'), 'g');
  const out = [];
  let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    if (m[1]) {
      let url = m[1], tail = '';
      for (;;) {
        const ch = url.at(-1);
        if (/[.,!?;:'*\]]/.test(ch) || (ch === ')' && url.split('(').length < url.split(')').length)) { tail = ch + tail; url = url.slice(0, -1); }
        else break;
      }
      out.push(h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: 'vlink', onclick: e => e.stopPropagation(), ondblclick: e => e.stopPropagation() }, url));
      if (tail) out.push(tail);
    } else if (m[2] != null) out.push(h('i', {}, richText(m[2], { format, links })));
    else if (m[3] != null) out.push(h('b', {}, richText(m[3], { format, links })));
    else if (m[4] != null) out.push(h('u', {}, richText(m[4], { format, links })));
    last = re.lastIndex;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
// 一覧や履歴の短い表示用に、装飾の記号を外した文字だけにする
export function plainText(text) {
  const root = document.createElement('div');
  root.append(...richText(text, { links: false }));
  return root.textContent.replace(/\u200b/g, '');
}
