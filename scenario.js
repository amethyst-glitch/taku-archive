// Scenario タブ：卓組みボード
import { h, $, fmtDate, fmtDateTime, fmtSize, store, toast } from './util.js';
import { CONFIG } from './config.js';
import {
  S, views, STATUSES, isEditor, canEdit, find, memberColor, memberOptions, avatar, field, visibilityField, datesField,
  pickerField, openDetail, historySection, deleteEntity, openTrash, paintPresence, visLabel, ask, autoGrow, setSaveStatus,
  kebab, moveInList, byPosition, duplicate, openDrawer, topBar, updateTopBar, chooser, setTab, pickColor, openColorSettings, closeDrawer,
} from './core.js';

export const SYSTEMS = ['エモクロア', 'CoC6版', 'CoC7版', 'その他'];
export const STATUS_CLASS = { 予定: 'plan', 進行中: 'live', 通過: 'done', 中断: 'stop' };
const QUOTE_KINDS = ['名台詞', '名場面', '感想', 'メモ'];
const LABELS = {
  title: 'タイトル', system: 'システム', status: '状態', kp: 'KP', ccfolia_url: 'ココフォリアURL',
  source_url: 'シナリオ元URL', author: '作者', duration: '所要時間', play_dates: '通過日',
  story_start: '物語上の日付（開始）', story_end: '物語上の日付（終了）', story_note: '日付メモ',
  pc_ids: 'PC', npc_ids: 'NPC', handouts: 'HO', entities: '怪異・神話生物', ending: 'エンド・真相',
  outcome: '結果', growth: '成長・獲得', tags: 'タグ', memo: 'メモ', visibility: '公開範囲', color: '色',
};
const T = 'sessions';
const F = { q: '', status: '', kp: '', system: '', genre: '', sort: store.get('sort', 'updated') };
const openId = () => (S.open?.table === T ? S.open.id : null);
export const titleOf = s => s.title || '（無題）';

export function playText(dates) {
  const d = [...(dates || [])].filter(Boolean).sort();
  if (!d.length) return '';
  if (d.length === 1) return fmtDate(d[0]);
  return `${fmtDate(d[0])}〜${fmtDate(d.at(-1))}（${d.length}日）`;
}
function storyText(s) {
  const a = s.story_start ? fmtDate(s.story_start) : '';
  const b = s.story_end && s.story_end !== s.story_start ? fmtDate(s.story_end) : '';
  return [a && b ? `${a}〜${b}` : a, s.story_note].filter(Boolean).join(' ');
}
const names = ids => (ids || []).map(id => find('characters', id)?.name).filter(Boolean);
// ジャンル：Events と同じく、登場PC/NPCのジャンルか、ジャンル名と同じタグで判定する
const genresOf = s => [...new Set([...(s.pc_ids || []), ...(s.npc_ids || [])].flatMap(id => find('characters', id)?.genres || []))];
// このシナリオの色（シナリオの色 → タグの色 → 登場キャラのジャンルの色）
export const sessionColor = s => pickColor(s.color, s.tags || [], genresOf(s));
function hasGenre(s, g) {
  if ((s.tags || []).includes(g)) return true;
  return [...(s.pc_ids || []), ...(s.npc_ids || [])].some(id => (find('characters', id)?.genres || []).includes(g));
}

/* ---------------- 一覧 ---------------- */
const SORTS = [
  ['updated', '更新が新しい順'], ['created', '登録が新しい順'], ['created_asc', '登録が古い順'],
  ['played', '通過日が新しい順'], ['story', '物語の時系列順'], ['manual', '手動（⋯ の ↑↓ で並べ替え）'],
];
function render(main) {
  main.replaceChildren(
    topBar({
      q: F.q, placeholder: 'タイトル・PC・タグなどで検索',
      onSearch: v => { F.q = v; refresh(); }, onMenu: openFilters, onClear: clearFilters,
    }),
    h('div', { id: 'grid', class: 'grid' }));
  refresh();
}

function clearFilters() { F.status = F.kp = F.system = F.genre = ''; refresh(); }
function activeFilters() {
  return [F.status && F.status, F.kp && `KP ${F.kp}`, F.system && F.system, F.genre && F.genre].filter(Boolean);
}

