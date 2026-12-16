// Character タブ：PC / NPC の一覧とプロフィール・キャラシ
import { h, $, fmtDate, store, toast, openState } from './util.js';
import { CONFIG } from './config.js';
import { customSections, openFieldManager } from './fields.js';
import { charSongsSection } from './songs.js';
import {
  S, views, isEditor, canEdit, find, memberColor, memberOptions, avatar, field, visibilityField, listField, viewValue,
  queueSave, openDetail, historySection, deleteEntity, openTrash, paintPresence, visLabel, chipsField,
  kebab, moveInList, byPosition, duplicate, openDrawer, topBar, updateTopBar, chooser, closeDrawer, openModal, genreBadge, help,
} from './core.js';

// クトゥルフ・エモクロアの欄の開け閉めは、キャラごとに端末で覚える（まだ開け閉めしていなければ、入力があるときだけ開く）
const sheetOpen = openState('charSheetOpen');
const KINDS = ['PC', 'NPC'];
const GENRES = () => CONFIG.genres || [];
const CHAR_STATUSES = ['存命', 'ロスト', '引退', '行方不明', '不明'];
const LABELS = {
  kind: '区分', genres: 'ジャンル', name: '名前', kana: '読み', owner: '担当PL', status: '状態', color: 'イメージカラー', avatar: '画像',
  age: '年齢', birth_year: '生年', birth_month: '誕生月', birth_day: '誕生日', gender: '性別', height: '身長', job: '職業',
  first_person: '一人称', nickname: '呼び名', appearance: '外見', personality: '性格', background: '経歴', likes: '好きなもの',
  dislikes: '苦手なもの', relations: '関係性', catchphrase: '代表的な台詞', charash_url: 'キャラッシュ', cs6_url: 'キャラクターシート 6版', cs7_url: 'キャラクターシート 7版', cs_diff_url: 'キャラクターシート 差分', other_url: 'キャラクターシート その他', base_date: '基準日', avatar_full: '画像（大）',
  tags: 'タグ', memo: 'メモ', coc: 'CoCキャラシ', emo: 'エモクロアキャラシ', extra: 'その他の項目', visibility: '公開範囲',
};

// 性別の選択肢（0.37〜プルダウン）。それまでに自由入力した値が選択肢にないときは、消えないよう選択肢に足す
const GENDERS = ['男性', '女性', 'その他', '不明'];
const genderOptions = cur => [{ value: '', label: '（未選択）' }, ...GENDERS, ...(cur && !GENDERS.includes(cur) ? [cur] : [])];

// キャラシの項目（必要に応じてここを書き換えれば画面も変わります）
const COC_STATS = [['STR', 'STR'], ['CON', 'CON'], ['POW', 'POW'], ['DEX', 'DEX'], ['APP', 'APP'], ['SIZ', 'SIZ'], ['INT', 'INT'], ['EDU', 'EDU']];
const COC_STATUS = [['hp', 'HP'], ['hp_max', 'HP最大'], ['mp', 'MP'], ['mp_max', 'MP最大'], ['san', 'SAN'], ['san_max', 'SAN最大'], ['luck', '幸運'], ['idea', 'アイデア'], ['know', '知識'], ['mythos', 'クトゥルフ神話']];
const EMO_STATS = [['body', '身体'], ['dex', '器用'], ['spirit', '精神'], ['senses', '五感'], ['intellect', '知力'], ['charm', '魅力'], ['social', '社会'], ['luck', '運勢']];
const EMO_STATUS = [['hp', 'HP'], ['hp_max', 'HP最大'], ['mp', 'MP'], ['mp_max', 'MP最大'], ['reso', '共鳴']];

const F = { q: '', kind: store.get('ckind', ''), genre: '', owner: '', status: '', sort: store.get('csort', 'kana') };
const T = 'characters';

