// イメージソング：Others の Songs と、キャラ詳細の「イメージソング」
import { h, $, toast, richText } from './util.js';
import { richArea } from './rich.js';
import { CONFIG } from './config.js';
import {
  S, isEditor, find, avatar, kebab, openModal, ask, queueSave, flushSaves, openTrash, visOptions, byPosition, moveInList,
  openDetail, genreBadge, refreshList,
} from './core.js';

const T = 'songs';
const SF = { q: '', char: '', genre: '' };
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const normUrl = u => { u = u.trim(); return !u || /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : 'https://' + u; };
export const songTitle = s => s.title || host(s.url) || '（曲名なし）';

export const songsOf = charId => S.songs.filter(s => (s.character_ids || []).includes(charId)).sort(byPosition);

/* ---------------- Others の Songs ---------------- */
export function renderSongs(box) {
  const q = h('input', {
    type: 'search', placeholder: '曲名・アーティスト・キャラで検索', value: SF.q, 'aria-label': '曲を検索',
    oninput: e => { SF.q = e.target.value; drawSongs(); },
  });
  const charSel = h('select', { 'aria-label': 'キャラで絞り込み', onchange: e => { SF.char = e.target.value; drawSongs(); } },
    h('option', { value: '' }, 'キャラ：すべて'),
    sortedChars().map(c => h('option', { value: c.id }, `${c.kind}｜${c.name || '（名前未設定）'}`)));
  charSel.value = SF.char;
  const genreSel = h('select', { 'aria-label': 'ジャンルで絞り込み', onchange: e => { SF.genre = e.target.value; drawSongs(); } },
    h('option', { value: '' }, 'ジャンル：すべて'), (CONFIG.genres || []).map(g => h('option', { value: g }, g)));
  genreSel.value = SF.genre;
  box.replaceChildren(
    h('div', { class: 'song-bar' }, q, charSel, genreSel,
      isEditor() && h('button', { class: 'btn ghost small', type: 'button', onclick: () => openTrash(T, songTitle, drawSongs) }, 'ゴミ箱')),
    h('div', { id: 'songs', class: 'song-list' }));
  drawSongs();
}

function filtered() {
  const q = SF.q.trim().toLowerCase();
  return [...S.songs].sort(byPosition).filter(s =>
    (!SF.char || (s.character_ids || []).includes(SF.char)) &&
    (!SF.genre || (s.genres || []).includes(SF.genre)) &&
    (!q || [s.title, s.artist, s.note, ...(s.character_ids || []).map(id => find('characters', id)?.name || '')].join(' ').toLowerCase().includes(q)));
}

export function drawSongs() {
  const box = $('#songs');
  if (!box) return;
  const list = filtered();
  box.replaceChildren(...(list.length ? list.map(s => songCard(s, list))
    : [h('p', { class: 'muted small empty' }, S.songs.length ? '条件に合う曲がありません' : 'まだ曲がありません。右下の「＋」から追加できます。')]));
}

