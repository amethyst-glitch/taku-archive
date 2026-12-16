// 起動・ヘッダー・下部タブ・リアルタイム反映
import { CONFIG } from './config.js';
import { createDB } from './db.js';
import { h, store, toast } from './util.js';
import {
  S, views, FONT_SIZES, isEditor, memberColor, renderTab, setTab, route, renderDetail, refreshList, syncDetail,
  flushSaves, hasPending, pendingFor, closeDetail, paintPresence, reloadTable, copyShareLink, ask,
  closeMenu, closeDrawer, drawerOpen, openMenu,
} from './core.js';
import './home.js';
import './scenario.js';
import './character.js';
import './events.js';
import './rules.js';
import { paintUnread } from './others.js';
import { refreshSongViews } from './songs.js';

const TABS = [
  { id: 'main', label: 'Main', icon: '<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/><path d="M10 20v-5h4v5"/>' },
  { id: 'scenario', label: 'Scenario', icon: '<path d="M5 4h14v16H5z"/><path d="M5 9h14M10 9v11"/>' },
  { id: 'rules', label: 'Rules', icon: '<path d="M5 4h10a4 4 0 0 1 4 4v12H9a4 4 0 0 1-4-4z"/><path d="M9 8h6M9 12h6"/>' },
  { id: 'character', label: 'Character', icon: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6"/>' },
  { id: 'events', label: 'Events', icon: '<path d="M12 3v18"/><circle cx="12" cy="7" r="2"/><circle cx="12" cy="14" r="2"/><path d="M14 7h5M5 14h5"/>' },
  { id: 'others', label: 'Others', icon: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7"/>' },
];

/* ---------------- 色の着せ替え（端末ごとに覚える） ----------------
   色の中身は style.css の :root[data-theme="…"]。最初の読み込みでちらつかないよう、index.html でも先に data-theme を付けている */
const THEMES = [
  { id: 'lavender', label: 'ラベンダー', dot: '#9a7fd6' },
  { id: 'pink', label: 'ピンク', dot: '#CA495C' },
  { id: 'pistachio', label: 'ピスタチオ', dot: '#548235' },
  { id: 'charcoal', label: 'チャコール', dot: '#4E454A' },
  { id: 'aqua', label: '水色', dot: '#467F81' },
];
const DEFAULT_THEME = 'lavender';
const curTheme = () => { const t = store.get('theme', DEFAULT_THEME); return THEMES.some(x => x.id === t) ? t : DEFAULT_THEME; };
function applyTheme() {
  const t = curTheme();
  if (t === DEFAULT_THEME) delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  // ブラウザの上の帯（スマホのアドレスバーなど）の色も、いまの背景に合わせる
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (bg) document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', bg));
}
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
window.addEventListener('load', applyTheme);   // style.css を読み終えてから、上の帯の色をもう一度合わせる

main().catch(err => {
  console.error(err);
  document.body.replaceChildren(h('main', { class: 'login' }, h('h1', {}, CONFIG.appName),
    h('p', { class: 'error' }, '読み込みに失敗しました：' + err.message)));
});

async function main() {
  applyFontSize();
  applyTheme();
  S.db = await createDB();
  S.me = await S.db.init();
  if (S.me.role === 'none') return renderLogin();
  if (S.me.role === 'nomember') return renderNoMember();
  S.members = await S.db.members();
  await Promise.all([reloadTable('sessions'), reloadTable('characters'), reloadTable('events'), reloadTable('house_rules'), reloadTable('custom_fields'), reloadTable('messages'), reloadTable('memos'), reloadTable('links'), reloadTable('label_colors').catch(() => { S.label_colors = []; }), reloadTable('songs').catch(() => { S.songs = []; }), reloadTable('rule_cards').catch(() => { S.rule_cards = null; }), reloadTable('skill_rows').catch(() => { S.skill_rows = null; }), reloadTable('lines').catch(() => { S.lines = []; }), loadQuotes()]);
  const saved = store.get('tab', 'main');
  S.tab = TABS.some(t => t.id === saved) ? saved : 'main';
  renderApp();
  S.db.subscribe(onRemote);
  if (isEditor()) S.db.joinPresence(S.me.name, list => { S.presence = list.filter(p => p.name !== S.me.name); paintPresence(); });
  window.addEventListener('popstate', route);
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (document.querySelector('.ctx-menu')) { closeMenu(); return; }
    if (drawerOpen()) { closeDrawer(); return; }
    if (S.open && !document.getElementById('ask') && !document.querySelector('#modal .overlay')) closeDetail();
  });
  window.addEventListener('resize', closeMenu);
  window.addEventListener('focus', () => { if (!hasPending()) reloadAll(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushSaves(); else views.others.markRead?.(); });
  window.addEventListener('beforeunload', e => { if (hasPending()) { flushSaves(); e.preventDefault(); } });
  if (S.me.role === 'viewer') setInterval(reloadAll, 60000);
  route();
}

async function loadQuotes() {
  try { S.latestQuotes = await S.db.latestQuotes(30); } catch { S.latestQuotes = []; }
}

function applyFontSize() {
  const i = Math.min(store.get('font2', 1), FONT_SIZES.length - 1);
  document.documentElement.style.fontSize = FONT_SIZES[i].px + 'px';
}

/* ---------------- ログイン ---------------- */
function renderLogin() {
  const msg = h('p', { class: 'error', role: 'alert' });
  const email = h('input', { type: 'email', required: true, autocomplete: 'username', placeholder: 'メールアドレス' });
  const pw = h('input', { type: 'password', required: true, autocomplete: 'current-password', placeholder: 'パスワード' });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, 'ログイン');
  document.body.replaceChildren(h('main', { class: 'login' },
    h('h1', {}, CONFIG.appName),
    h('form', {
      onsubmit: async e => {
        e.preventDefault(); btn.disabled = true; msg.textContent = '';
        try { await S.db.signIn(email.value.trim(), pw.value); location.reload(); }
        catch (err) { msg.textContent = 'ログインできませんでした：' + err.message; btn.disabled = false; }
      },
    }, email, pw, btn, msg),
    h('p', { class: 'muted small' }, '閲覧用リンクを受け取った方は、そのリンクから開いてください。')));
}

