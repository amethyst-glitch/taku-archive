// Main タブ：ツールやドライブへのリンク集（タップでそのまま開く）＋ほかのタブへの近道
import { h, toast } from './util.js';
import { S, views, setTab, isEditor, kebab, moveInList, byPosition, queueSave, flushSaves, openModal, ask, openTrash, visOptions } from './core.js';

const T = 'links';
const PRESET = ['ツール', 'Googleドライブ', 'セッション', 'キャラシ', '資料', 'その他'];

const categories = () => {
  const used = [...new Set(S.links.map(l => l.category || 'その他'))];
  return [...PRESET.filter(c => used.includes(c)), ...used.filter(c => !PRESET.includes(c)).sort()];
};
const inCat = c => S.links.filter(l => (l.category || 'その他') === c).sort(byPosition);
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const normUrl = u => { u = u.trim(); return !u || /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : 'https://' + u; };

// ドメインごとに色が決まる丸いアイコン（外部サービスに問い合わせない）
function badge(l) {
  const d = host(l.url);
  let n = 0; for (const ch of d) n = (n * 31 + ch.charCodeAt(0)) % 360;
  const label = d.includes('drive.google') ? '▲' : (l.title || d || '?').trim().charAt(0).toUpperCase();
  return h('span', { class: 'link-ico', style: { '--hue': n }, 'aria-hidden': 'true' }, label);
}

function linkItem(l, list) {
  const i = list.findIndex(x => x.id === l.id);
  const menu = () => [
    { label: '編集', onClick: () => editLink(l) },
    { label: '↑ へ', disabled: i <= 0, onClick: () => { moveInList(T, list, l.id, -1); refresh(); } },
    { label: '↓ へ', disabled: i >= list.length - 1, onClick: () => { moveInList(T, list, l.id, 1); refresh(); } },
    { label: 'URLをコピー', onClick: () => navigator.clipboard?.writeText(l.url).then(() => toast('コピーしました'), () => toast(l.url)) },
    'sep',
    { label: 'ゴミ箱へ', danger: true, onClick: () => removeLink(l) },
  ];
  const vis = l.visibility && l.visibility !== 'all';
  return h('li', { class: 'link-row' },
    h('a', { class: 'link-item', href: l.url || '#', target: '_blank', rel: 'noopener noreferrer', onclick: e => { if (!l.url) { e.preventDefault(); editLink(l); } } },
      badge(l),
      h('span', { class: 'link-text' },
        h('b', { class: 'link-title' }, l.title || host(l.url) || '（無題）', vis && h('span', { class: 'link-vis' }, '🔒')),
        h('span', { class: 'link-sub' }, l.note || host(l.url)))),
    kebab(menu));
}

function board() {
  const cats = categories();
  if (!cats.length) {
    return h('div', { class: 'link-empty' },
      h('p', {}, 'ツールや Google ドライブのリンクをここにまとめられます'),
      isEditor() ? h('button', { class: 'btn primary', type: 'button', onclick: () => editLink(null) }, '＋ リンクを追加') : null);
  }
  return h('div', { class: 'link-board' }, cats.map(c => {
    const list = inCat(c);
    return h('section', { class: 'tile link-group' },
      h('div', { class: 'tile-head' }, h('h2', {}, c), h('span', { class: 'muted small link-count' }, list.length),
        isEditor() ? h('button', { class: 'link-add', type: 'button', 'aria-label': `${c}にリンクを追加`, onclick: () => editLink(null, c) }, '＋') : null),
      h('ul', { class: 'link-list' }, list.map(l => linkItem(l, list))));
  }));
}

function navTile() {
  const go = (t, label, note) => h('button', { class: 'mini-tab', type: 'button', onclick: () => setTab(t) }, h('b', {}, label), h('span', { class: 'muted' }, note));
  return h('nav', { class: 'tile t-links', 'aria-label': 'その他のタブ' },
    go('rules', 'Rules', `ルール・技能${S.house_rules.length ? `／独自 ${S.house_rules.length}件` : ''}`),
    go('events', 'Events', `年表 ${S.events.length + S.sessions.filter(s => s.story_start).length}件`),
    go('others', 'Others', othersNote()));
}

