// 各タブで共通の仕組み：状態、画面遷移、自動保存、入力欄、履歴、ダイアログ
import { CONFIG } from './config.js';
import { h, $, splitTags, fmtDate, fmtDateTime, store, toast, richText, normDate } from './util.js';

export const STATUSES = ['予定', '進行中', '通過', '中断'];
export const FONT_SIZES = [{ label: '小', px: 13 }, { label: '中', px: 14 }, { label: '大', px: 15.5 }];

export const S = {
  db: null, me: null, members: [],
  sessions: [], characters: [], events: [], house_rules: [], custom_fields: [], messages: [], memos: [], links: [], label_colors: [], songs: [], rule_cards: [], skill_rows: [], lines: [], latestQuotes: [],
  tab: 'main', open: null, presence: [],
  mode: 'view',          // 詳細画面：'view'（閲覧） / 'edit'（編集）
};
export const views = {};            // タブID → { render, refresh, titleOf, detail }
export const TAB_OF = { sessions: 'scenario', characters: 'character', events: 'events', house_rules: 'rules', rule_cards: 'rules', skill_rows: 'rules' };
const PREFIX = { sessions: 's', characters: 'c', events: 'e', house_rules: 'h', rule_cards: 'r', skill_rows: 'k' };
const TABLE_OF_PREFIX = { s: 'sessions', c: 'characters', e: 'events', h: 'house_rules', r: 'rule_cards', k: 'skill_rows' };

export const isEditor = () => S.me?.role === 'editor';
export const canEdit = () => isEditor() && S.mode === 'edit';
export const find = (table, id) => (S[table] || []).find(x => x.id === id);
export const memberColor = name => CONFIG.memberColors?.[name] || '#a3a0b4';
export const charColor = c => c?.color || memberColor(c?.owner);

export function visLabel(v) {
  if (v === 'all') return '全員';
  if (v === 'members') return '編集者のみ';
  return `${v}のみ`;
}
export const memberOptions = () => [{ value: '', label: '—' }, ...S.members.map(m => ({ value: m, label: m }))];
export const visOptions = () => [
  { value: 'all', label: '全員（閲覧リンクの人も）' }, { value: 'members', label: '編集者のみ' },
  ...S.members.map(m => ({ value: m, label: `${m}のみ` }))];

export function getPath(o, path) { return path.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o); }
function setPath(o, keys, v) {
  let cur = o;
  for (const k of keys.slice(0, -1)) { if (typeof cur[k] !== 'object' || cur[k] == null) cur[k] = {}; cur = cur[k]; }
  cur[keys.at(-1)] = v;
}

export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function updatedText(e) {
  return e?.updated_at ? `最終更新 ${fmtDateTime(e.updated_at)}${e.updated_by ? '・' + e.updated_by : ''}` : '';
}

/* ---------------- アバター ---------------- */
export function avatar(c, size = 40) {
  const el = h('span', {
    class: 'avatar', 'aria-hidden': 'true',
    style: { width: size + 'px', height: size + 'px', '--c': charColor(c), fontSize: Math.round(size * 0.44) + 'px' },
  });
  if (c?.avatar) el.append(h('img', { src: c.avatar, alt: '', loading: 'lazy', decoding: 'async', width: size, height: size }));
  else el.textContent = (c?.name || '？').trim().slice(0, 1) || '？';
  return el;
}

/* ---------------- タブと画面遷移 ---------------- */
export function setTab(t) {
  if (S.open) { history.replaceState(null, '', location.pathname + location.search); S.open = null; renderDetail(); }
  S.tab = t; store.set('tab', t);
  renderTab();
  window.scrollTo(0, 0);
}

export function renderTab() {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === S.tab));
  document.body.classList.toggle('home-mode', S.tab === 'main');
  updateFab();
  const main = $('#main');
  if (!main) return;
  const v = views[S.tab];
  if (v) v.render(main);
  else main.replaceChildren(placeholder(S.tab));
}

export function updateFab() {
  const fab = $('#fab');
  if (!fab) return;
  const v = views[S.tab];
  const show = isEditor() && !!v?.add && (v.canAdd ? v.canAdd() : true);
  fab.hidden = !show;
  document.body.classList.toggle('has-fab', show);
  if (show) { fab.setAttribute('aria-label', v.addLabel || '追加'); fab.title = v.addLabel || '追加'; }
}

export function refreshList() { views[S.tab]?.refresh?.(); }

function placeholder(tab) {
  const p = {
  }[tab] || ['', ''];
  return h('section', { class: 'placeholder' }, h('h2', {}, p[0]), h('p', {}, p[1]), h('p', { class: 'muted' }, '準備中'));
}