export const charName = c => c?.name || '（名前未設定）';
export function appearancesOf(id) {
  return S.sessions.filter(s => (s.pc_ids || []).includes(id) || (s.npc_ids || []).includes(id))
    .sort((a, b) => (a.story_start || '9999').localeCompare(b.story_start || '9999'));
}
// 生年月日（年・月・日）と基準日がそろっていれば、基準日の時点の年齢を計算する
export function calcAge(c) {
  if (!c?.birth_year || !c.birth_month || !c.birth_day || !c.base_date) return null;
  const [y, m, d] = String(c.base_date).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  let a = y - c.birth_year;
  if (m < c.birth_month || (m === c.birth_month && d < c.birth_day)) a--;
  return a >= 0 ? a : null;
}
// 表示用の年齢：自動計算できればそれを、できなければ手入力の年齢
export function ageText(c) {
  const a = calcAge(c);
  if (a != null) return `${a}歳`;
  const t = String(c?.age ?? '').trim();
  return !t ? '' : /^\d+$/.test(t) ? `${t}歳` : t;
}
export function birthdayText(c) {
  if (!c.birth_month || !c.birth_day) return '';
  return `${c.birth_year ? c.birth_year + '年' : ''}${c.birth_month}月${c.birth_day}日`;
}

/* ---------------- 一覧 ---------------- */
const SORTS = [
  ['kana', '名前順'], ['updated', '更新が新しい順'], ['created', '登録が新しい順'], ['created_asc', '登録が古い順'],
  ['count', '登場が多い順'], ['manual', '手動（⋯ の ↑↓ で並べ替え）'],
];
function render(main) {
  main.replaceChildren(
    topBar({
      q: F.q, placeholder: '名前・読み・職業・タグで検索',
      onSearch: v => { F.q = v; refresh(); }, onMenu: openFilters, onClear: clearFilters,
    }),
    h('div', { class: 'seg-row' }, kindSwitch()),
    h('div', { id: 'cgrid', class: 'grid cgrid' }));
  refresh();
}

function clearFilters() { F.genre = F.owner = F.status = ''; refresh(); }
const activeFilters = () => [F.genre, F.owner && `担当 ${F.owner}`, F.status].filter(Boolean);

function openFilters() {
  const sel = (label, options, key) => {
    const s = h('select', { 'aria-label': label, onchange: () => { F[key] = s.value; refresh(); } },
      h('option', { value: '' }, 'すべて'), options.map(o => h('option', { value: o }, o)));
    s.value = F[key];
    return h('label', { class: 'field' }, h('span', { class: 'label' }, label), s);
  };
  const sortSel = h('select', { 'aria-label': '並び順', onchange: () => { F.sort = sortSel.value; store.set('csort', F.sort); refresh(); } },
    SORTS.map(([v, l]) => h('option', { value: v }, l)));
  sortSel.value = F.sort;
  openDrawer('Character の絞り込み',
    h('div', { class: 'drawer-sec' }, sel('ジャンル', GENRES(), 'genre'), sel('担当', S.members, 'owner'), sel('状態', CHAR_STATUSES, 'status')),
    h('div', { class: 'drawer-sec' }, h('label', { class: 'field' }, h('span', { class: 'label' }, '並び順'), sortSel)),
    isEditor() && h('div', { class: 'drawer-sec drawer-actions' },
      h('button', { class: 'btn small', type: 'button', onclick: () => { closeDrawer(); views.character.openFieldManager(F.kind || 'PC'); } }, '項目の設定'),
      h('button', { class: 'btn small', type: 'button', onclick: () => { closeDrawer(); openTrash(T, charName); } }, 'ゴミ箱')));
}

function filteredChars() {
  const q = F.q.trim().toLowerCase();
  const list = S.characters.filter(c =>
    (!F.kind || c.kind === F.kind) && (!F.genre || (c.genres || []).includes(F.genre)) && (!F.owner || c.owner === F.owner) && (!F.status || c.status === F.status) &&
    (!q || [c.name, c.kana, c.nickname, c.job, ...(c.tags || [])].join(' ').toLowerCase().includes(q)));
  const count = c => appearancesOf(c.id).length;
  if (F.sort === 'updated') list.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  else if (F.sort === 'count') list.sort((a, b) => count(b) - count(a));
  else if (F.sort === 'created') list.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  else if (F.sort === 'created_asc') list.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  else if (F.sort === 'manual') list.sort(byPosition);
  else list.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'PC' ? -1 : 1) || (a.kana || a.name).localeCompare(b.kana || b.name, 'ja'));
  return list;
}

function refresh() {
  const grid = $('#cgrid');
  if (!grid) return;
  const act = activeFilters();
  updateTopBar(act.length, act.length ? '絞り込み中：' + act.join('・') : '');
  const list = filteredChars();
  document.querySelector('.seg')?._redraw?.();
  grid.replaceChildren(...(list.length ? list.map(card)
    : [h('p', { class: 'muted empty' }, S.characters.length ? '条件に合うキャラクターがいません' : 'まだキャラクターがいません。右下の「＋」から追加できます。')]));
  paintPresence();
}