function openFilters() {
  const sel = (label, options, key) => {
    const s = h('select', { 'aria-label': label, onchange: () => { F[key] = s.value; refresh(); } },
      h('option', { value: '' }, 'すべて'), options.map(o => h('option', { value: o }, o)));
    s.value = F[key];
    return h('label', { class: 'field' }, h('span', { class: 'label' }, label), s);
  };
  const sortSel = h('select', { 'aria-label': '並び順', onchange: () => { F.sort = sortSel.value; store.set('sort', F.sort); refresh(); } },
    SORTS.map(([v, l]) => h('option', { value: v }, l)));
  sortSel.value = F.sort;
  openDrawer('Scenario の絞り込み',
    h('div', { class: 'drawer-sec' }, sel('状態', STATUSES, 'status'), sel('KP', S.members, 'kp'), sel('システム', SYSTEMS, 'system'), sel('ジャンル', CONFIG.genres || [], 'genre')),
    h('div', { class: 'drawer-sec' }, h('label', { class: 'field' }, h('span', { class: 'label' }, '並び順'), sortSel)),
    isEditor() && h('div', { class: 'drawer-sec drawer-actions' },
      h('button', { class: 'btn small', type: 'button', onclick: () => { closeDrawer(); openColorSettings(); } }, '色の設定'),
      h('button', { class: 'btn small', type: 'button', onclick: () => openTrash(T, titleOf) }, 'ゴミ箱')));
}

function filteredSessions() {
  const q = F.q.trim().toLowerCase();
  const list = S.sessions.filter(s =>
    (!F.status || s.status === F.status) && (!F.kp || s.kp === F.kp) && (!F.system || s.system === F.system) && (!F.genre || hasGenre(s, F.genre)) &&
    (!q || [s.title, s.author, s.memo, s.story_note, ...names(s.pc_ids), ...names(s.npc_ids), ...(s.tags || [])].join(' ').toLowerCase().includes(q)));
  const lastPlay = s => [...(s.play_dates || [])].sort().at(-1) || '';
  if (F.sort === 'played') list.sort((a, b) => lastPlay(b).localeCompare(lastPlay(a)));
  else if (F.sort === 'story') list.sort((a, b) => (a.story_start || '9999').localeCompare(b.story_start || '9999'));
  else if (F.sort === 'created') list.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  else if (F.sort === 'created_asc') list.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  else if (F.sort === 'manual') list.sort(byPosition);
  else list.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  return list;
}

function refresh() {
  const grid = $('#grid');
  if (!grid) return;
  const act = activeFilters();
  updateTopBar(act.length, act.length ? '絞り込み中：' + act.join('・') : '');
  const list = filteredSessions();
  grid.replaceChildren(...(list.length ? list.map(card)
    : [h('p', { class: 'muted empty' }, S.sessions.length ? '条件に合うシナリオがありません' : 'まだシナリオがありません。右下の「＋」から追加できます。')]));
  paintPresence();
}

function move(s, dir) {
  if (F.sort !== 'manual') { F.sort = 'manual'; store.set('sort', 'manual'); toast('並び順を「手動」にしました'); }
  moveInList(T, filteredSessions(), s.id, dir);
}

function menu(s, { inDetail } = {}) {
  const list = filteredSessions();
  const i = list.findIndex(x => x.id === s.id);
  return [
    !inDetail && { label: '開く', onClick: () => openDetail(T, s.id) },
    !inDetail && { label: '編集', onClick: () => openDetail(T, s.id, { edit: true }) },
    !inDetail && { label: '↑ へ', onClick: () => move(s, -1), disabled: F.sort === 'manual' && i <= 0 },
    !inDetail && { label: '↓ へ', onClick: () => move(s, 1), disabled: F.sort === 'manual' && i >= list.length - 1 },
    s.story_start && { label: '年表で見る', onClick: () => views.events.showOnCalendar?.(s.story_start) },
    { label: '複製', onClick: () => duplicate(T, s, c => ({ title: (c.title || '（無題）') + '（コピー）', status: '予定', play_dates: [], position: null })) },
    'sep',
    { label: 'ゴミ箱へ', danger: true, onClick: () => deleteEntity(T, s, titleOf(s)) },
  ];
}

function newSession() {
  const make = system => async () => {
    try {
      const s = await S.db.create(T, { title: '', kp: S.me.name, status: '予定', system });
      S.sessions.push(s);
      refresh();
      openDetail(T, s.id, { edit: true });
      setTimeout(() => $('#f-title')?.focus(), 60);
    } catch (e) { toast('作成できませんでした：' + e.message); }
  };
  chooser('新しいシナリオ', [
    { label: 'Emoklore', sub: 'エモクロアTRPG', onClick: make('エモクロア') },
    { label: 'CoC', sub: 'クトゥルフ神話TRPG', onClick: make('CoC6版'),
      extra: [{ label: '6版', onClick: make('CoC6版') }, { label: '7版', onClick: make('CoC7版') }] },
  ]);
}