export function openDetail(table, id, opts = {}) {
  flushSaves();
  S._nextMode = opts.edit && isEditor() ? 'edit' : 'view';
  history.replaceState({ ...(history.state || {}), tab: S.tab }, '', location.href);
  history.pushState({ d: (history.state?.d || 0) + 1 }, '', `#${PREFIX[table]}=${id}`);
  route();
}
export function closeDetail() {
  flushSaves();
  if ((history.state?.d || 0) > 0) history.back();
  else { history.replaceState(null, '', location.pathname + location.search); route(); }
}
export function route() {
  const m = location.hash.match(/^#([scehrk])=([\w-]+)$/);
  S.open = m ? { table: TABLE_OF_PREFIX[m[1]], id: m[2] } : null;
  S.mode = S._nextMode || 'view';
  S._nextMode = null;
  const want = S.open ? TAB_OF[S.open.table] : history.state?.tab;
  if (want && want !== S.tab) { S.tab = want; store.set('tab', want); renderTab(); }
  S.db.setPresence(S.open ? `${S.open.table}:${S.open.id}` : null, null);
  renderDetail();
}

export function setMode(mode) {
  flushSaves();
  S.mode = mode === 'edit' && isEditor() ? 'edit' : 'view';
  renderDetail();
}

export function renderDetail() {
  const root = $('#detail');
  if (!root) return;
  document.body.classList.toggle('noscroll', !!S.open);
  if (!S.open) { root.replaceChildren(); root.dataset.key = ''; return; }
  const { table, id } = S.open;
  const key = `${table}:${id}:${S.mode}`;
  const keepScroll = root.dataset.key === key ? root.querySelector('.overlay')?.scrollTop : 0;
  const ent = find(table, id);
  const v = views[TAB_OF[table]];
  const editing = canEdit();
  const head = h('div', { class: 'sheet-head' },
    h('button', { class: 'btn ghost', type: 'button', onclick: closeDetail }, '← 戻る'),
    ent && h('div', { class: 'sheet-title-wrap' },
      h('div', { id: 'detail-title', class: 'sheet-title' }, v.titleOf(ent)),
      h('div', { id: 'detail-updated', class: 'muted small' }, updatedText(ent)),
      h('div', { id: 'detail-presence', class: 'presence-note' })),
    ent && isEditor() && h('div', { class: 'sheet-actions' },
      editing ? h('span', { class: 'mode-badge' }, '編集中') : null,
      h('button', { class: 'btn small ' + (editing ? 'primary' : ''), type: 'button', onclick: () => setMode(editing ? 'view' : 'edit') }, editing ? '完了' : '編集'),
      v.menu && h('button', { class: 'btn ghost small kebab', type: 'button', 'aria-label': 'その他の操作', onclick: e => openMenu(e.currentTarget, v.menu(ent, { inDetail: true })) }, '⋯')));
  const body = ent
    ? h('div', { class: 'detail-grid' + (editing ? ' editing' : ' viewing') }, v.detail(ent))
    : h('p', { class: 'muted pad' }, '見つかりません（削除されたか、公開範囲の外です）。');
  // 閲覧モードでは、中身のない欄やセクションを隠してすっきり見せる
  if (ent && !editing) {
    body.querySelectorAll('.two, .three, .two-wide, .stat-grid').forEach(g => { if (!g.children.length) g.remove(); });
    body.querySelectorAll('.section').forEach(sec => {
      if (sec.dataset.keep) return;
      if (!sec.querySelector('.vfield, .vkeep')) sec.remove();
    });
    body.querySelectorAll('.sub').forEach(sub => {
      const next = sub.nextElementSibling;
      if (!next || next.classList.contains('sub')) sub.remove();
    });
    if (!body.children.length) body.append(h('p', { class: 'muted pad' }, 'まだ何も入力されていません。右上の「編集」から書き込めます。'));
  }
  const sheet = h('article', { class: 'sheet' }, h('div', { class: 'sheet-grip', 'aria-hidden': 'true' }), head, body);
  const overlay = h('div', { class: 'overlay', onclick: e => { if (e.target === e.currentTarget) closeDetail(); } }, sheet);
  root.replaceChildren(overlay);
  root.dataset.key = key;
  if (keepScroll) overlay.scrollTop = keepScroll;
  enableSwipeClose(overlay, sheet);
  sheet.querySelectorAll('textarea').forEach(autoGrow);
  paintPresence();
}

// いちばん上までスクロールした状態で下にスワイプすると閉じる
function enableSwipeClose(overlay, sheet) {
  let y0 = null, dy = 0, active = false;
  const reset = () => {
    sheet.style.transition = 'transform .2s ease';
    sheet.style.transform = '';
    overlay.style.backgroundColor = '';
  };
  overlay.addEventListener('touchstart', e => {
    y0 = null; active = false; dy = 0;
    if (e.touches.length !== 1 || overlay.scrollTop > 0) return;
    if (document.getElementById('ask') || document.querySelector('#modal .overlay')) return;
    const ta = e.target.closest?.('textarea, select');
    if (ta && ta === document.activeElement) return;
    y0 = e.touches[0].clientY;
  }, { passive: true });
  overlay.addEventListener('touchmove', e => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (!active) {
      if (dy < -4 || overlay.scrollTop > 0) { y0 = null; return; }
      if (dy < 10) return;
      active = true;
    }
    e.preventDefault();
    const d = Math.max(0, dy - 10);
    sheet.style.transition = 'none';
    sheet.style.transform = `translateY(${d}px)`;
    overlay.style.backgroundColor = `rgba(40, 25, 50, ${Math.max(0, 0.38 - d / 700).toFixed(3)})`;
  }, { passive: false });
  const end = () => {
    if (!active) { y0 = null; return; }
    active = false; y0 = null;
    if (dy > 120) {
      sheet.style.transition = 'transform .18s ease-in';
      sheet.style.transform = 'translateY(100vh)';
      setTimeout(closeDetail, 170);
    } else reset();
  };
  overlay.addEventListener('touchend', end);
  overlay.addEventListener('touchcancel', () => { if (active) { active = false; y0 = null; reset(); } });
}

/* ---------------- 自動保存 ---------------- */
const pending = {};   // "table:id" → { 列: 値 }
const mergeKeys = {}; // "table:id" → { 列: Set(中のキー) }  … coc / emo / extra とルールの項目（rule_cards.items）はキー単位で保存する
const MERGE_COLS = ['coc', 'emo', 'extra'];
const isMergeCol = (table, col) => MERGE_COLS.includes(col) || (table === 'rule_cards' && col === 'items');
let saveTimer = null, saving = false;

export const pendingFor = (table, id) => pending[`${table}:${id}`];
export const hasPending = () => Object.keys(pending).length > 0;

export function queueSave(table, id, key, v) {
  (pending[`${table}:${id}`] ||= {})[key] = v;
  const e = find(table, id);
  if (e) e[key] = v;
  setSaveStatus('saving');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSaves, 700);
}

// "coc.STR" のような入れ子の項目も、親の列ごと保存する
export function savePath(table, id, path, v) {
  const [top, ...rest] = path.split('.');
  if (!rest.length) return queueSave(table, id, top, v);
  const obj = structuredClone(find(table, id)?.[top] || {});
  setPath(obj, rest, v);
  if (isMergeCol(table, top)) ((mergeKeys[`${table}:${id}`] ||= {})[top] ||= new Set()).add(rest[0]);
  queueSave(table, id, top, obj);
}

export async function flushSaves() {
  clearTimeout(saveTimer);
  if (saving) { saveTimer = setTimeout(flushSaves, 300); return; }
  const keys = Object.keys(pending);
  if (!keys.length) return;
  saving = true;
  let failed = false;
  for (const k of keys) {
    const patch = pending[k];
    const mk = mergeKeys[k];
    delete pending[k]; delete mergeKeys[k];
    const [table, id] = k.split(':');
    const plain = { ...patch };
    const merges = [];
    for (const [col, keys] of Object.entries(mk || {})) {
      if (plain[col] === undefined) continue;
      const part = {};
      for (const kk of keys) part[kk] = plain[col][kk] ?? null;
      merges.push([col, part]);
      delete plain[col];
    }
    try {
      if (Object.keys(plain).length) await S.db.update(table, id, plain);
      for (const [col, part] of merges) await S.db.mergeJson(table, id, col, part);
    } catch (e) {
      failed = true; console.error(e);
      pending[k] = { ...patch, ...(pending[k] || {}) };
      const cur = (mergeKeys[k] ||= {});
      for (const [col, keys] of Object.entries(mk || {})) for (const kk of keys) (cur[col] ||= new Set()).add(kk);
      setSaveStatus('error');
    }
  }
  saving = false;
  if (failed) { saveTimer = setTimeout(flushSaves, 4000); return; }
  if (!hasPending()) {
    setSaveStatus('saved');
    const e = S.open && find(S.open.table, S.open.id);
    if (e) { e.updated_at = new Date().toISOString(); e.updated_by = S.me.name; const u = $('#detail-updated'); if (u) u.textContent = updatedText(e); }
  }
  refreshList();
}

export function setSaveStatus(st) {
  const el = $('#save-status');
  if (!el) return;
  el.dataset.state = st;
  el.textContent = { saving: '保存中…', saved: '保存済み ✓', error: '保存に失敗（再試行します）' }[st] || '';
}