function move(c, dir) {
  if (F.sort !== 'manual') { F.sort = 'manual'; store.set('csort', 'manual'); toast('並び順を「手動」にしました'); }
  moveInList(T, filteredChars(), c.id, dir);
}

function menu(c, { inDetail } = {}) {
  const list = filteredChars();
  const i = list.findIndex(x => x.id === c.id);
  return [
    !inDetail && { label: '開く', onClick: () => openDetail(T, c.id) },
    !inDetail && { label: '編集', onClick: () => openDetail(T, c.id, { edit: true }) },
    !inDetail && { label: '↑ へ', onClick: () => move(c, -1), disabled: F.sort === 'manual' && i <= 0 },
    !inDetail && { label: '↓ へ', onClick: () => move(c, 1), disabled: F.sort === 'manual' && i >= list.length - 1 },
    { label: '年表で見る', onClick: () => views.events.focusChar?.(c.id) },
    { label: '複製', onClick: () => duplicate(T, c, x => ({ name: (x.name || '（名前未設定）') + '（コピー）', position: null })) },
    'sep',
    { label: 'ゴミ箱へ', danger: true, onClick: () => deleteEntity(T, c, charName(c)) },
  ];
}

function card(c) {
  const n = appearancesOf(c.id).length;
  const sub = [ageText(c), c.job].filter(Boolean).join('・');
  const bd = birthdayText(c);
  return h('article', {
    class: 'card ccard', tabindex: '0', role: 'button', dataset: { key: `${T}:${c.id}` }, style: { '--c': c.color || memberColor(c.owner) },
    onclick: () => openDetail(T, c.id), onkeydown: e => { if (e.key === 'Enter' && e.target === e.currentTarget) openDetail(T, c.id); },
  },
  kebab(() => menu(c)),
  avatar(c, 52),
  h('div', { class: 'ccard-body' },
    h('div', { class: 'card-badges' },
      h('span', { class: `badge ${c.kind === 'PC' ? 'pc' : 'npc'}` }, c.kind),
      c.owner && h('span', { class: 'badge kp', style: { '--c': memberColor(c.owner) } }, c.owner),
      c.status !== '存命' && h('span', { class: 'badge' }, c.status),
      (c.genres || []).map(g => genreBadge(g)),
      c.visibility !== 'all' && h('span', { class: 'badge lock' }, '🔒 ' + visLabel(c.visibility))),
    h('h3', { class: 'card-title' }, charName(c), c.kana && h('small', { class: 'kana' }, c.kana)),
    sub && h('div', { class: 'muted small' }, sub),
    h('div', { class: 'muted small' }, [bd && `🎂 ${bd.replace(/^\d+年/, '')}`, n ? `登場 ${n}シナリオ` : ''].filter(Boolean).join('　')),
    h('div', { class: 'card-presence' })));
}

// すべて / PC / NPC の切り替え
function kindSwitch() {
  const count = k => S.characters.filter(c => !k || c.kind === k).length;
  const wrap = h('div', { class: 'seg', role: 'group', 'aria-label': '区分' });
  const draw = () => wrap.replaceChildren(...[['', 'すべて'], ['PC', 'PC'], ['NPC', 'NPC']].map(([k, l]) =>
    h('button', {
      class: 'seg-btn' + (F.kind === k ? ' on' : ''), type: 'button', 'aria-pressed': String(F.kind === k),
      onclick: () => { F.kind = k; store.set('ckind', k); draw(); refresh(); },
    }, l, h('small', {}, count(k)))));
  draw();
  wrap._redraw = draw;
  return wrap;
}

function chooseNew() {
  chooser('新しく追加', [
    { label: 'PC', sub: '探索者・プレイヤーのキャラ', onClick: () => newChar('PC') },
    { label: 'NPC', sub: 'KPが動かすキャラ', onClick: () => newChar('NPC') },
  ]);
}

async function newChar(kind) {
  try {
    const c = await S.db.create(T, { kind, name: '', owner: kind === 'PC' ? S.me.name : '', genres: F.genre ? [F.genre] : [] });
    S.characters.push(c);
    refresh();
    openDetail(T, c.id, { edit: true });
    setTimeout(() => $('#f-name')?.focus(), 60);
  } catch (e) { toast('作成できませんでした：' + e.message); }
}

