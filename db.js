// データの出し入れ。Supabase 版とデモ版が同じ形で使えるようにしています。
import { CONFIG } from './config.js';
import { defaultCards, defaultSkills } from './rules-data.js';

const viewToken = new URLSearchParams(location.search).get('view') || '';
const MAIN_TABLES = ['sessions', 'characters', 'events', 'house_rules', 'links', 'songs', 'lines'];

export async function createDB() {
  if (!CONFIG.supabaseUrl || !CONFIG.supabaseAnonKey) return new DemoDB();
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  const sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
    global: { headers: viewToken ? { 'x-share-token': viewToken } : {} },
    auth: { persistSession: true, autoRefreshToken: true },
  });
  return new SupaDB(sb);
}

function must({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}
function cleanSnapshot(entry) {
  const snap = { ...entry.snapshot };
  if ([...MAIN_TABLES, 'rule_cards', 'skill_rows'].includes(entry.table_name)) { delete snap.updated_at; delete snap.updated_by; }
  return snap;
}

/* =========================== Supabase =========================== */
class SupaDB {
  constructor(sb) { this.sb = sb; this.mode = 'supabase'; this.me = { role: 'none' }; }

  async init() {
    const { data: { session } } = await this.sb.auth.getSession();
    if (session) {
      const m = must(await this.sb.from('members').select('name').eq('user_id', session.user.id).maybeSingle());
      this.me = m ? { role: 'editor', name: m.name } : { role: 'nomember', email: session.user.email };
    } else if (viewToken) {
      this.me = { role: 'viewer' };
    }
    return this.me;
  }
  async signIn(email, password) { must(await this.sb.auth.signInWithPassword({ email, password })); }
  async signOut() { await this.sb.auth.signOut(); }
  async members() { return must(await this.sb.from('members').select('name').order('name')).map(m => m.name); }
  async shareLink() {
    const token = must(await this.sb.rpc('get_share_token'));
    return `${location.origin}${location.pathname}?view=${token}`;
  }

  // ---- シナリオ・キャラクター共通 ----
  async list(table) { return must(await this.sb.from(table).select('*')); }
  async get(table, id) { return must(await this.sb.from(table).select('*').eq('id', id).maybeSingle()); }
  async create(table, init) { return must(await this.sb.from(table).insert(init).select().single()); }
  async update(table, id, patch) { must(await this.sb.from(table).update(patch).eq('id', id)); }
  async remove(table, id) { must(await this.sb.from(table).delete().eq('id', id)); }
  async mergeJson(table, id, col, val) { must(await this.sb.rpc('merge_json', { p_table: table, p_id: id, p_col: col, p_val: val })); }

  // ---- 名台詞 ----
  async listQuotes(sid) { return must(await this.sb.from('quotes').select('*').eq('session_id', sid).order('created_at')); }
  async latestQuotes(n) { return must(await this.sb.from('quotes').select('*').order('created_at', { ascending: false }).limit(n)); }
  async addQuote(sid, q) { return must(await this.sb.from('quotes').insert({ session_id: sid, ...q }).select().single()); }
  async updateQuote(id, patch) { must(await this.sb.from('quotes').update(patch).eq('id', id)); }
  async deleteQuote(id) { must(await this.sb.from('quotes').delete().eq('id', id)); }

  // ---- ファイル ----
  async listFiles(sid) { return must(await this.sb.from('session_files').select('*').eq('session_id', sid).order('created_at')); }
  async uploadFile(sid, file) {
    const ext = (file.name.match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0];
    const path = `${sid}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;
    must(await this.sb.storage.from('logs').upload(path, file, { contentType: file.type || 'application/octet-stream' }));
    return must(await this.sb.from('session_files').insert({ session_id: sid, path, name: file.name, size: file.size }).select().single());
  }
  // キャラ画像：公開フォルダ（avatars）に保存して、そのURLを返す
  async uploadImage(blob) {
    const path = `${crypto.randomUUID()}.jpg`;
    must(await this.sb.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' }));
    return this.sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
  }
  async fileUrl(f) { return must(await this.sb.storage.from('logs').createSignedUrl(f.path, 3600, { download: f.name })).signedUrl; }
  async deleteFile(id) { must(await this.sb.from('session_files').delete().eq('id', id)); }

  // ---- 履歴・ゴミ箱 ----
  async history(rowId) {
    return must(await this.sb.from('history').select('*').eq('row_id', rowId).order('id', { ascending: false }).limit(60));
  }
  async deletedChildren(sid) {
    const rows = must(await this.sb.from('history').select('*').eq('op', 'DELETE')
      .in('table_name', ['quotes', 'session_files']).eq('snapshot->>session_id', sid)
      .order('id', { ascending: false }).limit(30));
    const [q, f] = await Promise.all([this.listQuotes(sid), this.listFiles(sid)]);
    const alive = new Set([...q, ...f].map(x => x.id));
    return rows.filter(r => !alive.has(r.row_id));
  }
  async recentHistory(n) {
    return must(await this.sb.from('history').select('*').order('id', { ascending: false }).limit(n));
  }
  async deleteHistory(id) { must(await this.sb.from('history').delete().eq('id', id)); }
  async trash(table) {
    return must(await this.sb.from('history').select('*')
      .eq('table_name', table).eq('op', 'DELETE').order('id', { ascending: false }).limit(50));
  }
  async restore(entry) {
    must(await this.sb.from(entry.table_name).upsert(cleanSnapshot(entry)));
    if (entry.table_name === 'sessions' && entry.op === 'DELETE') {
      // 一緒に消えた名台詞・ファイルも戻す
      const t = new Date(entry.changed_at).getTime();
      const kids = must(await this.sb.from('history').select('*').eq('op', 'DELETE')
        .in('table_name', ['quotes', 'session_files']).eq('snapshot->>session_id', entry.row_id));
      for (const k of kids) {
        if (Math.abs(new Date(k.changed_at).getTime() - t) > 15000) continue;
        must(await this.sb.from(k.table_name).upsert(k.snapshot));
      }
    }
  }

  // ---- リアルタイム ----
  subscribe(cb) {
    if (this.me.role !== 'editor') return;
    this.sb.channel('db-changes')
      .on('postgres_changes', { event: '*', schema: 'public' }, p => cb(p.table, p.eventType, p.new, p.old))
      .subscribe();
  }
  joinPresence(name, onSync) {
    const ch = this.sb.channel('presence-room', { config: { presence: { key: name } } });
    ch.on('presence', { event: 'sync' }, () => {
      const list = Object.values(ch.presenceState()).flat().map(({ name, target, field }) => ({ name, target, field }));
      onSync(list);
    });
    ch.subscribe(status => { if (status === 'SUBSCRIBED') ch.track({ name, target: null, field: null }); });
    this._presence = ch;
    this._presenceName = name;
  }
  setPresence(target, field) { this._presence?.track({ name: this._presenceName, target, field }); }
}

/* =========================== デモ =========================== */
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
const now = () => new Date().toISOString();
const clone = v => JSON.parse(JSON.stringify(v));

const BLANK = {
  sessions: () => ({
    title: '', system: 'エモクロア', status: '予定', kp: '', ccfolia_url: '', source_url: '', author: '',
    duration: '', play_dates: [], story_start: null, story_end: null, story_note: '', pc_ids: [], npc_ids: [],
    handouts: '', entities: '', ending: '', outcome: '', growth: '', tags: [], memo: '', visibility: 'all', color: '',
  }),
  characters: () => ({
    kind: 'PC', genres: [], name: '', kana: '', owner: '', status: '存命', color: '', avatar: '', age: '',
    birth_year: null, birth_month: null, birth_day: null, gender: '', height: '', job: '', first_person: '',
    avatar_full: '', nickname: '', appearance: '', personality: '', background: '', likes: '', dislikes: '', relations: '',
    catchphrase: '', charash_url: '', cs6_url: '', cs_diff_url: '', cs7_url: '', other_url: '', base_date: null, tags: [], memo: '', coc: {}, emo: {}, extra: {}, visibility: 'all',
  }),
  events: () => ({
    title: '', category: '出来事', year: null, month: null, day: null, end_year: null, end_month: null, end_day: null,
    date_note: '', character_ids: [], session_id: null, description: '', tags: [], visibility: 'all', color: '',
  }),
  messages: () => ({ body: '', author: '', read_by: [], likes: [], pinned: false }),
  memos: () => ({ body: '', color: 'yellow', done: false, pinned: false, pinned_by: [], visibility: 'members', author: '', position: null }),
  house_rules: () => ({ title: '', system: '共通', category: '進行・その他', body: '', tags: [], visibility: 'all', position: null }),
  custom_fields: () => ({ kind: 'PC', label: '', type: 'text', options: [], secret: false, sort: 0 }),
  links: () => ({ title: '', url: '', category: 'ツール', note: '', visibility: 'all', position: null, icon: '' }),
  songs: () => ({ title: '', artist: '', url: '', character_ids: [], genres: [], note: '', visibility: 'all', position: null }),
  label_colors: () => ({ kind: 'tag', name: '', color: '' }),
  rule_cards: () => ({ system: 'emoklore', title: '', lead: '', items: {}, position: null }),
  skill_rows: () => ({ list: 'emoklore', grp: '', name: '', val: '', note: '', emo: '', v6: '', v7: '', position: null }),
  lines: () => ({ body: '', character_id: null, speaker: '', slot: 'all', position: null, image: '' }),
};

function seed() {
  const mk = (table, o) => ({ ...BLANK[table](), id: uid(), created_at: now(), updated_at: now(), updated_by: 'ふみ', ...o });
  const akari = mk('characters', {
    kind: 'PC', genres: ['探偵と刑事'], name: '朝霧 灯', kana: 'あさぎり あかり', owner: 'ふみ', color: '#e58fa8', age: '24', birth_year: 1995, birth_month: 12, birth_day: 16, base_date: '2019-08-12',
    gender: '女性', height: '158cm', job: '古書店員', first_person: 'わたし', personality: '穏やかだけど頑固。困っている人を放っておけない。',
    likes: '古い地図、ミルクティー', dislikes: '雷', catchphrase: '大丈夫、ちゃんと覚えてるから。', tags: ['続投'],
    emo: { body: '2', dex: '3', spirit: '4', senses: '3', intellect: '3', charm: '2', social: '1', luck: '2', hp: '12', hp_max: '12', mp: '8', mp_max: '8', reso: '3',
      emo_front: '慈愛', emo_back: '執着', roots: '喪失', skills: [{ name: '観察', value: '2' }, { name: '知識', value: '1' }] },
  });
  const mio = mk('characters', {
    kind: 'PC', genres: ['探偵と刑事', '旧捜査一課'], name: '鳴海 澪', kana: 'なるみ みお', owner: 'さよ', color: '#6f9ed8', age: '26', birth_month: 3, birth_day: 2,
    gender: '女性', job: '灯台の保守技師', first_person: '私', personality: '口数は少ないが行動は早い。',
    coc: { edition: '6版', STR: '12', CON: '14', POW: '11', DEX: '13', APP: '10', SIZ: '12', INT: '15', EDU: '16', hp: '13', hp_max: '13', mp: '11', mp_max: '11', san: '48', san_max: '55', luck: '55', idea: '75', know: '80', mythos: '6',
      skills: [{ name: '目星', value: '75' }, { name: '機械修理', value: '70' }, { name: '水泳', value: '60' }], madness: '一時的狂気：海への恐怖（治癒済み）' },
  });
  const tooru = mk('characters', { kind: 'PC', genres: ['遺書屋'], name: '蓮見 透', kana: 'はすみ とおる', owner: 'さよ', color: '#8fbf8a', age: '19', job: '大学生', birth_month: 7, birth_day: 21 });
  const keeper = mk('characters', { kind: 'NPC', name: '灯台守の老人', job: '灯台守', personality: '多くを語らない。' });
  const a = mk('sessions', {
    title: '白い灯台の夜', system: 'エモクロア', status: '通過', kp: 'さよ',
    play_dates: ['2026-11-03', '2026-11-10'], story_start: '2019-08-12', story_end: '2019-08-14',
    pc_ids: [akari.id, mio.id], npc_ids: [keeper.id], author: 'サンプル作者', duration: '約7時間',
    entities: '海霧に棲むもの', ending: 'END A「夜明けの灯」', outcome: '2人とも生還。共鳴を経て関係性が「相棒」に。',
    tags: ['タイマン', '海'], memo: '続編あり。次は秋に回したい。',
  });
  const b = mk('sessions', {
    title: 'ことのはの檻', system: 'CoC6版', status: '予定', kp: 'ふみ',
    play_dates: ['2026-12-20'], story_start: '2021-12-24', story_note: 'クリスマス前後',
    pc_ids: [tooru.id], tags: ['短編'], memo: 'ココフォリア部屋は準備中',
  });
  const c = mk('sessions', {
    title: '雨音の図書館', system: 'エモクロア', status: '進行中', kp: 'さよ', play_dates: ['2027-01-11'], pc_ids: [akari.id],
    ccfolia_url: 'https://ccfolia.com/', memo: 'デモ用の進行中の卓です（Main のダッシュボードに出ます）。',
  });
  const d = mk('sessions', {
    title: '（KP下見中）ひみつの卓', system: 'エモクロア', status: '予定', kp: 'ふみ',
    visibility: 'ふみ', memo: 'ふみだけに見えている卓です（⑦の例）。',
  });
  const cf = (o) => ({ ...BLANK.custom_fields(), id: uid(), created_at: now(), ...o });
  const f1 = cf({ kind: 'PC', label: '通過後の変化', type: 'textarea', sort: 10 });
  const f2 = cf({ kind: 'both', label: 'テーマ曲', type: 'text', sort: 20 });
  const f3 = cf({ kind: 'NPC', label: '正体', type: 'textarea', secret: true, sort: 30 });
  const f4 = cf({ kind: 'NPC', label: '立場', type: 'select', options: ['味方', '中立', '敵対', '不明'], sort: 40 });
  akari.extra = { [f1.id]: '白い灯台の夜のあと、海が少し苦手になった。', [f2.id]: '' };
  keeper.extra = { [f3.id]: '実は100年前から灯台を守っている存在。', [f4.id]: '中立' };
  const ev = o => mk('events', o);
  const events = [
    ev({ title: '灯台で火事', category: '世界の出来事', year: 2009, month: 11, character_ids: [keeper.id], description: '古い灯台の一部が焼けた。原因は不明のまま。', tags: ['海'] }),
    ev({ title: '澪、保守技師の資格を取る', category: '個人の出来事', year: 2017, character_ids: [mio.id] }),
    ev({ title: '灯と澪が出会う', category: '個人の出来事', year: 2018, month: 4, day: 6, character_ids: [akari.id, mio.id], tags: ['出会い'], date_note: '桜の散るころ' }),
    ev({ title: '透、大学に入学', category: '個人の出来事', year: 2021, month: 4, character_ids: [tooru.id] }),
  ];
  const hr = (o) => mk('house_rules', o);
  const house_rules = [
    hr({ title: '継続PCの技能成長（エモクロア）', system: 'Emoklore', category: '成長', position: 10,
      body: '生還したら、そのセッションで活躍した技能を1つだけ選び、技能ポイント5点ぶん伸ばしてよい。\nKPと相談して決める。', tags: ['継続', '成長'] }),
    hr({ title: 'クリティカル・ファンブル（CoC6版）', system: 'CoC', category: '判定', position: 20,
      body: '1〜5をクリティカル、96〜100をファンブルとする。\nクリティカルは描写でちょっと得をする程度。', tags: ['判定'] }),
    hr({ title: 'ロールプレイ優先', system: '共通', category: '進行・その他', position: 30,
      body: '迷ったらダイスよりロールプレイを優先。どちらかが疲れたら休憩を宣言してOK。' }),
  ];
  const ago = m => new Date(Date.now() - m * 60000).toISOString();
  const messages = [
    { ...BLANK.messages(), id: uid(), author: 'さよ', body: '白い灯台の夜、ほんとうにありがとう！ 澪の台詞のところ、思い出すだけで泣ける……', read_by: ['さよ', 'ふみ'], likes: ['ふみ'], created_at: ago(60 * 26) },
    { ...BLANK.messages(), id: uid(), author: 'ふみ', body: 'こちらこそ！ 続編は秋ごろに回したいね。灯の「海が苦手」設定も拾いたい', read_by: ['ふみ', 'さよ'], created_at: ago(60 * 25) },
    { ...BLANK.messages(), id: uid(), author: 'さよ', body: '次の『ことのはの檻』、12/20 夜の21時からで大丈夫そう？', read_by: ['さよ'], pinned: true, created_at: ago(40) },
  ];
  const memo = o => ({ ...BLANK.memos(), id: uid(), created_at: now(), updated_at: now(), ...o });
  const memos = [
    memo({ author: 'ふみ', body: '灯と澪の続編：秋の灯台で再会する流れにしたい。NPCの老人の正体にも少し触れる', color: 'pink', pinned: true, position: 10 }),
    memo({ author: 'さよ', body: '透の初卓、CoC6版の短編から。KPはふみ', color: 'blue', pinned_by: ['ふみ'], position: 20 }),
    memo({ author: 'ふみ', body: 'ココフォリアの部屋の背景画像をそろえる', color: 'yellow', done: true, position: 30 }),
    memo({ author: 'ふみ', body: '（ふみだけのメモの例）さよの誕生日のサプライズを考える', color: 'green', visibility: 'ふみ', position: 40 }),
  ];
  const link = (o, i) => ({ ...BLANK.links(), id: uid(), created_at: now(), updated_at: now(), position: (i + 1) * 10, ...o });
  const links = [
    { title: 'ココフォリア', url: 'https://ccfolia.com/home', category: 'セッション', note: 'オンセ部屋' },
    { title: 'キャラッシュ', url: 'https://charash.jp/', category: 'キャラシ', note: '' },
    { title: 'いあきゃら', url: 'https://iachara.com/', category: 'キャラシ', note: '' },
    { title: 'ログ置き場（例）', url: 'https://drive.google.com/', category: 'Googleドライブ', note: 'ココフォリアログ', visibility: 'members' },
  ].map(link);
  const line = (o, i) => ({ ...BLANK.lines(), id: uid(), created_at: now(), updated_at: now(), updated_by: 'ふみ', position: (i + 1) * 10, ...o });
  const lines = [
    { body: 'おはよう。今日もちゃんと起きられた？', character_id: akari.id, speaker: '', slot: 'morning' },
    { body: 'お昼、何食べた？ 私はまだ。', character_id: mio.id, speaker: '', slot: 'noon' },
    { body: '夕焼け、灯台から見ると綺麗なんだ。', character_id: mio.id, speaker: '', slot: 'evening' },
    { body: '夜は長いからね。ゆっくりでいいよ。', character_id: akari.id, speaker: '', slot: 'night' },
    { body: 'まだ起きてるのか。……灯りは消すなよ。', character_id: keeper.id, speaker: '', slot: 'late' },
    { body: '大丈夫、ちゃんと覚えてるから。', character_id: akari.id, speaker: '', slot: 'all' },
    { body: '次の卓、楽しみにしてるね。', character_id: null, speaker: '名もなき探索者', slot: 'all' },
  ].map(line);
  return {
    messages, memos, links, lines,
    songs: [{ ...BLANK.songs(), id: uid(), created_at: now(), updated_at: now(), title: '夜明けの歌', artist: 'サンプル', character_ids: [akari.id, mio.id], genres: ['探偵と刑事'], note: '白い灯台の夜のエンディングに', position: 10 }],
    label_colors: [{ ...BLANK.label_colors(), id: uid(), kind: 'genre', name: '遺書屋', color: '#e68aa6', created_at: now() }],
    house_rules,
    rule_cards: [...defaultCards('emoklore'), ...defaultCards('coc')].map(r => ({ ...BLANK.rule_cards(), ...r, id: uid(), created_at: now(), updated_at: now(), updated_by: null })),
    skill_rows: defaultSkills().map(r => ({ ...r, id: uid(), created_at: now(), updated_at: now(), updated_by: null })),
    events,
    custom_fields: [f1, f2, f3, f4],
    sessions: [a, b, c, d],
    characters: [akari, mio, tooru, keeper],
    quotes: [
      { id: uid(), session_id: a.id, kind: '名台詞', speaker: '鳴海 澪', body: 'あの灯りが消えるまでに、迎えに行くから。', comment: 'ここで全員泣いた', likes: ['ふみ'], created_by: 'さよ', created_at: now() },
      { id: uid(), session_id: a.id, kind: '名場面', speaker: '', body: '共鳴判定でクリティカル連発', comment: 'ダイスの女神が味方した', likes: [], created_by: 'ふみ', created_at: now() },
    ],
    session_files: [],
  };
}

class DemoDB {
  constructor() {
    this.mode = 'demo';
    this.d = seed();
    this.hist = [];
    this.blobs = {};
    this.me = { role: 'editor', name: 'ふみ' };
    for (const t of [...MAIN_TABLES, 'custom_fields']) for (const r of this.d[t]) this._log(t, r, 'INSERT');
  }
  async init() { return this.me; }
  setUser(name) { this.me.name = name; }
  async signIn() {} async signOut() {}
  async members() { return ['ふみ', 'さよ']; }
  async shareLink() { return `${location.origin}${location.pathname}?view=demo-token`; }
  _vis(v) { return v === 'all' || v === 'members' || v === this.me.name; }
  _log(table, row, op) {
    const last = [...this.hist].reverse().find(h => h.row_id === row.id && h.table_name === table);
    if (op === 'UPDATE' && last && last.op === 'UPDATE' && last.changed_by === this.me.name
        && Date.now() - new Date(last.started_at).getTime() < 5 * 60 * 1000) {
      last.snapshot = clone(row); last.changed_at = now(); return;
    }
    this.hist.push({ id: this.hist.length + 1, table_name: table, row_id: row.id, op, snapshot: clone(row), changed_by: this.me.name, started_at: now(), changed_at: now() });
  }
  async list(table) { return clone(this.d[table].filter(r => !('visibility' in r) || this._vis(r.visibility))); }
  async get(table, id) { const r = this.d[table].find(x => x.id === id); return r && (!('visibility' in r) || this._vis(r.visibility)) ? clone(r) : null; }
  async create(table, init) {
    const r = { ...BLANK[table](), ...clone(init), id: uid(), created_at: now(), updated_at: now(), updated_by: this.me.name };
    this.d[table].push(r); this._log(table, r, 'INSERT'); return clone(r);
  }
  async update(table, id, patch) {
    const r = this.d[table].find(x => x.id === id); if (!r) throw new Error('見つかりません');
    Object.assign(r, clone(patch), { updated_at: now(), updated_by: this.me.name }); this._log(table, r, 'UPDATE');
  }
  async mergeJson(table, id, col, val) {
    const r = this.d[table].find(x => x.id === id); if (!r) throw new Error('見つかりません');
    r[col] = { ...(r[col] || {}), ...clone(val) }; r.updated_at = now(); r.updated_by = this.me.name; this._log(table, r, 'UPDATE');
  }
  async remove(table, id) {
    const r = this.d[table].find(x => x.id === id); if (!r) return;
    if (table === 'sessions') {
      for (const k of ['quotes', 'session_files']) {
        for (const x of this.d[k].filter(x => x.session_id === id)) this._log(k, x, 'DELETE');
        this.d[k] = this.d[k].filter(x => x.session_id !== id);
      }
    }
    this.d[table] = this.d[table].filter(x => x.id !== id); this._log(table, r, 'DELETE');
  }
  async listQuotes(sid) { return clone(this.d.quotes.filter(q => q.session_id === sid)); }
  async latestQuotes(n) {
    const ok = new Set(this.d.sessions.filter(s => this._vis(s.visibility)).map(s => s.id));
    return clone(this.d.quotes.filter(q => ok.has(q.session_id)).slice(-n).reverse());
  }
  async addQuote(sid, q) {
    const r = { id: uid(), session_id: sid, kind: '名台詞', speaker: '', body: '', comment: '', likes: [], created_by: this.me.name, created_at: now(), ...q };
    this.d.quotes.push(r); this._log('quotes', r, 'INSERT'); return clone(r);
  }
  async updateQuote(id, patch) { const q = this.d.quotes.find(x => x.id === id); Object.assign(q, clone(patch)); this._log('quotes', q, 'UPDATE'); }
  async deleteQuote(id) { const q = this.d.quotes.find(x => x.id === id); this.d.quotes = this.d.quotes.filter(x => x.id !== id); if (q) this._log('quotes', q, 'DELETE'); }
  async listFiles(sid) { return clone(this.d.session_files.filter(f => f.session_id === sid)); }
  async uploadFile(sid, file) {
    const r = { id: uid(), session_id: sid, path: uid(), name: file.name, size: file.size, uploaded_by: this.me.name, created_at: now() };
    this.blobs[r.path] = URL.createObjectURL(file); this.d.session_files.push(r); this._log('session_files', r, 'INSERT'); return clone(r);
  }
  async fileUrl(f) { return this.blobs[f.path] || '#'; }
  async uploadImage(blob) { return URL.createObjectURL(blob); }
  async deleteFile(id) { const f = this.d.session_files.find(x => x.id === id); this.d.session_files = this.d.session_files.filter(x => x.id !== id); if (f) this._log('session_files', f, 'DELETE'); }
  async history(rowId) { return clone(this.hist.filter(h => h.row_id === rowId).reverse()); }
  async deletedChildren(sid) {
    const alive = new Set([...this.d.quotes, ...this.d.session_files].map(x => x.id));
    return clone(this.hist.filter(h => h.op === 'DELETE' && ['quotes', 'session_files'].includes(h.table_name) && h.snapshot.session_id === sid && !alive.has(h.row_id)).reverse());
  }
  async recentHistory(n) { return clone(this.hist.slice(-n).reverse()); }
  async deleteHistory(id) { this.hist = this.hist.filter(h => h.id !== id); }
  async trash(table) { return clone(this.hist.filter(h => h.table_name === table && h.op === 'DELETE').reverse()); }
  async restore(entry) {
    const put = (table, snap) => {
      const list = this.d[table]; const i = list.findIndex(x => x.id === snap.id);
      if (i >= 0) list[i] = clone(snap); else list.push(clone(snap));
      this._log(table, snap, i >= 0 ? 'UPDATE' : 'INSERT');
    };
    put(entry.table_name, cleanSnapshot(entry));
    if (entry.table_name === 'sessions' && entry.op === 'DELETE') {
      const t = new Date(entry.changed_at).getTime();
      for (const k of this.hist.filter(h => h.op === 'DELETE' && h.snapshot.session_id === entry.row_id && Math.abs(new Date(h.changed_at).getTime() - t) < 15000)) put(k.table_name, k.snapshot);
    }
  }
  subscribe() {}
  joinPresence() {}
  setPresence() {}
}