/* ---------------- 入力欄 ---------------- */
const FIELD_SIZING = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// 文章の量に合わせて入力欄の高さを変える。いったん高さを縮めるとスクロール位置が飛ぶので、元の位置に戻す
export function autoGrow(el) {
  if (FIELD_SIZING || !el.isConnected) return;
  const sc = el.closest('.overlay, .drawer-body, .modal-box');
  const top = sc ? sc.scrollTop : window.scrollY;
  el.style.height = 'auto';
  el.style.height = Math.max(el.scrollHeight + 2, 40) + 'px';
  if (sc) { if (sc.scrollTop !== top) sc.scrollTop = top; }
  else if (window.scrollY !== top) window.scrollTo(0, top);
}
function setVal(el, v) {
  if (el.dataset.type === 'tags') el.value = (v || []).join('、');
  else if (el.tagName === 'SELECT') { ensureOption(el, v); el.value = v ?? ''; }
  else if (el.dataset.type === 'date') {
    // 日付の欄は「2011-06-20」の形しか表示できないので、「2011/6/20」などはそろえて表示する。
    // それでも読めないものは、消えて見えないように文字の欄にして、そのまま見せる
    const iso = normDate(v);
    if (iso || v == null || v === '') { if (el.type !== 'date') el.type = 'date'; el.value = iso || ''; }
    else { el.type = 'text'; el.value = String(v); }
  }
  else el.value = v ?? '';
}
// 選択肢にない値が入っていても空欄に見えないよう、その値を選択肢に足す（空のときは「—」を足す）
function ensureOption(sel, v) {
  const val = v ?? '';
  if ([...sel.options].some(o => o.value === val)) return;
  const o = h('option', { value: val, class: 'extra-opt' }, val === '' ? '—' : String(val));
  if (val === '') sel.prepend(o); else sel.append(o);
}
function readVal(el) {
  const t = el.dataset.type;
  if (t === 'tags') return splitTags(el.value);
  if (t === 'date') return el.value ? (normDate(el.value) || el.value) : null;
  if (t === 'int') { const n = parseInt(el.value.replace(/[^\d-]/g, ''), 10); return Number.isFinite(n) ? n : null; }
  return el.value;
}