/* ---------------- 詳細 ---------------- */
function detail(c) {
  // 長い文章の欄は、太字・斜体・下線とURLのリンクが使える
  const f = (path, label, type, opt) => field(T, c, path, label, type, type === 'textarea' ? { ...opt, rich: true } : opt);
  // 年齢の自動計算の案内（編集画面）。相方が生年月日や基準日を変えたときも書き直す
  const ageHint = h('p', { class: 'muted small age-hint', dataset: { field: 'base_date' } });
  const drawAge = () => {
    const a = calcAge(find(T, c.id) || c);
    ageHint.textContent = a != null
      ? `生年月日と基準日から自動で計算：${a}歳（一覧と閲覧画面にはこちらが出ます）`
      : '生年・誕生月・誕生日と基準日がそろうと、基準日の時点の年齢が自動で計算されます。そろわないときは手入力の年齢が出ます。';
  };
  ageHint._sync = () => drawAge();
  drawAge();
  const stats = (prefix, defs) => h('div', { class: 'stat-grid' }, defs.map(([k, l]) => f(`${prefix}.${k}`, l, 'num', { cls: 'stat' })));
  return [
    h('section', { class: 'section' }, h('h2', {}, 'プロフィール'),
      h('div', { class: 'profile-top' }, avatarField(c),
        h('div', { class: 'profile-names' },
          f('name', '名前', 'text', { ph: '例：朝霧 灯', onInput: v => { $('#detail-title').textContent = v || '（名前未設定）'; } }),
          f('kana', '読み', 'text', { ph: 'ひらがな' }))),
      h('div', { class: 'two' }, f('kind', '区分', 'select', { options: KINDS }), f('owner', '担当PL', 'select', { options: memberOptions() })),
      chipsField(T, c, 'genres', 'ジャンル（複数可）', GENRES()),
      h('div', { class: 'two' }, f('status', '状態', 'select', { options: CHAR_STATUSES }), visibilityField(T, c)),
      canEdit()
        ? h('div', { class: 'three' }, f('birth_year', '生年（任意）', 'int', { ph: '1995', onInput: drawAge }), f('birth_month', '誕生月', 'int', { ph: '12', onInput: drawAge }), f('birth_day', '誕生日', 'int', { ph: '16', onInput: drawAge }))
        : viewValue('誕生日', birthdayText(c) || (c.birth_year ? `${c.birth_year}年` : '')),
      canEdit()
        ? [h('div', { class: 'two-wide' }, f('base_date', '基準日', 'date', { onInput: drawAge }), f('age', '年齢（手入力）', 'text')), ageHint]
        : h('div', { class: 'two' }, viewValue('年齢', ageText(c)), f('base_date', '基準日', 'date')),
      h('div', { class: 'two' }, f('color', 'イメージカラー', 'color')),
      h('div', { class: 'two' }, f('gender', '性別', 'select', { options: genderOptions(c.gender) }), f('height', '身長', 'text')),
      h('div', { class: 'two' }, f('job', '職業', 'text'), f('first_person', '一人称', 'text')),
      f('nickname', '呼び名・あだ名', 'text')),
    h('section', { class: 'section' }, h('h2', {}, '人物'),
      f('catchphrase', '代表的な台詞', 'textarea', { rows: 1 }),
      f('appearance', '外見', 'textarea'),
      f('personality', '性格', 'textarea'),
      f('background', '経歴', 'textarea', { rows: 3 }),
      h('div', { class: 'two' }, f('likes', '好きなもの', 'text'), f('dislikes', '苦手なもの', 'text')),
      f('relations', '関係性（他のPC/NPCとの）', 'textarea')),
    h('section', { class: 'section' }, h('h2', {}, 'キャラクターシート', canEdit() && help('技能値などの数値は、キャラクターシートのサイト側で管理します。ここにはリンクだけ置いておけば、二重に更新しなくて済みます。')),
      f('charash_url', 'キャラッシュ', 'url', { ph: 'https://charash.jp/…' }),
      f('cs6_url', '6版', 'url', { ph: 'https://…' }),
      f('cs7_url', '7版', 'url', { ph: 'https://…' }),
      f('cs_diff_url', '差分', 'url', { ph: 'https://…' }),
      f('other_url', 'その他', 'url', { ph: 'https://…' })),
    customWrap(c),
    appearancesSection(c),
    charSongsSection(c),
    h('section', { class: 'section' }, h('h2', {}, 'メモ'),
      f('tags', 'タグ', 'tags', { ph: '例：続投、探索者、エモクロア' }),
      f('memo', 'メモ', 'textarea', { rows: 3 })),
    h('details', { class: 'section wide sheet-sec coc', open: sheetOpen.get(c.id + ':coc', hasData(c.coc)), ontoggle: e => sheetOpen.set(c.id + ':coc', e.target.open) },
      h('summary', {}, h('span', {}, 'クトゥルフ神話TRPG'), h('span', { class: 'muted small' }, hasData(c.coc) ? '' : '未入力・タップで開く')),
      h('div', { class: 'two narrow' }, f('coc.edition', '版', 'select', { options: ['6版', '7版'] })),
      h('h3', { class: 'sub' }, '能力値'), stats('coc', COC_STATS),
      h('h3', { class: 'sub' }, 'ステータス'), stats('coc', COC_STATUS),
      h('div', { class: 'two-wide' },
        f('coc.madness', '狂気・後遺症', 'textarea'),
        f('coc.items', '所持品', 'textarea'),
        f('coc.artifacts', 'アーティファクト', 'textarea'),
        f('coc.spells', '呪文', 'textarea')),
      f('coc.notes', 'メモ', 'textarea')),
    h('details', { class: 'section wide sheet-sec emo', open: sheetOpen.get(c.id + ':emo', hasData(c.emo)), ontoggle: e => sheetOpen.set(c.id + ':emo', e.target.open) },
      h('summary', {}, h('span', {}, 'エモクロアTRPG'), h('span', { class: 'muted small' }, hasData(c.emo) ? '' : '未入力・タップで開く')),
      h('h3', { class: 'sub' }, '能力値'), stats('emo', EMO_STATS),
      h('h3', { class: 'sub' }, 'ステータス'), stats('emo', EMO_STATUS),
      h('div', { class: 'three' }, f('emo.emo_front', '感情（表）', 'text'), f('emo.emo_back', '感情（裏）', 'text'), f('emo.roots', 'ルーツ', 'text')),
      h('div', { class: 'two-wide' }, f('emo.items', '所持品', 'textarea'), f('emo.notes', 'メモ', 'textarea'))),
    canEdit() && historySection(T, c, LABELS),
    canEdit() && h('div', { class: 'danger-zone wide' },
      h('button', { class: 'btn danger', type: 'button', onclick: () => deleteEntity(T, c, charName(c)) }, 'このキャラクターをゴミ箱へ')),
  ];
}

