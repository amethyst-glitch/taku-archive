// Rules タブ：Emoklore / CoC のルール要点（編集できる）、技能の対照表、Original（自分たちのルール）
import { h, $, store, toast, fmtDateTime, richText, openState } from './util.js';
import { richArea } from './rich.js';
import {
  S, views, isEditor, canEdit, field, visibilityField, openDetail, historySection, deleteEntity, openTrash,
  paintPresence, visLabel, kebab, moveInList, byPosition, duplicate, openDrawer, topBar, updateTopBar, closeDrawer,
  updateFab, find, savePath, autoGrow, ask, queueSave, help,
} from './core.js';
import { defaultCards, defaultSkills } from './rules-data.js';

const T = 'house_rules';
const TC = 'rule_cards';
const TS = 'skill_rows';   // 技能一覧（1技能が1行）   // Emoklore・CoC のルールの要点（カード1枚が1行）
const SYS_LABEL = { emoklore: 'Emoklore', coc: 'CoC' };
const CARD_LABELS = { title: 'タイトル', lead: 'ひとこと', items: '項目' };
const SEGS = [['emoklore', 'Emoklore'], ['coc', 'CoC'], ['original', 'Original']];
const SYSTEMS = ['共通', 'Emoklore', 'CoC'];
const CATEGORIES = ['キャラ作成', '判定', '戦闘', '共鳴・狂気', '成長', '進行・その他'];
const LABELS = { title: 'タイトル', system: 'システム', category: '分類', body: '内容', tags: 'タグ', visibility: '公開範囲' };
const R = {
  seg: store.get('rulesSeg', 'emoklore'),
  skill: null, skillQ: '', cocVer: store.get('cocVer', 'both'),
  q: '', system: '', category: '', sort: store.get('hrSort', 'manual'),
  top: { emoklore: [], coc: [] },   // まだ開け閉めしていないカードは、上の2枚だけ開いておく
};
// カードの開け閉めは、カードごとに端末で覚える
const cardOpen = openState('rulesOpen');
export const ruleTitle = r => r.title || '（無題のルール）';
export const cardTitle = r => r.title || '（無題のカード）';
const isCardOpen = () => S.open?.table === TC;
const isSkillOpen = () => S.open?.table === TS;

// rule_cards が読めたとき（schema.sql の 0.27 を実行済み）だけ編集できる。読めないときは rules-data.js の内容を表示だけする
const editable = () => Array.isArray(S.rule_cards);
function cardsOf(system) {
  if (!editable()) return defaultCards(system).map((r, i) => ({ ...r, id: `default-${system}-${i}` }));
  return S.rule_cards.filter(r => r.system === system).sort(byPosition);
}
// 項目を並び順に（消した項目は null になっているので外す）
const itemsOf = r => Object.entries(r.items || {}).filter(([, it]) => it && typeof it === 'object')
  .map(([id, it]) => ({ ...it, id })).sort((a, b) => ((a.pos ?? 1e9) - (b.pos ?? 1e9)) || a.id.localeCompare(b.id));

