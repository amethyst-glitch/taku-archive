// Events タブ：物語上の日付で並べる年表
import { h, $, store, toast, fmtDateTime, debounce } from './util.js';
import { CONFIG } from './config.js';
import {
  S, views, isEditor, canEdit, find, avatar, field, visibilityField, pickerField, openDetail, historySection, viewValue,
  kebab, duplicate, openDrawer, topBar, updateTopBar, chooser, closeDrawer, setTab,
  deleteEntity, openTrash, paintPresence, visLabel, openModal, pickColor, inkOn, openColorSettings,
} from './core.js';
import { STATUS_CLASS, sessionColor } from './scenario.js';

const T = 'events';
const CATEGORIES = ['出来事', '個人の出来事', '世界の出来事', 'その他'];
const TYPES = [
  { id: 'scenario', label: 'シナリオ' },
  { id: 'birth', label: '誕生' },
  { id: 'event', label: '出来事' },
];
const LABELS = {
  title: 'タイトル', category: '種類', year: '年', month: '月', day: '日', end_year: '終了年', end_month: '終了月',
  end_day: '終了日', date_note: '日付メモ', character_ids: '関係するキャラ', session_id: '関係するシナリオ',
  description: '内容', tags: 'タグ', visibility: '公開範囲', color: '色',
};
const F = {
  q: '', types: new Set(store.get('evTypes', TYPES.map(t => t.id))), yearly: store.get('evYearly', false),
  char: '', genre: '', tags: new Set(), order: store.get('evOrder2', 'story'), calY: null, calM: null,
};
export const eventTitle = e => e.title || '（無題の出来事）';

/* ---------------- 年表に並べる項目を集める ---------------- */
const splitDate = d => (d ? String(d).slice(0, 10).split('-').map(Number) : [null, null, null]);
const sortKey = it => (it.y ?? 99999) * 10000 + (it.m || 0) * 100 + (it.d || 0);

function collect() {
  const items = [];
  for (const s of S.sessions) {
    const [y, m, d] = splitDate(s.story_start);
    const [ey, em, ed] = splitDate(s.story_end);
    items.push({
      type: 'scenario', key: 's' + s.id, y, m, d, ey, em, ed, note: s.story_note, title: s.title || '（無題）',
      chars: [...(s.pc_ids || []), ...(s.npc_ids || [])], tags: s.tags || [], ref: s, open: () => openDetail('sessions', s.id), color: sessionColor(s),
    });
  }
  for (const c of S.characters) {
    if (c.birth_year) {
      items.push({
        type: 'birth', key: 'b' + c.id, y: c.birth_year, m: c.birth_month, d: c.birth_day,
        title: `${c.name || '（名前未設定）'} 誕生`, chars: [c.id], tags: [], ref: c, open: () => openDetail('characters', c.id),
      });
    }
  }
  for (const e of S.events) {
    items.push({
      type: 'event', key: 'e' + e.id, y: e.year, m: e.month, d: e.day, ey: e.end_year, em: e.end_month, ed: e.end_day,
      note: e.date_note, title: eventTitle(e), chars: e.character_ids || [], tags: e.tags || [], ref: e,
      open: () => openDetail('events', e.id), color: pickColor(e.color, e.tags || [], [...charGenres(e.character_ids || [])]),
    });
  }
  return items;
}

// 毎年の誕生日（表示している年の分だけ）
function yearlyBirthdays(years) {
  const out = [];
  for (const c of S.characters) {
    if (!c.birth_month || !c.birth_day) continue;
    for (const y of years) {
      if (c.birth_year && y <= c.birth_year) continue;
      const age = c.birth_year ? `（${y - c.birth_year}歳）` : '';
      out.push({
        type: 'birth', yearly: true, key: `bd${c.id}-${y}`, y, m: c.birth_month, d: c.birth_day,
        title: `${c.name || '（名前未設定）'}の誕生日${age}`, chars: [c.id], tags: [], ref: c,
        open: () => openDetail('characters', c.id),
      });
    }
  }
  return out;
}

function charGenres(ids) {
  return new Set(ids.flatMap(id => find('characters', id)?.genres || []));
}

function matches(it) {
  if (!F.types.has(it.type)) return false;
  if (F.char && !it.chars.includes(F.char)) return false;
  if (F.genre && !charGenres(it.chars).has(F.genre) && !it.tags.includes(F.genre)) return false;
  if (F.tags.size && !it.tags.some(t => F.tags.has(t))) return false;
  const q = F.q.trim().toLowerCase();
  if (q) {
    const names = it.chars.map(id => find('characters', id)?.name || '').join(' ');
    const extra = it.type === 'event' ? it.ref.description : it.type === 'scenario' ? it.ref.memo : '';
    if (![it.title, it.note, names, extra, ...it.tags].join(' ').toLowerCase().includes(q)) return false;
  }
  return true;
}

function dateLabel(it) {
  const md = (m, d) => (m && d ? `${m}/${d}` : m ? `${m}月` : '');
  if (it.y == null) return '—';
  const start = md(it.m, it.d) || 'この年';
  if (!it.ey && !it.em && !it.ed) return start;
  if (it.ey === it.y && it.em === it.m && it.ed && it.ed !== it.d) return `${start}〜${it.ed}`;
  if (it.ey === it.y || !it.ey) { const e = md(it.em, it.ed); return e && e !== start ? `${start}〜${e}` : start; }
  return `${start}〜${it.ey}/${md(it.em, it.ed) || ''}`.replace(/\/$/, '');
}

