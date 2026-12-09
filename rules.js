// Rules タブ：Emoklore / CoC のルール要点、技能の対照表、Original（自分たちのルール）
import { h, $, store, toast, fmtDateTime } from './util.js';
import {
  S, views, isEditor, canEdit, field, visibilityField, openDetail, historySection, deleteEntity, openTrash,
  paintPresence, visLabel, kebab, moveInList, byPosition, duplicate, openDrawer, topBar, updateTopBar, closeDrawer,
  updateFab,
} from './core.js';
import { EMO_RULES, COC_RULES, EMO_SKILLS, COC_SKILLS, SKILL_MAP } from './rules-data.js';

const T = 'house_rules';
const SEGS = [['emoklore', 'Emoklore'], ['coc', 'CoC'], ['original', 'Original']];
const SYSTEMS = ['共通', 'Emoklore', 'CoC'];
const CATEGORIES = ['キャラ作成', '判定', '戦闘', '共鳴・狂気', '成長', '進行・その他'];
const LABELS = { title: 'タイトル', system: 'システム', category: '分類', body: '内容', tags: 'タグ', visibility: '公開範囲' };
const R = {
  seg: store.get('rulesSeg', 'emoklore'),
  skill: null, skillQ: '', cocVer: store.get('cocVer', 'both'),
  q: '', system: '', category: '', sort: store.get('hrSort', 'manual'),
};
export const ruleTitle = r => r.title || '（無題のルール）';