function othersNote() {
  const unread = S.messages.filter(m => m.author !== S.me.name && !(m.read_by || []).includes(S.me.name)).length;
  const memos = S.memos.filter(m => !m.done).length;
  return [unread && `未読 ${unread}件`, memos && `メモ ${memos}件`].filter(Boolean).join('・') || 'メッセージ・メモ';
}

/* ---------- 追加・編集 ---------- */
function editLink(l, cat) {
  const isNew = !l;
  const cur = l || { title: '', url: '', category: cat || categories()[0] || 'ツール', note: '', visibility: 'all' };
  const inp = (label, key, attrs = {}) => {
    const el = h('input', { ...attrs, value: cur[key] || '', id: `lk-${key}` });
    return [h('label', { class: 'lk-field' }, h('span', {}, label), el), el];
  };
  const [fTitle, title] = inp('名前', 'title', { placeholder: '例：ココフォリアログ（Raw）' });
  const [fUrl, url] = inp('URL', 'url', { type: 'url', inputmode: 'url', placeholder: 'https://…', autocapitalize: 'off' });
  const [fCat, category] = inp('グループ', 'category', { list: 'lk-cats', placeholder: 'ツール／Googleドライブ など' });
  const [fNote, note] = inp('ひとこと（任意）', 'note', { placeholder: '例：未編集データ' });
  const vis = h('select', { id: 'lk-vis' }, visOptions().map(o => h('option', { value: o.value, selected: (cur.visibility || 'all') === o.value }, o.label)));
  const cats = h('datalist', { id: 'lk-cats' }, [...new Set([...PRESET, ...categories()])].map(c => h('option', { value: c })));
  const save = async () => {
    const v = {
      title: title.value.trim(), url: normUrl(url.value), category: category.value.trim() || 'その他',
      note: note.value.trim(), visibility: vis.value,
    };
    if (!v.url) { toast('URL を入れてください'); url.focus(); return; }
    try {
      if (isNew) {
        const max = Math.max(0, ...inCat(v.category).map(x => x.position ?? 0));
        S.links.push(await S.db.create(T, { ...v, position: max + 10 }));
      } else {
        for (const [k, x] of Object.entries(v)) if ((l[k] ?? '') !== x) queueSave(T, l.id, k, x);
        await flushSaves();
        if (!['all', 'members', S.me.name].includes(v.visibility)) S.links = S.links.filter(x => x.id !== l.id);
      }
      close(); refresh();
    } catch (e) { toast('保存できませんでした：' + e.message); }
  };
  const close = openModal(isNew ? 'リンクを追加' : 'リンクを編集',
    h('form', { class: 'lk-form', novalidate: true, onsubmit: e => { e.preventDefault(); save(); } },
      fTitle, fUrl, fCat, cats, fNote,
      h('label', { class: 'lk-field' }, h('span', {}, '見える人'), vis),
      h('div', { class: 'row-actions end' },
        !isNew && h('button', { class: 'btn ghost danger', type: 'button', onclick: () => { close(); removeLink(l); } }, 'ゴミ箱へ'),
        h('button', { class: 'btn primary', type: 'submit' }, isNew ? '追加' : '保存'))));
  setTimeout(() => (isNew ? url : title).focus(), 50);
}

async function removeLink(l) {
  if (!(await ask(`「${l.title || host(l.url)}」をゴミ箱に移しますか？`, 'ゴミ箱へ'))) return;
  try {
    await S.db.remove(T, l.id);
    S.links = S.links.filter(x => x.id !== l.id);
    refresh(); toast('ゴミ箱に移しました');
  } catch (e) { toast('削除できませんでした：' + e.message); }
}

function render(main) {
  main.replaceChildren(h('div', { class: 'home' },
    h('div', { class: 'home-head' }, h('h1', {}, 'Links'),
      isEditor() ? [
        h('button', { class: 'btn ghost small', type: 'button', onclick: () => openTrash(T, s => s.title || s.url, refresh) }, 'ゴミ箱'),
        h('button', { class: 'btn primary small', type: 'button', onclick: () => editLink(null) }, '＋ 追加'),
      ] : null),
    board(), navTile()));
}
function refresh() { const m = document.getElementById('main'); if (m && S.tab === 'main') render(m); }

views.main = { render, refresh };