/* ---------------- 画面 ---------------- */
const ORDERS = [
  ['story', '物語の時系列（古い順）'], ['story_desc', '物語の時系列（新しい順）'],
  ['created', '登録が新しい順'], ['created_asc', '登録が古い順'], ['updated', '更新が新しい順'],
];
const isFlat = () => !F.order.startsWith('story');
const tsOf = it => (it.type === 'birth' ? it.ref.created_at : it.ref.created_at) || '';
const updOf = it => it.ref.updated_at || it.ref.created_at || '';

function render(main) {
  main.replaceChildren(
    topBar({
      q: F.q, placeholder: 'タイトル・キャラ・タグなどで検索',
      onSearch: v => { F.q = v; refresh(); }, onMenu: openFilters, onClear: clearFilters,
    }),
    h('div', { class: 'ev-top' },
    h('details', { class: 'cal-wrap', open: store.get('calOpen', true), ontoggle: e => store.set('calOpen', e.target.open) },
      h('summary', {}, h('span', {}, 'カレンダー'), h('span', { id: 'cal-label', class: 'muted small' })),
      h('div', { id: 'cal' })),
    h('div', { class: 'ev-side' },
      h('section', { class: 'month-list', id: 'month-list' }))),
    h('details', {
      class: 'cal-wrap tl-wrap', open: store.get('tlOpen', true),
      ontoggle: e => { store.set('tlOpen', e.target.open); if (e.target.open) drawTimeline(); },
    },
      h('summary', {}, h('span', {}, 'タイムライン'), h('span', { class: 'muted small' }, '1画面で約1年')),
      h('div', { id: 'tl' })),
    h('p', { id: 'ev-count', class: 'muted small ev-count' }),
    h('div', { id: 'timeline', class: 'timeline' }));
  refresh();
}

function clearFilters() {
  F.types = new Set(TYPES.map(t => t.id)); store.set('evTypes', [...F.types]);
  F.char = ''; F.genre = ''; F.tags.clear();
  refresh();
}
function activeFilters() {
  const out = [];
  if (F.types.size < TYPES.length) out.push(TYPES.filter(t => F.types.has(t.id)).map(t => t.label).join('/') || '種類なし');
  if (F.char) out.push(find('characters', F.char)?.name || 'キャラ');
  if (F.genre) out.push(F.genre);
  if (F.tags.size) out.push([...F.tags].map(t => '#' + t).join(' '));
  return out;
}

function openFilters() {
  const charSel = h('select', { 'aria-label': 'キャラ', onchange: () => { F.char = charSel.value; refresh(); } },
    h('option', { value: '' }, 'すべて'),
    [...S.characters].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'PC' ? -1 : 1) || (a.kana || a.name).localeCompare(b.kana || b.name, 'ja'))
      .map(c => h('option', { value: c.id }, `${c.kind}｜${c.name || '（名前未設定）'}`)));
  charSel.value = F.char;
  const genreSel = h('select', { 'aria-label': 'ジャンル', onchange: () => { F.genre = genreSel.value; refresh(); } },
    h('option', { value: '' }, 'すべて'), (CONFIG.genres || []).map(g => h('option', { value: g }, g)));
  genreSel.value = F.genre;
  const orderSel = h('select', { 'aria-label': '並び順', onchange: () => { F.order = orderSel.value; store.set('evOrder2', F.order); refresh(); } },
    ORDERS.map(([v, l]) => h('option', { value: v }, l)));
  orderSel.value = F.order;
  const lab = (t, el) => h('label', { class: 'field' }, h('span', { class: 'label' }, t), el);
  openDrawer('Events の絞り込み',
    h('div', { class: 'drawer-sec' }, h('span', { class: 'label muted small' }, '種類'), h('div', { class: 'toggle-chips', id: 'ev-types' })),
    h('div', { class: 'drawer-sec' }, lab('キャラ', charSel), lab('ジャンル', genreSel)),
    h('div', { class: 'drawer-sec' }, h('span', { class: 'label muted small' }, 'タグ'), h('div', { class: 'toggle-chips', id: 'ev-tags' })),
    h('div', { class: 'drawer-sec' }, lab('並び順', orderSel)),
    isEditor() && h('div', { class: 'drawer-sec drawer-actions' },
      h('button', { class: 'btn small', type: 'button', onclick: () => { closeDrawer(); openColorSettings(); } }, '色の設定'),
      h('button', { class: 'btn small', type: 'button', onclick: () => { closeDrawer(); openTrash(T, eventTitle); } }, 'ゴミ箱')));
  drawChips();
}

function drawChips() {
  const types = $('#ev-types');
  if (types) {
    const chip = (on, label, click) => h('button', { class: 'tchip' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on), onclick: click }, label);
    types.replaceChildren(
      ...TYPES.map(t => chip(F.types.has(t.id), t.label, () => {
        F.types.has(t.id) ? F.types.delete(t.id) : F.types.add(t.id);
        store.set('evTypes', [...F.types]); refresh();
      })),
      chip(F.yearly, '毎年の誕生日', () => { F.yearly = !F.yearly; store.set('evYearly', F.yearly); refresh(); }));
  }
  const tagBox = $('#ev-tags');
  if (tagBox) {
    const all = [...new Set([...S.sessions.flatMap(s => s.tags || []), ...S.events.flatMap(e => e.tags || [])])].sort((a, b) => a.localeCompare(b, 'ja'));
    for (const t of [...F.tags]) if (!all.includes(t)) F.tags.delete(t);
    tagBox.replaceChildren(...(all.length ? [...all.map(t => h('button', {
      class: 'tchip small' + (F.tags.has(t) ? ' on' : ''), type: 'button', 'aria-pressed': String(F.tags.has(t)),
      onclick: () => { F.tags.has(t) ? F.tags.delete(t) : F.tags.add(t); refresh(); },
    }, '#' + t))] : [h('span', { class: 'muted small' }, 'タグはまだありません')]));
  }
}