function songCard(s, list) {
  const chars = (s.character_ids || []).map(id => find('characters', id)).filter(Boolean);
  const i = list.findIndex(x => x.id === s.id);
  const menu = () => [
    { label: '編集', onClick: () => editSong(s) },
    s.url && { label: 'URLを開く', onClick: () => window.open(s.url, '_blank', 'noopener') },
    { label: '↑ へ', disabled: i <= 0, onClick: () => { moveInList(T, list, s.id, -1); drawSongs(); } },
    { label: '↓ へ', disabled: i >= list.length - 1, onClick: () => { moveInList(T, list, s.id, 1); drawSongs(); } },
    'sep',
    { label: 'ゴミ箱へ', danger: true, onClick: () => removeSong(s) },
  ];
  return h('article', { class: 'song card', dataset: { id: s.id }, onclick: isEditor() ? () => editSong(s) : null, style: { cursor: isEditor() ? 'pointer' : 'default' } },
    isEditor() ? kebab(menu) : null,
    h('div', { class: 'song-head' },
      h('span', { class: 'song-ico', 'aria-hidden': 'true' }, '♪'),
      h('div', { class: 'song-names' },
        h('b', { class: 'song-title' }, songTitle(s), s.visibility && s.visibility !== 'all' ? h('span', { class: 'link-vis' }, ' 🔒') : null),
        s.artist && h('span', { class: 'muted small' }, s.artist)),
      s.url && h('a', { class: 'btn small', href: s.url, target: '_blank', rel: 'noopener noreferrer', onclick: e => e.stopPropagation() }, '開く')),
    (chars.length || (s.genres || []).length) ? h('div', { class: 'chips' },
      chars.map(c => h('button', {
        class: 'pchip', type: 'button', onclick: e => { e.stopPropagation(); openDetail('characters', c.id); },
      }, avatar(c, 20), c.name || '（名前未設定）')),
      (s.genres || []).map(g => genreBadge(g))) : null,
    s.note && h('p', { class: 'song-note' }, richText(s.note)));
}

const sortedChars = () => [...S.characters].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'PC' ? -1 : 1) || (a.kana || a.name).localeCompare(b.kana || b.name, 'ja'));

/* ---------------- 追加・編集 ---------------- */
export function editSong(song, preset = {}) {
  if (!isEditor()) return;
  const isNew = !song;
  const cur = song || { title: '', artist: '', url: '', character_ids: [], genres: [], note: '', visibility: 'all', ...preset };
  let ids = [...(cur.character_ids || [])];
  let genres = [...(cur.genres || [])];
  const inp = (label, key, attrs = {}) => {
    const el = h('input', { ...attrs, value: cur[key] || '' });
    return [h('label', { class: 'lk-field' }, h('span', {}, label), el), el];
  };
  const [fTitle, title] = inp('曲名', 'title', { placeholder: '例：夜明けの歌' });
  const [fArtist, artist] = inp('アーティスト（任意）', 'artist', {});
  const [fUrl, url] = inp('URL（任意）', 'url', { type: 'url', inputmode: 'url', placeholder: 'https://…（YouTube・Spotify など）', autocapitalize: 'off' });
  const note = richArea({ rows: 2, placeholder: '例：エンディングで流したい', label: 'メモ', value: cur.note || '' });
  const vis = h('select', {}, visOptions().map(o => h('option', { value: o.value, selected: (cur.visibility || 'all') === o.value }, o.label)));

  const charBox = h('div', { class: 'toggle-chips' });
  const drawChars = () => charBox.replaceChildren(...sortedChars().map(c => h('button', {
    class: 'tchip' + (ids.includes(c.id) ? ' on' : ''), type: 'button', 'aria-pressed': String(ids.includes(c.id)),
    onclick: () => { ids = ids.includes(c.id) ? ids.filter(x => x !== c.id) : [...ids, c.id]; drawChars(); },
  }, c.name || '（名前未設定）')));
  drawChars();
  const genreBox = h('div', { class: 'toggle-chips' });
  const drawGenres = () => genreBox.replaceChildren(...[...(CONFIG.genres || []), ...genres.filter(g => !(CONFIG.genres || []).includes(g))].map(g => h('button', {
    class: 'tchip' + (genres.includes(g) ? ' on' : ''), type: 'button', 'aria-pressed': String(genres.includes(g)),
    onclick: () => { genres = genres.includes(g) ? genres.filter(x => x !== g) : [...genres, g]; drawGenres(); },
  }, g)));
  drawGenres();

  const save = async () => {
    const v = {
      title: title.value.trim(), artist: artist.value.trim(), url: normUrl(url.value), note: note.value.trim(),
      character_ids: ids, genres, visibility: vis.value,
    };
    if (!v.title && !v.url) { toast('曲名かURLを入れてください'); title.focus(); return; }
    try {
      if (isNew) {
        const max = Math.max(0, ...S.songs.map(x => x.position ?? 0));
        S.songs.push(await S.db.create(T, { ...v, position: max + 10 }));
      } else {
        for (const [k, x] of Object.entries(v)) if (JSON.stringify(song[k] ?? '') !== JSON.stringify(x)) queueSave(T, song.id, k, x);
        await flushSaves();
        if (!['all', 'members', S.me.name].includes(v.visibility)) S.songs = S.songs.filter(x => x.id !== song.id);
      }
      close(); refreshSongViews();
    } catch (e) { toast('保存できませんでした：' + e.message); }
  };
  const close = openModal(isNew ? '曲を追加' : '曲を編集',
    h('form', { class: 'lk-form', novalidate: true, onsubmit: e => { e.preventDefault(); save(); } },
      fTitle, fArtist, fUrl,
      h('div', { class: 'lk-field' }, h('span', {}, 'キャラクター'), charBox),
      h('div', { class: 'lk-field' }, h('span', {}, 'ジャンル'), genreBox),
      h('div', { class: 'lk-field' }, h('span', { onclick: () => note.focus() }, 'メモ（任意）'), note),
      h('label', { class: 'lk-field' }, h('span', {}, '見える人'), vis),
      h('div', { class: 'row-actions end' },
        !isNew && h('button', { class: 'btn ghost danger', type: 'button', onclick: () => { close(); removeSong(song); } }, 'ゴミ箱へ'),
        h('button', { class: 'btn primary', type: 'submit' }, isNew ? '追加' : '保存'))));
  setTimeout(() => title.focus(), 50);
}