// 自分たちで追加した項目
let manager = null;
function customWrap(c) {
  const wrap = h('div', { class: 'contents', id: 'custom-wrap' });
  const draw = () => {
    const cur = find(T, c.id) || c;
    wrap.replaceChildren(...customSections(cur, () => { manager = openFieldManager(cur.kind, () => refreshCustom(true)); }));
    wrap.querySelectorAll('textarea').forEach(el => { el.style.height = 'auto'; el.style.height = Math.max(el.scrollHeight + 2, 40) + 'px'; });
  };
  draw();
  wrap._redraw = draw;
  return wrap;
}
function refreshCustom(force) {
  const wrap = $('#custom-wrap');
  if (!wrap) return;
  if (!force && wrap.contains(document.activeElement)) return;
  wrap._redraw();
}

const hasData = o => !!o && Object.values(o).some(v => Array.isArray(v) ? v.length : v);

function appearancesSection(c) {
  const box = h('div', { class: 'appear-list', id: 'appearances' });
  const draw = () => {
    const list = appearancesOf(c.id);
    box.replaceChildren(...(list.length ? list.map(s => {
      const role = (s.pc_ids || []).includes(c.id) ? 'PC' : 'NPC';
      return h('button', { class: 'appear-row vkeep', type: 'button', onclick: () => openDetail('sessions', s.id) },
        h('span', { class: 'badge sys' }, s.system),
        h('span', { class: 'appear-title' }, s.title || '（無題）'),
        h('span', { class: 'muted small' }, [role, s.story_start && `物語 ${fmtDate(s.story_start)}`, s.status].filter(Boolean).join('・')));
    }) : [h('p', { class: 'muted small' }, 'まだありません。Scenario の「登場人物」で選ぶとここに出ます。')]));
  };
  draw();
  box._redraw = draw;
  return h('section', { class: 'section' }, h('h2', {}, '登場シナリオ（物語の時系列順）'), box);
}

