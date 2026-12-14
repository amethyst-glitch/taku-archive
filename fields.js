// 自分たちで追加する項目（PC用・NPC用のテンプレート）
import { h, toast } from './util.js';
import { S, canEdit, field, queueSave, openModal, ask, openTrash } from './core.js';

export const FIELD_TYPES = [
  { value: 'text', label: '短い文章' },
  { value: 'textarea', label: '長い文章' },
  { value: 'number', label: '数字' },
  { value: 'select', label: '選択肢から選ぶ' },
  { value: 'date', label: '日付' },
  { value: 'url', label: 'URL' },
];
const KIND_LABEL = { PC: 'PCのみ', NPC: 'NPCのみ', both: 'PC・NPC両方' };

// よく使いそうな項目（ワンタップで追加）
const PRESETS = {
  PC: [
    { label: '通過後の変化', type: 'textarea' },
    { label: '口癖', type: 'text' },
    { label: '家族構成', type: 'textarea' },
    { label: 'テーマ曲', type: 'text', kind: 'both' },
    { label: '秘密', type: 'textarea', secret: true },
    { label: '探索者としての動機', type: 'textarea' },
  ],
  NPC: [
    { label: '正体', type: 'textarea', secret: true },
    { label: '立場', type: 'select', options: ['味方', '中立', '敵対', '不明'] },
    { label: '所属・組織', type: 'text' },
    { label: '初登場シナリオ', type: 'text' },
    { label: 'PCとの関係', type: 'textarea' },
  ],
};

export function fieldsFor(kind) {
  return S.custom_fields.filter(f => f.kind === kind || f.kind === 'both')
    .sort((a, b) => (a.sort - b.sort) || String(a.created_at).localeCompare(String(b.created_at)));
}

function inputFor(c, cf) {
  const path = `extra.${cf.id}`;
  const label = cf.label || '（名前のない項目）';
  const t = 'characters';
  switch (cf.type) {
    case 'textarea': return field(t, c, path, label, 'textarea', { rich: true });
    case 'number': return field(t, c, path, label, 'num');
    case 'select': return field(t, c, path, label, 'select', { options: [{ value: '', label: '—' }, ...(cf.options || []).map(o => ({ value: o, label: o }))] });
    case 'date': return field(t, c, path, label, 'date');
    case 'url': return field(t, c, path, label, 'url');
    default: return field(t, c, path, label, 'text');
  }
}

// キャラ詳細に出す「その他の項目」「秘密の項目」
export function customSections(c, onEdit) {
  const list = fieldsFor(c.kind);
  const open = list.filter(f => !f.secret), secret = list.filter(f => f.secret);
  const out = [];
  if (open.length || canEdit()) {
    out.push(h('section', { class: 'section' },
      h('div', { class: 'sec-head' }, h('h2', {}, `その他の項目（${c.kind}）`),
        canEdit() && h('button', { class: 'btn ghost small', type: 'button', onclick: onEdit }, '項目を編集')),
      open.length ? open.map(f => inputFor(c, f))
        : canEdit() && h('p', { class: 'muted small' }, `「項目を編集」から、${c.kind}用の項目を自由に追加できます。`)));
  }
  if (secret.length) {
    out.push(h('details', { class: 'section spoiler' },
      h('summary', {}, h('span', {}, '秘密の項目'), h('span', { class: 'muted small' }, 'タップで表示')),
      secret.map(f => inputFor(c, f))));
  }
  return out;
}