/* ---------------- 画面 ---------------- */
function render(main) {
  const seg = h('div', { class: 'seg seg-wide', role: 'tablist', 'aria-label': 'ルールの種類' },
    SEGS.map(([id, label]) => h('button', {
      class: 'seg-btn' + (R.seg === id ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(R.seg === id),
      onclick: () => { R.seg = id; store.set('rulesSeg', id); R.skill = null; render(main); updateFab(); window.scrollTo(0, 0); },
    }, label)));
  const body = h('div', { id: 'rules-body' });
  main.replaceChildren(h('div', { class: 'rules-seg' }, seg), body);
  if (R.seg === 'emoklore') renderEmo(body);
  else if (R.seg === 'coc') renderCoc(body);
  else renderOriginal(body);
}

/* ---------------- Emoklore ---------------- */
function renderEmo(box) {
  box.replaceChildren(
    h('p', { class: 'rules-note muted small' },
      'エモクロアTRPGの公式ルール（Web版）の要点を短くまとめたものです。詳しくは ',
      h('a', { href: 'https://emoklore.dicetous.com/', target: '_blank', rel: 'noopener noreferrer' }, '公式サイト'), ' で確認してください。'),
    h('div', { class: 'rule-grid' }, EMO_RULES.map((r, i) => ruleCard(r, i === 0 || i === 1, false))),
    skillSection('emoklore'));
}

/* ---------------- CoC ---------------- */
function renderCoc(box) {
  const verSeg = h('div', { class: 'seg', role: 'group', 'aria-label': '版' },
    [['both', '6版と7版'], ['v6', '6版'], ['v7', '7版']].map(([v, l]) => h('button', {
      class: 'seg-btn' + (R.cocVer === v ? ' on' : ''), type: 'button', 'aria-pressed': String(R.cocVer === v),
      onclick: () => { R.cocVer = v; store.set('cocVer', v); renderCoc(box); },
    }, l)));
  box.replaceChildren(
    h('div', { class: 'rules-sub' }, verSeg),
    h('p', { class: 'rules-note muted small' }, 'クトゥルフ神話TRPG（6版・7版）の基本ルールを、版の違いが分かるように要点だけまとめています。細かい数値や例外はルールブックで確認してください。'),
    h('div', { class: 'rule-grid' }, COC_RULES.map((r, i) => ruleCard(r, i === 0 || i === 1, true))),
    skillSection('coc'));
}

function ruleCard(r, open, isCoc) {
  const rows = r.items.map(([k, v]) => {
    if (!isCoc) return h('div', { class: 'rule-row' }, h('dt', {}, k), h('dd', {}, v));
    const parts = [];
    if (v.both) parts.push(h('div', { class: 'ver' }, v.both));
    if (v.v6 && R.cocVer !== 'v7') parts.push(h('div', { class: 'ver' }, R.cocVer === 'both' ? h('span', { class: 'vtag v6' }, '6版') : null, v.v6));
    if (v.v7 && R.cocVer !== 'v6') parts.push(h('div', { class: 'ver' }, R.cocVer === 'both' ? h('span', { class: 'vtag v7' }, '7版') : null, v.v7));
    return parts.length ? h('div', { class: 'rule-row' }, h('dt', {}, k), h('dd', {}, parts)) : null;
  }).filter(Boolean);
  if (!rows.length) return null;
  return h('details', { class: 'rule-card', open },
    h('summary', {}, h('span', { class: 'rule-title' }, r.title), h('span', { class: 'rule-lead muted small' }, r.lead)),
    h('dl', { class: 'rule-list' }, rows));
}

/* ---------------- 技能一覧 ---------------- */
function skillSection(defaultMode) {
  const mode = R.skill || (defaultMode === 'coc' ? 'coc' : 'emoklore');
  const wrap = h('section', { class: 'skill-sec', id: 'skills' });
  const list = h('div', { class: 'skill-list' });
  const draw = () => {
    const m = R.skill || mode;
    const q = R.skillQ.trim().toLowerCase();
    const hit = arr => !q || arr.join(' ').toLowerCase().includes(q);
    let groups = [];
    if (m === 'emoklore') {
      groups = group(EMO_SKILLS.filter(hit), r => r[0], r => h('div', { class: 'sk-row emo' },
        h('span', { class: 'sk-name' }, r[1]), h('span', { class: 'sk-val' }, r[2]), h('span', { class: 'sk-use muted' }, r[3])));
    } else if (m === 'coc') {
      groups = group(COC_SKILLS.filter(hit), r => r[0], r => h('div', { class: 'sk-row coc' },
        h('span', { class: 'sk-cell' }, h('small', { class: 'vtag v6' }, '6版'), r[1]),
        h('span', { class: 'sk-cell' }, h('small', { class: 'vtag v7' }, '7版'), r[2]),
        h('span', { class: 'sk-use muted' }, r[3])));
    } else {
      groups = group(SKILL_MAP.filter(hit), r => r[0], r => h('div', { class: 'sk-row all' },
        h('span', { class: 'sk-use' }, r[1]),
        h('span', { class: 'sk-cell' }, h('small', { class: 'vtag emo' }, 'Emo'), r[2]),
        h('span', { class: 'sk-cell' }, h('small', { class: 'vtag v6' }, '6版'), r[3]),
        h('span', { class: 'sk-cell' }, h('small', { class: 'vtag v7' }, '7版'), r[4])));
    }
    list.replaceChildren(...(groups.length ? groups : [h('p', { class: 'muted small' }, '見つかりません')]));
    seg.querySelectorAll('.seg-btn').forEach(b => { const on = b.dataset.m === m; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    note.textContent = {
      emoklore: '＊はベース技能（全員Lv1）、★はEX技能。判定値は「能力値＋技能レベル」が基本です。',
      coc: '6版と7版で名前が変わった技能を横に並べています。',
      all: '用途ごとに「だいたいこれに当たる」技能を並べた対照表です（公式の対応表ではありません）。',
    }[m];
  };
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': '技能一覧の表示' },
    [['emoklore', 'Emoklore'], ['coc', 'CoC'], ['all', 'All']].map(([v, l]) => h('button', {
      class: 'seg-btn', type: 'button', dataset: { m: v }, onclick: () => { R.skill = v; draw(); },
    }, l)));
  const note = h('p', { class: 'muted small' });
  wrap.append(
    h('div', { class: 'skill-head' }, h('h2', {}, '技能一覧'), seg),
    h('input', { type: 'search', class: 'search', placeholder: '技能名・用途で検索', value: R.skillQ, oninput: e => { R.skillQ = e.target.value; draw(); } }),
    note, list);
  draw();
  return wrap;
}

function group(rows, keyOf, rowOf) {
  const map = new Map();
  for (const r of rows) { const k = keyOf(r); if (!map.has(k)) map.set(k, []); map.get(k).push(r); }
  return [...map.entries()].map(([k, list]) => h('div', { class: 'sk-group' }, h('h3', {}, k), list.map(rowOf)));
}

/* ---------------- Original（自分たちのルール） ---------------- */
function renderOriginal(box) {
  box.replaceChildren(
    topBar({ q: R.q, placeholder: 'タイトル・内容・タグで検索', onSearch: v => { R.q = v; refreshOriginal(); }, onMenu: openFilters, onClear: () => { R.system = R.category = ''; refreshOriginal(); } }),
    h('div', { id: 'hr-grid', class: 'grid hr-grid' }));
  refreshOriginal();
}

function openFilters() {
  const sel = (label, options, key) => {
    const s = h('select', { 'aria-label': label, onchange: () => { R[key] = s.value; refreshOriginal(); } },
      h('option', { value: '' }, 'すべて'), options.map(o => h('option', { value: o }, o)));
    s.value = R[key];
    return h('label', { class: 'field' }, h('span', { class: 'label' }, label), s);
  };
  const sortSel = h('select', { 'aria-label': '並び順', onchange: () => { R.sort = sortSel.value; store.set('hrSort', R.sort); refreshOriginal(); } },
    [['manual', '手動（⋯ の ↑↓ で並べ替え）'], ['updated', '更新が新しい順'], ['created', '登録が新しい順'], ['created_asc', '登録が古い順']].map(([v, l]) => h('option', { value: v }, l)));
  sortSel.value = R.sort;
  openDrawer('Original の絞り込み',
    h('div', { class: 'drawer-sec' }, sel('システム', SYSTEMS, 'system'), sel('分類', CATEGORIES, 'category')),
    h('div', { class: 'drawer-sec' }, h('label', { class: 'field' }, h('span', { class: 'label' }, '並び順'), sortSel)),
    isEditor() && h('div', { class: 'drawer-sec drawer-actions' },
      h('button', { class: 'btn small', type: 'button', onclick: () => { closeDrawer(); openTrash(T, ruleTitle); } }, 'ゴミ箱')));
}

function filtered() {
  const q = R.q.trim().toLowerCase();
  const list = S.house_rules.filter(r => (!R.system || r.system === R.system) && (!R.category || r.category === R.category) &&
    (!q || [r.title, r.body, ...(r.tags || [])].join(' ').toLowerCase().includes(q)));
  if (R.sort === 'updated') list.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  else if (R.sort === 'created') list.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  else if (R.sort === 'created_asc') list.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  else list.sort(byPosition);
  return list;
}

function refreshOriginal() {
  const grid = $('#hr-grid');
  if (!grid) return;
  const act = [R.system, R.category].filter(Boolean);
  updateTopBar(act.length, act.length ? '絞り込み中：' + act.join('・') : '');
  const list = filtered();
  grid.replaceChildren(...(list.length ? list.map(card) : [h('p', { class: 'muted empty' },
    S.house_rules.length ? '条件に合うルールがありません' : 'まだありません。右下の「＋」から、卓で決めたルール（ハウスルール）を追加できます。')]));
  paintPresence();
}

function card(r) {
  return h('article', {
    class: 'card hr-card', tabindex: '0', role: 'button', dataset: { key: `${T}:${r.id}` },
    onclick: () => openDetail(T, r.id), onkeydown: e => { if (e.key === 'Enter' && e.target === e.currentTarget) openDetail(T, r.id); },
  },
  kebab(() => menu(r)),
  h('div', { class: 'card-badges' },
    h('span', { class: 'badge sys' }, r.system || '共通'),
    r.category && h('span', { class: 'badge' }, r.category),
    r.visibility && r.visibility !== 'all' && h('span', { class: 'badge lock' }, '🔒 ' + visLabel(r.visibility))),
  h('h3', { class: 'card-title' }, ruleTitle(r)),
  r.body && h('p', { class: 'hr-body' }, r.body),
  (r.tags || []).length > 0 && h('div', { class: 'chips' }, r.tags.map(t => h('span', { class: 'chip tag' }, '#' + t))),
  h('div', { class: 'muted small' }, r.updated_at ? `更新 ${fmtDateTime(r.updated_at)}${r.updated_by ? '・' + r.updated_by : ''}` : ''),
  h('div', { class: 'card-presence' }));
}

function move(r, dir) {
  if (R.sort !== 'manual') { R.sort = 'manual'; store.set('hrSort', 'manual'); toast('並び順を「手動」にしました'); }
  moveInList(T, filtered(), r.id, dir);
}

function menu(r, { inDetail } = {}) {
  const list = filtered();
  const i = list.findIndex(x => x.id === r.id);
  return [
    !inDetail && { label: '開く', onClick: () => openDetail(T, r.id) },
    !inDetail && { label: '編集', onClick: () => openDetail(T, r.id, { edit: true }) },
    !inDetail && { label: '↑ へ', onClick: () => move(r, -1), disabled: R.sort === 'manual' && i <= 0 },
    !inDetail && { label: '↓ へ', onClick: () => move(r, 1), disabled: R.sort === 'manual' && i >= list.length - 1 },
    { label: '複製', onClick: () => duplicate(T, r, x => ({ title: ruleTitle(x) + '（コピー）', position: null })) },
    'sep',
    { label: 'ゴミ箱へ', danger: true, onClick: () => deleteEntity(T, r, ruleTitle(r)) },
  ];
}

async function add() {
  try {
    const min = Math.min(10, ...S.house_rules.map(x => x.position ?? 10));
    const r = await S.db.create(T, { title: '', system: '共通', category: '進行・その他', position: min - 10 });
    S.house_rules.push(r);
    refreshOriginal();
    openDetail(T, r.id, { edit: true });
    setTimeout(() => $('#f-title')?.focus(), 60);
  } catch (e) { toast('作成できませんでした：' + e.message); }
}

function detail(r) {
  const f = (path, label, type, opt) => field(T, r, path, label, type, opt);
  return [
    h('section', { class: 'section wide' }, h('h2', {}, 'ルール'),
      f('title', 'タイトル', 'text', { ph: '例：技能の成長は1セッションにつき1つまで', onInput: v => { $('#detail-title').textContent = v || '（無題のルール）'; } }),
      h('div', { class: 'three' },
        f('system', 'システム', 'select', { options: SYSTEMS }),
        f('category', '分類', 'select', { options: CATEGORIES }),
        visibilityField(T, r)),
      f('body', '内容', 'textarea', { rows: 8, ph: 'どんなときに、どうするか。例も書いておくと迷いません。' }),
      f('tags', 'タグ', 'tags', { ph: '例：継続、成長、戦闘' })),
    canEdit() && historySection(T, r, LABELS),
    canEdit() && h('div', { class: 'danger-zone wide' },
      h('button', { class: 'btn danger', type: 'button', onclick: () => deleteEntity(T, r, ruleTitle(r)) }, 'このルールをゴミ箱へ')),
  ];
}

views.rules = {
  render, refresh: () => { if (R.seg === 'original') refreshOriginal(); }, titleOf: ruleTitle, detail, menu, add,
  addLabel: 'ルールを追加', canAdd: () => R.seg === 'original',
};