function avatarField(c) {
  const ro = !canEdit();
  const box = h('div', { class: 'avatar-field vkeep', dataset: { field: 'avatar', type: 'avatar', key: 'avatar' } });
  let busy = false;
  const file = h('input', {
    type: 'file', accept: 'image/*', hidden: true,
    onchange: async () => {
      const f = file.files[0]; file.value = '';
      if (!f || busy) return;
      busy = true; draw();
      try {
        // 一覧用の小さい正方形（160px）と、拡大表示用（長い辺1080px）の2枚に圧縮してから保存
        const [thumb, full] = await Promise.all([resizeImage(f, 160, true), resizeImage(f, 1080, false)]);
        const [thumbUrl, fullUrl] = await Promise.all([S.db.uploadImage(thumb), S.db.uploadImage(full)]);
        queueSave(T, c.id, 'avatar', thumbUrl);
        queueSave(T, c.id, 'avatar_full', fullUrl);
        toast('画像を設定しました');
      } catch (e) {
        console.error(e);
        toast('画像を設定できませんでした：' + (e.message || '読み込みエラー'));
      } finally { busy = false; draw(); refresh(); }
    },
  });
  let drawn = null;
  const draw = () => {
    const cur = find(T, c.id) || c;
    drawn = cur.avatar || '';
    const pic = h('button', {
      class: 'avatar-btn', type: 'button', 'aria-label': '画像を大きく表示', disabled: !cur.avatar,
      onclick: () => showImage(cur),
    }, avatar(cur, 84));
    box.replaceChildren(pic, ...(ro ? [] : [h('div', { class: 'avatar-actions' },
      h('button', { class: 'btn small', type: 'button', disabled: busy, onclick: () => file.click() },
        busy ? '処理中…' : cur.avatar ? '画像を変更' : '画像を設定'),
      cur.avatar && !busy && h('button', {
        class: 'btn ghost small', type: 'button',
        onclick: () => { queueSave(T, c.id, 'avatar', ''); queueSave(T, c.id, 'avatar_full', ''); draw(); },
      }, '外す'),
      file)]));
  };
  draw();
  box._sync = nv => { if (!busy && (nv || '') !== drawn) draw(); };
  return box;
}

function showImage(c) {
  const src = c.avatar_full || c.avatar;
  if (!src) return;
  openModal(charName(c), h('img', { class: 'big-pic', src, alt: charName(c), decoding: 'async' }));
}

// 画像を縮小・圧縮する（JPEG）。square=true なら正方形に切り抜く（縦長の絵は少し上寄りで切る）
export function resizeImage(file, max, square) {
  return new Promise((resolve, reject) => {
    if (file.type && !file.type.startsWith('image/')) { reject(new Error('画像ファイルを選んでください')); return; }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const w = img.naturalWidth, hgt = img.naturalHeight;
      if (!w || !hgt) { reject(new Error('画像を読めません')); return; }
      let sx = 0, sy = 0, sw = w, sh = hgt, dw, dh;
      if (square) {
        const s = Math.min(w, hgt);
        sx = (w - s) / 2;
        sy = hgt > w ? Math.min((hgt - s) * 0.12, hgt - s) : 0;
        sw = sh = s;
        dw = dh = Math.min(max, s);
      } else {
        const k = Math.min(1, max / Math.max(w, hgt));
        dw = Math.round(w * k); dh = Math.round(hgt * k);
      }
      const cv = document.createElement('canvas');
      cv.width = dw; cv.height = dh;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, dw, dh);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
      cv.toBlob(b => (b ? resolve(b) : reject(new Error('画像を変換できません'))), 'image/jpeg', square ? 0.85 : 0.8);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('この画像形式は読めません（JPEG・PNGで試してください）')); };
    img.src = url;
  });
}

views.character = {
  render, refresh, titleOf: charName, detail, add: chooseNew, addLabel: 'PC・NPCを追加', newChar, menu,
  refreshAppearances: () => $('#appearances')?._redraw?.(),
  refreshCustom: () => refreshCustom(false),
  redrawManager: () => { if (manager?.isOpen()) manager.redraw(); },
  openFieldManager: kind => { manager = openFieldManager(kind, () => refreshCustom(true)); },
};