/* ---------------- 項目の編集画面 ---------------- */
export function openFieldManager(startKind, onChange) {
  let kind = startKind === 'NPC' ? 'NPC' : 'PC';
  const body = h('div', { class: 'fm' });
  const changed = () => onChange?.();

  const save = (f, key, v) => { queueSave('custom_fields', f.id, key, v); changed(); };

  const add = async preset => {
    const list = fieldsFor(kind);
    try {
      const f = await S.db.create('custom_fields', {
        kind: preset?.kind || kind, label: preset?.label || '', type: preset?.type || 'text',
        options: preset?.options || [], secret: !!preset?.secret, sort: (list.at(-1)?.sort || 0) + 10,
      });
      S.custom_fields.push(f);
      draw(); changed();
      if (!preset) body.querySelector(`[data-fid="${f.id}"] .fm-label`)?.focus();
      else toast(`「${f.label}」を追加しました`);
    } catch (e) { toast('追加できませんでした：' + e.message); }
  };

  const row = (f, i, list) => {
    const label = h('input', { class: 'fm-label', value: f.label, placeholder: '項目の名前', 'aria-label': '項目の名前', oninput: e => save(f, 'label', e.target.value) });
    const type = h('select', { 'aria-label': '種類', onchange: e => { save(f, 'type', e.target.value); draw(); } },
      FIELD_TYPES.map(t => h('option', { value: t.value }, t.label)));
    type.value = f.type;
    const target = h('select', { 'aria-label': '対象', onchange: e => { save(f, 'kind', e.target.value); draw(); } },
      Object.entries(KIND_LABEL).map(([v, l]) => h('option', { value: v }, l)));
    target.value = f.kind;
    const opts = f.type === 'select' && h('input', {
      value: (f.options || []).join('、'), placeholder: '選択肢を「、」区切りで（例：味方、中立、敵対）', 'aria-label': '選択肢',
      oninput: e => save(f, 'options', e.target.value.split(/[,、，]/).map(s => s.trim()).filter(Boolean)),
    });
    const move = d => {
      const arr = [...list];
      const j = i + d;
      if (j < 0 || j >= arr.length) return;
      [arr[i], arr[j]] = [arr[j], arr[i]];
      arr.forEach((x, n) => { if (x.sort !== (n + 1) * 10) save(x, 'sort', (n + 1) * 10); });
      draw();
    };
    return h('div', { class: 'fm-row', dataset: { fid: f.id } },
      h('div', { class: 'fm-top' }, label,
        h('button', { class: 'btn ghost small', type: 'button', 'aria-label': '上へ', disabled: i === 0, onclick: () => move(-1) }, '↑'),
        h('button', { class: 'btn ghost small', type: 'button', 'aria-label': '下へ', disabled: i === list.length - 1, onclick: () => move(1) }, '↓')),
      h('div', { class: 'fm-mid' }, type, target),
      opts,
      h('div', { class: 'fm-bottom' },
        h('label', { class: 'fm-check' },
          h('input', { type: 'checkbox', checked: f.secret, onchange: e => { save(f, 'secret', e.target.checked); } }),
          '秘密の項目（普段は閉じておく）'),
        h('button', {
          class: 'btn ghost small danger-text', type: 'button',
          onclick: async () => {
            if (!(await ask(`項目「${f.label || '（名前なし）'}」を削除しますか？\n入力済みの内容は消えずに残り、「削除した項目」から戻せます。`, '削除'))) return;
            try {
              await S.db.remove('custom_fields', f.id);
              S.custom_fields = S.custom_fields.filter(x => x.id !== f.id);
              draw(); changed();
            } catch (e) { toast('削除できませんでした：' + e.message); }
          },
        }, '削除')));
  };

  const draw = () => {
    const list = fieldsFor(kind);
    const have = new Set(list.map(f => f.label));
    const presets = PRESETS[kind].filter(p => !have.has(p.label));
    body.replaceChildren(
      h('div', { class: 'seg' }, ['PC', 'NPC'].map(k => h('button', {
        class: 'seg-btn' + (kind === k ? ' on' : ''), type: 'button', onclick: () => { kind = k; draw(); },
      }, `${k}の項目`))),
      h('p', { class: 'muted small' }, `${kind}の詳細ページの「その他の項目」に、ここで作った項目が並びます。変更はすぐ保存され、相方の画面にも反映されます。`),
      h('div', { class: 'fm-list' }, list.length ? list.map((f, i) => row(f, i, list)) : h('p', { class: 'muted small' }, 'まだ項目がありません')),
      h('div', { class: 'row-actions' }, h('button', { class: 'btn primary small', type: 'button', onclick: () => add() }, '＋ 項目を追加')),
      presets.length > 0 && h('div', { class: 'fm-presets' }, h('span', { class: 'label muted small' }, 'よく使う項目から追加'),
        h('div', { class: 'toggle-chips' }, presets.map(p => h('button', { class: 'tchip', type: 'button', onclick: () => add(p) }, '＋ ' + p.label)))),
      h('div', { class: 'row-actions end' }, h('button', {
        class: 'btn ghost small', type: 'button',
        onclick: () => openTrash('custom_fields', s => `${s.label || '（名前なし）'}（${KIND_LABEL[s.kind] || ''}）`, changed),
      }, '削除した項目を戻す')));
  };
  draw();
  openModal('項目の編集', body);
  return { redraw: () => { if (!body.contains(document.activeElement)) draw(); }, isOpen: () => document.body.contains(body) };
}