function refresh() {
  const box = $('#timeline');
  if (!box) return;
  drawChips();
  const act = activeFilters();
  updateTopBar(act.length, act.length ? '絞り込み中：' + act.join('・') : '');
  const base = collect();
  const years = [...new Set(base.filter(i => i.y != null).map(i => i.y))];
  const withYearly = F.yearly && F.types.has('birth');
  let items = (withYearly && !isFlat() ? base.concat(yearlyBirthdays(years)) : base).filter(matches);
  drawCalendar(base.filter(matches), withYearly);
  tlItems = base.filter(matches);
  drawTimeline();

  const empty = h('p', { class: 'muted empty' }, S.sessions.length + S.events.length
    ? '条件に合うものがありません' : 'シナリオに「物語上の日付」を入れるか、右下の「＋」で出来事を追加すると年表に並びます。');
  box.classList.toggle('flat', isFlat());

  if (isFlat()) {
    // 登録日・更新日順：年で区切らず1本のリストに
    const key = F.order === 'updated' ? updOf : tsOf;
    items.sort((a, b) => String(key(a)).localeCompare(String(key(b))));
    if (F.order !== 'created_asc') items.reverse();
    $('#ev-count').textContent = items.length ? `${items.length}件` : '';
    box.replaceChildren(...(items.length
      ? [h('ol', { class: 'yr-list flat-list' }, items.map(it => item(it, F.order === 'updated' ? '更新' : '登録', key(it))))]
      : [empty]));
    paintPresence();
    return;
  }

  const dated = items.filter(i => i.y != null).sort((a, b) => sortKey(a) - sortKey(b) || typeRank(a) - typeRank(b));
  const undated = items.filter(i => i.y == null);
  const groups = new Map();
  for (const it of dated) { if (!groups.has(it.y)) groups.set(it.y, []); groups.get(it.y).push(it); }
  let entries = [...groups.entries()];
  if (F.order === 'story_desc') entries = entries.reverse().map(([y, l]) => [y, [...l].reverse()]);
  const focus = F.char && find('characters', F.char);

  $('#ev-count').textContent = items.length ? `${items.length}件${undated.length ? `（うち時期不明 ${undated.length}件）` : ''}` : '';
  box.replaceChildren(
    ...entries.map(([y, list]) => h('section', { class: 'yr' },
      h('h3', { class: 'yr-head' },
        h('button', { class: 'yr-btn', type: 'button', title: 'この年をカレンダーで見る', onclick: () => showOnCalendar(y, list.find(i => i.m)?.m || 1) },
          h('span', { class: 'yr-num' }, y), '年'),
        focus?.birth_year && y >= focus.birth_year && h('small', {}, `${focus.name} ${y - focus.birth_year}歳`)),
      h('ol', { class: 'yr-list' }, list.map(it => item(it))))),
    ...(undated.length ? [h('section', { class: 'yr undated' },
      h('h3', { class: 'yr-head' }, '時期不明'),
      h('p', { class: 'muted small' }, '物語上の日付が未入力のもの'),
      h('ol', { class: 'yr-list' }, undated.map(it => item(it))))] : []),
    ...(items.length ? [] : [empty]));
  paintPresence();
}

/* ---------------- カレンダー ---------------- */
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const lastDay = (y, m) => new Date(y, m, 0).getDate();