/* ---------------- 画面 ---------------- */
function render(main) {
  const seg = h('div', { class: 'seg seg-wide', role: 'tablist', 'aria-label': 'ルールの種類' },
    SEGS.map(([id, label]) => h('button', {
      class: 'seg-btn' + (R.seg === id ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(R.seg === id),
      onclick: () => { R.seg = id; store.set('rulesSeg', id); R.skill = null; render(main); updateFab(); window.scrollTo(0, 0); },
    }, label)));
  const body = h('div', { id: 'rules-body' });
  const head = h('div', { class: 'rules-seg' }, seg);
  main.replaceChildren(head, body);
  if (R.seg === 'emoklore') renderEmo(body);
  else if (R.seg === 'coc') renderCoc(body);
  else renderOriginal(body, head);
}

// このページの説明（？アイコン）と、編集する人向けのゴミ箱
// lead：版の切り替えなど、同じ行の左に置くもの
function cardTools(system, about, lead = null) {
  const canEditCards = isEditor() && editable();
  const tip = help(() => [h('p', {}, about()),
    canEditCards && h('p', {}, 'カード右上の ⋯ から編集・並べ替え。右下の「＋」でカードを追加できます。')], 'このページについて');
  return h('div', { class: 'rules-tools' }, lead, tip,
    h('span', { class: 'rules-tools-gap' }),
    isEditor() && !editable() && h('span', { class: 'muted small' }, 'この内容をアプリで編集するには、Supabase の SQL Editor で新しい schema.sql を実行してください。'),
    canEditCards && h('button', {
      class: 'btn small', type: 'button',
      onclick: () => openTrash(TC, x => `${SYS_LABEL[x.system] || ''}：${cardTitle(x)}`),
    }, 'ゴミ箱'));
}

/* ---------------- Emoklore ---------------- */
function renderEmo(box) {
  box.replaceChildren(
    cardTools('emoklore', () => ['エモクロアTRPGの公式ルール（Web版）の要点を短くまとめたものです。詳しくは ',
      h('a', { href: 'https://emoklore.dicetous.com/', target: '_blank', rel: 'noopener noreferrer' }, '公式サイト'), ' で確認してください。']),
    h('div', { id: 'rule-grid', class: 'rule-grid' }),
    skillSection('emoklore'));
  refreshCards();
}

/* ---------------- CoC ---------------- */
function renderCoc(box) {
  const verSeg = h('div', { class: 'seg', role: 'group', 'aria-label': '版' },
    [['both', '6版と7版'], ['v6', '6版'], ['v7', '7版']].map(([v, l]) => h('button', {
      class: 'seg-btn' + (R.cocVer === v ? ' on' : ''), type: 'button', 'aria-pressed': String(R.cocVer === v),
      onclick: () => { R.cocVer = v; store.set('cocVer', v); renderCoc(box); },
    }, l)));
  box.replaceChildren(
    cardTools('coc', () => 'クトゥルフ神話TRPG（6版・7版）の基本ルールを、版の違いが分かるように要点だけまとめています。細かい数値や例外はルールブックで確認してください。', verSeg),
    h('div', { id: 'rule-grid', class: 'rule-grid' }),
    skillSection('coc'));
  refreshCards();
}

// カードの一覧だけを描き直す（技能一覧の検索欄などはそのまま）
function refreshCards() {
  const grid = $('#rule-grid');
  if (!grid || R.seg === 'original') return;
  const system = R.seg;
  const list = cardsOf(system);
  R.top[system] = list.slice(0, 2).map(r => r.id);
  const cards = list.map(r => ruleCard(r, system)).filter(Boolean);
  grid.replaceChildren(...(cards.length ? cards : [h('p', { class: 'muted empty' },
    list.length ? 'この版に当てはまる内容がありません' : 'まだありません。右下の「＋」からカードを追加できます。')]));
  paintPresence();
}

// 1つの項目の中身（CoC は 共通・6版・7版。ver：'both' / 'v6' / 'v7' / 'all'（版のタグをいつも付ける））
function itemBody(it, isCoc, ver) {
  if (!isCoc) return it.v ? [h('div', { class: 'ver' }, richText(it.v))] : [];
  const tag = ver === 'both' || ver === 'all';
  const parts = [];
  if (it.v) parts.push(h('div', { class: 'ver' }, richText(it.v)));
  if (it.v6 && ver !== 'v7') parts.push(h('div', { class: 'ver' }, tag ? h('span', { class: 'vtag v6' }, '6版') : null, richText(it.v6)));
  if (it.v7 && ver !== 'v6') parts.push(h('div', { class: 'ver' }, tag ? h('span', { class: 'vtag v7' }, '7版') : null, richText(it.v7)));
  return parts;
}
function ruleRows(r, ver) {
  const isCoc = r.system === 'coc';
  return itemsOf(r).map(it => {
    const parts = itemBody(it, isCoc, ver);
    return parts.length || (it.k && ver === 'all') ? h('div', { class: 'rule-row' }, h('dt', {}, it.k), h('dd', {}, parts)) : null;
  }).filter(Boolean);
}

function ruleCard(r, system) {
  const rows = ruleRows(r, system === 'coc' ? R.cocVer : 'all');
  const hasItems = itemsOf(r).length > 0;
  if (!rows.length && hasItems) return null;   // 選んだ版に当てはまる項目がないカードは出さない
  const det = h('details', {
    class: 'rule-det', open: cardOpen.get(r.id, R.top[system].includes(r.id)),
    ontoggle: () => cardOpen.set(r.id, det.open),
  },
  h('summary', {}, h('span', { class: 'rule-title' }, cardTitle(r)), r.lead && h('span', { class: 'rule-lead muted small' }, r.lead)),
  rows.length ? h('dl', { class: 'rule-list' }, rows) : h('p', { class: 'muted small rule-empty' }, '項目はまだありません'));
  if (!editable()) return h('div', { class: 'rule-card' }, det);
  return h('div', { class: 'rule-card', dataset: { key: `${TC}:${r.id}` } },
    det, kebab(() => cardMenu(r)), h('div', { class: 'card-presence' }));
}

/* ---------------- 技能一覧 ---------------- */
// skill_rows が読めたとき（schema.sql の 0.28 を実行済み）だけ編集できる。読めないときは rules-data.js の内容を表示だけする
const skillsEditable = () => Array.isArray(S.skill_rows);
function skillsOf(list) {
  if (!skillsEditable()) return defaultSkills().filter(r => r.list === list).map((r, i) => ({ ...r, id: `default-${list}-${i}` }));
  return S.skill_rows.filter(r => r.list === list).sort(byPosition);
}
const SKILL_LISTS = [['emoklore', 'Emoklore'], ['coc', 'CoC'], ['all', 'All']];
const SKILL_LIST_LABEL = Object.fromEntries(SKILL_LISTS);
const skillText = r => [r.grp, r.name, r.val, r.note, r.emo, r.v6, r.v7].join(' ').toLowerCase();

function skillRow(r, m) {
  let cells;
  if (m === 'emoklore') {
    cells = [h('span', { class: 'sk-name' }, r.name), h('span', { class: 'sk-val' }, r.val), h('span', { class: 'sk-use muted' }, r.note)];
  } else if (m === 'coc') {
    cells = [
      h('span', { class: 'sk-cell' }, h('small', { class: 'vtag v6' }, '6版'), r.v6),
      h('span', { class: 'sk-cell' }, h('small', { class: 'vtag v7' }, '7版'), r.v7),
      h('span', { class: 'sk-use muted' }, r.note)];
  } else {
    cells = [
      h('span', { class: 'sk-use' }, r.note),
      h('span', { class: 'sk-cell' }, h('small', { class: 'vtag emo' }, 'Emo'), r.emo),
      h('span', { class: 'sk-cell' }, h('small', { class: 'vtag v6' }, '6版'), r.v6),
      h('span', { class: 'sk-cell' }, h('small', { class: 'vtag v7' }, '7版'), r.v7)];
  }
  if (!skillsEditable()) return h('div', { class: `sk-row ${m === 'emoklore' ? 'emo' : m}` }, cells);
  const open = () => openDetail(TS, r.id);
  return h('div', {
    class: `sk-row ${m === 'emoklore' ? 'emo' : m} sk-link`, tabindex: '0', role: 'button', dataset: { key: `${TS}:${r.id}` },
    onclick: open, onkeydown: e => { if (e.key === 'Enter' && e.target === e.currentTarget) open(); },
  }, cells);
}

function skillSection(defaultMode) {
  const mode = R.skill || (defaultMode === 'coc' ? 'coc' : 'emoklore');
  const wrap = h('section', { class: 'skill-sec', id: 'skills' });
  const list = h('div', { class: 'skill-list' });
  const canEditSkills = () => isEditor() && skillsEditable();
  const draw = () => {
    const m = R.skill || mode;
    const q = R.skillQ.trim().toLowerCase();
    const rows = skillsOf(m).filter(r => !q || skillText(r).includes(q));
    const map = new Map();
    for (const r of rows) { if (!map.has(r.grp)) map.set(r.grp, []); map.get(r.grp).push(r); }
    const groups = [...map.entries()].map(([g, arr]) => h('div', { class: 'sk-group' },
      h('h3', {}, h('span', {}, g || '（グループなし）'),
        canEditSkills() && !q && h('button', {
          class: 'sk-add', type: 'button', 'aria-label': `「${g || 'グループなし'}」に技能を追加`, title: 'このグループに追加',
          onclick: () => addSkill(m, g, arr.at(-1)),
        }, '＋')),
      arr.map(r => skillRow(r, m))));
    list.replaceChildren(...(groups.length ? groups : [h('p', { class: 'muted small' }, q ? '見つかりません' : 'まだありません')]));
    seg.querySelectorAll('.seg-btn').forEach(b => { const on = b.dataset.m === m; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    tools.replaceChildren(...(canEditSkills() ? [
      h('button', { class: 'btn small', type: 'button', onclick: () => addSkill(m, '', skillsOf(m).at(-1)) }, '＋ 新しいグループに追加'),
      h('button', { class: 'btn small', type: 'button', onclick: () => openTrash(TS, x => `${SKILL_LIST_LABEL[x.list] || ''}：${skillTitle(x)}`) }, 'ゴミ箱'),
    ] : isEditor() ? [h('span', { class: 'muted small' }, '技能一覧をアプリで編集するには、Supabase の SQL Editor で新しい schema.sql を実行してください。')] : []));
    tools.hidden = !tools.children.length;
    paintPresence();
  };
  R.drawSkills = draw;
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': '技能一覧の表示' },
    SKILL_LISTS.map(([v, l]) => h('button', {
      class: 'seg-btn', type: 'button', dataset: { m: v }, onclick: () => { R.skill = v; draw(); },
    }, l)));
  // 説明は「？」に（開いたときの一覧の種類に合わせる）
  const tip = help(() => [h('p', {}, {
    emoklore: '＊はベース技能（全員Lv1）、★はEX技能。判定値は「能力値＋技能レベル」が基本です。',
    coc: '6版と7版で名前が変わった技能を横に並べています。',
    all: '用途ごとに「だいたいこれに当たる」技能を並べた対照表です（公式の対応表ではありません）。',
  }[R.skill || mode]),
  canEditSkills() && h('p', {}, '技能を押すと開き、「編集」で直せます。グループ名の横の「＋」で、そのグループに技能を追加できます。')], '技能一覧について');
  const tools = h('div', { class: 'rules-tools sk-tools' });
  wrap.append(
    h('div', { class: 'skill-head' }, h('h2', {}, '技能一覧', tip), seg),
    h('input', { type: 'search', class: 'search', placeholder: '技能名・用途で検索', value: R.skillQ, oninput: e => { R.skillQ = e.target.value; draw(); } }),
    tools, list);
  draw();
  return wrap;
}

/* ---------------- 技能の編集 ---------------- */
export const skillTitle = r => (r.list === 'emoklore' ? r.name : r.list === 'coc' ? [r.v6, r.v7].filter(Boolean).join(' ／ ') : r.note) || '（無題の技能）';
const SKILL_LABELS = { grp: 'グループ', name: '技能名', val: '判定値', note: '用途', emo: 'Emoklore', v6: '6版', v7: '7版' };

// 同じグループのとなりの技能と入れかえる（グループの並びは変えない）
function moveSkill(r, dir) {
  const all = skillsOf(r.list);
  const i = all.findIndex(x => x.id === r.id);
  let j = i + dir;
  while (j >= 0 && j < all.length && all[j].grp !== r.grp) j += dir;
  if (i < 0 || j < 0 || j >= all.length) return;
  [all[i], all[j]] = [all[j], all[i]];
  all.forEach((x, n) => { const p = (n + 1) * 10; if (x.position !== p) queueSave(TS, x.id, 'position', p); });
  R.drawSkills?.();
}

function skillMenu(r) {
  const same = skillsOf(r.list).filter(x => x.grp === r.grp);
  const i = same.findIndex(x => x.id === r.id);
  return [
    { label: '↑ へ', onClick: () => moveSkill(r, -1), disabled: i <= 0 },
    { label: '↓ へ', onClick: () => moveSkill(r, 1), disabled: i >= same.length - 1 },
    { label: '複製', onClick: () => duplicate(TS, r, () => ({ position: (r.position ?? 0) + 1 })) },
    'sep',
    { label: 'ゴミ箱へ', danger: true, onClick: () => deleteEntity(TS, r, skillTitle(r)) },
  ];
}

// after の技能のすぐ後ろに追加する（グループの最後に入る）
async function addSkill(list, grp, after) {
  try {
    const all = skillsOf(list);
    const i = after ? all.findIndex(x => x.id === after.id) : -1;
    const base = after?.position ?? 0;
    const next = all[i + 1]?.position;
    const position = next != null && next > base ? (base + next) / 2 : base + 10;
    const r = await S.db.create(TS, { list, grp, position });
    S.skill_rows.push(r);
    R.drawSkills?.();
    openDetail(TS, r.id, { edit: true });
    const first = { emoklore: 'name', coc: 'v6', all: 'note' }[list];
    setTimeout(() => $(grp ? `#f-${first}` : '#f-grp')?.focus(), 60);
  } catch (e) { toast('作成できませんでした：' + e.message); }
}

function skillDetail(r) {
  const f = (path, label, opt) => field(TS, r, path, label, 'text', opt);
  const title = () => { const t = $('#detail-title'); if (t) t.textContent = skillTitle(find(TS, r.id) || r); };
  const grp = f('grp', r.list === 'all' ? '分類（グループ）' : 'グループ', { ph: r.list === 'all' ? '例：探す' : '例：調査' });
  let rows;
  if (r.list === 'emoklore') rows = [h('div', { class: 'two' }, f('name', '技能名', { ph: '例：観察眼', onInput: title }), f('val', '判定値', { ph: '例：五感＋Lv' })), f('note', '用途', { ph: '例：隠れたものを見つける' })];
  else if (r.list === 'coc') rows = [h('div', { class: 'two' }, f('v6', '6版の技能', { ph: '例：目星', onInput: title }), f('v7', '7版の技能', { ph: '例：目星', onInput: title })), f('note', '用途', { ph: '例：隠れたものを見つける' })];
  else rows = [f('note', '用途', { ph: '例：隠れたものを見つける', onInput: title }), h('div', { class: 'three' }, f('emo', 'Emoklore', { ph: '例：観察眼' }), f('v6', '6版', { ph: '例：目星' }), f('v7', '7版', { ph: '例：目星' }))];
  return [
    h('section', { class: 'section wide' }, h('h2', {}, `技能一覧（${SKILL_LIST_LABEL[r.list] || r.list}）`), grp, ...rows),
    canEdit() && historySection(TS, r, SKILL_LABELS),
    canEdit() && h('div', { class: 'danger-zone wide' },
      h('button', { class: 'btn danger', type: 'button', onclick: () => deleteEntity(TS, r, skillTitle(r)) }, 'この技能をゴミ箱へ')),
  ];
}

/* ---------------- Original（自分たちのルール） ---------------- */
function renderOriginal(box, head) {
  // 「☰ 絞り込み」と検索は、上の Emoklore／CoC／Original の切り替えと一緒に、スクロールしても画面の上に残す
  head.append(topBar({ q: R.q, placeholder: 'タイトル・内容・タグで検索', onSearch: v => { R.q = v; refreshOriginal(); }, onMenu: openFilters, onClear: () => { R.system = R.category = ''; refreshOriginal(); } }));
  box.replaceChildren(h('div', { id: 'hr-grid', class: 'grid hr-grid' }));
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
  kebab(() => hrMenu(r)),
  h('div', { class: 'card-badges' },
    h('span', { class: 'badge sys' }, r.system || '共通'),
    r.category && h('span', { class: 'badge' }, r.category),
    r.visibility && r.visibility !== 'all' && h('span', { class: 'badge lock' }, '🔒 ' + visLabel(r.visibility))),
  h('h3', { class: 'card-title' }, ruleTitle(r)),
  r.body && h('p', { class: 'hr-body' }, richText(r.body)),
  (r.tags || []).length > 0 && h('div', { class: 'chips' }, r.tags.map(t => h('span', { class: 'chip tag' }, '#' + t))),
  h('div', { class: 'muted small' }, r.updated_at ? `更新 ${fmtDateTime(r.updated_at)}${r.updated_by ? '・' + r.updated_by : ''}` : ''),
  h('div', { class: 'card-presence' }));
}

function move(r, dir) {
  if (R.sort !== 'manual') { R.sort = 'manual'; store.set('hrSort', 'manual'); toast('並び順を「手動」にしました'); }
  moveInList(T, filtered(), r.id, dir);
}

function hrMenu(r, { inDetail } = {}) {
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

async function addHouseRule() {
  try {
    const min = Math.min(10, ...S.house_rules.map(x => x.position ?? 10));
    const r = await S.db.create(T, { title: '', system: '共通', category: '進行・その他', position: min - 10 });
    S.house_rules.push(r);
    refreshOriginal();
    openDetail(T, r.id, { edit: true });
    setTimeout(() => $('#f-title')?.focus(), 60);
  } catch (e) { toast('作成できませんでした：' + e.message); }
}

function hrDetail(r) {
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

/* ---------------- Emoklore・CoC のカードの編集 ---------------- */
function moveCard(r, dir) { moveInList(TC, cardsOf(r.system), r.id, dir); }

function cardMenu(r, { inDetail } = {}) {
  const list = cardsOf(r.system);
  const i = list.findIndex(x => x.id === r.id);
  return [
    !inDetail && { label: '開く', onClick: () => openDetail(TC, r.id) },
    !inDetail && { label: '編集', onClick: () => openDetail(TC, r.id, { edit: true }) },
    !inDetail && { label: '↑ へ', onClick: () => moveCard(r, -1), disabled: i <= 0 },
    !inDetail && { label: '↓ へ', onClick: () => moveCard(r, 1), disabled: i >= list.length - 1 },
    { label: '複製', onClick: () => duplicate(TC, r, x => ({ title: cardTitle(x) + '（コピー）', position: (r.position ?? 0) + 5 })) },
    'sep',
    { label: 'ゴミ箱へ', danger: true, onClick: () => deleteEntity(TC, r, cardTitle(r)) },
  ];
}

async function addCard() {
  const system = R.seg;
  try {
    const max = Math.max(0, ...cardsOf(system).map(x => x.position ?? 0));
    const r = await S.db.create(TC, { system, title: '', lead: '', items: {}, position: max + 10 });
    S.rule_cards.push(r);
    refreshCards();
    openDetail(TC, r.id, { edit: true });
    setTimeout(() => $('#f-title')?.focus(), 60);
  } catch (e) { toast('作成できませんでした：' + e.message); }
}

const newItemId = () => 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// 項目の編集欄。項目ごとに保存する（merge_json）ので、2人が別々の項目を同時に直しても消えない
function itemsField(r) {
  const isCoc = r.system === 'coc';
  const key = 'items';
  const list = h('div', { class: 'ri-list' });
  const box = h('div', { class: 'field wide ri-field', dataset: { field: key, type: 'items', key } });
  let drawn = '', deferred = false;
  const current = () => find(TC, r.id) || r;
  const presence = on => S.db.setPresence(`${TC}:${r.id}`, on ? key : null);
  const set = (iid, k, v) => savePath(TC, r.id, `items.${iid}.${k}`, v);
  const renumber = arr => arr.forEach((it, n) => { const p = (n + 1) * 10; if (it.pos !== p) set(it.id, 'pos', p); });
  const area = (it, k, label, ph) => {
    const ta = richArea({ rows: 2, placeholder: ph, label, value: it[k] || '', onInput: v => set(it.id, k, v) });
    return h('div', { class: 'ri-sub' }, h('span', { class: 'label', onclick: () => ta.focus() }, label), ta);
  };
  const draw = () => {
    const items = itemsOf(current());
    drawn = JSON.stringify(items);
    list.replaceChildren(...items.map((it, i) => h('div', { class: 'ri-row' },
      h('div', { class: 'ri-head' },
        h('input', { value: it.k || '', placeholder: '見出し（例：判定値）', 'aria-label': `項目${i + 1}の見出し`, oninput: e => set(it.id, 'k', e.target.value) }),
        h('button', { class: 'btn ghost small', type: 'button', 'aria-label': '上へ', disabled: i === 0, onclick: () => { const a = [...items]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; renumber(a); draw(); } }, '↑'),
        h('button', { class: 'btn ghost small', type: 'button', 'aria-label': '下へ', disabled: i === items.length - 1, onclick: () => { const a = [...items]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; renumber(a); draw(); } }, '↓'),
        h('button', {
          class: 'btn ghost small', type: 'button', 'aria-label': 'この項目を消す',
          onclick: async () => {
            if (!(await ask(`項目「${it.k || '（見出しなし）'}」を消しますか？\n（変更履歴から元に戻せます）`, '消す'))) return;
            savePath(TC, r.id, `items.${it.id}`, null); draw();
          },
        }, '×')),
      isCoc
        ? [area(it, 'v', '共通（6版・7版どちらも）', '版で違いがなければここに'), area(it, 'v6', '6版', '6版だけのこと'), area(it, 'v7', '7版', '7版だけのこと')]
        : area(it, 'v', '内容', 'ルールの要点'))));
    if (!items.length) list.append(h('p', { class: 'muted small' }, '項目はまだありません'));
    requestAnimationFrame(() => list.querySelectorAll('textarea').forEach(autoGrow));
  };
  draw();
  box.append(h('span', { class: 'label' }, '項目'),
    h('p', { class: 'muted small ri-note' }, isCoc ? '見出しと内容を1組ずつ。6版と7版で違うところは、それぞれの欄に書くと版の切り替えで出し分けられます。' : '見出しと内容を1組ずつ書きます。'),
    list,
    h('button', {
      class: 'btn small', type: 'button',
      onclick: () => {
        const items = itemsOf(current());
        const id = newItemId();
        const pos = Math.max(0, ...items.map(x => x.pos ?? 0)) + 10;
        savePath(TC, r.id, `items.${id}`, isCoc ? { k: '', v: '', v6: '', v7: '', pos } : { k: '', v: '', pos });
        draw();
        list.querySelector('.ri-row:last-child input')?.focus();
      },
    }, '＋ 項目を追加'));
  box.addEventListener('focusin', () => presence(true));
  box.addEventListener('focusout', () => setTimeout(() => {
    if (box.contains(document.activeElement)) return;
    presence(false);
    if (deferred) { deferred = false; if (JSON.stringify(itemsOf(current())) !== drawn) draw(); }
  }, 0));
  // 相手の編集が届いたとき：入力中なら、終わってから描き直す
  box._sync = () => {
    if (JSON.stringify(itemsOf(current())) === drawn) return;
    if (box.contains(document.activeElement)) { deferred = true; return; }
    draw();
  };
  return box;
}

function cardDetail(r) {
  const f = (path, label, type, opt) => field(TC, r, path, label, type, opt);
  if (!canEdit()) {
    const rows = ruleRows(r, 'all');
    return [h('section', { class: 'section wide', dataset: { keep: '1' } },
      h('div', { class: 'card-badges' }, h('span', { class: 'badge sys' }, SYS_LABEL[r.system] || r.system)),
      r.lead && h('p', { class: 'rule-lead muted' }, r.lead),
      rows.length ? h('dl', { class: 'rule-list' }, rows) : h('p', { class: 'muted small' }, '項目はまだありません。右上の「編集」から書き込めます。'))];
  }
  return [
    h('section', { class: 'section wide' }, h('h2', {}, `${SYS_LABEL[r.system] || ''} のルール`),
      f('title', 'タイトル', 'text', { ph: '例：判定のしかた', onInput: v => { $('#detail-title').textContent = v || '（無題のカード）'; } }),
      f('lead', 'ひとこと', 'text', { ph: '例：技能レベルの数だけD10を振る' }),
      itemsField(r)),
    historySection(TC, r, CARD_LABELS),
    h('div', { class: 'danger-zone wide' },
      h('button', { class: 'btn danger', type: 'button', onclick: () => deleteEntity(TC, r, cardTitle(r)) }, 'このカードをゴミ箱へ')),
  ];
}

views.rules = {
  render,
  refresh: () => { if (R.seg === 'original') refreshOriginal(); else { refreshCards(); R.drawSkills?.(); } },
  titleOf: r => (isSkillOpen() ? skillTitle(r) : isCardOpen() ? cardTitle(r) : ruleTitle(r)),
  detail: r => (isSkillOpen() ? skillDetail(r) : isCardOpen() ? cardDetail(r) : hrDetail(r)),
  menu: (r, o) => (isSkillOpen() ? skillMenu(r, o) : isCardOpen() ? cardMenu(r, o) : hrMenu(r, o)),
  add: () => (R.seg === 'original' ? addHouseRule() : addCard()),
  get addLabel() { return R.seg === 'original' ? 'ルールを追加' : 'カードを追加'; },
  canAdd: () => R.seg === 'original' || editable(),
};
