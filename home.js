// Main タブ：上にダッシュボード（ランダムセリフ・進行中のシナリオ・ピン留めメモ）、下にツールやドライブへのリンク集
import { h, toast, store, richText } from './util.js';
import { S, views, isEditor, kebab, moveInList, byPosition, queueSave, flushSaves, openModal, ask, openTrash, visOptions, find, openDetail } from './core.js';
import { resizeImage } from './character.js';
import { sessionColor } from './scenario.js';
import { openOthers, memoPinShared, memoPinMine, memoPinClass } from './others.js';
import { currentSlot, pickLine, poolNow, openLines, speechBubble } from './lines.js';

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
    return fold('g:' + c, 'tile link-group', [h('h2', {}, c), h('span', { class: 'muted small link-count' }, list.length)],
      h('ul', { class: 'link-list' }, list.map(l => linkItem(l, list))),
      isEditor() ? h('button', { class: 'link-add-row', type: 'button', onclick: () => editLink(null, c) }, `＋ ${c}に追加`) : null);
  }));
}

/* ---------- 開閉（右上の＋／－。開いているかどうかは端末ごとに覚える） ---------- */
const FOLD_KEY = 'homeFold';
const isClosed = id => !!store.get(FOLD_KEY, {})[id];
function fold(id, cls, head, ...body) {
  return h('details', {
    class: 'fold ' + cls, open: !isClosed(id),
    ontoggle: e => { const m = store.get(FOLD_KEY, {}); if (e.target.open) delete m[id]; else m[id] = 1; store.set(FOLD_KEY, m); },
  },
  h('summary', { class: 'tile-head' }, head),
  h('div', { class: 'fold-body' }, body));
}

/* ---------- 見出しつきのまとまり（Active Sessions／Pinned Notes／Links）。右上の＋／－で開け閉め ---------- */
function section(id, cls, title, extras, ...body) {
  const wrap = h('section', { class: `home-sec ${cls}` + (isClosed(id) ? ' closed' : '') });
  const bodyEl = h('div', { class: 'sec-body', hidden: isClosed(id) }, body);
  const btn = h('button', { class: 'sec-toggle', type: 'button', 'aria-expanded': String(!isClosed(id)), 'aria-label': `${title}を開く／閉じる` }, isClosed(id) ? '＋' : '－');
  btn.addEventListener('click', () => {
    const m = store.get(FOLD_KEY, {});
    const close = !m[id];
    if (close) m[id] = 1; else delete m[id];
    store.set(FOLD_KEY, m);
    wrap.classList.toggle('closed', close); bodyEl.hidden = close;
    btn.textContent = close ? '＋' : '－'; btn.setAttribute('aria-expanded', String(!close));
    fitSoon();
  });
  wrap.append(h('div', { class: 'home-head' }, h('h1', {}, title), extras, btn), bodyEl);
  return wrap;
}

/* ---------- ダッシュボード ---------- */
let lineId = null;   // いま出しているセリフ

// その時間帯のキャラのひとことを、吹き出しで（見出しは出さない）
function lineCard(fresh) {
  const pool = poolNow();
  if (fresh || !pool.some(l => l.id === lineId)) lineId = pickLine(lineId)?.id || null;
  const l = lineId && find('lines', lineId);
  const next = () => { lineId = pickLine(lineId)?.id || null; refresh(); };
  const menu = () => [{ label: 'セリフの一覧・追加', onClick: () => openLines(refresh) }];
  const slot = currentSlot();
  return h('div', { class: 'say-wrap' },
    l ? speechBubble(l, next)
      : h('div', { class: 'dash-empty' },
        h('span', { class: 'muted small' }, S.lines.length ? `${slot.label}（${slot.hours}）のセリフはまだありません` : 'セリフを登録すると、その時間帯のキャラのひとことが出ます'),
        h('button', { class: 'btn small', type: 'button', onclick: () => openLines(refresh) }, '＋ セリフを追加')),
    kebab(menu));
}

function liveSec() {
  const list = S.sessions.filter(s => s.status === '進行中').sort(byPosition);
  if (!list.length) return null;
  return section('sec:live', 'live-sec', 'Active Sessions', null,
    h('ul', { class: 'live-list' }, list.map(s => h('li', { class: 'live-row', style: { '--c': sessionColor(s) || 'var(--accent)' } },
      h('button', { class: 'live-main', type: 'button', onclick: () => openDetail('sessions', s.id) },
        h('b', { class: 'live-title' }, s.title || '（無題）'),
        h('span', { class: 'muted small live-meta' }, [s.system, s.kp && `KP：${s.kp}`].filter(Boolean).join('　'))),
      // ココフォリアの部屋へのボタンは ふみ・さよ にだけ（閲覧リンクの人には出さない）
      isEditor() && s.ccfolia_url ? h('a', { class: 'live-go', href: s.ccfolia_url, target: '_blank', rel: 'noopener noreferrer', title: 'ココフォリアの部屋を開く' }, '部屋') : null))));
}