function calInit(items) {
  if (F.calY) return;
  const saved = store.get('calYM', null);
  if (saved) { [F.calY, F.calM] = saved; return; }
  const latest = items.filter(i => i.y != null && i.m).sort((a, b) => sortKey(b) - sortKey(a))[0];
  F.calY = latest?.y || new Date().getFullYear();
  F.calM = latest?.m || new Date().getMonth() + 1;
}
function setCal(y, m) {
  if (m < 1) { y -= 1; m = 12; }
  if (m > 12) { y += 1; m = 1; }
  F.calY = y; F.calM = m; store.set('calYM', [y, m]);
  refresh();
}
function showOnCalendar(y, m) {
  const wrap = $('.cal-wrap');
  if (wrap) wrap.open = true;
  setCal(y, m);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function drawCalendar(items, withYearly) {
  const box = $('#cal');
  if (!box) return;
  calInit(items);
  const y = F.calY, m = F.calM;
  if (withYearly) items = items.concat(yearlyBirthdays([y]).filter(matches));
  $('#cal-label').textContent = `${y}年${m}月`;

  const days = Array.from({ length: lastDay(y, m) + 1 }, () => []);
  const spans = []; // この月に表示する範囲（何日から何日まで）
  const monthOnly = [], yearOnly = [];
  const ms = new Date(y, m - 1, 1), me = new Date(y, m - 1, lastDay(y, m));
  for (const it of items) {
    if (it.y == null) continue;
    if (!it.m) { if (it.y === y) yearOnly.push(it); continue; }
    const start = new Date(it.y, it.m - 1, it.d || 1);
    const hasEnd = it.ey || it.em || it.ed;
    const ey = it.ey || it.y, em = it.em || it.m;
    const end = hasEnd ? new Date(ey, em - 1, it.ed || (it.em ? lastDay(ey, em) : it.d || 1)) : start;
    if (!it.d && !hasEnd) { if (it.y === y && it.m === m) monthOnly.push(it); continue; }
    if (end < ms || start > me || end < start) continue;
    const sp = { it, s: start < ms ? 1 : start.getDate(), e: end > me ? lastDay(y, m) : end.getDate(), cutL: start < ms, cutR: end > me };
    spans.push(sp);
    for (let d = sp.s; d <= sp.e; d++) days[d].push(it);
  }

  const yIn = h('input', { class: 'cal-year', inputmode: 'numeric', value: String(y), 'aria-label': '年', onchange: e => { const v = parseInt(e.target.value, 10); if (v) setCal(v, m); } });
  const mSel = h('select', { class: 'cal-month', 'aria-label': '月', onchange: e => setCal(y, Number(e.target.value)) },
    Array.from({ length: 12 }, (_, i) => h('option', { value: String(i + 1) }, `${i + 1}月`)));
  mSel.value = String(m);

  const first = ms.getDay();
  const weeks = calWeeks(y, m, first, spans, days);
  const loose = [...monthOnly.map(it => ['この月', it]), ...yearOnly.map(it => ['この年', it])];
  const ml = $('#month-list');
  if (ml) {
    const seen = new Set();
    const inMonth = [];
    for (let d = 1; d < days.length; d++) for (const it of days[d]) if (!seen.has(it.key)) { seen.add(it.key); inMonth.push(it); }
    for (const it of monthOnly) inMonth.push(it);
    ml.replaceChildren(h('h3', {}, `${y}年${m}月のできごと`),
      ...(inMonth.length ? [h('ol', { class: 'yr-list day-list' }, inMonth.map(it => item(it)))] : [h('p', { class: 'muted small' }, 'この月には何もありません')]));
  }
  box.replaceChildren(
    h('div', { class: 'cal-nav' },
      h('button', { class: 'btn ghost small', type: 'button', 'aria-label': '前の月', onclick: () => setCal(y, m - 1) }, '‹'),
      yIn, h('span', {}, '年'), mSel,
      h('button', { class: 'btn ghost small', type: 'button', 'aria-label': '次の月', onclick: () => setCal(y, m + 1) }, '›')),
    h('div', { class: 'cal-grid' },
      WEEK.map((w, i) => h('div', { class: `cal-wd${i === 0 ? ' sun' : i === 6 ? ' sat' : ''}` }, w))),
    h('div', { class: 'cal-weeks' }, weeks),
    ...(loose.length ? [h('div', { class: 'cal-loose' }, loose.map(([lab, it]) =>
      h('button', { class: 'pchip', type: 'button', onclick: it.open }, h('i', { class: `dot dot-${it.type}`, style: it.color ? { background: it.color } : null }), h('small', { class: 'muted' }, lab), it.title)))] : []));
}

// 1週間ずつ行にして、続いている出来事は1本の線でつなげて表示する（一般的なカレンダーアプリと同じ形）
function calWeeks(y, m, first, spans, days) {
  const last = lastDay(y, m);
  const maxLanes = window.matchMedia?.('(min-width: 700px)').matches ? 4 : 3;
  const sorted = [...spans].sort((a, b) => a.s - b.s || (b.e - b.s) - (a.e - a.s) || typeRank(a.it) - typeRank(b.it));
  const weeks = [];
  for (let w = 0; w * 7 - first < last; w++) {
    const d0 = w * 7 - first + 1; // この週の日曜日の日付（前の月なら 0 以下）
    const lanes = [], segs = [], hidden = Array(7).fill(0);
    for (const sp of sorted) {
      const a = Math.max(sp.s, d0), b = Math.min(sp.e, d0 + 6);
      if (a > b) continue;
      const c0 = a - d0, c1 = b - d0;
      let lane = lanes.findIndex(occ => occ.slice(c0, c1 + 1).every(x => !x));
      if (lane < 0) { lane = lanes.length; lanes.push(Array(7).fill(false)); }
      for (let c = c0; c <= c1; c++) lanes[lane][c] = true;
      if (lane >= maxLanes) { for (let c = c0; c <= c1; c++) hidden[c]++; continue; }
      segs.push({ it: sp.it, c0, c1, lane, contL: a > sp.s || (a === sp.s && sp.cutL), contR: b < sp.e || (b === sp.e && sp.cutR) });
    }
    const n = Math.min(lanes.length, maxLanes);
    const nodes = [];
    for (let c = 0; c < 7; c++) {
      const d = d0 + c;
      const col = String(c + 1);
      if (d < 1 || d > last) { nodes.push(h('div', { class: 'cal-cell blank', style: { gridColumn: col } })); continue; }
      const list = days[d];
      const wd = c;
      nodes.push(h(list.length ? 'button' : 'div', {
        class: `cal-cell${list.length ? ' has' : ''}${wd === 0 ? ' sun' : wd === 6 ? ' sat' : ''}`, type: list.length ? 'button' : null,
        style: { gridColumn: col }, 'aria-label': list.length ? `${m}月${d}日 ${list.length}件` : null,
        onclick: list.length ? () => dayList(`${y}年${m}月${d}日（${WEEK[wd]}）`, list) : null,
      }, h('span', { class: 'cal-d' }, d)));
      if (hidden[c]) nodes.push(h('span', { class: 'cal-more', style: { gridColumn: col, gridRow: String(n + 2) } }, `+${hidden[c]}`));
    }
    for (const sg of segs) {
      nodes.push(h('span', {
        class: `cal-bar l-${sg.it.type}${sg.contL ? ' cont-l' : ''}${sg.contR ? ' cont-r' : ''}`, 'aria-hidden': 'true',
        style: { gridColumn: `${sg.c0 + 1} / ${sg.c1 + 2}`, gridRow: String(sg.lane + 2), background: sg.it.color || null, color: sg.it.color ? inkOn(sg.it.color) : null },
      }, sg.it.title));
    }
    weeks.push(h('div', { class: 'cal-week', style: { gridTemplateRows: `1.45em ${'1.35em '.repeat(n)}minmax(.5em, auto)` } }, nodes));
  }
  return weeks;
}

/* ---------------- タイムライン（どの出来事がいつまで続いたか） ---------------- */
let tlItems = [], tlScroll = null;
let tlFree = false;   // タイムラインを横に動かせる状態か（「スクロール」ボタン）
const DAY = 864e5;
const TL_ROW = 30, TL_HEAD = 40, TL_PIN_H = 16, TL_PINS = 4;
// iPhone・iPad（どのブラウザも Safari と同じ仕組みで動く）では、スクロール連動アニメーションで縦の位置がずれる
// 報告があったため使わない（0.26）。それ以外で使えるブラウザだけ使う
const IS_WEBKIT_ONLY = typeof navigator !== 'undefined' && /AppleWebKit/.test(navigator.userAgent) && !/Chrome\/|Android/.test(navigator.userAgent);
const SDA_OK = !IS_WEBKIT_ONLY && typeof CSS !== 'undefined' && !!CSS.supports?.('animation-timeline: scroll(nearest inline)');
let tlStyleEl = null;
const tlStyle = () => tlStyleEl || (tlStyleEl = document.head.appendChild(document.createElement('style')));

// 年表の項目を、タイムライン上の「始まり〜終わり」にする
function tlSpan(it) {
  if (it.y == null) return null;
  const s = Date.UTC(it.y, (it.m || 1) - 1, it.d || 1) / DAY;
  if (it.ey || it.em || it.ed) {
    const ey = it.ey || it.y, em = it.em || it.m || 12;
    const ed = it.ed || (it.em || !it.m ? lastDay(ey, em) : it.d || lastDay(ey, em));
    const e = Date.UTC(ey, em - 1, ed) / DAY;
    return { s, e: Math.max(e, s), kind: 'bar' };
  }
  if (it.d) return { s, e: s, kind: 'point' };
  if (it.m) return { s, e: Date.UTC(it.y, it.m - 1, lastDay(it.y, it.m)) / DAY, kind: 'fuzzy' };   // 月だけ：その月いっぱい（ぼんやり表示）
  return { s, e: Date.UTC(it.y, 11, 31) / DAY, kind: 'fuzzy' };                                    // 年だけ：その年いっぱい（ぼんやり表示）
}

function drawTimeline() {
  const box = $('#tl');
  if (!box || !box.closest('details')?.open) return;
  const rows = tlItems.map(it => ({ it, sp: tlSpan(it) })).filter(r => r.sp)
    .sort((a, b) => a.sp.s - b.sp.s || (b.sp.e - b.sp.s) - (a.sp.e - a.sp.s) || typeRank(a.it) - typeRank(b.it));
  if (!rows.length) { box.replaceChildren(h('p', { class: 'muted small' }, '物語上の日付が入ったものがまだありません')); return; }

  const y0 = Math.min(...rows.map(r => new Date(r.sp.s * DAY).getUTCFullYear()));
  const y1 = Math.max(...rows.map(r => new Date(r.sp.e * DAY).getUTCFullYear()));
  const yearW = Math.max(300, Math.floor(box.clientWidth || 600));   // 1年＝画面の横幅いっぱい
  const pxDay = yearW / 365.25;
  const base = Date.UTC(y0, 0, 1) / DAY;
  const xOf = day => (day - base) * pxDay;
  const W = xOf(Date.UTC(y1 + 1, 0, 1) / DAY);

  const head = [], grid = [];
  for (let y = y0; y <= y1; y++) {
    const x = xOf(Date.UTC(y, 0, 1) / DAY);
    head.push(h('span', { class: 'tl-y', style: { left: `${x}px` } }, `${y}年`));
    grid.push(h('i', { class: 'tl-line yr', style: { left: `${x}px` } }));
    for (let m = 1; m <= 12; m++) {
      const mx = xOf(Date.UTC(y, m - 1, 1) / DAY);
      if (m > 1) grid.push(h('i', { class: 'tl-line', style: { left: `${mx}px` } }));
      head.push(h('span', { class: 'tl-m', style: { left: `${mx}px`, width: `${xOf(Date.UTC(y, m, 1) / DAY) - mx}px` } }, String(m)));
    }
  }
  // 時系列順に、左から右・上から下へ並べる（文章を読む順）。
  // 前の項目と重ならなければ同じ行の右に、重なれば次の行に置く（名前の文字の幅も含めて場所をとる）。
  // 空いている上の行に戻って詰めることはしないので、上の行ほど必ず早い時期になる
  let rowEnd = -Infinity, rowNo = -1;
  const placed = rows.map(({ it, sp }) => {
    const x = xOf(sp.s), w = Math.max(xOf(sp.e + 1) - x, 3);
    const textW = [...it.title].length * 12 + (it.type === 'birth' ? 18 : 0) + 16;
    const inside = sp.kind !== 'point' && w >= textW;
    const right = inside ? x + w : x + (sp.kind === 'point' ? 6 : w) + textW;
    if (rowNo < 0 || x < rowEnd + 10) rowNo++;
    rowEnd = right;
    return { it, sp, x, w, right, inside, lane: rowNo };
  });
  const H = (rowNo + 1) * TL_ROW + 8;
  const goYear = y => { scroll.scrollLeft = xOf(Date.UTC(y, 0, 1) / DAY); slide(); };

  // 縦には自分で動かせない。横の位置から縦の位置を計算して、行の並びをずらす（斜め下に進む）。
  // 各行の「始まりの位置」（その行のいちばん左の項目）をなぞる折れ線で、画面の真ん中の時期に始まった行が
  // 枠の縦の真ん中に来るようにする。行の始まりは上の行ほど早いので、右へ進むほど必ず下がり、途中で跳ばない。
  // 項目が詰まっている時期は速く、すいている時期はゆっくり下がる
  const viewH = Math.min(H, Math.max(TL_ROW * 4, Math.round(window.innerHeight * 0.62) - TL_HEAD));
  const maxOff = Math.max(0, H - viewH);
  const rowStart = [];
  for (const p of placed) if (rowStart[p.lane] == null) rowStart[p.lane] = p.x;
  // 1画面の幅でならす（項目が詰まった時期で急に下がりすぎないように）
  const centerLane = (L, R) => {
    let sum = 0;
    for (let k = 0; k <= 16; k++) sum += laneAt(L + ((R - L) * k) / 16);
    return sum / 17;
  };
  const laneAt = c => {
    if (c <= rowStart[0]) return 0;
    if (c >= rowStart[rowNo]) return rowNo;
    let lo = 0, hi = rowNo;   // rowStart[lo] <= c < rowStart[hi]
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (rowStart[mid] <= c) lo = mid; else hi = mid; }
    const span = rowStart[hi] - rowStart[lo];
    return lo + (span > 0 ? (c - rowStart[lo]) / span : 0);
  };
  const vw = () => scroll.clientWidth || yearW;
  let bandH = 0;   // 枠の上端に、細い線を並べるための場所（重ならないように、行の並びはその下から）
  const offAt = L => Math.min(maxOff + bandH, Math.max(0, (centerLane(L, L + vw()) + 0.5) * TL_ROW + 5 - (viewH - bandH) / 2));

  // 期間のある項目で、行が枠の上に出てしまったものは、枠の上端に細い線で残す（終わりの時期まで見えるように）
  const spans = placed.filter(p => p.sp.kind !== 'point' && p.w > 8);
  const pinsEl = h('div', { class: 'tl-pins' });
  let pinKey = '';
  const pinList = L => {
    const R = L + vw(), off = offAt(L);
    return spans.filter(p => p.x < R - 4 && p.x + p.w > L + 4 && p.lane * TL_ROW + 5 + 22 <= off + 2).slice(-TL_PINS);
  };
  const measureBand = () => {   // 横のどこかで線が出るなら、その最大の本数ぶんの場所をとる
    if (!spans.length) return;
    bandH = TL_PINS * TL_PIN_H + 4;
    const max = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
    let most = 0;
    for (let i = 0; i <= 300; i++) most = Math.max(most, pinList((max * i) / 300).length);
    bandH = most ? most * TL_PIN_H + 4 : 0;
    rowsClip.style.top = `${bandH}px`;
  };
  const updatePins = L => {
    const list = pinList(L);
    const key = list.map(p => p.lane).join(',');
    if (key === pinKey) return;
    pinKey = key;
    pinsEl.replaceChildren(...list.map((p, i) => h('button', {
      class: `tl-pin t-${p.it.type} k-${p.sp.kind}`, type: 'button',
      style: { left: `${p.x}px`, width: `${p.w}px`, top: `${i * TL_PIN_H + 2}px`, '--c': p.it.color || null },
      title: `${p.it.title}（${p.it.y}年 ${dateLabel(p.it)}）`, onclick: () => p.it.open(),
    }, h('span', { style: p.it.color && p.sp.kind === 'bar' ? { color: inkOn(p.it.color) } : null }, p.it.title))));
  };

  // 縦のずれは、使えるブラウザでは「スクロールに連動するアニメーション」で描く（指の動きと同じ瞬間に動き、カクつかない）。
  // 使えないブラウザでは、スクロールのたびに計算してずらす
  let sda = false;
  const setupSlide = () => {
    const max = scroll.scrollWidth - scroll.clientWidth;
    sda = !!(SDA_OK && max > 0);
    rowsEl.classList.toggle('sda', sda);
    if (!sda) return;
    const n = Math.min(1200, Math.max(2, Math.ceil(max / 8)));
    let kf = '';
    for (let i = 0; i <= n; i++) kf += `${((i / n) * 100).toFixed(4)}%{transform:translateY(${(-offAt((i / n) * max)).toFixed(1)}px)}`;
    tlStyle().textContent = `@keyframes tl-slide{${kf}}`;
  };
  let raf = 0;
  const slide = () => {
    // 縦のずれは、スクロールを受け取ったその場で描く（1コマ遅れてカクつかないように）。上端の細い線は次のコマで
    if (!sda) rowsEl.style.transform = `translate3d(0, ${-offAt(scroll.scrollLeft)}px, 0)`;
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; updatePins(scroll.scrollLeft); });
  };
  const bars = placed.map(({ it, sp, x, w, inside, lane }) => {
    const label = h('span', { class: 'tl-label' + (inside ? ' in' : ''), style: inside && it.color && sp.kind === 'bar' ? { color: inkOn(it.color) } : null },
      it.type === 'birth' ? '🎂 ' : '', it.title);
    return h('button', {
      class: `tl-item t-${it.type} k-${sp.kind}`, type: 'button', style: { left: `${x}px`, top: `${lane * TL_ROW + 5}px`, '--c': it.color || null },
      title: `${it.title}（${it.y}年 ${dateLabel(it)}）`, onclick: () => it.open(),
    },
    sp.kind === 'point' ? h('span', { class: 'tl-dot' }) : h('span', { class: 'tl-bar', style: { width: `${w}px` } }, inside ? label : null),
    inside ? null : label);
  });

  const jumpSel = h('select', {
    'aria-label': 'タイムラインの年', onchange: e => goYear(Number(e.target.value)),
  }, Array.from({ length: y1 - y0 + 1 }, (_, k) => h('option', { value: String(y0 + k) }, `${y0 + k}年`)));
  const syncYear = () => {
    const y = new Date((base + (scroll.scrollLeft + scroll.clientWidth / 2) / pxDay) * DAY).getUTCFullYear();
    jumpSel.value = String(Math.min(y1, Math.max(y0, y)));
  };
  const rowsEl = h('div', { class: 'tl-rows', style: { width: `${W}px`, height: `${H}px` } }, bars);
  const rowsClip = h('div', { class: 'tl-clip', style: { width: `${W}px` } }, rowsEl);   // 線の場所の下だけに行を見せる
  const scroll = h('div', {
    class: 'tl-scroll',
    onscroll: e => { slide(); tlScroll = [e.target.scrollLeft, 0]; syncYear(); },
  },
    h('div', { class: 'tl-canvas', style: { width: `${W}px` } },
      h('div', { class: 'tl-head', style: { width: `${W}px`, height: `${TL_HEAD}px` } }, head),
      h('div', { class: 'tl-view', style: { width: `${W}px`, height: `${viewH}px` } },
        h('div', { class: 'tl-grid', style: { width: `${W}px` } }, grid),
        rowsClip, pinsEl)));
  // 横スクロールは「スクロール」を押しているあいだだけ（画面を左右にスワイプしてタブを移る操作とぶつからないように）
  const paintFree = () => {
    scroll.classList.toggle('free', tlFree);
    if (tlFree) scroll.dataset.noswipe = ''; else delete scroll.dataset.noswipe;
    freeBtn.classList.toggle('primary', tlFree);
    freeBtn.setAttribute('aria-pressed', String(tlFree));
  };
  const freeBtn = h('button', {
    class: 'btn small tl-free', type: 'button', title: 'タイムラインを横に動かせるようにする（もう一度押すと戻ります）',
    onclick: () => { tlFree = !tlFree; paintFree(); },
  }, 'スクロール');
  paintFree();
  box.replaceChildren(h('div', { class: 'tl-jump' }, freeBtn, h('span', { class: 'muted small' }, '年へ移動'), jumpSel), scroll);
  // 前に見ていた位置か、カレンダーで見ている年から始める
  // 絞り込みなどで並ぶ項目が変わっても、横の位置はそのまま（縦は横の位置から決まる）
  measureBand();
  setupSlide();
  if (tlScroll) { scroll.scrollLeft = tlScroll[0]; slide(); }
  else goYear(F.calY && F.calY >= y0 && F.calY <= y1 ? F.calY : y1);
  syncYear();
}
window.addEventListener('resize', debounce(() => { if (S.tab === 'events') drawTimeline(); }, 200));

