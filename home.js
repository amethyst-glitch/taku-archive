// Main タブ：スクロールなしで各タブの要点をカードで見せるホーム
import { h, fmtDate } from './util.js';
import { S, views, find, memberColor, avatar, openDetail, setTab, localToday } from './core.js';
import { playText } from './scenario.js';

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const dayDiff = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
const withWeek = d => { const [y, m, dd] = d.split('-').map(Number); return `${fmtDate(d)}（${WEEK[new Date(y, m - 1, dd).getDay()]}）`; };
const untilText = n => (n === 0 ? '今日！' : n === 1 ? '明日' : `あと${n}日`);

function tile(area, title, onOpen, ...body) {
  return h('section', {
    class: `tile t-${area}`, style: { gridArea: area }, tabindex: onOpen ? '0' : null, role: onOpen ? 'button' : null,
    onclick: onOpen, onkeydown: onOpen ? e => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(); } : null,
  }, h('div', { class: 'tile-head' }, h('h2', {}, title), onOpen && h('span', { class: 'tile-go', 'aria-hidden': 'true' }, '›')),
  h('div', { class: 'tile-body' }, body));
}

function upcoming() {
  const today = localToday();
  return S.sessions.filter(s => !['通過', '中断'].includes(s.status))
    .map(s => ({ s, next: [...(s.play_dates || [])].filter(d => d >= today).sort()[0] || null }))
    .sort((a, b) => (a.next || '9999').localeCompare(b.next || '9999') || (a.s.status === '進行中' ? -1 : 1));
}

function nextTile() {
  const list = upcoming();
  const first = list[0];
  if (!first) {
    return tile('next', '次のシナリオ', () => setTab('scenario'),
      h('p', { class: 'muted' }, '予定のシナリオはありません'), h('p', { class: 'small muted' }, 'Scenario から追加できます'));
  }
  const { s, next } = first;
  const pcs = (s.pc_ids || []).map(id => find('characters', id)).filter(Boolean);
  const after = list.slice(1, 4);
  return tile('next', '次のシナリオ', () => openDetail('sessions', s.id),
    h('div', { class: 'next-when' },
      next ? [h('span', { class: 'next-count' }, untilText(dayDiff(localToday(), next))), h('span', { class: 'next-date' }, withWeek(next))]
        : h('span', { class: 'next-date' }, s.status === '進行中' ? '進行中・次回日程未定' : '日程未定')),
    h('div', { class: 'next-title' }, s.title || '（無題）'),
    h('div', { class: 'card-badges' },
      h('span', { class: 'badge sys' }, s.system),
      s.kp && h('span', { class: 'badge kp', style: { '--c': memberColor(s.kp) } }, 'KP ' + s.kp)),
    pcs.length > 0 && h('div', { class: 'avatar-row' }, pcs.map(c => h('span', { class: 'mini-pc' }, avatar(c, 26), c.name))),
    h('dl', { class: 'next-info' },
      s.story_start || s.story_note ? [h('dt', {}, '物語'), h('dd', {}, [s.story_start && fmtDate(s.story_start), s.story_note].filter(Boolean).join(' '))] : null,
      s.duration ? [h('dt', {}, '所要'), h('dd', {}, s.duration)] : null,
      s.memo ? [h('dt', {}, 'メモ'), h('dd', { class: 'clamp2' }, s.memo)] : null),
    s.ccfolia_url && h('a', { class: 'btn small room-link', href: s.ccfolia_url, target: '_blank', rel: 'noopener noreferrer', onclick: e => e.stopPropagation() }, 'ココフォリア部屋を開く'),
    after.length > 0 && h('div', { class: 'next-after small' }, h('span', { class: 'muted' }, 'その次'),
      h('ul', {}, after.map(({ s: x, next: n }) => h('li', {}, h('span', { class: 'na-date' }, n ? fmtDate(n).slice(5) : '未定'), x.title || '（無題）')))));
}

function scenarioTile() {
  const count = st => S.sessions.filter(s => s.status === st).length;
  const done = S.sessions.filter(s => s.status === '通過')
    .sort((a, b) => ([...(b.play_dates || [])].sort().at(-1) || '').localeCompare([...(a.play_dates || [])].sort().at(-1) || ''))[0];
  return tile('scen', 'Scenario', () => setTab('scenario'),
    h('div', { class: 'stat-row' },
      [['進行中', 'live'], ['予定', 'plan'], ['通過', 'done']].map(([st, cls]) =>
        h('div', { class: `stat-box st-${cls}` }, h('b', {}, count(st)), h('span', {}, st)))),
    done && h('div', { class: 'small last-done' }, h('span', { class: 'muted' }, '最近の通過：'), done.title || '（無題）',
      h('span', { class: 'muted' }, ' ' + (playText(done.play_dates).split('（')[0] || ''))));
}

