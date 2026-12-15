// ランダムセリフ：Main のダッシュボードに、時間帯に合ったセリフを1つずつ出す（見えるのは ふみ・さよ だけ）
import { h, toast } from './util.js';
import { S, find, avatar, kebab, moveInList, byPosition, queueSave, flushSaves, openModal, ask, openTrash } from './core.js';

const T = 'lines';

// 時間帯（from〜to 時。to の時台まで含む）。'all' はいつでも出る
export const SLOTS = [
  { id: 'all', label: '全日', hours: 'いつでも' },
  { id: 'morning', label: '朝', hours: '6〜10時', from: 6, to: 10 },
  { id: 'noon', label: '昼', hours: '11〜15時', from: 11, to: 15 },
  { id: 'evening', label: '夕方', hours: '16〜19時', from: 16, to: 19 },
  { id: 'night', label: '夜', hours: '20〜23時', from: 20, to: 23 },
  { id: 'late', label: '深夜', hours: '0〜5時', from: 0, to: 5 },
];
const slotOf = id => SLOTS.find(s => s.id === id) || SLOTS[0];
export function currentSlot(d = new Date()) {
  const hr = d.getHours();
  return SLOTS.find(s => s.from != null && hr >= s.from && hr <= s.to) || SLOTS[0];
}

// 話した人：キャラと紐づいていればそのキャラ、いなければ手入力の名前
// （紐づいたキャラが見えない・見つからないときは名前を出さない。公開範囲が自分以外のキャラの名前が出ないように）
export function speakerOf(l) {
  if (l.character_id) {
    const c = find('characters', l.character_id);
    return c ? { name: c.name || '（名前未設定）', char: c } : { name: '', char: null };
  }
  return { name: (l.speaker || '').trim(), char: null };
}

// いまの時間帯に出せるセリフ（その時間帯＋全日）
export function poolNow(d = new Date()) {
  const cur = currentSlot(d).id;
  return S.lines.filter(l => (l.body || '').trim() && (l.slot === cur || l.slot === 'all' || !SLOTS.some(s => s.id === l.slot)));
}
// ランダムに1つ選ぶ。直前に出したものは、ほかに候補があれば続けて出さない
export function pickLine(prevId) {
  const pool = poolNow();
  if (!pool.length) return null;
  const cand = pool.length > 1 ? pool.filter(l => l.id !== prevId) : pool;
  return cand[Math.floor(Math.random() * cand.length)];
}

/* ---------------- 一覧（⋯ →「セリフの一覧・追加」） ---------------- */
let onChange = () => {};
export function openLines(changed) {
  if (changed) onChange = changed;
  const cur = currentSlot().id;
  const groups = SLOTS.map(s => {
    const list = S.lines.filter(l => (SLOTS.some(x => x.id === l.slot) ? l.slot : 'all') === s.id).sort(byPosition);
    return h('section', { class: 'ln-group' },
      h('h3', { class: 'ln-group-head' }, s.label, h('span', { class: 'muted small' }, `${s.hours}・${list.length}件`),
        s.id === cur || (s.id === 'all') ? h('span', { class: 'badge ln-now' }, 'いま出る') : null),
      list.length
        ? h('ul', { class: 'ln-list' }, list.map((l, i) => lineRow(l, list, i)))
        : h('p', { class: 'muted small ln-none' }, 'まだありません'));
  });
  openModal('セリフ',
    h('p', { class: 'muted small' }, 'Main を開くたびに、いまの時間帯（と全日）のセリフから1つをランダムで出します。カードをタップすると次のセリフに変わります。ふみ・さよ にだけ見えます。'),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn ghost small', type: 'button', onclick: () => openTrash(T, s => `「${(s.body || '').slice(0, 30)}」`, () => openLines()) }, 'ゴミ箱'),
      h('button', { class: 'btn primary small', type: 'button', onclick: () => editLine(null) }, '＋ セリフを追加')),
    groups);
}

function lineRow(l, list, i) {
  const sp = speakerOf(l);
  const menu = () => [
    { label: '編集', onClick: () => editLine(l) },
    { label: '↑ へ', disabled: i <= 0, onClick: () => { moveInList(T, list, l.id, -1); openLines(); } },
    { label: '↓ へ', disabled: i >= list.length - 1, onClick: () => { moveInList(T, list, l.id, 1); openLines(); } },
    'sep',
    { label: 'ゴミ箱へ', danger: true, onClick: () => removeLine(l) },
  ];
  return h('li', { class: 'ln-row' },
    h('button', { class: 'ln-item', type: 'button', onclick: () => editLine(l) },
      h('span', { class: 'ln-body' }, l.body || '（空のセリフ）'),
      sp.name && h('span', { class: 'ln-who muted small' }, '― ', sp.name)),
    kebab(menu));
}