function dayList(title, list) {
  const close = openModal(title, h('ol', { class: 'yr-list day-list' }, list.map(it => item(it, null, null, () => close()))));
}

const typeRank = it => ({ birth: 0, event: 1, scenario: 2 }[it.type]);

function item(it, stampLabel, stamp, before) {
  const chars = it.chars.map(id => find('characters', id)).filter(Boolean);
  const r = it.ref;
  const meta = [];
  if (it.type === 'scenario') {
    meta.push(h('span', { class: 'badge sys' }, r.system), h('span', { class: `badge st-${STATUS_CLASS[r.status] || 'plan'}` }, r.status));
  } else if (it.type === 'event') {
    meta.push(h('span', { class: 'badge ev-cat' }, r.category));
  }
  if (r.visibility && r.visibility !== 'all' && it.type !== 'birth') meta.push(h('span', { class: 'badge lock' }, '🔒 ' + visLabel(r.visibility)));
  const tableKey = it.type === 'scenario' ? `sessions:${r.id}` : it.type === 'event' ? `events:${r.id}` : `characters:${r.id}`;
  return h('li', { class: `ev ev-${it.type}${it.yearly ? ' yearly' : ''}`, style: it.color ? { '--dot': it.color } : null },
    h('div', {
      class: 'ev-btn card', role: 'button', tabindex: '0', dataset: { key: tableKey },
      onclick: () => { before?.(); it.open(); },
      onkeydown: e => { if (e.key === 'Enter' && e.target === e.currentTarget) { before?.(); it.open(); } },
    },
      before ? null : kebab(() => itemMenu(it)),
      h('span', { class: 'ev-date' }, stampLabel && it.y != null ? h('span', { class: 'ev-year' }, `${it.y}年`) : null,
        // 「4月〜2020/3」のような長い日付は「〜」のあとで折り返す
        dateLabel(it).split(/(?<=〜)/).map(t => h('span', { class: 'ev-d' }, t))),
      h('span', { class: 'ev-main' },
        h('span', { class: 'ev-title' }, it.type === 'birth' ? '🎂 ' : '', it.title),
        it.note && h('span', { class: 'ev-note muted small' }, it.note),
        meta.length > 0 && h('span', { class: 'card-badges' }, meta),
        chars.length > 0 && it.type !== 'birth' && h('span', { class: 'ev-chars' }, chars.slice(0, 6).map(c => avatar(c, 20)),
          chars.length > 6 && h('span', { class: 'muted small' }, `+${chars.length - 6}`)),
        it.tags.length > 0 && h('span', { class: 'chips' }, it.tags.map(t => h('span', { class: 'chip tag' }, '#' + t))),
        stampLabel && stamp && h('span', { class: 'muted small' }, `${stampLabel} ${fmtDateTime(stamp)}`),
        h('span', { class: 'card-presence' }))));
}