function card(s) {
  const pt = playText(s.play_dates), st = storyText(s);
  const pcs = (s.pc_ids || []).map(id => find('characters', id)).filter(Boolean);
  const col = sessionColor(s);
  return h('article', {
    class: 'card' + (col ? ' colored' : ''), tabindex: '0', role: 'button', dataset: { key: `${T}:${s.id}` }, style: col ? { '--c': col } : null,
    onclick: () => openDetail(T, s.id), onkeydown: e => { if (e.key === 'Enter' && e.target === e.currentTarget) openDetail(T, s.id); },
  },
  kebab(() => menu(s)),
  h('div', { class: 'card-badges' },
    h('span', { class: 'badge sys' }, s.system),
    h('span', { class: `badge st-${STATUS_CLASS[s.status] || 'plan'}` }, s.status),
    s.kp && h('span', { class: 'badge kp', style: { '--c': memberColor(s.kp) } }, 'KP ' + s.kp),
    s.visibility !== 'all' && h('span', { class: 'badge lock' }, '🔒 ' + visLabel(s.visibility))),
  h('h3', { class: 'card-title' }, titleOf(s)),
  (pt || st) && h('dl', { class: 'card-meta' },
    pt && [h('dt', {}, '通過'), h('dd', {}, pt)],
    st && [h('dt', {}, '物語'), h('dd', {}, st)]),
  pcs.length > 0 && h('div', { class: 'chips' }, pcs.map(c => h('span', { class: 'pchip static' }, avatar(c, 20), c.name || '（名前未設定）'))),
  (s.tags || []).length > 0 && h('div', { class: 'chips' }, s.tags.map(t => h('span', { class: 'chip tag' }, '#' + t))),
  h('div', { class: 'card-presence' }));
}

/* ---------------- 詳細 ---------------- */
function detail(s) {
  const f = (path, label, type, opt) => field(T, s, path, label, type, opt);
  return [
    h('section', { class: 'section' }, h('h2', {}, '基本情報'),
      f('title', 'タイトル', 'text', { ph: 'シナリオタイトル', onInput: v => { $('#detail-title').textContent = v || '（無題）'; } }),
      h('div', { class: 'two' }, f('system', 'システム', 'select', { options: SYSTEMS }), f('status', '状態', 'select', { options: STATUSES })),
      h('div', { class: 'two' }, f('kp', 'KP', 'select', { options: memberOptions() }), visibilityField(T, s)),
      h('div', { class: 'two' }, f('author', '作者', 'text'), f('duration', '所要時間', 'text', { ph: '例：約6時間' })),
      h('div', { class: 'two' }, f('color', '色（年表・カレンダー・カード）', 'color'))),
    h('section', { class: 'section' }, h('h2', {}, '登場人物'),
      pickerField(T, s, 'pc_ids', 'PC', 'PC'),
      pickerField(T, s, 'npc_ids', 'NPC', 'NPC'),
      f('handouts', 'HO（ハンドアウト）', 'textarea')),
    h('section', { class: 'section' }, h('h2', {}, '日付'),
      datesField(T, s, 'play_dates', '通過日（複数日OK）'),
      h('div', { class: 'two' }, f('story_start', '物語上の日付（開始）', 'date'), f('story_end', '物語上の日付（終了）', 'date')),
      f('story_note', '日付メモ', 'text', { ph: '例：1999年夏頃／春休み中' })),
    h('section', { class: 'section' }, h('h2', {}, 'リンク'),
      f('ccfolia_url', 'ココフォリア部屋', 'url', { ph: 'https://ccfolia.com/rooms/…' }),
      f('source_url', 'シナリオ元（BOOTH・ふせったー等）', 'url', { ph: 'https://…' })),
    h('section', { class: 'section' }, h('h2', {}, '結果・記録'),
      f('outcome', '結果（生還・ロスト・関係の変化など）', 'textarea'),
      f('growth', '成長・獲得したもの（技能・AF・SAN/共鳴の変化）', 'textarea'),
      f('tags', 'タグ', 'tags', { ph: '例：タイマン、秘匿HOあり、続編あり' }),
      f('memo', 'メモ', 'textarea', { rows: 3 })),
    h('details', { class: 'section spoiler' },
      h('summary', {}, h('span', {}, 'ネタバレ'), h('span', { class: 'muted small' }, 'タップで表示')),
      f('entities', '怪異・神話生物', 'textarea'),
      f('ending', 'エンド名・真相', 'textarea')),
    isEditor() && filesSection(s),
    quotesSection(s),
    canEdit() && historySection(T, s, LABELS),
    canEdit() && h('div', { class: 'danger-zone wide' },
      h('button', { class: 'btn danger', type: 'button', onclick: () => deleteEntity(T, s, titleOf(s)) }, 'このシナリオをゴミ箱へ')),
  ];
}

