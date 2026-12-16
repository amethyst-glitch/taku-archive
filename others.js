// Others タブ：更新ログ／ふみ⇄さよのメッセージ／今後の展開メモ
import { h, $, store, toast, fmtDateTime, richText, plainText } from './util.js';
import { richArea } from './rich.js';
import {
  S, views, isEditor, find, memberColor, openDetail, openMenu, kebab, ask, queueSave, autoGrow,
  updateFab, byPosition, moveInList, flushSaves, TAB_OF, setTab, help,
} from './core.js';
import { CHANGELOG } from './changelog.js';
import { renderSongs, drawSongs, editSong } from './songs.js';

const SEGS = [['update', 'Update'], ['message', 'Message'], ['memo', 'Memo'], ['songs', 'Songs']];
const VIEWER_SEGS = ['update', 'songs'];   // 閲覧リンクの人に見せるもの
const MEMO_COLORS = [['yellow', 'きいろ'], ['pink', 'ピンク'], ['blue', 'みずいろ'], ['green', 'みどり'], ['purple', 'むらさき']];
const O = { seg: store.get('othersSeg', 'message'), showDone: false, editing: null };

// ほかのタブから、Others の中の画面（Memo など）を指定して開く
export function openOthers(seg) {
  if (!SEGS.some(([id]) => id === seg)) return;
  O.seg = seg; store.set('othersSeg', seg);
  setTab('others');
}

/* ---------------- 未読バッジ ---------------- */
export const unreadCount = () => isEditor()
  ? S.messages.filter(m => m.author !== S.me.name && !(m.read_by || []).includes(S.me.name)).length : 0;

export function paintUnread() {
  const n = unreadCount();
  const tab = document.querySelector('.tab[data-tab=others]');
  if (tab) {
    let b = tab.querySelector('.tab-badge');
    if (!b) { b = h('span', { class: 'tab-badge' }); tab.append(b); }
    b.textContent = n > 9 ? '9+' : String(n);
    b.hidden = !n;
  }
  const segB = document.querySelector('.others-seg [data-seg=message] .seg-badge');
  if (segB) { segB.textContent = n; segB.hidden = !n; }
  paintAppBadge(n);
}