// type: text / textarea / select / url / date / tags / num（数字の文字列） / int（整数の列） / color
// 閲覧モードの表示（値が空なら何も出さない）
export function viewValue(label, value, { long = false, wide = false } = {}) {
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) return null;
  return h('div', { class: 'vfield' + (long ? ' long' : '') + (wide ? ' wide' : '') },
    h('span', { class: 'label' }, label), h('div', { class: 'vval' }, value));
}
function viewField(path, label, type, v, opt) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null;
  let out;
  if (type === 'tags') out = h('span', { class: 'chips' }, v.map(t => h('span', { class: 'chip' }, t)));
  else if (type === 'select') {
    const o = (opt.options || []).find(x => (typeof x === 'string' ? x : x.value) === v);
    out = o ? (typeof o === 'string' ? o : o.label) : v;
  } else if (type === 'url') out = h('a', { href: v, target: '_blank', rel: 'noopener noreferrer', class: 'vlink' }, v.replace(/^https?:\/\//, ''));
  else if (type === 'date') out = fmtDate(v);
  else if (type === 'color') out = h('span', { class: 'color-view' }, h('span', { class: 'swatch', style: { background: v } }), h('code', { class: 'color-code' }, v));
  else if (type === 'textarea' && opt.rich) out = richText(v);
  else out = String(v);
  return h('div', { class: 'vfield' + (type === 'textarea' ? ' long' : '') + (opt.wide ? ' wide' : '') + (opt.cls ? ' ' + opt.cls : ''), dataset: { key: path } },
    h('span', { class: 'label' }, label), h('div', { class: 'vval' }, out));
}

export function field(table, ent, path, label, type = 'text', opt = {}) {
  if (!canEdit()) return viewField(path, label, type, getPath(ent, path), opt);
  let input;
  const base = { id: `f-${path.replace(/\./g, '-')}`, dataset: { field: path, type } };
  if (type === 'textarea') {
    input = h('textarea', { ...base, rows: opt.rows || 2, placeholder: opt.ph || '' });
    input.addEventListener('input', () => autoGrow(input));
  } else if (type === 'color') {
    return colorField(table, ent, path, label, base, opt);
  } else if (type === 'select') {
    input = h('select', base, opt.options.map(o => typeof o === 'string' ? h('option', { value: o }, o) : h('option', { value: o.value }, o.label)));
  } else {
    input = h('input', {
      ...base, type: ['tags', 'num', 'int'].includes(type) ? 'text' : type,
      placeholder: opt.ph || (type === 'tags' ? '「、」区切りで複数' : ''),
      inputmode: type === 'url' ? 'url' : ['num', 'int'].includes(type) ? 'numeric' : null, autocomplete: 'off',
    });
  }
  const cur = getPath(ent, path);
  setVal(input, type === 'color' ? (cur || '#c9b8e8') : cur);
  let link = null;
  if (type === 'url') link = h('a', { class: 'btn small open-link', href: cur || '#', target: '_blank', rel: 'noopener noreferrer', hidden: !cur }, '開く');
  input.addEventListener('input', async () => {
    let v = readVal(input);
    if (opt.emptyNull && v === '') v = null;
    if (opt.beforeSave && !(await opt.beforeSave(v, input))) return;
    savePath(table, ent.id, path, v);
    opt.onInput?.(v);
    if (link) { link.href = v || '#'; link.hidden = !v; }
  });
  input.addEventListener('focus', () => S.db.setPresence(`${table}:${ent.id}`, path));
  input.addEventListener('blur', () => S.db.setPresence(`${table}:${ent.id}`, null));
  // 装飾ボタンつきの欄は <label> にしない（ラベルを押すとボタンが押されてしまうため）
  if (opt.rich && type === 'textarea') {
    return h('div', { class: 'field' + (opt.wide ? ' wide' : '') + (opt.cls ? ' ' + opt.cls : ''), dataset: { key: path } },
      h('div', { class: 'field-head' }, h('label', { class: 'label', for: base.id }, label), richBar(input)),
      input);
  }
  return h('label', { class: 'field' + (opt.wide ? ' wide' : '') + (opt.cls ? ' ' + opt.cls : ''), dataset: { key: path } },
    h('span', { class: 'label' }, label),
    link ? h('div', { class: 'url-row' }, input, link) : input);
}

// 太字・斜体・下線のボタン。選んだ文字を **…** *…* __…__ で囲む（もう一度押すと外す）
const MARKS = [['**', 'B', '太字'], ['*', 'I', '斜体'], ['__', 'U', '下線']];
function richBar(ta) {
  const apply = mark => {
    const s = ta.selectionStart, e = ta.selectionEnd, v = ta.value, n = mark.length;
    if (v.slice(s - n, s) === mark && v.slice(e, e + n) === mark) {
      ta.setRangeText(v.slice(s, e), s - n, e + n, 'select');
    } else {
      ta.setRangeText(mark + v.slice(s, e) + mark, s, e, 'end');
      ta.setSelectionRange(s + n, e + n);
    }
    ta.focus();
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return h('div', { class: 'rich-bar', role: 'toolbar', 'aria-label': '文字の装飾' },
    MARKS.map(([mark, l, name]) => h('button', {
      class: `rich-btn rb-${l.toLowerCase()}`, type: 'button', title: `${name}（選んだ文字を ${mark}…${mark} で囲む）`, 'aria-label': name,
      onmousedown: e => e.preventDefault(), // 押しても入力欄の選択が外れないように
      onclick: e => { e.preventDefault(); apply(mark); },
    }, l)));
}

// 色を選ぶ欄：色の見本＋カラーコード（#e58fa8 など）を直接入力できる欄
const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
function normHex(v) {
  const m = String(v || '').trim().match(HEX_RE);
  if (!m) return null;
  const x = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1];
  return '#' + x.toLowerCase();
}
function colorField(table, ent, path, label, base, opt) {
  const cur = getPath(ent, path) || '';
  const pick = h('input', { ...base, type: 'color', 'aria-label': label });
  const code = h('input', {
    class: 'color-input', type: 'text', value: cur, placeholder: '#e58fa8', maxlength: 7, autocomplete: 'off',
    autocapitalize: 'off', spellcheck: 'false', 'aria-label': `${label}のカラーコード`,
  });
  pick.value = normHex(cur) || '#c9b8e8';
  pick.classList.toggle('empty', !cur);   // 色が決まっていないときは薄く表示
  const save = v => { pick.classList.toggle('empty', !v); savePath(table, ent.id, path, v); opt.onInput?.(v); };
  pick.addEventListener('input', () => { code.value = pick.value; code.classList.remove('bad'); save(pick.value); });
  code.addEventListener('input', () => {
    const t = code.value.trim();
    if (!t) { code.classList.remove('bad'); save(''); return; }
    const v = normHex(t);
    code.classList.toggle('bad', !v);
    if (v) { pick.value = v; save(v); }
  });
  code.addEventListener('blur', () => { const v = normHex(code.value); if (v) code.value = v; });
  for (const el of [pick, code]) {
    el.addEventListener('focus', () => S.db.setPresence(`${table}:${ent.id}`, path));
    el.addEventListener('blur', () => S.db.setPresence(`${table}:${ent.id}`, null));
  }
  pick._sync = nv => {
    if (document.activeElement === code || document.activeElement === pick) return;
    code.value = nv || ''; code.classList.remove('bad');
    pick.value = normHex(nv) || '#c9b8e8';
    pick.classList.toggle('empty', !nv);
  };
  return h('div', { class: 'field' + (opt.wide ? ' wide' : '') + (opt.cls ? ' ' + opt.cls : ''), dataset: { key: path } },
    h('span', { class: 'label' }, label),
    h('div', { class: 'color-row' }, pick, code));
}

export function visibilityField(table, ent) {
  if (!canEdit() && (ent.visibility || 'all') === 'all') return null;
  return field(table, ent, 'visibility', '公開範囲', 'select', {
    options: visOptions(),
    beforeSave: async (v, input) => {
      if (['all', 'members', S.me.name].includes(v)) return true;
      if (!(await ask(`「${v}のみ」にすると、あなた（${S.me.name}）からは見えなくなり、編集もできなくなります。よろしいですか？`))) {
        input.value = find(table, ent.id)?.visibility || 'all';
        return false;
      }
      queueSave(table, ent.id, 'visibility', v);
      await flushSaves();
      S[table] = S[table].filter(x => x.id !== ent.id);
      closeDetail(); refreshList();
      toast(`${v}だけが見られるようにしました`);
      return false;
    },
  });
}

// 日付を何個でも追加できる欄
export function datesField(table, ent, path, label) {
  if (!canEdit()) {
    const d = [...(getPath(ent, path) || [])].filter(Boolean).sort();
    return viewValue(label.replace(/（.*）/, ''), d.map(fmtDate).join('、'));
  }
  const ro = !isEditor();
  let vals = [...(getPath(ent, path) || [])];
  const list = h('div', { class: 'dates' });
  const commit = () => savePath(table, ent.id, path, vals.filter(Boolean).sort());
  const draw = () => {
    list.replaceChildren(...vals.map((v, i) => h('div', { class: 'date-row' },
      h('input', { type: 'date', value: v, disabled: ro, 'aria-label': `${label}${i + 1}`, oninput: e => { vals[i] = e.target.value; commit(); } }),
      !ro && h('button', { class: 'btn ghost small', type: 'button', 'aria-label': '削除', onclick: () => { vals.splice(i, 1); commit(); draw(); } }, '×'))));
    if (!vals.length) list.append(h('span', { class: 'muted small' }, '未定'));
  };
  draw();
  const box = h('div', { class: 'field', dataset: { field: path, type: 'dates', key: path } },
    h('span', { class: 'label' }, label), list,
    !ro && h('button', { class: 'btn small', type: 'button', onclick: () => { vals.push(localToday()); commit(); draw(); } }, '＋ 日付を追加'));
  box._sync = nv => {
    if (box.contains(document.activeElement) || same(nv || [], vals.filter(Boolean).sort())) return;
    vals = [...(nv || [])]; draw();
  };
  return box;
}

// 「名前＋値」の行を増やせる欄（技能など）
export function listField(table, ent, path, label, { namePh = '名前', valuePh = '値' } = {}) {
  if (!canEdit()) {
    const rows = (getPath(ent, path) || []).filter(r => r.name || r.value);
    return viewValue(label, rows.length ? h('div', { class: 'vkv' }, rows.map(r => h('span', { class: 'vkv-row' }, h('span', {}, r.name), h('b', {}, r.value)))) : null, { wide: true });
  }
  const ro = !isEditor();
  let rows = structuredClone(getPath(ent, path) || []);
  const list = h('div', { class: 'kv-list' });
  const commit = () => savePath(table, ent.id, path, rows.filter(r => r.name || r.value));
  const draw = () => {
    list.replaceChildren(...rows.map((r, i) => h('div', { class: 'kv-row' },
      h('input', { value: r.name || '', placeholder: namePh, disabled: ro, 'aria-label': namePh, oninput: e => { rows[i].name = e.target.value; commit(); } }),
      h('input', { value: r.value || '', placeholder: valuePh, inputmode: 'numeric', disabled: ro, 'aria-label': valuePh, oninput: e => { rows[i].value = e.target.value; commit(); } }),
      !ro && h('button', { class: 'btn ghost small', type: 'button', 'aria-label': '削除', onclick: () => { rows.splice(i, 1); commit(); draw(); } }, '×'))));
    if (!rows.length) list.append(h('span', { class: 'muted small' }, 'まだありません'));
  };
  draw();
  const box = h('div', { class: 'field', dataset: { field: path, type: 'list', key: path } },
    h('span', { class: 'label' }, label), list,
    !ro && h('button', {
      class: 'btn small', type: 'button',
      onclick: () => { rows.push({ name: '', value: '' }); draw(); list.querySelector('.kv-row:last-child input')?.focus(); },
    }, '＋ 追加'));
  box._sync = nv => {
    if (box.contains(document.activeElement) || same(nv || [], rows.filter(r => r.name || r.value))) return;
    rows = structuredClone(nv || []); draw();
  };
  return box;
}

// 複数選べるボタン型の欄（ジャンルなど）
export function chipsField(table, ent, path, label, options) {
  if (!canEdit()) {
    const cur = getPath(ent, path) || [];
    return viewValue(label.replace(/（.*）/, ''), cur.length ? h('span', { class: 'chips' }, cur.map(o => genreBadge(o))) : null);
  }
  const box = h('div', { class: 'field', dataset: { field: path, type: 'chips', key: path } });
  const wrap = h('div', { class: 'toggle-chips' });
  let drawn = null;
  const draw = () => {
    const cur = getPath(find(table, ent.id) || ent, path) || [];
    drawn = [...cur];
    const all = [...options, ...cur.filter(v => !options.includes(v))];
    wrap.replaceChildren(...all.map(o => h('button', {
      class: 'tchip' + (cur.includes(o) ? ' on' : ''), type: 'button', 'aria-pressed': String(cur.includes(o)),
      onclick: () => {
        const now = getPath(find(table, ent.id) || ent, path) || [];
        savePath(table, ent.id, path, now.includes(o) ? now.filter(x => x !== o) : [...now, o]);
        draw();
      },
    }, o)));
  };
  draw();
  box.append(h('span', { class: 'label' }, label), wrap);
  box._sync = nv => { if (!same(nv || [], drawn)) draw(); };
  return box;
}

// キャラクターを選ぶ欄（シナリオの登場PC/NPC）
export function pickerField(table, ent, path, label, kind) {
  if (!canEdit()) {
    const ids = find(table, ent.id)?.[path] || ent[path] || [];
    if (!ids.length) return null;
    return viewValue(label, h('span', { class: 'chips' }, ids.map(id => {
      const c = find('characters', id);
      return h('button', { class: 'pchip', type: 'button', onclick: () => c && openDetail('characters', id), disabled: !c },
        avatar(c, 22), c ? (c.name || '（名前未設定）') : '（非公開のキャラ）');
    })), { wide: true });
  }
  const chips = h('div', { class: 'chips' });
  let drawn = null;
  const draw = () => {
    const ids = find(table, ent.id)?.[path] || [];
    drawn = [...ids, '|', ...ids.map(id => find('characters', id)?.name || '')];
    chips.replaceChildren(...ids.map(id => {
      const c = find('characters', id);
      return h('button', { class: 'pchip', type: 'button', onclick: () => c && openDetail('characters', id), disabled: !c },
        avatar(c, 22), c ? (c.name || '（名前未設定）') : '（非公開のキャラ）');
    }));
    if (!ids.length) chips.append(h('span', { class: 'muted small' }, '未選択'));
  };
  draw();
  const box = h('div', { class: 'field picker', dataset: { field: path, type: 'picker', key: path, picker: '1' } },
    h('span', { class: 'label' }, label), chips,
    isEditor() && h('button', { class: 'btn small', type: 'button', onclick: () => openPicker(table, ent.id, path, kind, draw) }, kind === 'all' ? '＋ キャラを選ぶ' : `＋ ${kind}を選ぶ`));
  const changed = () => { const ids = find(table, ent.id)?.[path] || []; return !same([...ids, '|', ...ids.map(id => find('characters', id)?.name || '')], drawn); };
  box._sync = () => { if (changed()) draw(); };
  box._redraw = () => { if (changed()) draw(); };
  return box;
}

function openPicker(table, id, path, kind, redraw) {
  const selected = () => new Set(find(table, id)?.[path] || []);
  const start = selected();
  let order = S.characters.filter(c => kind === 'all' || c.kind === kind || start.has(c.id))
    .sort((a, b) => (start.has(b.id) - start.has(a.id)) || (a.kana || a.name).localeCompare(b.kana || b.name, 'ja'));
  let q = '';
  const listBox = h('div', { class: 'pick-list' });
  const toggle = (cid, on) => {
    const arr = [...(find(table, id)?.[path] || [])].filter(x => x !== cid);
    if (on) arr.push(cid);
    queueSave(table, id, path, arr);
    redraw();
  };
  const draw = () => {
    const sel = selected();
    const items = order.filter(c => !q || `${c.name} ${c.kana} ${c.nickname}`.toLowerCase().includes(q));
    listBox.replaceChildren(...items.map(c => h('label', { class: 'pick-row' },
      h('input', { type: 'checkbox', checked: sel.has(c.id), onchange: e => toggle(c.id, e.target.checked) }),
      avatar(c, 30),
      h('span', { class: 'pick-name' }, c.name || '（名前未設定）', c.kana && h('small', { class: 'muted' }, c.kana)),
      c.owner && h('span', { class: 'badge kp', style: { '--c': memberColor(c.owner) } }, c.owner))));
    if (!items.length) listBox.append(h('p', { class: 'muted small' }, q ? '見つかりません' : 'まだキャラクターがいません'));
  };
  draw();
  const newKind = kind === 'all' ? 'NPC' : kind;
  const nameIn = h('input', { placeholder: `新しい${newKind}の名前`, 'aria-label': `新しい${newKind}の名前` });
  openModal(kind === 'all' ? 'キャラを選ぶ' : `${kind}を選ぶ`,
    h('input', { type: 'search', placeholder: '名前・読みで検索', oninput: e => { q = e.target.value.trim().toLowerCase(); draw(); } }),
    listBox,
    h('form', {
      class: 'quick-add',
      onsubmit: async e => {
        e.preventDefault();
        const name = nameIn.value.trim();
        if (!name) return;
        try {
          const c = await S.db.create('characters', { kind: newKind, name, owner: newKind === 'PC' ? S.me.name : '' });
          S.characters.push(c); order = [c, ...order]; nameIn.value = '';
          toggle(c.id, true); draw();
          toast(`${name} を作成して追加しました`);
        } catch (err) { toast('作成できませんでした：' + err.message); }
      },
    }, nameIn, h('button', { class: 'btn small', type: 'submit' }, '作成して追加')));
}

/* ---------------- 開いている画面への反映 ---------------- */
export function syncDetail(table, ent) {
  const root = $('#detail');
  if (!root || S.open?.table !== table || S.open.id !== ent.id) return;
  if (!canEdit()) { renderDetail(); return; }
  const p = pendingFor(table, ent.id) || {};
  for (const el of root.querySelectorAll('[data-field]')) {
    const path = el.dataset.field;
    if (p[path.split('.')[0]] !== undefined) continue;
    if (!(path.split('.')[0] in ent)) continue;   // 届いたデータにその列がなければ、いまの表示のままにする
    if (el._sync) { el._sync(getPath(ent, path)); continue; }
    if (el === document.activeElement) continue;
    const before = el.value;
    setVal(el, el.dataset.type === 'color' ? (getPath(ent, path) || '#c9b8e8') : getPath(ent, path));
    if (el.value === before) continue;
    if (el.tagName === 'TEXTAREA') autoGrow(el);
    if (el.dataset.type === 'url') {
      const a = el.parentElement.querySelector('.open-link');
      if (a) { a.href = el.value || '#'; a.hidden = !el.value; }
    }
  }
  const t = $('#detail-title');
  if (t) t.textContent = views[TAB_OF[table]].titleOf(ent);
  const u = $('#detail-updated');
  if (u) u.textContent = updatedText(ent);
}

/* ---------------- 同時に開いている人の表示 ---------------- */
export function paintPresence() {
  document.querySelectorAll('.card[data-key], .rule-card[data-key]').forEach(c => {
    const who = [...new Set(S.presence.filter(p => p.target === c.dataset.key).map(p => p.name))];
    const el = c.querySelector('.card-presence');
    if (el) el.textContent = who.length ? `● ${who.join('・')} が開いています` : '';
  });
  const openKey = S.open && `${S.open.table}:${S.open.id}`;
  const note = $('#detail-presence');
  if (note) {
    const who = [...new Set(S.presence.filter(p => p.target === openKey).map(p => p.name))];
    note.textContent = who.length ? `● ${who.join('・')} も開いています` : '';
  }
  document.querySelectorAll('#detail .field[data-key]').forEach(f => {
    const p = S.presence.find(p => p.target === openKey && p.field === f.dataset.key);
    f.classList.toggle('busy', !!p);
    if (p) { f.dataset.who = `${p.name} が入力中`; f.style.setProperty('--c', memberColor(p.name)); }
  });
}

/* ---------------- 履歴・ゴミ箱（⑥） ---------------- */
export function historySection(table, ent, labels) {
  const list = h('div', { class: 'history-list' }, h('p', { class: 'muted small' }, '読み込み中…'));
  const det = h('details', { class: 'section wide history', ontoggle: () => { if (det.open) loadHistory(table, ent.id, list, labels); } },
    h('summary', {}, h('span', {}, '変更履歴・元に戻す', help('同じ人が5分以内に続けて編集した内容は1件にまとめて記録されます。')), h('span', { class: 'muted small' }, 'タップで表示')), list);
  return det;
}

const diffKeys = (a, b, labels) => Object.keys(labels).filter(k => JSON.stringify(a?.[k] ?? null) !== JSON.stringify(b?.[k] ?? null));

async function loadHistory(table, id, list, labels) {
  let entries, kids = [];
  try {
    entries = (await S.db.history(id)).filter(e => e.table_name === table);
    if (table === 'sessions') kids = await S.db.deletedChildren(id);
  } catch (e) { list.replaceChildren(h('p', { class: 'error' }, e.message)); return; }
  const rows = entries.map((e, i) => {
    const prev = entries[i + 1];
    const changed = prev ? diffKeys(prev.snapshot, e.snapshot, labels) : [];
    const op = { INSERT: '作成', UPDATE: '編集', DELETE: '削除' }[e.op];
    return h('div', { class: 'hist-item' },
      h('div', {}, h('b', {}, fmtDateTime(e.changed_at)), ' ', h('span', { class: 'who', style: { '--c': memberColor(e.changed_by) } }, e.changed_by || ''), ' ', op, i === 0 ? '（現在）' : ''),
      changed.length > 0 && h('div', { class: 'muted small' }, changed.map(k => labels[k]).join('、') + ' を変更'),
      i > 0 && isEditor() && h('button', { class: 'btn small', type: 'button', onclick: () => restoreEntry(e, 'この時点の内容に戻しますか？\n（今の内容も履歴に残るので、また戻せます）') }, 'この時点に戻す'));
  });
  const kidRows = kids.map(e => h('div', { class: 'hist-item' },
    h('div', {}, h('b', {}, fmtDateTime(e.changed_at)), ' ', e.changed_by || '', ' が削除：',
      e.table_name === 'quotes' ? `${e.snapshot.kind}「${(e.snapshot.body || '').slice(0, 30)}」` : `ファイル ${e.snapshot.name}`),
    h('button', { class: 'btn small', type: 'button', onclick: () => restoreEntry(e, '元に戻しますか？') }, '元に戻す')));
  list.replaceChildren(
    ...(rows.length ? rows : [h('p', { class: 'muted small' }, '履歴はまだありません')]),
    ...(kidRows.length ? [h('h3', { class: 'sub' }, '削除した名台詞・ファイル'), ...kidRows] : []));
}

export async function reloadTable(table) {
  const list = await S.db.list(table);
  S[table] = list.map(r => ({ ...r, ...(pendingFor(table, r.id) || {}) }));
}

async function restoreEntry(e, msg) {
  if (!(await ask(msg))) return;
  try {
    await flushSaves();
    await S.db.restore(e);
    await Promise.all(['sessions', 'characters', 'events', 'house_rules', 'links'].map(reloadTable));
    if (['rule_cards', 'skill_rows'].includes(e.table_name)) await reloadTable(e.table_name);
    refreshList(); renderDetail();
    toast('元に戻しました');
  } catch (err) { toast('戻せませんでした：' + err.message); }
}

export async function deleteEntity(table, ent, name) {
  if (!(await ask(`「${name}」をゴミ箱に移しますか？\n（ゴミ箱からいつでも戻せます）`, 'ゴミ箱へ'))) return;
  try {
    await flushSaves();
    await S.db.remove(table, ent.id);
    S[table] = S[table].filter(x => x.id !== ent.id);
    if (S.open?.table === table && S.open.id === ent.id) closeDetail();
    refreshList();
    toast('ゴミ箱に移しました');
  } catch (e) { toast('削除できませんでした：' + e.message); }
}

export async function openTrash(table, nameOf, onRestored) {
  let entries;
  try { entries = await S.db.trash(table); } catch (e) { toast(e.message); return; }
  const alive = new Set(S[table].map(x => x.id));
  const seen = new Set();
  const items = entries.filter(e => !alive.has(e.row_id) && !seen.has(e.row_id) && seen.add(e.row_id));
  const close = openModal('ゴミ箱', items.length ? items.map(e => h('div', { class: 'hist-item' },
    h('b', {}, nameOf(e.snapshot)),
    h('div', { class: 'muted small' }, `${fmtDateTime(e.changed_at)} ${e.changed_by || ''} が削除`),
    h('button', {
      class: 'btn small', type: 'button',
      onclick: async () => {
        try { await S.db.restore(e); await reloadTable(table); refreshList(); close(); onRestored?.(); toast('元に戻しました'); }
        catch (err) { toast('戻せませんでした：' + err.message); }
      },
    }, '元に戻す'))) : h('p', { class: 'muted' }, 'ゴミ箱は空です'));
}

/* ---------------- ⋯ メニュー ---------------- */
// items: [{ label, onClick, disabled, danger }] / 区切りは 'sep'
/* ---------------- 説明書き（？アイコン） ----------------
   画面の幅を取らないよう、説明は小さな「？」に入れ、押したときだけ吹き出しで出す。
   content は文字・要素・要素の配列、または開くたびに中身を作る関数 */
let helpOpen = null;
function closeHelp() {
  if (!helpOpen) return;
  helpOpen.pop.remove(); helpOpen.btn.setAttribute('aria-expanded', 'false'); helpOpen = null;
  document.removeEventListener('pointerdown', onHelpOutside, true);
  document.removeEventListener('keydown', onHelpKey, true);
  window.removeEventListener('resize', closeHelp);
  window.removeEventListener('scroll', closeHelp, true);
}
function onHelpOutside(e) { if (helpOpen && !helpOpen.pop.contains(e.target) && !helpOpen.btn.contains(e.target)) closeHelp(); }
function onHelpKey(e) { if (e.key === 'Escape') { e.stopPropagation(); const b = helpOpen?.btn; closeHelp(); b?.focus(); } }
export function help(content, label = '説明') {
  const btn = h('button', {
    class: 'help-btn', type: 'button', 'aria-label': label, title: label, 'aria-expanded': 'false',
    onclick: e => {
      e.preventDefault(); e.stopPropagation();   // <summary> や <label> の中でも、開け閉めや選択をしない
      if (helpOpen?.btn === btn) { closeHelp(); return; }
      closeHelp();
      const body = typeof content === 'function' ? content() : content;
      const pop = h('div', { class: 'help-pop', role: 'note' }, body);
      document.body.append(pop);
      const r = btn.getBoundingClientRect(), w = pop.offsetWidth, ph = pop.offsetHeight;
      const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
      const below = r.bottom + 6 + ph <= window.innerHeight - 8 || r.top - 6 - ph < 8;
      pop.style.left = left + 'px';
      pop.style.top = (below ? r.bottom + 6 : r.top - 6 - ph) + 'px';
      btn.setAttribute('aria-expanded', 'true');
      helpOpen = { btn, pop };
      document.addEventListener('pointerdown', onHelpOutside, true);
      document.addEventListener('keydown', onHelpKey, true);
      window.addEventListener('resize', closeHelp);
      window.addEventListener('scroll', closeHelp, true);
    },
  });
  // 「？」は文字ではなく図形で描く（文字だと書体によって丸の中で上下左右にずれるため）
  btn.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.6 5.8a2.4 2.4 0 1 1 3.6 2.1c-.8.5-1.2.9-1.2 1.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="8" cy="12.4" r="1.05" fill="currentColor"/></svg>';
  return btn;
}

export function openMenu(anchor, items) {
  closeMenu();
  const menu = h('div', { class: 'ctx-menu', role: 'menu' },
    items.filter(Boolean).map(it => it === 'sep' ? h('div', { class: 'ctx-sep' }) : h('button', {
      class: 'ctx-item' + (it.danger ? ' danger' : ''), type: 'button', role: 'menuitem', disabled: !!it.disabled,
      onclick: e => { e.stopPropagation(); closeMenu(); it.onClick?.(); },
    }, it.label)));
  const layer = h('div', { class: 'ctx-layer', onclick: e => { e.stopPropagation(); closeMenu(); } });
  document.body.append(layer, menu);
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  let left = Math.min(r.right - mw, innerWidth - mw - 8);
  left = Math.max(8, left);
  let top = r.bottom + 4;
  if (top + mh > innerHeight - 8) top = Math.max(8, r.top - mh - 4);
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
  menu.querySelector('.ctx-item:not(:disabled)')?.focus();
  menu.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); anchor.focus(); } });
}
export function closeMenu() { document.querySelectorAll('.ctx-menu, .ctx-layer').forEach(el => el.remove()); }