async function removeSong(s) {
  if (!(await ask(`「${songTitle(s)}」をゴミ箱に移しますか？`, 'ゴミ箱へ'))) return;
  try {
    await S.db.remove(T, s.id);
    S.songs = S.songs.filter(x => x.id !== s.id);
    refreshSongViews(); toast('ゴミ箱に移しました');
  } catch (e) { toast('削除できませんでした：' + e.message); }
}

export function refreshSongViews() {
  drawSongs();
  $('#char-songs')?._redraw?.();
  refreshList();
}

/* ---------------- キャラ詳細の「イメージソング」 ---------------- */
export function charSongsSection(c) {
  const box = h('div', { id: 'char-songs', class: 'appear-list vkeep-host' });
  const draw = () => {
    const list = songsOf(c.id);
    box.replaceChildren(
      ...list.map(s => h('div', { class: 'appear-row song-row vkeep' },
        h('span', { class: 'song-ico small', 'aria-hidden': 'true' }, '♪'),
        h('span', { class: 'appear-title' }, songTitle(s), s.artist ? h('span', { class: 'muted small' }, `　${s.artist}`) : null),
        h('span', { class: 'row-actions' },
          s.url && h('a', { class: 'btn small', href: s.url, target: '_blank', rel: 'noopener noreferrer' }, '開く'),
          isEditor() && h('button', { class: 'btn ghost small', type: 'button', onclick: () => editSong(s) }, '編集')))),
      ...(list.length ? [] : [h('p', { class: 'muted small' }, 'まだありません。')]),
      isEditor() ? h('div', { class: 'row-actions' }, h('button', {
        class: 'btn small', type: 'button',
        onclick: () => { const cur = find('characters', c.id) || c; editSong(null, { character_ids: [c.id], genres: [...(cur.genres || [])], visibility: cur.visibility || 'all' }); },
      }, '＋ 曲を追加')) : null);
  };
  draw();
  box._redraw = draw;
  // 曲がなく、編集もできない人には出さない
  if (!isEditor() && !songsOf(c.id).length) return null;
  return h('section', { class: 'section', dataset: { keep: isEditor() ? '1' : '' } }, h('h2', {}, 'イメージソング'), box);
}