/* ---------------- ログファイル ---------------- */
function filesSection(s) {
  const box = h('div', { id: 'files', class: 'files' }, h('p', { class: 'muted small' }, '読み込み中…'));
  const input = h('input', {
    type: 'file', multiple: true, hidden: true,
    onchange: async () => {
      const files = [...input.files]; input.value = '';
      for (const f of files) {
        if (f.size > 50 * 1024 * 1024) { toast(`${f.name} は50MBを超えています`); continue; }
        try { toast(`${f.name} をアップロード中…`); await S.db.uploadFile(s.id, f); }
        catch (e) { toast('アップロード失敗：' + e.message); }
      }
      refreshFiles(); toast('アップロードしました');
    },
  });
  setTimeout(refreshFiles, 0);
  return h('section', { class: 'section', dataset: { keep: '1' } }, h('h2', {}, 'セッションログ・ファイル'), box,
    canEdit() && h('div', { class: 'row-actions' }, h('button', { class: 'btn small', type: 'button', onclick: () => input.click() }, '＋ ファイルを追加'), input),
    canEdit() && h('p', { class: 'muted small' }, 'ココフォリアの「ログ出力」で保存したHTMLなど。1ファイル50MBまで。編集者のみ閲覧できます。'));
}

async function refreshFiles() {
  const box = $('#files');
  const sid = openId();
  if (!box || !sid) return;
  let list;
  try { list = await S.db.listFiles(sid); } catch (e) { box.replaceChildren(h('p', { class: 'error' }, e.message)); return; }
  if (sid !== openId()) return;
  box.replaceChildren(...(list.length ? list.map(f => h('div', { class: 'file-row' },
    h('button', { class: 'linklike', type: 'button', onclick: () => openFile(f) }, f.name),
    h('span', { class: 'muted small' }, [fmtSize(f.size), f.uploaded_by, fmtDateTime(f.created_at)].filter(Boolean).join('・')),
    canEdit() && h('button', {
      class: 'btn ghost small', type: 'button', 'aria-label': '一覧から外す',
      onclick: async () => { if (await ask(`${f.name} を一覧から外しますか？（履歴から戻せます）`)) { await S.db.deleteFile(f.id); refreshFiles(); } },
    }, '×'))) : [h('p', { class: 'muted small' }, 'まだありません')]));
}

async function openFile(f) {
  const w = window.open('', '_blank');
  try {
    const url = await S.db.fileUrl(f);
    if (w) w.location.href = url; else location.href = url;
  } catch (e) { w?.close(); toast('開けませんでした：' + e.message); }
}

/* ---------------- 名台詞・名場面 ---------------- */
const pendingQ = {};
const quoteTimers = {};

function quotesSection(s) {
  setTimeout(refreshQuotes, 0);
  return h('section', { class: 'section wide', dataset: { keep: '1' } }, h('h2', {}, '名台詞・名場面・感想'),
    h('div', { id: 'quotes', class: 'quotes' }, h('p', { class: 'muted small' }, '読み込み中…')),
    canEdit() && h('div', { class: 'row-actions' }, QUOTE_KINDS.map(k =>
      h('button', { class: 'btn small', type: 'button', onclick: () => addQuote(s.id, k) }, '＋ ' + k))));
}

async function refreshQuotes() {
  const box = $('#quotes');
  const sid = openId();
  if (!box || !sid) return;
  let list;
  try { list = await S.db.listQuotes(sid); } catch (e) { box.replaceChildren(h('p', { class: 'error' }, e.message)); return; }
  if (sid !== openId()) return;
  box.querySelectorAll(':scope > p').forEach(p => p.remove());
  const existing = new Map([...box.children].map(c => [c.dataset.id, c]));
  const ids = new Set(list.map(q => q.id));
  const busy = el => el.contains(document.activeElement);
  for (const [id, el] of existing) if (!ids.has(id) && !busy(el)) el.remove();
  for (const q of list) {
    const old = existing.get(q.id);
    if (old) { if (!busy(old) && !pendingQ[q.id]) old.replaceWith(quoteCard(q)); }
    else box.append(quoteCard(q));
  }
  if (!box.children.length) box.append(h('p', { class: 'muted small' }, 'まだありません'));
  box.querySelectorAll('textarea').forEach(autoGrow);
}