function memoSec() {
  // 2人のピン留めと自分だけのピン留めを、それぞれ3件まで（両方付いているメモは「2人」のほうに1回だけ）
  const usable = S.memos.filter(m => !m.done && (m.body || '').trim()).sort(byPosition);
  const shared = usable.filter(memoPinShared);
  const mine = usable.filter(m => !memoPinShared(m) && memoPinMine(m));
  if (!shared.length && !mine.length) return null;
  const shown = [...shared.slice(0, 3), ...mine.slice(0, 3)];
  const rest = shared.length + mine.length - shown.length;
  return section('sec:memo', 'memo-sec', 'Pinned Notes', null,
    h('ul', { class: 'pm-list' }, shown.map(m => h('li', {},
      h('button', { class: `pm-item mc-${m.color || 'yellow'}${memoPinClass(m)}`, type: 'button', onclick: () => openOthers('memo') }, h('span', { class: 'pm-text' }, richText(m.body)))))),
    rest > 0 ? h('button', { class: 'pm-more muted small', type: 'button', onclick: () => openOthers('memo') }, `ほか ${rest} 件 →`) : null);
}

function dashboard(fresh) {
  // セリフとピン留めメモは ふみ・さよ だけ（閲覧リンクの人には出さない）
  const secs = [liveSec(), isEditor() && memoSec()].filter(Boolean);
  const parts = [isEditor() && lineCard(fresh), secs.length && h('div', { class: 'dash-row' + (secs.length > 1 ? ' pair' : '') }, secs)].filter(Boolean);
  return parts.length ? h('div', { class: 'dash' }, parts) : null;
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

function render(main, fresh = true) {
  const y = window.scrollY, inner = main.querySelector('.link-board')?.scrollTop || 0;
  main.replaceChildren(h('div', { class: 'home' },
    dashboard(fresh),
    section('sec:links', 'links-sec', 'Links',
      isEditor() ? h('span', { class: 'sec-actions' },
        h('button', { class: 'btn ghost small', type: 'button', onclick: () => openTrash(T, s => s.title || s.url, refresh) }, 'ゴミ箱'),
        h('button', { class: 'btn primary small', type: 'button', onclick: () => editLink(null) }, '＋ 追加')) : null,
      board())));
  fit();
  // 書き直しでスクロールの位置が戻らないように
  if (!fresh) { window.scrollTo(0, y); const b = main.querySelector('.link-board'); if (b) b.scrollTop = inner; }
}

/* ---------- 画面の高さ ----------
   ふだんは画面の高さに収め、リンク集の部分だけがスクロールする（0.2 からの作り）。
   開いたカードが増えてリンク集の場所が狭くなりすぎたときだけ、ページ全体をスクロールする形に切り替える */
const MIN_LINKS_REM = 12;
function fit() {
  const home = document.querySelector('#main .home');
  if (!home || S.tab !== 'main') { document.body.classList.remove('home-free'); return; }
  const wasFree = home.classList.contains('free');
  home.classList.remove('free');
  document.body.classList.remove('home-free');
  const board = home.querySelector('.link-board');
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 14;
  // リンク集が狭くなりすぎたとき、または（Links を閉じていても）開いたものが画面に入りきらないとき
  const tooSmall = (board && board.offsetParent && board.clientHeight < Math.min(board.scrollHeight, MIN_LINKS_REM * rem) - 1)
    || home.scrollHeight > home.clientHeight + 1;
  home.classList.toggle('free', !!tooSmall);
  document.body.classList.toggle('home-free', !!tooSmall);
  if (wasFree && !tooSmall) window.scrollTo(0, 0);
}
let fitTimer = 0;
const fitSoon = () => { cancelAnimationFrame(fitTimer); fitTimer = requestAnimationFrame(fit); };
window.addEventListener('resize', fitSoon);
// カードやグループを＋／－で開け閉めしたとき（toggle はバブリングしないので、取り込みで拾う）
document.addEventListener('toggle', e => { if (e.target.closest?.('#main .home')) fitSoon(); }, true);
document.fonts?.ready?.then(fitSoon);   // 文字の読み込みで高さが変わるため
// 開き直したとき（タブを開いたとき）だけ新しいセリフを選ぶ。保存や同時編集での書き直しでは、いまのセリフのまま
function refresh() { const m = document.getElementById('main'); if (m && S.tab === 'main') render(m, false); }

views.main = { render, refresh };