function itemMenu(it) {
  const r = it.ref;
  const table = it.type === 'scenario' ? 'sessions' : it.type === 'event' ? 'events' : 'characters';
  return [
    { label: '開く', onClick: () => openDetail(table, r.id) },
    { label: '編集', onClick: () => openDetail(table, r.id, { edit: true }) },
    it.y != null && it.m && { label: 'カレンダーで見る', onClick: () => showOnCalendar(it.y, it.m) },
    it.type === 'event' && { label: '複製', onClick: () => duplicate(T, r, x => ({ title: (x.title || '（無題の出来事）') + '（コピー）' })) },
    it.type === 'event' && 'sep',
    it.type === 'event' && { label: 'ゴミ箱へ', danger: true, onClick: () => deleteEntity(T, r, eventTitle(r)) },
  ];
}

function menu(e) {
  return [
    e.year && e.month && { label: 'カレンダーで見る', onClick: () => { showOnCalendar(e.year, e.month); } },
    { label: '複製', onClick: () => duplicate(T, e, x => ({ title: (x.title || '（無題の出来事）') + '（コピー）' })) },
    'sep',
    { label: 'ゴミ箱へ', danger: true, onClick: () => deleteEntity(T, e, eventTitle(e)) },
  ];
}

// ＋：出来事 / シナリオ / 誕生日（キャラ） を選ぶ
function chooseAdd() {
  chooser('年表に追加', [
    { label: '出来事', sub: 'シナリオ以外のできごと', onClick: newEvent },
    { label: 'シナリオ', sub: 'Emoklore / CoC', onClick: () => views.scenario.add() },
    { label: '誕生日', sub: 'PC・NPCを追加して誕生日を入力', onClick: () => views.character.add() },
  ]);
}