async function addQuote(sid, kind) {
  try {
    const q = await S.db.addQuote(sid, { kind });
    await refreshQuotes();
    $(`.quote[data-id="${q.id}"] textarea`)?.focus();
  } catch (e) { toast('追加できませんでした：' + e.message); }
}

function queueQuote(id, key, v) {
  (pendingQ[id] ||= {})[key] = v;
  setSaveStatus('saving');
  clearTimeout(quoteTimers[id]);
  quoteTimers[id] = setTimeout(async () => {
    const patch = pendingQ[id]; delete pendingQ[id];
    try { await S.db.updateQuote(id, patch); setSaveStatus('saved'); }
    catch { pendingQ[id] = { ...patch, ...(pendingQ[id] || {}) }; setSaveStatus('error'); }
  }, 700);
}

function quoteCard(q) {
  const kindCls = 'k' + Math.max(0, QUOTE_KINDS.indexOf(q.kind));
  const likes = q.likes || [];
  const likeBtn = h('button', {
    class: 'like' + (likes.includes(S.me.name) ? ' on' : ''), type: 'button', disabled: !isEditor(),
    'aria-label': 'いいね', title: likes.join('・'),
    onclick: async () => {
      const next = likes.includes(S.me.name) ? likes.filter(n => n !== S.me.name) : [...likes, S.me.name];
      try {
        await S.db.updateQuote(q.id, { likes: next }); q.likes = next;
        const n = quoteCard(q); likeBtn.closest('.quote').replaceWith(n); n.querySelectorAll('textarea').forEach(autoGrow);
      } catch (e) { toast(e.message); }
    },
  }, '♥ ' + likes.length);

  if (!canEdit()) {
    return h('div', { class: `quote ${kindCls}`, dataset: { id: q.id } },
      h('div', { class: 'quote-head' }, h('span', { class: 'qkind' }, q.kind), q.speaker && h('b', {}, q.speaker), h('span', { class: 'spacer' }), likeBtn),
      h('p', { class: 'qbody' }, q.body), q.comment && h('p', { class: 'qcomment' }, q.comment));
  }
  const kindSel = h('select', {
    class: 'qkind-sel', 'aria-label': '種類',
    onchange: () => { queueQuote(q.id, 'kind', kindSel.value); kindSel.closest('.quote').className = `quote k${QUOTE_KINDS.indexOf(kindSel.value)}`; },
  }, QUOTE_KINDS.map(k => h('option', { value: k }, k)));
  kindSel.value = QUOTE_KINDS.includes(q.kind) ? q.kind : '名台詞';
  const ta = (key, ph, cls) => {
    const t = h('textarea', { class: cls, rows: 1, placeholder: ph, oninput: () => { autoGrow(t); queueQuote(q.id, key, t.value); } });
    t.value = q[key] || '';
    return t;
  };
  const speaker = h('input', { class: 'qspeaker', placeholder: '発言者', list: 'speaker-list', oninput: () => queueQuote(q.id, 'speaker', speaker.value) });
  speaker.value = q.speaker || '';
  return h('div', { class: `quote ${kindCls}`, dataset: { id: q.id } },
    h('div', { class: 'quote-head' }, kindSel, speaker, likeBtn,
      h('button', {
        class: 'btn ghost small', type: 'button', 'aria-label': '削除',
        onclick: async () => { if (await ask('削除しますか？（履歴から戻せます）')) { await S.db.deleteQuote(q.id); refreshQuotes(); } },
      }, '×')),
    ta('body', '台詞・場面の内容', 'qbody'),
    ta('comment', 'ひとこと・感想', 'qcomment'),
    h('div', { class: 'muted small' }, [q.created_by, fmtDateTime(q.created_at)].filter(Boolean).join('・')));
}

// 発言者の入力候補（登場PC/NPCの名前）
function speakerList(s) {
  return h('datalist', { id: 'speaker-list' }, [...names(s.pc_ids), ...names(s.npc_ids)].map(n => h('option', { value: n })));
}

views.scenario = {
  render, refresh, titleOf, add: newSession, addLabel: '新しいシナリオ', menu,
  detail: s => [...detail(s), speakerList(s)],
  onChild(table, nw, old) {
    const sid = nw?.session_id || old?.session_id;
    if (!openId() || (sid && sid !== openId())) return;
    if (table === 'quotes') refreshQuotes();
    if (table === 'session_files') refreshFiles();
  },
  refreshQuotes,
};