/* ---------------- 追加・編集 ---------------- */
const FREE = '__free';
function editLine(l, slot) {
  const isNew = !l;
  const cur = l || { body: '', character_id: null, speaker: '', slot: slot || 'all' };
  const body = h('textarea', { rows: 3, placeholder: '例：大丈夫、ちゃんと覚えてるから。' });
  body.value = cur.body || '';

  // 話した人：キャラから選ぶ。キャラにいない人だけ手入力
  const chars = [...S.characters].sort((a, b) => (a.kana || a.name || '').localeCompare(b.kana || b.name || '', 'ja'));
  const opt = c => h('option', { value: c.id }, c.name || '（名前未設定）');
  const who = h('select', {},
    h('option', { value: '' }, '—（なし）'),
    h('optgroup', { label: 'PC' }, chars.filter(c => c.kind !== 'NPC').map(opt)),
    h('optgroup', { label: 'NPC' }, chars.filter(c => c.kind === 'NPC').map(opt)),
    cur.character_id && !find('characters', cur.character_id) ? h('option', { value: cur.character_id }, '（見えない／消えたキャラ）') : null,
    h('option', { value: FREE }, 'キャラにいない人（名前を入力）'));
  who.value = cur.character_id || (cur.speaker ? FREE : '');
  const free = h('input', { value: cur.speaker || '', placeholder: '話した人の名前' });
  const freeWrap = h('label', { class: 'lk-field' }, h('span', {}, '名前'), free);
  const syncFree = () => { freeWrap.hidden = who.value !== FREE; };
  who.addEventListener('change', () => { syncFree(); if (who.value === FREE) free.focus(); });
  syncFree();

  const slotSel = h('select', {}, SLOTS.map(s => h('option', { value: s.id }, `${s.label}（${s.hours}）`)));
  slotSel.value = slotOf(cur.slot).id;

  const save = async () => {
    const isFree = who.value === FREE;
    const v = {
      body: body.value.trim(),
      character_id: !isFree && who.value ? who.value : null,
      speaker: isFree ? free.value.trim() : '',
      slot: slotSel.value,
    };
    if (!v.body) { toast('セリフを入れてください'); body.focus(); return; }
    try {
      if (isNew) {
        const max = Math.max(0, ...S.lines.filter(x => x.slot === v.slot).map(x => x.position ?? 0));
        S.lines.push(await S.db.create(T, { ...v, position: max + 10 }));
      } else {
        for (const [k, x] of Object.entries(v)) if ((l[k] ?? null) !== x && !(k === 'speaker' && (l[k] ?? '') === x)) queueSave(T, l.id, k, x);
        await flushSaves();
      }
      onChange();
      openLines();
      toast(isNew ? '追加しました' : '保存しました');
    } catch (e) { toast('保存できませんでした：' + e.message); }
  };

  openModal(isNew ? 'セリフを追加' : 'セリフを編集',
    h('form', { class: 'lk-form', novalidate: true, onsubmit: e => { e.preventDefault(); save(); } },
      h('label', { class: 'lk-field' }, h('span', {}, 'セリフ'), body),
      h('label', { class: 'lk-field' }, h('span', {}, '話した人'), who),
      freeWrap,
      h('label', { class: 'lk-field' }, h('span', {}, '時間帯'), slotSel),
      h('div', { class: 'row-actions end' },
        h('button', { class: 'btn ghost', type: 'button', onclick: () => openLines() }, '一覧に戻る'),
        !isNew && h('button', { class: 'btn ghost danger', type: 'button', onclick: () => removeLine(l) }, 'ゴミ箱へ'),
        h('button', { class: 'btn primary', type: 'submit' }, isNew ? '追加' : '保存'))));
  setTimeout(() => body.focus(), 50);
}

async function removeLine(l) {
  if (!(await ask(`「${(l.body || '').slice(0, 30)}」をゴミ箱に移しますか？`, 'ゴミ箱へ'))) return;
  try {
    await S.db.remove(T, l.id);
    S.lines = S.lines.filter(x => x.id !== l.id);
    onChange();
    openLines();
    toast('ゴミ箱に移しました');
  } catch (e) { toast('削除できませんでした：' + e.message); }
}

// ダッシュボードのカードに出す、話した人の表示（キャラなら小さいアイコンつき）
export function speakerChip(l) {
  const sp = speakerOf(l);
  if (!sp.name) return null;
  return h('span', { class: 'ln-speaker' }, sp.char ? avatar(sp.char, 22) : null, h('span', {}, sp.name));
}