function pcTile() {
  const pcs = S.characters.filter(c => c.kind === 'PC')
    .sort((a, b) => (a.status === '存命' ? 0 : 1) - (b.status === '存命' ? 0 : 1) || String(b.updated_at).localeCompare(String(a.updated_at)));
  const npc = S.characters.filter(c => c.kind === 'NPC').length;
  return tile('pcs', `Character  PC ${pcs.length}・NPC ${npc}`, () => setTab('character'),
    pcs.length ? h('div', { class: 'pc-strip' }, pcs.map(c => h('button', {
      class: 'pc-btn', type: 'button', onclick: e => { e.stopPropagation(); openDetail('characters', c.id); },
    }, avatar(c, 46), h('span', { class: 'pc-name' }, c.name || '（名前未設定）'),
    h('span', { class: 'pc-owner', style: { '--c': memberColor(c.owner) } }, c.owner || '')))) : h('p', { class: 'muted' }, 'まだPCがいません'));
}

function birthdayTile() {
  const today = localToday();
  const y = Number(today.slice(0, 4));
  const items = S.characters.filter(c => c.birth_month && c.birth_day).map(c => {
    const md = `${String(c.birth_month).padStart(2, '0')}-${String(c.birth_day).padStart(2, '0')}`;
    let d = `${y}-${md}`;
    if (d < today) d = `${y + 1}-${md}`;
    return { c, d, n: dayDiff(today, d) };
  }).sort((a, b) => a.n - b.n).slice(0, 3);
  return tile('bday', '近い誕生日', null,
    items.length ? h('ul', { class: 'bday-list' }, items.map(({ c, d, n }) => h('li', {},
      h('button', { class: 'bday-btn', type: 'button', onclick: () => openDetail('characters', c.id) },
        avatar(c, 22), h('span', { class: 'bday-name' }, c.name || '（名前未設定）'),
        h('span', { class: 'bday-when' }, `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`, h('small', {}, n === 0 ? ' 今日🎂' : ` ${untilText(n)}`))))))
      : h('p', { class: 'muted small' }, 'キャラクターに誕生日を入れるとここに出ます'));
}

function quoteTile() {
  const qs = S.latestQuotes.filter(q => q.body);
  if (!qs.length) return tile('quote', '名台詞', null, h('p', { class: 'muted small' }, 'シナリオに名台詞を残すとここに出ます'));
  // いいねが多いものを優先しつつ、開くたびに少し入れ替わる
  const pool = [...qs].sort((a, b) => (b.likes?.length || 0) - (a.likes?.length || 0)).slice(0, 5);
  const q = pool[Math.floor(Math.random() * pool.length)];
  const s = find('sessions', q.session_id);
  return tile('quote', q.kind || '名台詞', s ? () => openDetail('sessions', s.id) : null,
    h('blockquote', { class: 'home-quote' }, q.body),
    h('div', { class: 'small muted' }, [q.speaker, s?.title && `『${s.title}』`].filter(Boolean).join('　')));
}

function linksTile() {
  const go = (t, label, note) => h('button', { class: 'mini-tab', type: 'button', onclick: () => setTab(t) }, h('b', {}, label), h('span', { class: 'muted' }, note));
  return h('nav', { class: 'tile t-links', style: { gridArea: 'links' }, 'aria-label': 'その他のタブ' },
    go('rules', 'Rules', `ルール・技能${S.house_rules.length ? `／独自 ${S.house_rules.length}件` : ''}`), go('events', 'Events', `年表 ${S.events.length + S.sessions.filter(s => s.story_start).length}件`), go('others', 'Others', othersNote()));
}

function othersNote() {
  const unread = S.messages.filter(m => m.author !== S.me.name && !(m.read_by || []).includes(S.me.name)).length;
  const memos = S.memos.filter(m => !m.done).length;
  return [unread && `未読 ${unread}件`, memos && `メモ ${memos}件`].filter(Boolean).join('・') || 'メッセージ・メモ';
}

function render(main) {
  main.replaceChildren(h('div', { class: 'home' }, nextTile(), pcTile(), scenarioTile(), birthdayTile(), quoteTile(), linksTile()));
}

views.main = { render, refresh: () => { const m = document.getElementById('main'); if (m) render(m); } };