function renderNoMember() {
  document.body.replaceChildren(h('main', { class: 'login' },
    h('h1', {}, CONFIG.appName),
    h('p', {}, `${S.me.email} はメンバーに登録されていません。管理している人に登録を頼んでください。`),
    h('button', { class: 'btn', type: 'button', onclick: async () => { await S.db.signOut(); location.reload(); } }, 'ログアウト')));
}

/* ---------------- 骨組み ---------------- */
function renderApp() {
  document.title = CONFIG.appName;
  document.body.replaceChildren(
    renderHeader(),
    h('main', { id: 'main', class: 'main' }),
    h('button', { id: 'fab', class: 'fab', type: 'button', hidden: true, onclick: () => views[S.tab]?.add?.() }, h('span', { 'aria-hidden': 'true' }, '＋')),
    h('div', { id: 'detail' }),
    h('div', { id: 'modal' }),
    renderTabbar());
  renderTab();
  paintUnread();
  enableTabSwipe();
}

// 画面を左右にスワイプして、となりのタブへ
function enableTabSwipe() {
  const main = document.getElementById('main');
  let x0 = 0, y0 = 0, t0 = 0, ok = false;
  main.addEventListener('touchstart', e => {
    ok = e.touches.length === 1 && !S.open && !drawerOpen() && !document.querySelector('.ctx-menu, #modal .overlay, #ask')
      && !e.target.closest('input, textarea, select, .rich-ed, .rich-tools, .cal-grid, .composer, [data-noswipe]');
    if (!ok) return;
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now();
  }, { passive: true });
  main.addEventListener('touchend', e => {
    if (!ok) return;
    ok = false;
    const t = e.changedTouches[0];
    const dx = t.clientX - x0, dy = t.clientY - y0;
    if (Date.now() - t0 > 700 || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    if (window.getSelection?.().toString()) return;
    const i = TABS.findIndex(x => x.id === S.tab);
    const j = dx < 0 ? i + 1 : i - 1;
    if (j < 0 || j >= TABS.length) return;
    setTab(TABS[j].id);
    main.classList.remove('slide-l', 'slide-r');
    void main.offsetWidth;
    main.classList.add(dx < 0 ? 'slide-l' : 'slide-r');
  }, { passive: true });
}

function renderHeader() {
  // 「表示」：文字の大きさと色（着せ替え）を選ぶ
  const fontBtn = h('button', {
    class: 'btn ghost small', type: 'button', title: '文字の大きさ・色', 'aria-haspopup': 'menu',
    onclick: e => {
      const fi = Math.min(store.get('font2', 1), FONT_SIZES.length - 1);
      const check = on => h('span', { class: 'disp-check', 'aria-hidden': 'true' }, on ? '✓' : '');
      openMenu(e.currentTarget, [
        ...FONT_SIZES.map((f, i) => ({
          label: [check(i === fi), `文字 ${f.label}`],
          onClick: () => { store.set('font2', i); applyFontSize(); },
        })),
        'sep',
        ...THEMES.map(t => ({
          label: [check(t.id === curTheme()), h('span', { class: 'disp-dot', style: { '--d': t.dot }, 'aria-hidden': 'true' }), t.label],
          onClick: () => { store.set('theme', t.id); applyTheme(); },
        })),
      ]);
    },
  }, '表示');

  const right = [];
  if (isEditor()) right.push(h('button', { class: 'btn ghost small', type: 'button', onclick: copyShareLink }, '共有'));
  right.push(fontBtn);
  if (S.db.mode === 'demo') {
    const sel = h('select', {
      class: 'user-switch', 'aria-label': 'デモ用：ログイン中の人を切り替え',
      onchange: async () => {
        await flushSaves(); S.db.setUser(sel.value); S.me.name = sel.value;
        await Promise.all([reloadTable('sessions'), reloadTable('characters'), reloadTable('events'), reloadTable('house_rules'), reloadTable('custom_fields'), reloadTable('messages'), reloadTable('memos'), reloadTable('links'), reloadTable('label_colors').catch(() => { S.label_colors = []; }), reloadTable('songs').catch(() => { S.songs = []; }), reloadTable('rule_cards').catch(() => { S.rule_cards = null; }), reloadTable('skill_rows').catch(() => { S.skill_rows = null; }), reloadTable('lines').catch(() => { S.lines = []; }), loadQuotes()]);
        renderTab(); route(); toast(`${sel.value} として表示中`);
      },
    }, S.members.map(m => h('option', { value: m }, m)));
    sel.value = S.me.name;
    right.push(h('span', { class: 'badge demo' }, 'デモ'), sel);
  } else if (S.me.role === 'viewer') {
    right.push(h('span', { class: 'badge' }, '閲覧のみ'));
  } else {
    right.push(h('button', {
      class: 'btn ghost small user-chip', type: 'button', style: { '--c': memberColor(S.me.name) },
      onclick: async () => { if (await ask('ログアウトしますか？', 'ログアウト')) { await flushSaves(); await S.db.signOut(); location.reload(); } },
    }, S.me.name));
  }
  return h('header', { class: 'app-header' },
    h('button', { class: 'brand', type: 'button', onclick: () => setTab('main') }, CONFIG.appName),
    h('span', { id: 'save-status', class: 'save-status', 'aria-live': 'polite' }),
    h('div', { class: 'header-right' }, right));
}

function renderTabbar() {
  return h('nav', { class: 'tabbar', 'aria-label': 'メニュー' }, TABS.map(t => {
    const icon = h('span', { class: 'tab-icon', 'aria-hidden': 'true' });
    icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${t.icon}</svg>`;
    return h('button', { class: 'tab' + (S.tab === t.id ? ' active' : ''), type: 'button', dataset: { tab: t.id }, onclick: () => setTab(t.id) },
      icon, h('span', { class: 'tab-label' }, t.label));
  }));
}

/* ---------------- リアルタイム ---------------- */
function applyRow(table, nw) {
  const merged = { ...(S[table].find(x => x.id === nw.id) || {}), ...nw, ...(pendingFor(table, nw.id) || {}) };
  const i = S[table].findIndex(x => x.id === nw.id);
  if (i >= 0) S[table][i] = merged; else S[table].push(merged);
  syncDetail(table, merged);
}
const refetchSeq = {};
async function refetchRow(table, id) {
  if (!S.db.get) return;
  const k = `${table}:${id}`;
  const n = refetchSeq[k] = (refetchSeq[k] || 0) + 1;
  try {
    const row = await S.db.get(table, id);
    if (row && refetchSeq[k] === n) applyRow(table, row);   // 後から来た読み直しがあれば、そちらに任せる
  } catch (e) { console.warn(e); }
}
function onRemote(table, ev, nw, old) {
  if (['sessions', 'characters', 'events', 'house_rules', 'rule_cards', 'skill_rows'].includes(table)) {
    if (ev === 'DELETE') {
      S[table] = S[table].filter(x => x.id !== old.id);
      if (S.open?.table === table && S.open.id === old.id) { closeDetail(); toast('削除されました（ゴミ箱から戻せます）'); }
    } else {
      applyRow(table, nw);
      // 開いている画面のデータは、届いた内容を信用しきらず、DB から行ごと読み直して確かめる
      // （長い文章の欄は、更新の通知に含まれないことがあるため）
      if (ev === 'UPDATE' && S.open?.table === table && S.open.id === nw.id) refetchRow(table, nw.id);
    }
    refreshList();
    document.querySelectorAll('#detail [data-picker]').forEach(el => el._redraw?.());
    if (table === 'sessions') views.character.refreshAppearances?.();
    if (S.tab === 'events' && table !== 'events') views.events.refresh();
  } else if (table === 'messages' || table === 'memos') {
    if (ev === 'DELETE') S[table] = S[table].filter(x => x.id !== old.id);
    else {
      const merged = { ...(S[table].find(x => x.id === nw.id) || {}), ...nw, ...(pendingFor(table, nw.id) || {}) };
      const i = S[table].findIndex(x => x.id === nw.id);
      if (i >= 0) S[table][i] = merged; else S[table].push(merged);
    }
    if (S.tab === 'others') views.others.refresh();
    else if (S.tab === 'main' && !S.open) refreshList();
    paintUnread();
    if (table === 'messages' && ev === 'INSERT' && nw.author !== S.me.name && !(S.tab === 'others' && views.others.isMessages())) toast(`${nw.author} からメッセージ：${String(nw.body).slice(0, 30)}`);
  } else if (table === 'links') {
    if (ev === 'DELETE') S.links = S.links.filter(x => x.id !== old.id);
    else {
      const merged = { ...(S[table].find(x => x.id === nw.id) || {}), ...nw, ...(pendingFor(table, nw.id) || {}) };
      const i = S.links.findIndex(x => x.id === nw.id);
      if (i >= 0) S.links[i] = merged; else S.links.push(merged);
    }
    if (S.tab === 'main') refreshList();
  } else if (table === 'songs') {
    if (ev === 'DELETE') S.songs = S.songs.filter(x => x.id !== old.id);
    else {
      const merged = { ...(S[table].find(x => x.id === nw.id) || {}), ...nw, ...(pendingFor(table, nw.id) || {}) };
      const i = S.songs.findIndex(x => x.id === nw.id);
      if (i >= 0) S.songs[i] = merged; else S.songs.push(merged);
    }
    refreshSongViews();
  } else if (table === 'lines') {
    if (ev === 'DELETE') S.lines = S.lines.filter(x => x.id !== old.id);
    else {
      const merged = { ...(S[table].find(x => x.id === nw.id) || {}), ...nw, ...(pendingFor(table, nw.id) || {}) };
      const i = S.lines.findIndex(x => x.id === nw.id);
      if (i >= 0) S.lines[i] = merged; else S.lines.push(merged);
    }
    if (S.tab === 'main' && !S.open) refreshList();
  } else if (table === 'label_colors') {
    if (ev === 'DELETE') S.label_colors = S.label_colors.filter(x => x.id !== old.id);
    else {
      const merged = { ...(S[table].find(x => x.id === nw.id) || {}), ...nw, ...(pendingFor(table, nw.id) || {}) };
      const i = S.label_colors.findIndex(x => x.id === nw.id);
      if (i >= 0) S.label_colors[i] = merged; else S.label_colors.push(merged);
    }
    refreshList();
  } else if (table === 'custom_fields') {
    if (ev === 'DELETE') S.custom_fields = S.custom_fields.filter(x => x.id !== old.id);
    else {
      const merged = { ...(S[table].find(x => x.id === nw.id) || {}), ...nw, ...(pendingFor(table, nw.id) || {}) };
      const i = S.custom_fields.findIndex(x => x.id === nw.id);
      if (i >= 0) S.custom_fields[i] = merged; else S.custom_fields.push(merged);
    }
    views.character.refreshCustom();
    views.character.redrawManager();
  } else if (table === 'quotes' || table === 'session_files') {
    views.scenario.onChild(table, nw, old);
    if (table === 'quotes') loadQuotes().then(() => { if (S.tab === 'main' && !S.open) refreshList(); });
  }
}

async function reloadAll() {
  try { await Promise.all([reloadTable('sessions'), reloadTable('characters'), reloadTable('events'), reloadTable('house_rules'), reloadTable('custom_fields'), reloadTable('messages'), reloadTable('memos'), reloadTable('links'), reloadTable('label_colors').catch(() => { S.label_colors = []; }), reloadTable('songs').catch(() => { S.songs = []; }), reloadTable('rule_cards').catch(() => { S.rule_cards = null; }), reloadTable('skill_rows').catch(() => { S.skill_rows = null; }), reloadTable('lines').catch(() => { S.lines = []; }), loadQuotes()]); }
  catch (e) { console.error(e); return; }
  refreshList();
  paintUnread();
  if (!S.open) return;
  const e = S[S.open.table].find(x => x.id === S.open.id);
  if (!e) { renderDetail(); return; }
  syncDetail(S.open.table, e);
  document.querySelectorAll('#detail [data-picker]').forEach(el => el._redraw?.());
  views.scenario.refreshQuotes?.();
}
