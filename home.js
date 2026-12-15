// Main タブ：ツールやドライブへのリンク集（タップでそのまま開く）
import { h, toast } from './util.js';
import { S, views, isEditor, kebab, moveInList, byPosition, queueSave, flushSaves, openModal, ask, openTrash, visOptions } from './core.js';
import { resizeImage } from './character.js';

const T = 'links';
const PRESET = ['ツール', 'Googleドライブ', 'セッション', 'キャラシ', '資料', 'その他'];

const categories = () => {
  const used = [...new Set(S.links.map(l => l.category || 'その他'))];
  return [...PRESET.filter(c => used.includes(c)), ...used.filter(c => !PRESET.includes(c)).sort()];
};
const inCat = c => S.links.filter(l => (l.category || 'その他') === c).sort(byPosition);
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const normUrl = u => { u = u.trim(); return !u || /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : 'https://' + u; };

// アイコン：自分たちで設定した画像があればそれを、なければドメインごとに色が決まる丸（外部サービスには問い合わせない）
function badge(l) {
  if (l.icon) {
    const img = h('img', { class: 'link-ico img', src: l.icon, alt: '', loading: 'lazy', decoding: 'async' });
    img.addEventListener('error', () => img.replaceWith(letterBadge(l)), { once: true });
    return img;
  }
  return letterBadge(l);
}
function letterBadge(l) {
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

/* ---------- 追加・編集 ---------- */
function editLink(l, cat) {
  const isNew = !l;
  const cur = l || { title: '', url: '', category: cat || categories()[0] || 'ツール', note: '', visibility: 'all', icon: '' };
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
  // アイコン画像：画像を選ぶ（小さく圧縮して保存）か、画像のURLを入れる
  let icon = cur.icon || '';
  let busy = false;
  const iconUrl = h('input', { id: 'lk-icon', type: 'url', inputmode: 'url', placeholder: '画像のURL（任意）', autocapitalize: 'off', value: icon,
    oninput: e => { icon = e.target.value.trim(); drawIcon(); } });
  const preview = h('span', { class: 'lk-icon-preview' });
  const file = h('input', {
    type: 'file', accept: 'image/*', hidden: true,
    onchange: async () => {
      const f = file.files[0]; file.value = '';
      if (!f || busy) return;
      busy = true; pickBtn.textContent = '処理中…'; pickBtn.disabled = true;
      try {
        icon = await S.db.uploadImage(await resizeImage(f, 128, true));
        iconUrl.value = icon; drawIcon();
      } catch (e) { toast('画像を設定できませんでした：' + (e.message || '読み込みエラー')); }
      finally { busy = false; pickBtn.textContent = '画像を選ぶ'; pickBtn.disabled = false; }
    },
  });
  const pickBtn = h('button', { class: 'btn small', type: 'button', onclick: () => file.click() }, '画像を選ぶ');
  const clearBtn = h('button', { class: 'btn ghost small', type: 'button', onclick: () => { icon = ''; iconUrl.value = ''; drawIcon(); } }, '外す');
  const drawIcon = () => {
    preview.replaceChildren(badge({ ...cur, title: title.value, url: url.value, icon }));
    clearBtn.hidden = !icon;
  };
  title.addEventListener('input', drawIcon); url.addEventListener('input', drawIcon);
  drawIcon();
  const fIcon = h('div', { class: 'lk-field' }, h('span', {}, 'アイコン'),
    h('div', { class: 'lk-icon-row' }, preview, pickBtn, clearBtn, file), iconUrl);
  const save = async () => {
    const v = {
      title: title.value.trim(), url: normUrl(url.value), category: category.value.trim() || 'その他',
      note: note.value.trim(), visibility: vis.value, icon,
    };
    if (busy) { toast('画像を処理中です。少し待ってから保存してください'); return; }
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
      fTitle, fUrl, fCat, cats, fNote, fIcon,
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
    board()));
}
function refresh() { const m = document.getElementById('main'); if (m && S.tab === 'main') render(m); }

views.main = { render, refresh };