// ホーム画面のアプリのアイコンに、未読メッセージの数を出す（対応している端末だけ。アプリを開いている間に更新）
function paintAppBadge(n) {
  if (!isEditor() || !('setAppBadge' in navigator)) return;
  (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
}
const badgeAsk = () => isEditor() && 'setAppBadge' in navigator && typeof Notification !== 'undefined' && Notification.permission === 'default';
function badgeNotice() {
  if (!badgeAsk()) return null;
  const box = h('div', { class: 'badge-ask' },
    h('span', { class: 'small' }, 'ホーム画面のアイコンに未読の数を出せます（端末によっては通知の許可が必要です）'),
    h('button', {
      class: 'btn small', type: 'button',
      onclick: async () => {
        try { await Notification.requestPermission(); } catch { /* 対応していない端末 */ }
        box.remove(); paintUnread();
      },
    }, '許可する'));
  return box;
}

/* ---------------- 画面 ---------------- */
function render(main) {
  if (!isEditor() && !VIEWER_SEGS.includes(O.seg)) O.seg = 'update';
  const segs = isEditor() ? SEGS : SEGS.filter(([id]) => VIEWER_SEGS.includes(id));
  const seg = h('div', { class: 'seg seg-wide others-seg', role: 'tablist', 'aria-label': 'Others の種類' },
    segs.map(([id, label]) => h('button', {
      class: 'seg-btn' + (O.seg === id ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(O.seg === id), dataset: { seg: id },
      onclick: () => { O.seg = id; store.set('othersSeg', id); render(main); updateFab(); },
    }, label, id === 'message' ? h('span', { class: 'seg-badge', hidden: true }) : null)));
  const body = h('div', { id: 'others-body' });
  main.replaceChildren(h('div', { class: 'rules-seg' }, seg), body);
  if (O.seg === 'update') renderUpdate(body);
  else if (O.seg === 'message') renderMessages(body);
  else if (O.seg === 'songs') renderSongs(body);
  else renderMemos(body);
  paintUnread();
}

function refresh() {
  const body = $('#others-body');
  if (!body) return;
  if (O.seg === 'memo' && $('#memos')?.contains(document.activeElement)) return;
  if (O.seg === 'message') drawMessages();
  else if (O.seg === 'memo') drawMemos();
  else if (O.seg === 'update') drawActivity();
  else if (O.seg === 'songs') drawSongs();
  paintUnread();
}

/* ================= Update ================= */
const TABLE_LABEL = {
  sessions: 'シナリオ', characters: 'キャラ', events: '出来事', house_rules: 'ルール', rule_cards: 'ルールの要点', skill_rows: '技能', quotes: '名台詞',
  session_files: 'ファイル', custom_fields: '追加項目', memos: 'メモ', links: 'リンク', songs: 'イメージソング', lines: 'セリフ',
};
const OP_LABEL = { INSERT: '追加', UPDATE: '編集', DELETE: '削除' };
function nameOfSnap(t, s) {
  if (!s) return '';
  if (t === 'characters') return s.name || '（名前未設定）';
  if (t === 'quotes') return `「${plainText(s.body).slice(0, 24)}」`;
  if (t === 'session_files') return s.name || '';
  if (t === 'custom_fields') return s.label || '';
  if (t === 'memos') return plainText(s.body).slice(0, 24);
  if (t === 'lines') return `「${(s.body || '').slice(0, 24)}」`;
  if (t === 'skill_rows') return s.name || s.note || s.v6 || s.v7 || '（無題の技能）';
  return s.title || '（無題）';
}

function renderUpdate(box) {
  box.replaceChildren(h('div', { class: 'upd-grid' },
    isEditor() && h('section', { class: 'upd-sec' }, h('h2', {}, '最近の更新', help('2人がこのアプリで追加・編集したものです（同じ人の5分以内の編集は1件にまとめています）。右の × で1件ずつ削除できます。')),
      h('ol', { id: 'activity', class: 'activity' }, h('li', { class: 'muted small' }, '読み込み中…'))),
    h('section', { class: 'upd-sec' }, h('h2', {}, 'アプリの更新履歴'),
      h('ol', { class: 'changelog' }, CHANGELOG.map(c => h('li', {},
        h('div', { class: 'cl-head' }, h('span', { class: 'cl-ver' }, 'v' + c.ver), h('b', {}, c.title), h('span', { class: 'muted small' }, c.date.replace(/-/g, '/'))),
        h('ul', {}, c.items.map(i => h('li', {}, i)))))))));
  drawActivity();
}

async function drawActivity() {
  const box = $('#activity');
  if (!box) return;
  let list;
  try { list = await S.db.recentHistory(40); } catch (e) { box.replaceChildren(h('li', { class: 'error small' }, e.message)); return; }
  list = list.filter(e => TABLE_LABEL[e.table_name]);
  box.replaceChildren(...(list.length ? list.map(e => {
    const t = e.table_name;
    const target = TAB_OF[t] && e.op !== 'DELETE' && find(t, e.row_id);
    const parent = !target && (t === 'quotes' || t === 'session_files') && find('sessions', e.snapshot?.session_id);
    const open = target ? () => openDetail(t, e.row_id) : parent ? () => openDetail('sessions', parent.id) : null;
    return h('li', { class: 'act' + (open ? ' link' : ''), dataset: { hid: e.id }, onclick: open, tabindex: open ? '0' : null, onkeydown: open ? ev => { if (ev.key === 'Enter' && ev.target === ev.currentTarget) open(); } : null },
      h('button', {
        class: 'act-del', type: 'button', 'aria-label': 'このログを削除',
        onclick: ev => { ev.stopPropagation(); removeLog(e); },
      }, '×'),
      h('span', { class: 'act-dot', style: { '--c': memberColor(e.changed_by) } }),
      h('span', { class: 'act-main' },
        h('span', {}, h('b', { class: 'who', style: { '--c': memberColor(e.changed_by) } }, e.changed_by || '？'), ' が',
          h('span', { class: 'badge' }, TABLE_LABEL[t] || t), ' ', h('b', {}, nameOfSnap(t, e.snapshot)), ' を', OP_LABEL[e.op] || e.op),
        h('span', { class: 'muted small' }, fmtDateTime(e.changed_at), parent ? `（『${parent.title || '（無題）'}』）` : '')));
  }) : [h('li', { class: 'muted small' }, 'まだ更新はありません')]));
}

async function removeLog(e) {
  if (!(await ask('このログを削除しますか？\n（このログの時点に「元に戻す」ことはできなくなります。データそのものは消えません）', '削除'))) return;
  try {
    await S.db.deleteHistory(e.id);
    document.querySelector(`.act[data-hid="${e.id}"]`)?.remove();
    toast('ログを削除しました');
  } catch (err) { toast('削除できませんでした：' + err.message); }
}

/* ================= Message ================= */
function renderMessages(box) {
  const ta = h('textarea', {
    id: 'msg-input', rows: 1, placeholder: `${S.members.find(m => m !== S.me.name) || '相方'}へのメッセージ`,
    oninput: () => autoGrow(ta),
    onkeydown: e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } },
  });
  const send = async () => {
    const body = ta.value.trim();
    if (!body) return;
    ta.value = ''; autoGrow(ta);
    try {
      const m = await S.db.create('messages', { body, author: S.me.name, read_by: [S.me.name] });
      if (!S.messages.some(x => x.id === m.id)) S.messages.push(m);
      drawMessages(true);
    } catch (e) { ta.value = body; toast('送れませんでした：' + e.message); }
  };
  box.replaceChildren(
    badgeNotice() || '',   // 案内を出さないとき null のまま渡すと「null」と表示されるため
    h('div', { id: 'pinned', class: 'pinned' }),
    h('div', { id: 'msgs', class: 'msgs' }),
    h('form', { class: 'composer', onsubmit: e => { e.preventDefault(); send(); } },
      ta, h('button', { class: 'btn primary', type: 'submit', 'aria-label': '送信' }, '送信')));
  drawMessages(true);
}