async function newEvent() {
  try {
    const init = { title: '', category: '出来事', character_ids: F.char ? [F.char] : [] };
    const e = await S.db.create(T, init);
    S.events.push(e);
    refresh();
    openDetail(T, e.id, { edit: true });
    setTimeout(() => $('#f-title')?.focus(), 60);
  } catch (err) { toast('作成できませんでした：' + err.message); }
}

/* ---------------- 出来事の詳細 ---------------- */
function detail(e) {
  const f = (path, label, type, opt) => field(T, e, path, label, type, opt);
  const sessionOpts = [{ value: '', label: '—' },
    ...[...S.sessions].sort((a, b) => (a.story_start || '9999').localeCompare(b.story_start || '9999'))
      .map(s => ({ value: s.id, label: s.title || '（無題）' }))];
  const sessionLink = h('div', { class: 'row-actions vkeep-host' });
  const drawLink = () => {
    const cur = find(T, e.id) || e;
    const s = cur.session_id && find('sessions', cur.session_id);
    sessionLink.replaceChildren(...(s ? [h('button', { class: 'btn small vkeep', type: 'button', onclick: () => openDetail('sessions', s.id) }, `『${s.title || '（無題）'}』を開く`)] : []));
  };
  drawLink();
  return [
    h('section', { class: 'section' }, h('h2', {}, '出来事'),
      f('title', 'タイトル', 'text', { ph: '例：灯と澪が出会う', onInput: v => { $('#detail-title').textContent = v || '（無題の出来事）'; } }),
      h('div', { class: 'two' }, f('category', '種類', 'select', { options: CATEGORIES }), visibilityField(T, e)),
      f('description', '内容', 'textarea', { rows: 3 }),
      f('tags', 'タグ', 'tags', { ph: '例：出会い、事件、海' }),
      h('div', { class: 'two' }, f('color', '色（年表・カレンダー）', 'color'))),
    canEdit() ? h('section', { class: 'section' }, h('h2', {}, '物語上の日付'),
      h('p', { class: 'muted small' }, '年だけ・年と月だけでもOK。年が空なら「時期不明」に並びます。'),
      h('div', { class: 'three' }, f('year', '年', 'int', { ph: '2019' }), f('month', '月', 'int', { ph: '8' }), f('day', '日', 'int', { ph: '12' })),
      h('div', { class: 'three' }, f('end_year', '終わりの年（任意）', 'int'), f('end_month', '月', 'int'), f('end_day', '日', 'int')),
      f('date_note', '日付メモ', 'text', { ph: '例：桜の散るころ／1999年夏頃' }))
      : h('section', { class: 'section' }, h('h2', {}, '物語上の日付'),
        viewValue('日付', fullDate(e)), viewValue('日付メモ', e.date_note)),
    h('section', { class: 'section wide' }, h('h2', {}, '関係するもの'),
      pickerField(T, e, 'character_ids', 'キャラクター', 'all'),
      canEdit() && f('session_id', '関係するシナリオ', 'select', { options: sessionOpts, onInput: drawLink, emptyNull: true }),
      sessionLink),
    canEdit() && historySection(T, e, LABELS),
    canEdit() && h('div', { class: 'danger-zone wide' },
      h('button', { class: 'btn danger', type: 'button', onclick: () => deleteEntity(T, e, eventTitle(e)) }, 'この出来事をゴミ箱へ')),
  ];
}

function fullDate(e) {
  if (e.year == null) return '';
  const one = (y, m, d) => `${y}年${m ? m + '月' : ''}${m && d ? d + '日' : ''}`;
  const a = one(e.year, e.month, e.day);
  if (!e.end_year && !e.end_month && !e.end_day) return a;
  return `${a}〜${one(e.end_year || e.year, e.end_month, e.end_day)}`;
}

// 他のタブから：日付をカレンダーで見る／キャラで年表を絞る
function showDate(dateStr) {
  const [y, m] = String(dateStr).split('-').map(Number);
  setTab('events');
  if (y && m) showOnCalendar(y, m);
}
function focusChar(id) {
  F.char = id;
  setTab('events');
}

views.events = {
  render, refresh, titleOf: eventTitle, detail, menu, add: chooseAdd, addLabel: '年表に追加',
  showOnCalendar: showDate, focusChar,
};