// カード右上の「⋯」ボタン
export function kebab(itemsFn) {
  if (!isEditor()) return null;
  return h('button', {
    class: 'card-menu', type: 'button', 'aria-label': 'その他の操作',
    onclick: e => { e.stopPropagation(); openMenu(e.currentTarget, itemsFn()); },
    onkeydown: e => e.stopPropagation(),
  }, '⋯');
}

// 一覧の中で ↑ / ↓ に動かす（手動の並び順）
export function moveInList(table, list, id, dir) {
  const i = list.findIndex(x => x.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  const arr = [...list];
  [arr[i], arr[j]] = [arr[j], arr[i]];
  arr.forEach((x, n) => { const p = (n + 1) * 10; if (x.position !== p) queueSave(table, x.id, 'position', p); });
  refreshList();
}
export const byPosition = (a, b) => ((a.position ?? 1e9) - (b.position ?? 1e9)) || String(b.created_at).localeCompare(String(a.created_at));

// 複製
export async function duplicate(table, ent, rename) {
  const copy = structuredClone(ent);
  for (const k of ['id', 'created_at', 'updated_at', 'updated_by']) delete copy[k];
  Object.assign(copy, rename(copy));
  try {
    const n = await S.db.create(table, copy);
    S[table].push(n);
    refreshList();
    toast('複製しました');
    openDetail(table, n.id, { edit: true });
  } catch (e) { toast('複製できませんでした：' + e.message); }
}

/* ---------------- 左から出るドロワー（絞り込み） ---------------- */
export function openDrawer(title, ...content) {
  closeDrawer();
  const panel = h('aside', { class: 'drawer', role: 'dialog', 'aria-label': title, tabindex: '-1' },
    h('div', { class: 'drawer-head' }, h('h2', {}, title), h('button', { class: 'btn ghost small', type: 'button', onclick: closeDrawer }, '閉じる')),
    h('div', { class: 'drawer-body' }, content));
  const shade = h('div', { class: 'drawer-shade', onclick: closeDrawer });
  document.body.append(shade, panel);
  requestAnimationFrame(() => { shade.classList.add('open'); panel.classList.add('open'); });
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeDrawer(); } });
  // 左にスワイプで閉じる
  let x0 = null;
  panel.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  panel.addEventListener('touchend', e => { if (x0 != null && x0 - e.changedTouches[0].clientX > 70) closeDrawer(); x0 = null; });
  // 開いたときは、どの欄も選ばれていない状態にする（最初の欄に枠が出ているのに、押してもプルダウンが出ないことがあったため）。
  // キーボードの操作のために、パネルそのものにだけフォーカスを置く（枠は出さない）
  panel.focus({ preventScroll: true });
}
export function closeDrawer() {
  document.querySelectorAll('.drawer, .drawer-shade').forEach(el => {
    el.classList.remove('open');
    setTimeout(() => el.remove(), 220);
  });
}
export const drawerOpen = () => !!document.querySelector('.drawer.open');