function drawMessages(scrollToEnd) {
  const box = $('#msgs');
  if (!box) return;
  const list = [...S.messages].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  let lastDay = '';
  const nodes = [];
  for (const m of list) {
    const day = fmtDateTime(m.created_at).split(' ')[0];
    if (day !== lastDay) { nodes.push(h('div', { class: 'msg-day' }, day)); lastDay = day; }
    nodes.push(bubble(m));
  }
  box.replaceChildren(...(nodes.length ? nodes : [h('p', { class: 'muted small empty' }, 'まだメッセージはありません。下の欄から送ってみましょう。')]));
  const pins = list.filter(m => m.pinned);
  $('#pinned').replaceChildren(...(pins.length ? [h('div', { class: 'pin-head muted small' }, '📌 ピン留め'),
    ...pins.map(m => h('button', { class: 'pin-item', type: 'button', onclick: () => document.querySelector(`.bubble[data-id="${m.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }) },
      h('b', { class: 'who', style: { '--c': memberColor(m.author) } }, m.author), ' ', m.body.slice(0, 60)))] : []));
  if (scrollToEnd) requestAnimationFrame(() => box.lastElementChild?.scrollIntoView({ block: 'end' }));
  markRead();
}

function bubble(m) {
  const mine = m.author === S.me.name;
  const likes = m.likes || [];
  const read = mine && (m.read_by || []).some(n => n !== S.me.name);
  return h('div', { class: 'bubble' + (mine ? ' mine' : ''), dataset: { id: m.id }, style: { '--c': memberColor(m.author) } },
    !mine && h('span', { class: 'b-author' }, m.author),
    h('div', { class: 'b-body' + (m.pinned ? ' pinned-b' : '') }, richText(m.body, { format: false }),
      h('button', {
        class: 'b-menu', type: 'button', 'aria-label': 'メッセージの操作',
        onclick: e => openMenu(e.currentTarget, [
          { label: m.pinned ? 'ピン留めを外す' : 'ピン留め', onClick: () => { queueSave('messages', m.id, 'pinned', !m.pinned); drawMessages(); } },
          { label: likes.includes(S.me.name) ? 'いいねを外す' : 'いいね', onClick: () => toggleLike(m) },
          { label: 'コピー', onClick: async () => { try { await navigator.clipboard.writeText(m.body); toast('コピーしました'); } catch { toast('コピーできませんでした'); } } },
          mine && 'sep',
          mine && { label: '削除', danger: true, onClick: () => removeMsg(m) },
        ]),
      }, '⋯')),
    h('span', { class: 'b-meta muted' },
      likes.length ? h('button', { class: 'b-like', type: 'button', onclick: () => toggleLike(m) }, '♥ ' + likes.length) : null,
      fmtDateTime(m.created_at).split(' ')[1], read ? ' 既読' : ''));
}

function toggleLike(m) {
  const likes = m.likes || [];
  queueSave('messages', m.id, 'likes', likes.includes(S.me.name) ? likes.filter(n => n !== S.me.name) : [...likes, S.me.name]);
  drawMessages();
}

async function removeMsg(m) {
  if (!(await ask('このメッセージを削除しますか？', '削除'))) return;
  try {
    await S.db.remove('messages', m.id);
    S.messages = S.messages.filter(x => x.id !== m.id);
    drawMessages();
  } catch (e) { toast('削除できませんでした：' + e.message); }
}

function markRead() {
  if (O.seg !== 'message' || S.tab !== 'others' || document.hidden || !isEditor()) return;
  let changed = false;
  for (const m of S.messages) {
    if (m.author !== S.me.name && !(m.read_by || []).includes(S.me.name)) {
      queueSave('messages', m.id, 'read_by', [...(m.read_by || []), S.me.name]);
      changed = true;
    }
  }
  if (changed) { paintUnread(); flushSaves(); }
}

/* ================= Memo ================= */
function renderMemos(box) {
  box.replaceChildren(
    h('div', { class: 'memo-bar' },
      help('今後の展開やちょっとした思いつきのメモ。済んだら「済」にしておくと下にたたまれます。ピン留めは2種類あり、「2人」は相方の画面にも出て実線の枠、「自分だけ」は相方の画面には影響せず点線の枠で囲まれます。⋯ の「自分だけに見せる」か、編集中のチェックで、相方には見えない自分だけのメモにできます。', 'メモについて'),
      h('label', { class: 'fm-check' }, h('input', { type: 'checkbox', checked: O.showDone, onchange: e => { O.showDone = e.target.checked; drawMemos(); } }), '済んだメモも表示')),
    h('div', { id: 'memos', class: 'memo-grid' }));
  drawMemos();
}

// メモのピン留めは2種類（0.35〜）。アイコンは出さず、メモの枠で見分ける
//   2人：pinned（相方の画面にも出る）→ 実線の枠 ／ 自分だけ：pinned_by に自分の名前（相方には影響しない）→ 点線の枠
// SQL（0.35）をまだ実行していない（pinned_by の列がない）ときは、自分だけのピン留めは出さない
const canPinMine = m => Array.isArray(m.pinned_by);
export const memoPinShared = m => !!m.pinned;
export const memoPinMine = m => canPinMine(m) && m.pinned_by.includes(S.me.name);
export const memoPinClass = m => (memoPinShared(m) ? ' pin-shared' : '') + (memoPinMine(m) ? ' pin-mine' : '');
function toggleMemoPinMine(m) {
  const by = m.pinned_by;
  queueSave('memos', m.id, 'pinned_by', by.includes(S.me.name) ? by.filter(n => n !== S.me.name) : [...by, S.me.name]);
}
// 公開範囲（0.36〜）：members＝2人、自分の名前＝自分だけ（相方からは DB の段階で見えない）
// SQL（0.36）をまだ実行していない（visibility の列がない）ときは、選べないようにする
// 相方が書いたメモを、相方から見えなくしてしまわないよう、切り替えられるのは自分が書いたメモだけ
const canPrivate = m => typeof m.visibility === 'string' && m.author === S.me.name;
const memoPrivate = m => typeof m.visibility === 'string' && m.visibility === S.me.name;
function toggleMemoPrivate(m) { queueSave('memos', m.id, 'visibility', memoPrivate(m) ? 'members' : S.me.name); }
// 並び：2人のピン留め → 自分だけのピン留め → そのほか
const pinRank = m => memoPinShared(m) ? 2 : memoPinMine(m) ? 1 : 0;
const memoList = () => [...S.memos].sort((a, b) => (pinRank(b) - pinRank(a)) || byPosition(a, b));

function drawMemos() {
  const box = $('#memos');
  if (!box) return;
  const all = memoList();
  const open = all.filter(m => !m.done);
  const done = all.filter(m => m.done);
  box.replaceChildren(
    ...(open.length ? open.map(memoCard) : [h('p', { class: 'muted small empty' }, 'メモはありません。右下の「＋」から追加できます。')]),
    ...(done.length ? [h('div', { class: 'memo-done-head muted small' }, `済 ${done.length}件`, !O.showDone ? '（「済んだメモも表示」で見られます）' : '')] : []),
    ...(O.showDone ? done.map(memoCard) : []));
  box.querySelectorAll('textarea').forEach(autoGrow);
}

function memoCard(m) {
  const editing = O.editing === m.id;
  const list = memoList().filter(x => !x.done);
  const i = list.findIndex(x => x.id === m.id);
  const menu = () => [
    { label: '編集', onClick: () => { O.editing = m.id; drawMemos(); setTimeout(() => $(`.memo[data-id="${m.id}"] .rich-ed`)?.focusEnd(), 30); } },
    { label: m.done ? '未完了に戻す' : '済にする', onClick: () => { queueSave('memos', m.id, 'done', !m.done); drawMemos(); } },
    { label: memoPinShared(m) ? 'ピン留め（2人）を外す' : 'ピン留め（2人）', onClick: () => { queueSave('memos', m.id, 'pinned', !m.pinned); drawMemos(); } },
    canPinMine(m) && { label: memoPinMine(m) ? 'ピン留め（自分だけ）を外す' : 'ピン留め（自分だけ）', onClick: () => { toggleMemoPinMine(m); drawMemos(); } },
    canPrivate(m) && { label: memoPrivate(m) ? '2人に見せる' : '自分だけに見せる', onClick: () => { toggleMemoPrivate(m); drawMemos(); } },
    !m.done && { label: '↑ へ', disabled: i <= 0, onClick: () => { moveInList('memos', list, m.id, -1); drawMemos(); } },
    !m.done && { label: '↓ へ', disabled: i >= list.length - 1, onClick: () => { moveInList('memos', list, m.id, 1); drawMemos(); } },
    'sep',
    { label: '削除', danger: true, onClick: () => removeMemo(m) },
  ];
  const meta = h('div', { class: 'memo-meta muted small' },
    h('span', { class: 'who', style: { '--c': memberColor(m.author) } }, m.author || ''), ' ', fmtDateTime(m.updated_at || m.created_at),
    memoPrivate(m) && h('span', { class: 'memo-vis' }, '自分だけ'));
  if (editing) {
    const ta = richArea({ rows: 3, placeholder: 'メモを書く', value: m.body || '', onInput: v => queueSave('memos', m.id, 'body', v) });
    return h('div', { class: `memo c-${m.color || 'yellow'} editing`, dataset: { id: m.id } },
      ta,
      h('div', { class: 'memo-colors', role: 'group', 'aria-label': '色' }, MEMO_COLORS.map(([c, l]) => h('button', {
        class: `mc c-${c}` + ((m.color || 'yellow') === c ? ' on' : ''), type: 'button', 'aria-label': l, title: l,
        onclick: () => { queueSave('memos', m.id, 'color', c); drawMemos(); setTimeout(() => $(`.memo[data-id="${m.id}"] .rich-ed`)?.focusEnd(), 30); },
      }))),
      canPrivate(m) && h('label', { class: 'fm-check memo-vis-check' },
        h('input', { type: 'checkbox', checked: memoPrivate(m), onchange: e => { queueSave('memos', m.id, 'visibility', e.target.checked ? S.me.name : 'members'); } }),
        '自分だけに見せる（相方には見えない）'),
      h('div', { class: 'row-actions end' }, h('button', { class: 'btn small primary', type: 'button', onclick: () => { O.editing = null; flushSaves(); drawMemos(); } }, '完了')));
  }
  return h('div', {
    class: `memo c-${m.color || 'yellow'}${m.done ? ' done' : ''}${memoPinClass(m)}`, dataset: { id: m.id },
    ondblclick: () => { O.editing = m.id; drawMemos(); setTimeout(() => $(`.memo[data-id="${m.id}"] .rich-ed`)?.focusEnd(), 30); },
  },
  kebab(menu),
  h('button', {
    class: 'memo-check', type: 'button', 'aria-pressed': String(!!m.done), 'aria-label': m.done ? '未完了に戻す' : '済にする',
    onclick: () => { queueSave('memos', m.id, 'done', !m.done); drawMemos(); },
  }, m.done ? '✓' : ''),
  h('p', { class: 'memo-body' }, m.body ? richText(m.body) : h('span', { class: 'muted' }, '（空のメモ）')),
  meta);
}

async function addMemo() {
  try {
    const min = Math.min(10, ...S.memos.map(x => x.position ?? 10));
    const m = await S.db.create('memos', { body: '', color: 'yellow', author: S.me.name, position: min - 10 });
    S.memos.push(m);
    O.editing = m.id;
    drawMemos();
    setTimeout(() => $(`.memo[data-id="${m.id}"] .rich-ed`)?.focusEnd(), 30);
  } catch (e) { toast('追加できませんでした：' + e.message); }
}

async function removeMemo(m) {
  if (!(await ask('このメモを削除しますか？', '削除'))) return;
  try {
    await S.db.remove('memos', m.id);
    S.memos = S.memos.filter(x => x.id !== m.id);
    drawMemos();
  } catch (e) { toast('削除できませんでした：' + e.message); }
}

views.others = {
  render, refresh, add: () => (O.seg === 'songs' ? editSong(null) : addMemo()),
  get addLabel() { return O.seg === 'songs' ? '曲を追加' : 'メモを追加'; }, canAdd: () => O.seg === 'memo' || O.seg === 'songs',
  isMessages: () => O.seg === 'message', drawMessages, markRead,
};