// 一覧の上の「☰ 絞り込み」＋検索バー
// 下にスクロールしても画面の上に残る（高さは --topbar-h に入れて、年の見出しなどをその下に並べる）
let topbarObserver = null;
function watchTopbar(el) {
  if (typeof ResizeObserver === 'undefined') return;
  topbarObserver?.disconnect();
  topbarObserver = new ResizeObserver(() => {
    const hh = el.isConnected ? el.offsetHeight : 0;
    document.documentElement.style.setProperty('--topbar-h', hh + 'px');
  });
  topbarObserver.observe(el);
}
export function topBar({ q, placeholder, onSearch, onMenu, activeCount, onClear, summary }) {
  const bar = h('div', { class: 'topbar' },
    h('div', { class: 'topbar-row' },
      h('button', { class: 'btn menu-btn', type: 'button', 'aria-label': '絞り込みとメニュー', onclick: onMenu },
        h('span', { class: 'burger', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
        h('span', { class: 'menu-label' }, '絞り込み'),
        h('span', { class: 'menu-count', hidden: !activeCount }, activeCount || '')),
      h('input', { type: 'search', class: 'search', placeholder, value: q, oninput: e => onSearch(e.target.value) })),
    h('div', { class: 'active-filters', hidden: !summary },
      h('span', {}, summary || ''), h('button', { class: 'linklike small', type: 'button', onclick: onClear }, '解除')));
  watchTopbar(bar);
  return bar;
}
export function updateTopBar(count, summary) {
  const c = $('.topbar .menu-count');
  if (c) { c.textContent = count || ''; c.hidden = !count; }
  const a = $('.topbar .active-filters');
  if (a) { a.hidden = !summary; a.firstElementChild.textContent = summary || ''; }
}

// 大きなボタンで選ぶダイアログ（＋で何を作るか）
export function chooser(title, options) {
  const close = openModal(title, h('div', { class: 'choose-new' + (options.length > 2 ? ' three' : '') },
    options.map(o => h('div', { class: 'choose-card' },
      h('button', { class: 'choose-btn', type: 'button', onclick: () => { close(); o.onClick(); } },
        h('b', {}, o.label), h('span', { class: 'muted small' }, o.sub)),
      o.extra?.length > 0 && h('div', { class: 'choose-extra' }, o.extra.map(x =>
        h('button', { class: 'tchip small', type: 'button', onclick: () => { close(); x.onClick(); } }, x.label)))))));
  return close;
}

/* ---------------- ダイアログ ---------------- */
export function openModal(title, ...content) {
  const close = () => { closeHelp(); $('#modal')?.replaceChildren(); };
  closeHelp();
  $('#modal').replaceChildren(h('div', { class: 'overlay modal', onclick: e => { if (e.target === e.currentTarget) close(); } },
    h('div', { class: 'modal-box', role: 'dialog', 'aria-label': title },
      h('div', { class: 'sheet-head' }, h('h2', {}, title), h('button', { class: 'btn ghost', type: 'button', onclick: close }, '閉じる')),
      h('div', { class: 'modal-body' }, content))));
  return close;
}

// ブラウザ標準の confirm の代わり
export function ask(message, okLabel = 'OK') {
  return new Promise(resolve => {
    const root = h('div', { id: 'ask' });
    const done = v => { root.remove(); resolve(v); };
    const ok = h('button', { class: 'btn primary', type: 'button', onclick: () => done(true) }, okLabel);
    root.append(h('div', { class: 'overlay modal', style: { zIndex: 90 }, onclick: e => { if (e.target === e.currentTarget) done(false); } },
      h('div', { class: 'modal-box', role: 'alertdialog', 'aria-modal': 'true' },
        h('div', { class: 'modal-body' },
          h('p', { style: { whiteSpace: 'pre-wrap', margin: 0 } }, message),
          h('div', { class: 'row-actions end' },
            h('button', { class: 'btn', type: 'button', onclick: () => done(false) }, 'キャンセル'), ok)))));
    document.body.append(root);
    ok.focus();
  });
}

export async function copyShareLink() {
  let url;
  try { url = await S.db.shareLink(); } catch (e) { toast(e.message); return; }
  const inp = h('input', { class: 'copybox', readonly: true, value: url, onfocus: e => e.target.select() });
  openModal('閲覧リンク',
    h('p', {}, 'このリンクを知っている人は、公開範囲が「全員」のシナリオ・キャラクターだけを見られます（編集はできません）。'),
    inp,
    h('div', { class: 'row-actions' }, h('button', {
      class: 'btn primary', type: 'button',
      onclick: async () => { try { await navigator.clipboard.writeText(url); toast('コピーしました'); } catch { inp.focus(); toast('長押しでコピーしてください'); } },
    }, 'コピー'), help('リンクを変えたいときは README の「閲覧リンクを作り直す」を見てください。', 'リンクを変えたいとき')));
}

/* ---------------- 色（シナリオ・出来事ごと／タグ・ジャンルごと） ---------------- */
export function labelColor(kind, name) {
  return S.label_colors.find(x => x.kind === kind && x.name === name && x.color)?.color || '';
}
// 優先順位：そのシナリオ・出来事の色 → タグの色 → ジャンルの色
export function pickColor(own, tags = [], genres = []) {
  if (own) return own;
  for (const t of tags) { const c = labelColor('tag', t) || (CONFIG.genres || []).includes(t) && labelColor('genre', t); if (c) return c; }
  for (const g of genres) { const c = labelColor('genre', g); if (c) return c; }
  return '';
}
// 背景色の上で読みやすい文字色（白か濃い色）
export function inkOn(hex) {
  const m = String(hex || '').match(/^#([0-9a-f]{6})$/i);
  if (!m) return '#fff';
  const [r, g, b] = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#2b2530' : '#fff';
}

// ジャンル・タグの色を決める画面
const colorCreating = {};
async function setLabelColor(kind, name, v) {
  const key = `${kind}:${name}`;
  if (colorCreating[key]) await colorCreating[key];
  const row = S.label_colors.find(x => x.kind === kind && x.name === name);
  if (row) queueSave('label_colors', row.id, 'color', v);
  else if (v) {
    colorCreating[key] = S.db.create('label_colors', { kind, name, color: v })
      .then(r => { S.label_colors.push(r); refreshList(); })
      .catch(e => toast('保存できませんでした：' + e.message))
      .finally(() => { delete colorCreating[key]; });
    await colorCreating[key];
    return;
  }
  refreshList();
}
export function openColorSettings() {
  const tags = [...new Set([...S.sessions.flatMap(s => s.tags || []), ...S.events.flatMap(e => e.tags || [])])]
    .filter(t => !(CONFIG.genres || []).includes(t)).sort((a, b) => a.localeCompare(b, 'ja'));
  const row = (kind, name) => {
    const cur = labelColor(kind, name);
    const chip = h('span', { class: 'cs-chip' + (cur ? ' on' : '') }, kind === 'tag' ? '#' + name : name);
    const paint = v => { chip.style.background = v || ''; chip.style.color = v ? inkOn(v) : ''; chip.classList.toggle('on', !!v); };
    paint(cur);
    const pick = h('input', { type: 'color', 'aria-label': `${name}の色` });
    const code = h('input', { class: 'color-input', type: 'text', value: cur, placeholder: '色なし', maxlength: 7, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': `${name}のカラーコード` });
    pick.value = normHex(cur) || '#c9b8e8';
    pick.classList.toggle('empty', !cur);
    const set = v => { paint(v); pick.classList.toggle('empty', !v); setLabelColor(kind, name, v); };
    pick.addEventListener('input', () => { code.value = pick.value; code.classList.remove('bad'); set(pick.value); });
    code.addEventListener('input', () => {
      const t = code.value.trim();
      if (!t) { code.classList.remove('bad'); set(''); return; }
      const v = normHex(t);
      code.classList.toggle('bad', !v);
      if (v) { pick.value = v; set(v); }
    });
    const clear = h('button', { class: 'btn ghost small', type: 'button', 'aria-label': `${name}の色を外す`, onclick: () => { code.value = ''; code.classList.remove('bad'); set(''); } }, '外す');
    return h('div', { class: 'cs-row' }, chip, h('div', { class: 'color-row' }, pick, code, clear));
  };
  openModal('色の設定',
    h('h3', { class: 'sub' }, 'ジャンル', help('年表・カレンダー・タイムライン・カードの色です。シナリオや出来事ごとに色を決めた場合はそちらが優先され、次にタグ、最後にジャンルの色が使われます。', '色の使われ方')),
    h('div', { class: 'cs-list' }, (CONFIG.genres || []).map(g => row('genre', g))),
    h('h3', { class: 'sub' }, 'タグ'),
    tags.length ? h('div', { class: 'cs-list' }, tags.map(t => row('tag', t))) : h('p', { class: 'muted small' }, 'まだタグがありません（シナリオや出来事にタグを付けるとここに出ます）'));
}

// ジャンルのバッジ（色が決めてあればその色で）
export function genreBadge(g) {
  const c = labelColor('genre', g);
  return h('span', { class: 'badge genre', style: c ? { background: c, color: inkOn(c), borderColor: 'transparent' } : null }, g);
}
