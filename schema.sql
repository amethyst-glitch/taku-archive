-- =========================================================
-- 卓アーカイブ  データベース定義（Supabase の SQL Editor で実行）
-- 何度実行しても壊れないように書いています
-- =========================================================
create extension if not exists pgcrypto;

-- ---------- メンバー（編集できる人） ----------
create table if not exists public.members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name    text not null unique
);

-- ---------- 設定（閲覧リンクの合言葉など。誰も直接は読めない） ----------
create table if not exists public.app_settings (
  key   text primary key,
  value text not null
);
insert into public.app_settings (key, value)
values ('share_token', encode(gen_random_bytes(18), 'hex'))
on conflict (key) do nothing;

-- ---------- 権限チェック用の関数 ----------
create or replace function public.member_name() returns text
language sql stable security definer set search_path = public as $$
  select name from public.members where user_id = auth.uid()
$$;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where user_id = auth.uid())
$$;

-- 閲覧リンク（?view=合言葉）で開いた人かどうか
create or replace function public.has_view_token() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.app_settings
    where key = 'share_token'
      and value = coalesce(current_setting('request.headers', true)::json ->> 'x-share-token', '')
  )
$$;

-- 公開範囲: 'all'=閲覧リンクの人も見られる / 'members'=編集者のみ / 'ふみ' 等=その人のみ
create or replace function public.can_see(vis text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.is_member() then vis in ('all', 'members') or vis = public.member_name()
    when public.has_view_token() then vis = 'all'
    else false
  end
$$;

-- 編集者が閲覧リンクを作るための関数
create or replace function public.get_share_token() returns text
language sql stable security definer set search_path = public as $$
  select value from public.app_settings where key = 'share_token' and public.is_member()
$$;

-- ---------- 卓（セッション） ----------
create table if not exists public.sessions (
  id           uuid primary key default gen_random_uuid(),
  title        text not null default '',
  system       text not null default 'エモクロア',
  status       text not null default '予定',
  kp           text not null default '',
  ccfolia_url  text not null default '',
  source_url   text not null default '',
  author       text not null default '',
  duration     text not null default '',
  play_dates   date[] not null default '{}',   -- 通過日（複数日OK）
  story_start  date,                           -- 物語上の日付（開始）
  story_end    date,                           -- 物語上の日付（終了）
  story_note   text not null default '',       -- 「1999年夏頃」などの補足
  pc_ids       uuid[] not null default '{}',   -- 登場PC（characters.id）
  npc_ids      uuid[] not null default '{}',   -- 登場NPC（characters.id）
  handouts     text not null default '',
  entities     text not null default '',       -- 怪異・神話生物（ネタバレ）
  ending       text not null default '',       -- エンド名・真相（ネタバレ）
  outcome      text not null default '',       -- 結果（生還/ロスト等）
  growth       text not null default '',       -- 成長・獲得したもの
  tags         text[] not null default '{}',
  memo         text not null default '',
  visibility   text not null default 'all',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  updated_by   text
);

-- 以前のバージョンを実行済みの場合のための追加
alter table public.sessions add column if not exists pc_ids  uuid[] not null default '{}';
alter table public.sessions add column if not exists npc_ids uuid[] not null default '{}';

-- ---------- キャラクター（PC / NPC） ----------
create table if not exists public.characters (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null default 'PC',      -- 'PC' / 'NPC'
  genres       text[] not null default '{}',    -- ジャンル（旧捜査一課／探偵と刑事／遺書屋 など）
  name         text not null default '',
  kana         text not null default '',
  owner        text not null default '',        -- 担当PL
  status       text not null default '存命',
  color        text not null default '',        -- イメージカラー
  avatar       text not null default '',        -- 一覧用の小さい画像（URL）
  avatar_full  text not null default '',        -- 拡大表示用の画像（URL）
  age          text not null default '',
  birth_year   int,                              -- 物語上の生年（任意）
  birth_month  int,
  birth_day    int,
  gender       text not null default '',
  height       text not null default '',
  job          text not null default '',
  first_person text not null default '',
  nickname     text not null default '',
  appearance   text not null default '',
  personality  text not null default '',
  background   text not null default '',
  likes        text not null default '',
  dislikes     text not null default '',
  relations    text not null default '',
  catchphrase  text not null default '',
  charash_url  text not null default '',
  other_url    text not null default '',
  tags         text[] not null default '{}',
  memo         text not null default '',
  coc          jsonb not null default '{}',     -- クトゥルフ神話TRPGのキャラシ要点
  emo          jsonb not null default '{}',     -- エモクロアTRPGのキャラシ要点
  extra        jsonb not null default '{}',     -- 自分たちで追加した項目の値（custom_fields.id → 値）
  visibility   text not null default 'all',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  updated_by   text
);

alter table public.characters add column if not exists genres text[] not null default '{}';
alter table public.characters add column if not exists extra  jsonb  not null default '{}';
alter table public.characters add column if not exists avatar_full text not null default '';

-- ---------- 自分たちで追加する項目（PC用・NPC用のテンプレート） ----------
create table if not exists public.custom_fields (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null default 'PC',     -- 'PC' / 'NPC' / 'both'
  label       text not null default '',
  type        text not null default 'text',   -- text / textarea / number / select / date / url
  options     text[] not null default '{}',   -- type = select のときの選択肢
  secret      boolean not null default false, -- true なら「秘密の項目」として普段は閉じておく
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);

-- ---------- 年表の出来事（シナリオ以外） ----------
-- 日付は「年だけ」「年と月だけ」でも登録できるよう、年・月・日を分けて持ちます
create table if not exists public.events (
  id             uuid primary key default gen_random_uuid(),
  title          text not null default '',
  category       text not null default '出来事',
  year           int,
  month          int,
  day            int,
  end_year       int,
  end_month      int,
  end_day        int,
  date_note      text not null default '',     -- 「1999年夏頃」などの補足
  character_ids  uuid[] not null default '{}', -- 関係するPC/NPC
  session_id     uuid,                         -- 関係するシナリオ（任意）
  description    text not null default '',
  tags           text[] not null default '{}',
  visibility     text not null default 'all',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  updated_by     text
);

-- ---------- 自分たちのルール（Rules タブの Original） ----------
create table if not exists public.house_rules (
  id          uuid primary key default gen_random_uuid(),
  title       text not null default '',
  system      text not null default '共通',     -- 共通 / Emoklore / CoC
  category    text not null default '進行・その他',
  body        text not null default '',
  tags        text[] not null default '{}',
  visibility  text not null default 'all',
  position    double precision,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- ---------- ふみ⇄さよのメッセージ（Others） ----------
create table if not exists public.messages (
  id          uuid primary key default gen_random_uuid(),
  body        text not null default '',
  author      text default public.member_name(),
  read_by     text[] not null default '{}',
  likes       text[] not null default '{}',
  pinned      boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ---------- 今後の展開メモ（Others） ----------
create table if not exists public.memos (
  id          uuid primary key default gen_random_uuid(),
  body        text not null default '',
  color       text not null default 'yellow',
  done        boolean not null default false,
  pinned      boolean not null default false,
  author      text default public.member_name(),
  position    double precision,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- 書いた人の名前は、ログインしている人で上書き（なりすまし防止）
create or replace function public.set_author() returns trigger
language plpgsql as $$
begin
  new.author := coalesce(public.member_name(), new.author);
  return new;
end $$;
drop trigger if exists trg_author_messages on public.messages;
create trigger trg_author_messages before insert on public.messages
for each row execute function public.set_author();
drop trigger if exists trg_author_memos on public.memos;
create trigger trg_author_memos before insert on public.memos
for each row execute function public.set_author();

-- 手動の並び順（⋯ メニューの ↑ / ↓）
alter table public.sessions   add column if not exists position double precision;
alter table public.characters add column if not exists position double precision;
alter table public.events     add column if not exists position double precision;

-- ---------- 名台詞・名場面・感想 ----------
create table if not exists public.quotes (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.sessions(id) on delete cascade,
  kind        text not null default '名台詞',
  speaker     text not null default '',
  body        text not null default '',
  comment     text not null default '',
  likes       text[] not null default '{}',
  created_by  text default public.member_name(),
  created_at  timestamptz not null default now()
);

-- ---------- セッションログ等のファイル ----------
create table if not exists public.session_files (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.sessions(id) on delete cascade,
  path        text not null,
  name        text not null,
  size        bigint not null default 0,
  uploaded_by text default public.member_name(),
  created_at  timestamptz not null default now()
);

-- ---------- 更新者・更新日時の自動記録 ----------
create or replace function public.touch_row() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := public.member_name();
  return new;
end $$;

drop trigger if exists trg_touch_session on public.sessions;
create trigger trg_touch_session before insert or update on public.sessions
for each row execute function public.touch_row();

drop trigger if exists trg_touch_memo on public.memos;
create trigger trg_touch_memo before insert or update on public.memos
for each row execute function public.touch_row();

drop trigger if exists trg_touch_house_rule on public.house_rules;
create trigger trg_touch_house_rule before insert or update on public.house_rules
for each row execute function public.touch_row();

drop trigger if exists trg_touch_event on public.events;
create trigger trg_touch_event before insert or update on public.events
for each row execute function public.touch_row();

drop trigger if exists trg_touch_character on public.characters;
create trigger trg_touch_character before insert or update on public.characters
for each row execute function public.touch_row();

-- ---------- 変更履歴（⑥ 前に戻す） ----------
-- 同じ人が5分以内に続けて編集したものは1件にまとめます
create table if not exists public.history (
  id          bigserial primary key,
  table_name  text not null,
  row_id      uuid not null,
  op          text not null,
  snapshot    jsonb not null,
  changed_by  text,
  started_at  timestamptz not null default now(),
  changed_at  timestamptz not null default now()
);
create index if not exists history_row_idx on public.history (row_id, id desc);

create or replace function public.log_history() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  who  text := public.member_name();
  last public.history;
begin
  if tg_op = 'DELETE' then
    insert into public.history (table_name, row_id, op, snapshot, changed_by)
    values (tg_table_name, old.id, 'DELETE', to_jsonb(old), who);
    return old;
  end if;

  if tg_op = 'UPDATE' then
    select * into last from public.history
     where row_id = new.id and table_name = tg_table_name
     order by id desc limit 1;
    if found and last.op = 'UPDATE'
       and last.changed_by is not distinct from who
       and last.started_at > now() - interval '5 minutes' then
      update public.history set snapshot = to_jsonb(new), changed_at = now() where id = last.id;
      return new;
    end if;
  end if;

  insert into public.history (table_name, row_id, op, snapshot, changed_by)
  values (tg_table_name, new.id, tg_op, to_jsonb(new), who);
  return new;
end $$;

drop trigger if exists trg_hist_sessions on public.sessions;
create trigger trg_hist_sessions after insert or update or delete on public.sessions
for each row execute function public.log_history();

drop trigger if exists trg_hist_characters on public.characters;
create trigger trg_hist_characters after insert or update or delete on public.characters
for each row execute function public.log_history();

drop trigger if exists trg_hist_memos on public.memos;
create trigger trg_hist_memos after insert or update or delete on public.memos
for each row execute function public.log_history();

drop trigger if exists trg_hist_house_rules on public.house_rules;
create trigger trg_hist_house_rules after insert or update or delete on public.house_rules
for each row execute function public.log_history();

drop trigger if exists trg_hist_events on public.events;
create trigger trg_hist_events after insert or update or delete on public.events
for each row execute function public.log_history();

drop trigger if exists trg_hist_custom_fields on public.custom_fields;
create trigger trg_hist_custom_fields after insert or update or delete on public.custom_fields
for each row execute function public.log_history();

drop trigger if exists trg_hist_quotes on public.quotes;
create trigger trg_hist_quotes after insert or update or delete on public.quotes
for each row execute function public.log_history();

drop trigger if exists trg_hist_files on public.session_files;
create trigger trg_hist_files after insert or update or delete on public.session_files
for each row execute function public.log_history();

-- ---------- 行レベルの権限（③④⑦） ----------
alter table public.members       enable row level security;
alter table public.app_settings  enable row level security;   -- ポリシーなし＝誰も直接読めない
alter table public.sessions      enable row level security;
alter table public.characters    enable row level security;
alter table public.custom_fields enable row level security;
alter table public.events        enable row level security;
alter table public.house_rules   enable row level security;
alter table public.messages      enable row level security;
alter table public.memos         enable row level security;
alter table public.quotes        enable row level security;
alter table public.session_files enable row level security;
alter table public.history       enable row level security;

drop policy if exists members_read on public.members;
create policy members_read on public.members for select
  using (public.is_member() or public.has_view_token());

drop policy if exists sessions_read   on public.sessions;
drop policy if exists sessions_insert on public.sessions;
drop policy if exists sessions_update on public.sessions;
drop policy if exists sessions_delete on public.sessions;
create policy sessions_read   on public.sessions for select using (public.can_see(visibility));
create policy sessions_insert on public.sessions for insert with check (public.is_member());
create policy sessions_update on public.sessions for update
  using (public.is_member() and public.can_see(visibility)) with check (public.is_member());
create policy sessions_delete on public.sessions for delete
  using (public.is_member() and public.can_see(visibility));

drop policy if exists characters_read   on public.characters;
drop policy if exists characters_insert on public.characters;
drop policy if exists characters_update on public.characters;
drop policy if exists characters_delete on public.characters;
create policy characters_read   on public.characters for select using (public.can_see(visibility));
create policy characters_insert on public.characters for insert with check (public.is_member());
create policy characters_update on public.characters for update
  using (public.is_member() and public.can_see(visibility)) with check (public.is_member());
create policy characters_delete on public.characters for delete
  using (public.is_member() and public.can_see(visibility));

-- メッセージとメモは編集者（2人）だけ。閲覧リンクの人には見えません
drop policy if exists messages_all on public.messages;
create policy messages_all on public.messages for all using (public.is_member()) with check (public.is_member());
drop policy if exists memos_all on public.memos;
create policy memos_all on public.memos for all using (public.is_member()) with check (public.is_member());

drop policy if exists house_rules_read   on public.house_rules;
drop policy if exists house_rules_insert on public.house_rules;
drop policy if exists house_rules_update on public.house_rules;
drop policy if exists house_rules_delete on public.house_rules;
create policy house_rules_read   on public.house_rules for select using (public.can_see(visibility));
create policy house_rules_insert on public.house_rules for insert with check (public.is_member());
create policy house_rules_update on public.house_rules for update
  using (public.is_member() and public.can_see(visibility)) with check (public.is_member());
create policy house_rules_delete on public.house_rules for delete
  using (public.is_member() and public.can_see(visibility));

drop policy if exists events_read   on public.events;
drop policy if exists events_insert on public.events;
drop policy if exists events_update on public.events;
drop policy if exists events_delete on public.events;
create policy events_read   on public.events for select using (public.can_see(visibility));
create policy events_insert on public.events for insert with check (public.is_member());
create policy events_update on public.events for update
  using (public.is_member() and public.can_see(visibility)) with check (public.is_member());
create policy events_delete on public.events for delete
  using (public.is_member() and public.can_see(visibility));

drop policy if exists custom_fields_read  on public.custom_fields;
drop policy if exists custom_fields_write on public.custom_fields;
create policy custom_fields_read on public.custom_fields for select
  using (public.is_member() or public.has_view_token());
create policy custom_fields_write on public.custom_fields for all
  using (public.is_member()) with check (public.is_member());

drop policy if exists quotes_read  on public.quotes;
drop policy if exists quotes_write on public.quotes;
create policy quotes_read on public.quotes for select
  using (exists (select 1 from public.sessions s where s.id = session_id));
create policy quotes_write on public.quotes for all
  using (public.is_member()) with check (public.is_member());

drop policy if exists files_read  on public.session_files;
drop policy if exists files_write on public.session_files;
create policy files_read on public.session_files for select
  using (public.is_member() and exists (select 1 from public.sessions s where s.id = session_id));
create policy files_write on public.session_files for all
  using (public.is_member()) with check (public.is_member());

drop policy if exists history_read on public.history;
create policy history_read on public.history for select
  using (public.is_member()
         and (table_name not in ('sessions', 'characters', 'events', 'house_rules') or public.can_see(snapshot ->> 'visibility')));

-- 更新ログ（Others → Update）を1件ずつ削除できるように
drop policy if exists history_delete on public.history;
create policy history_delete on public.history for delete using (public.is_member());

-- ---------- リアルタイム反映（②） ----------
do $$
begin
  begin alter publication supabase_realtime add table public.sessions;      exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.characters;    exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.messages;      exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.memos;         exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.house_rules;   exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.events;        exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.custom_fields; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.quotes;        exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.session_files; exception when duplicate_object then null; end;
end $$;

-- ---------- ファイル置き場（非公開） ----------
insert into storage.buckets (id, name, public) values ('logs', 'logs', false)
on conflict (id) do nothing;

drop policy if exists logs_read   on storage.objects;
drop policy if exists logs_upload on storage.objects;
create policy logs_read on storage.objects for select to authenticated
  using (bucket_id = 'logs' and public.is_member());
create policy logs_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'logs' and public.is_member());
-- 削除ポリシーはあえて作りません（一覧から消しても実ファイルは残り、履歴から戻せます）

-- ---------- キャラ画像の置き場（URLを知っていれば表示できる。アップロードは2人だけ） ----------
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true)
on conflict (id) do update set public = true;
drop policy if exists avatars_upload on storage.objects;
create policy avatars_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and public.is_member());

-- ---------- キャラシ・追加項目を「その項目だけ」上書きする（2人が別の項目を同時に直しても消えない） ----------
create or replace function public.merge_json(p_table text, p_id uuid, p_col text, p_val jsonb) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if p_table not in ('characters', 'sessions') or p_col not in ('coc', 'emo', 'extra') then
    raise exception 'merge_json: % . % は対象外です', p_table, p_col;
  end if;
  execute format('update public.%I set %I = coalesce(%I, ''{}''::jsonb) || $1 where id = $2', p_table, p_col, p_col)
    using p_val, p_id;
end $$;

-- 古い版の関数が残っていれば片付け
drop function if exists public.touch_session();

-- ---------- リンク集（Main タブ） ----------
create table if not exists public.links (
  id          uuid primary key default gen_random_uuid(),
  title       text not null default '',
  url         text not null default '',
  category    text not null default 'ツール',
  note        text not null default '',
  visibility  text not null default 'all',
  position    double precision,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

drop trigger if exists trg_touch_link on public.links;
create trigger trg_touch_link before insert or update on public.links
for each row execute function public.touch_row();

drop trigger if exists trg_hist_links on public.links;
create trigger trg_hist_links after insert or update or delete on public.links
for each row execute function public.log_history();

alter table public.links enable row level security;
drop policy if exists links_read   on public.links;
drop policy if exists links_insert on public.links;
drop policy if exists links_update on public.links;
drop policy if exists links_delete on public.links;
create policy links_read   on public.links for select using (public.can_see(visibility));
create policy links_insert on public.links for insert with check (public.is_member());
create policy links_update on public.links for update
  using (public.is_member() and public.can_see(visibility)) with check (public.is_member());
create policy links_delete on public.links for delete
  using (public.is_member() and public.can_see(visibility));

drop policy if exists history_read on public.history;
create policy history_read on public.history for select
  using (public.is_member()
         and (table_name not in ('sessions', 'characters', 'events', 'house_rules', 'links') or public.can_see(snapshot ->> 'visibility')));

do $$
begin
  begin alter publication supabase_realtime add table public.links; exception when duplicate_object then null; end;
end $$;

-- ---------- 0.15：基準日・キャラシURL（6版／差分／7版） ----------
alter table public.characters add column if not exists base_date    date;                      -- 基準日（この日の年齢を表示）
alter table public.characters add column if not exists cs6_url      text not null default '';  -- キャラシ 6版
alter table public.characters add column if not exists cs_diff_url  text not null default '';  -- キャラシ 差分
alter table public.characters add column if not exists cs7_url      text not null default '';  -- キャラシ 7版

-- 追加項目「基準日」「CS差分」「CS7版」に入っていた値を、上の専用の欄へ移して、その追加項目を削除する。
-- 1回だけ動く（app_settings に印を残す）。削除した追加項目は「削除した項目を戻す」から戻せ、入力済みの値も extra に残ります。
do $$
declare
  f record;
  r record;
begin
  if exists (select 1 from public.app_settings where key = 'migration_0_15') then return; end if;

  for f in select id, label from public.custom_fields where label in ('基準日', 'CS差分', 'CS7版') order by sort, created_at loop
    if f.label = '基準日' then
      for r in select id, trim(extra ->> f.id::text) as v from public.characters
                where base_date is null and coalesce(extra ->> f.id::text, '') ~ '^\s*\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\s*$' loop
        begin
          update public.characters set base_date = make_date(
            split_part(regexp_replace(r.v, '[/.]', '-', 'g'), '-', 1)::int,
            split_part(regexp_replace(r.v, '[/.]', '-', 'g'), '-', 2)::int,
            split_part(regexp_replace(r.v, '[/.]', '-', 'g'), '-', 3)::int)
           where id = r.id;
        exception when others then null;  -- 2/30 のような日付は移さずにそのまま残す
        end;
      end loop;
    elsif f.label = 'CS差分' then
      update public.characters c set cs_diff_url = trim(c.extra ->> f.id::text)
       where c.cs_diff_url = '' and coalesce(trim(c.extra ->> f.id::text), '') <> '';
    else
      update public.characters c set cs7_url = trim(c.extra ->> f.id::text)
       where c.cs7_url = '' and coalesce(trim(c.extra ->> f.id::text), '') <> '';
    end if;
  end loop;

  -- 形式が読めず移せなかった「基準日」が残っていれば、項目は消さずに残す（画面で確認できるように）
  delete from public.custom_fields x
   where x.label in ('CS差分', 'CS7版')
      or (x.label = '基準日' and not exists (
            select 1 from public.characters ch
             where coalesce(ch.extra ->> x.id::text, '') <> ''
               and ch.base_date is null));

  insert into public.app_settings (key, value) values ('migration_0_15', now()::text);
end $$;

-- ---------- 0.16：色（シナリオ・出来事ごと／タグ・ジャンルごと） ----------
-- 年表・カレンダー・タイムラインの色は「シナリオや出来事ごとの色 → タグの色 → ジャンルの色」の順に決まる
alter table public.sessions add column if not exists color text not null default '';
alter table public.events   add column if not exists color text not null default '';

create table if not exists public.label_colors (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null,                 -- 'genre'（ジャンル） / 'tag'（タグ）
  name        text not null,
  color       text not null default '',      -- '#e68aa6' など。空なら色なし
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text,
  unique (kind, name)
);

drop trigger if exists trg_touch_label_color on public.label_colors;
create trigger trg_touch_label_color before insert or update on public.label_colors
for each row execute function public.touch_row();

alter table public.label_colors enable row level security;
drop policy if exists label_colors_read  on public.label_colors;
drop policy if exists label_colors_write on public.label_colors;
create policy label_colors_read  on public.label_colors for select using (public.is_member() or public.has_view_token());
create policy label_colors_write on public.label_colors for all using (public.is_member()) with check (public.is_member());

do $$
begin
  begin alter publication supabase_realtime add table public.label_colors; exception when duplicate_object then null; end;
end $$;

-- ---------- 0.17：イメージソング（Others の Songs） ----------
create table if not exists public.songs (
  id             uuid primary key default gen_random_uuid(),
  title          text not null default '',
  artist         text not null default '',
  url            text not null default '',
  character_ids  uuid[] not null default '{}',   -- 紐づくPC/NPC
  genres         text[] not null default '{}',   -- 紐づくジャンル
  note           text not null default '',
  visibility     text not null default 'all',
  position       double precision,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  updated_by     text
);

drop trigger if exists trg_touch_song on public.songs;
create trigger trg_touch_song before insert or update on public.songs
for each row execute function public.touch_row();

drop trigger if exists trg_hist_songs on public.songs;
create trigger trg_hist_songs after insert or update or delete on public.songs
for each row execute function public.log_history();

alter table public.songs enable row level security;
drop policy if exists songs_read   on public.songs;
drop policy if exists songs_insert on public.songs;
drop policy if exists songs_update on public.songs;
drop policy if exists songs_delete on public.songs;
create policy songs_read   on public.songs for select using (public.can_see(visibility));
create policy songs_insert on public.songs for insert with check (public.is_member());
create policy songs_update on public.songs for update
  using (public.is_member() and public.can_see(visibility)) with check (public.is_member());
create policy songs_delete on public.songs for delete
  using (public.is_member() and public.can_see(visibility));

drop policy if exists history_read on public.history;
create policy history_read on public.history for select
  using (public.is_member()
         and (table_name not in ('sessions', 'characters', 'events', 'house_rules', 'links', 'songs') or public.can_see(snapshot ->> 'visibility')));

do $$
begin
  begin alter publication supabase_realtime add table public.songs; exception when duplicate_object then null; end;
end $$;

-- 追加項目「テーマ曲」に入っていた内容を、イメージソングに移す（1回だけ）。
-- 「テーマ曲」の項目は残し、入っていた内容は空にします。同じ曲名のものは1曲にまとめ、キャラを並べます。
-- 曲のジャンルと公開範囲は、そのキャラのものを引き継ぎます。文章の中にURLがあれば、URLの欄に分けます。
do $$
declare
  f record;
  r record;
  t text;
  u text;
  sid uuid;
begin
  if exists (select 1 from public.app_settings where key = 'migration_0_17') then return; end if;
  for f in select id from public.custom_fields where label = 'テーマ曲' order by sort, created_at loop
    for r in select id, genres, visibility, trim(extra ->> f.id::text) as v from public.characters
              where coalesce(trim(extra ->> f.id::text), '') <> '' order by created_at loop
      u := coalesce(substring(r.v from 'https?://[A-Za-z0-9._~:/?#@!$&''()*+,;=%-]+'), '');
      t := trim(regexp_replace(replace(r.v, u, ''), '\s+', ' ', 'g'));
      if u <> '' and t = '' then t := u; end if;
      select id into sid from public.songs s where s.title = t and s.url = u and s.visibility = r.visibility limit 1;
      if sid is null then
        insert into public.songs (title, url, character_ids, genres, visibility)
        values (t, u, array[r.id], r.genres, r.visibility);
      else
        update public.songs set character_ids = array(select distinct unnest(character_ids || r.id)),
                                genres = array(select distinct unnest(genres || r.genres))
         where id = sid;
      end if;
      update public.characters set extra = jsonb_set(extra, array[f.id::text], '""'::jsonb) where id = r.id;
    end loop;
  end loop;
  insert into public.app_settings (key, value) values ('migration_0_17', now()::text);
end $$;

-- ---------- 0.17：リンクのアイコン画像 ----------
alter table public.links add column if not exists icon text not null default '';   -- アイコン画像のURL（空なら頭文字の丸）

-- ---------- 0.27：Emoklore・CoC のルールの要点を編集できるように（Rules タブ） ----------
-- カード1枚が1行。項目（items）は { 項目のID: { k: 見出し, v: 内容（CoC では共通）, v6: 6版, v7: 7版, pos: 並び順 } }。
-- 項目は merge_json で「その項目だけ」を保存するので、2人が同じカードの別々の項目を同時に直しても消えません。
create table if not exists public.rule_cards (
  id          uuid primary key default gen_random_uuid(),
  system      text not null default 'emoklore',   -- 'emoklore' / 'coc'
  title       text not null default '',
  lead        text not null default '',           -- ひとこと（カードの見出しの下の説明）
  items       jsonb not null default '{}',
  position    double precision,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- はじめの内容（rules-data.js と同じもの）を1回だけ入れる。履歴のトリガーを作る前に入れるので、更新ログには出ません
do $$
begin
  if exists (select 1 from public.app_settings where key = 'migration_0_27') then return; end if;
  if not exists (select 1 from public.rule_cards) then
    insert into public.rule_cards (system, title, lead, items, position) values
    ('emoklore', 'キャラクター作成', '能力値は配分制、技能はポイント制', $j${"i1":{"k":"能力値","v":"身体・器用・精神・五感・知力・魅力・社会の7つに合計25点を配る（各1〜6）。運勢だけは1D6で決める","pos":10},"i2":{"k":"HP / MP","v":"HP ＝ 身体＋10、MP ＝ 精神＋知力","pos":20},"i3":{"k":"技能ポイント","v":"合計30点。Lv1＝1点、Lv2＝5点、Lv3＝15点。★のEX技能は必要ポイントが2倍。余りは消える","pos":30},"i4":{"k":"ベース技能（＊）","v":"全員がLv1で持っている基本技能。レベルは上げられない","pos":40},"i5":{"k":"〈∞共鳴〉","v":"全員がLv1で持つ特別な技能。怪異から受けた影響の大きさを表す","pos":50},"i6":{"k":"共鳴感情","v":"一覧から3つ選び「表（外に見せる感情）」「裏（内に秘めた感情）」「ルーツ（人格の根っこ）」に1つずつ","pos":60}}$j$::jsonb, 10),
    ('emoklore', '判定のしかた', '技能レベルの数だけD10を振り、成功ダイスを数える', $j${"i1":{"k":"振るダイス","v":"技能レベルと同じ数のD10（Lv1なら1個、Lv3なら3個）","pos":10},"i2":{"k":"判定値","v":"基本は「能力値＋技能レベル」。ベース技能は能力値だけ。この値以下の出目が成功ダイス","pos":20},"i3":{"k":"特別な出目","v":"1はクリティカル（成功数＋1）、10（0）はエラー（成功数−1）","pos":30},"i4":{"k":"結果","v":"マイナス＝ファンブル／0＝失敗／1＝シングル／2＝ダブル／3＝トリプル／4〜9＝ミラクル／10以上＝カタストロフ","pos":40},"i5":{"k":"難しい判定","v":"ダブル以上を求められることがある。Lv1技能（ベース技能含む）はダブルまで、トリプル以上はLv2以上が必要","pos":50},"i6":{"k":"技能がない時","v":"Lv0の技能では判定できないので、ベース技能で代わりに判定する","pos":60},"i7":{"k":"技能の代用","v":"「この技能で代わりにできそう」はDLが認めればOK。公式でもおすすめされている","pos":70},"i8":{"k":"対抗判定","v":"お互いの成功数を比べる。同じなら守る側の勝ち","pos":80},"i9":{"k":"ダイスボーナス","v":"とても有利なら＋1個、極めて有利なら＋2個が目安","pos":90}}$j$::jsonb, 20),
    ('emoklore', '共鳴判定', '怪異の影響を受けると〈∞共鳴〉が上がる', $j${"i1":{"k":"書式","v":"「共鳴判定（強度5／上昇1）∞共鳴感情：［憧憬（理想）］」のようにシナリオに書かれる","pos":10},"i2":{"k":"振り方","v":"〈∞共鳴〉のレベルと同じ数のD10を振り、「強度」以下が出たら成功","pos":20},"i3":{"k":"成功すると","v":"「上昇」の数だけ〈∞共鳴〉が上がる（ふつうは1）。成功度が高くても上昇量は同じ","pos":30},"i4":{"k":"感情マッチング","v":"自分の感情（表・裏・ルーツ）のどれかが怪異の感情と完全一致 → ダイス2倍。ルーツの感情属性だけ一致 → ダイス＋1（大きい方だけ）","pos":40},"i5":{"k":"感情属性","v":"欲望・情念・理想・関係・傷 の5つ","pos":50},"i6":{"k":"極限共鳴","v":"トリプル以上で発生（ハウリング）。共鳴表1D6：恐慌／幻覚／共振／偏執狂／霊感獲得／目眩","pos":60},"i7":{"k":"上がるほど危険","v":"レベルが上がるとダイスが増え、さらに共鳴しやすくなる","pos":70}}$j$::jsonb, 30),
    ('emoklore', '逸脱とロスト', '〈∞共鳴〉10で人でなくなる', $j${"i1":{"k":"上限","v":"人として保てるのは9まで","pos":10},"i2":{"k":"逸脱","v":"10に達すると【逸脱】し、PLの手を離れてNPCになる","pos":20},"i3":{"k":"ロスト","v":"【逸脱】したままセッションが終わるとロスト","pos":30},"i4":{"k":"戻る方法","v":"基本は残響「ノイズゲート」だけ（シナリオが別の手段を用意することもある）","pos":40},"i5":{"k":"次のセッション","v":"〈∞共鳴〉は初期値に戻る。キャンペーンなら一部を引き継いでもよい","pos":50}}$j$::jsonb, 40),
    ('emoklore', '憑依判定', '怪異に身体を乗っ取られるかどうか', $j${"i1":{"k":"振り方","v":"〈∞共鳴〉で判定。試みられた時点で〈∞共鳴〉が1上がる（成否に関係なく）。極限共鳴は起きない","pos":10},"i2":{"k":"憑依される条件","v":"成功数が【精神】以上 かつ 〈＊自我〉に失敗したとき","pos":20},"i3":{"k":"自分から","v":"共鳴者が自分の意思で身体を明け渡すこともできる","pos":30},"i4":{"k":"変異の例","v":"NPC化・乗っ取り・吸収・同化・能力強化。解除の条件は怪異ごとに違う","pos":40}}$j$::jsonb, 50),
    ('emoklore', '残響', '生還のごほうび。一生に一度だけ使える切り札', $j${"i1":{"k":"獲得","v":"死亡も逸脱もせずに生還すると［∞残響］を1つ得る（シナリオ名と得た感情を書き込む）","pos":10},"i2":{"k":"使い方","v":"1つにつき一生に一度。使うとき次の3つから効果を選ぶ","pos":20},"i3":{"k":"ハーモニー","v":"判定の前に、〈∞共鳴〉レベルと同じ数のダイスを追加","pos":30},"i4":{"k":"エコー","v":"判定の後に、その判定を振り直す","pos":40},"i5":{"k":"ノイズゲート","v":"いつでも〈∞共鳴〉を1D3下げる（逸脱から戻る手段にもなる）","pos":50}}$j$::jsonb, 60),
    ('emoklore', 'ラウンド進行・戦闘', '1人1回ずつ順番に行動', $j${"i1":{"k":"行動順","v":"状況に合った値で決める。戦闘なら身体＋〈スピード〉Lv。同じ値なら1D10を振って小さい方が先","pos":10},"i2":{"k":"手番","v":"1手番に1回行動。待機（ラウンドの最後に行動）や放棄もできる","pos":20},"i3":{"k":"回避","v":"対抗判定。1ラウンド1回（〈危機察知〉があればLv回）。攻撃の成功数以上なら回避成功","pos":30},"i4":{"k":"防御","v":"回数制限なし。成功数の分だけダメージを減らす","pos":40},"i5":{"k":"リアクション専念","v":"手番を捨てる代わりに、回避回数＋1・防御の軽減量2倍","pos":50},"i6":{"k":"終わり","v":"DLが決めた終了条件を満たしたら終了","pos":60}}$j$::jsonb, 70),
    ('emoklore', 'ダメージ', '技能ごとにダメージの出し方が違う', $j${"i1":{"k":"〈＊格闘〉","v":"成功数D3（素手）","pos":10},"i2":{"k":"〈武術〉","v":"成功数D3＋武器攻撃力","pos":20},"i3":{"k":"〈★奥義〉","v":"成功数D6＋武器攻撃力。ダブル以上なら「連撃」でもう一度攻撃できる","pos":30},"i4":{"k":"〈＊投擲〉〈★射撃〉","v":"成功数＋武器攻撃力（射撃は技能レベル数の相手を同時に狙える）","pos":40},"i5":{"k":"〈ストレングス〉","v":"近接武器の攻撃力に技能レベルを足す","pos":50},"i6":{"k":"武器の例","v":"石2、ナイフ1D3、刀剣1D6、拳銃2D6、ライフル3D6 など（持てるかはDLが決める）","pos":60}}$j$::jsonb, 80),
    ('emoklore', 'HP・MP・回復', '倒れても仲間が助けられる', $j${"i1":{"k":"気絶","v":"1回でHPの半分以上を失うと〈＊生存〉で判定（〈耐久〉〈根性〉で代用可）。失敗で1D10×10分気絶","pos":10},"i2":{"k":"心肺停止","v":"HP0以下で何もできなくなる。ラウンド終了ごとに〈＊生存〉、失敗で死亡。自力では戻れず、〈★蘇生〉や手当てでHP1以上にしてもらう","pos":20},"i3":{"k":"MP0以下","v":"〈＊自我〉で判定。成功ならMP1、失敗なら失神（1D10×10分）","pos":30},"i4":{"k":"HPの回復","v":"一晩休むと1D3。休息時に〈医術〉成功で成功数×D3を追加。傷ごとに〈＊手当て〉〈医術〉で成功数×D3","pos":40},"i5":{"k":"MPの回復","v":"一晩休むと最大値の半分（切り上げ）","pos":50}}$j$::jsonb, 90),
    ('emoklore', '成長・継続', '公式の「成長ルール」は見当たらない', $j${"i1":{"k":"継続","v":"同じ共鳴者を別のセッションで使うときは、DLに申請して許可をもらう","pos":10},"i2":{"k":"持ち越すもの","v":"［∞残響］は残る。〈∞共鳴〉は初期値に戻る","pos":20},"i3":{"k":"技能の成長","v":"公開ルールの範囲では、技能を伸ばす決まりは確認できなかった。伸ばすなら卓で決めて Original に書いておくのがおすすめ","pos":30}}$j$::jsonb, 100),
    ('coc', 'キャラクター作成', '能力値はダイスで決める', $j${"i1":{"k":"能力値","v":"","v6":"STR・CON・POW・DEX・APPは3D6、SIZ・INTは2D6＋6、EDUは3D6＋3","v7":"同じ振り方で、結果を5倍（STR・CON・POW・DEX・APPは3D6×5、SIZ・INT・EDUは(2D6＋6)×5）","pos":10},"i2":{"k":"正気度（SAN）","v":"","v6":"POW×5","v7":"POWと同じ値","pos":20},"i3":{"k":"HP / MP","v":"","v6":"HP＝(CON＋SIZ)÷2、MP＝POW","v7":"HP＝(CON＋SIZ)÷10、MP＝POW÷5","pos":30},"i4":{"k":"幸運など","v":"","v6":"幸運＝POW×5、アイデア＝INT×5、知識＝EDU×5","v7":"幸運は3D6×5で別に振る。アイデアはINT、知識はEDUでロール","pos":40},"i5":{"k":"技能ポイント","v":"","v6":"職業技能 EDU×20、趣味技能 INT×10","v7":"職業ごとの計算式（例 EDU×4）、趣味技能 INT×2","pos":50},"i6":{"k":"最大SAN","v":"99 − クトゥルフ神話技能の値","v6":"","v7":"","pos":60}}$j$::jsonb, 10),
    ('coc', '判定と成功度', '1D100で、技能値以下なら成功', $j${"i1":{"k":"基本","v":"1D100を振り、技能値（または能力値ロールの値）以下なら成功","v6":"","v7":"","pos":10},"i2":{"k":"成功の段階","v":"","v6":"成功／失敗のみ。クリティカル（1〜5）・ファンブル（96〜100）は多くの卓でハウスルールとして採用","v7":"レギュラー（技能値以下）／ハード（1/2以下）／イクストリーム（1/5以下）。01はクリティカル","pos":20},"i3":{"k":"ファンブル","v":"","v6":"","v7":"技能値50未満なら96〜100、50以上なら100","pos":30},"i4":{"k":"有利・不利","v":"","v6":"","v7":"ボーナス・ダイス／ペナルティ・ダイス：十の位のダイスを追加で振り、良い方（悪い方）を使う","pos":40},"i5":{"k":"振り直し","v":"","v6":"","v7":"プッシュ・ロール：失敗した判定を理由を説明して1回だけ振り直せる。再び失敗するとより悪い結果に","pos":50}}$j$::jsonb, 20),
    ('coc', '対抗判定', '能力値や技能をぶつけ合う', $j${"i1":{"k":"6版","v":"","v6":"抵抗表：成功率 ＝ 50％ ＋（能動側 − 受動側）×5％","v7":"","pos":10},"i2":{"k":"7版","v":"","v6":"","v7":"両者が判定し、成功度（レギュラー／ハード／イクストリーム）の高い方が勝ち","pos":20}}$j$::jsonb, 30),
    ('coc', '戦闘', 'DEXの高い順に行動', $j${"i1":{"k":"行動順","v":"","v6":"DEXの高い順","v7":"DEXの高い順。銃を構えている者は＋50として扱う","pos":10},"i2":{"k":"攻撃","v":"近接は格闘・武器技能、遠距離は射撃技能で判定。成功で武器のダメージ（＋ダメージ・ボーナス）","v6":"","v7":"","pos":20},"i3":{"k":"身を守る","v":"","v6":"〈回避〉か〈受け流し〉（武器や盾で受ける）で判定","v7":"近接攻撃に対し〈回避〉か「反撃」を選び、成功度を比べる。回避は同じ成功度なら防御側、反撃は攻撃側の勝ち","pos":30},"i4":{"k":"銃撃","v":"","v6":"","v7":"銃は基本的に回避できない（遮蔽物に飛び込むなどで対処）","pos":40},"i5":{"k":"特殊な行動","v":"","v6":"","v7":"ファイティング・マニューバー：組み付く・武器を落とさせる等。体格（ビルド）の差でペナルティ","pos":50},"i6":{"k":"大成功","v":"","v6":"","v7":"イクストリーム成功で、刺す武器は「貫通」、それ以外は最大ダメージ","pos":60}}$j$::jsonb, 40),
    ('coc', '負傷と回復', 'HPが減ると気絶・死亡の危険', $j${"i1":{"k":"ショック・重傷","v":"","v6":"1回で耐久力の半分以上を受けると CON×5 ロール、失敗で気絶","v7":"1回で最大HPの半分以上は「重傷」。CONロールに失敗すると気絶","pos":10},"i2":{"k":"HPが尽きたら","v":"","v6":"耐久力2以下で意識不明、0以下で死亡","v7":"HP0になると、重傷なら「瀕死」（毎ラウンドCONロール、失敗で死亡）、そうでなければ意識不明。1回で最大HPを超えるダメージは即死","pos":20},"i3":{"k":"手当て","v":"","v6":"〈応急手当〉〈医学〉で1D3回復","v7":"〈応急手当〉で1回復（瀕死は一時的に安定）、〈医学〉で1D3回復","pos":30},"i4":{"k":"自然回復","v":"休養を取ると少しずつ回復（ペースは版ごとのルールを参照）","v6":"","v7":"","pos":40}}$j$::jsonb, 50),
    ('coc', '正気度（SAN）と狂気', '恐ろしいものを見るとSANチェック', $j${"i1":{"k":"SANチェック","v":"1D100で現在SAN以下なら成功。「0/1D3」のように成功時／失敗時の減少量が決まっている","v6":"","v7":"","pos":10},"i2":{"k":"一時的狂気","v":"","v6":"1回で5以上減ったら〈アイデア〉ロール。成功すると（理解してしまい）一時的狂気","v7":"1回で5以上減ったらINTロール。成功すると一時的狂気（狂気の発作が起きる）","pos":20},"i3":{"k":"不定の狂気","v":"","v6":"1時間以内に現在SANの1/5以上を失うと不定の狂気","v7":"1日のうちに現在SANの1/5以上を失うと不定の狂気","pos":30},"i4":{"k":"永久的狂気","v":"SANが0になると永久的な狂気。探索者としては引退","v6":"","v7":"","pos":40},"i5":{"k":"クトゥルフ神話","v":"神話の知識を得るほど神話技能が増え、そのぶん最大SANが下がる","v6":"","v7":"","pos":50},"i6":{"k":"SANの回復","v":"シナリオのクリア報酬、精神分析・療養などで回復","v6":"","v7":"","pos":60}}$j$::jsonb, 60),
    ('coc', '成長', 'うまくいった技能が伸びる', $j${"i1":{"k":"成長チェック","v":"シナリオ中に判定に成功した技能にチェックを付ける","v6":"","v7":"","pos":10},"i2":{"k":"成長ロール","v":"","v6":"終了後、チェックした技能ごとに1D100。技能値より大きければ1D10上昇","v7":"終了後、チェックした技能ごとに1D100。技能値より大きいか96以上なら1D10上昇","pos":20},"i3":{"k":"ごほうび","v":"","v6":"","v7":"技能が90以上になったら SAN＋2D6","pos":30},"i4":{"k":"幸運の回復","v":"","v6":"","v7":"成長フェイズに1D100。幸運より大きければ幸運＋1D10","pos":40},"i5":{"k":"能力値の成長","v":"","v6":"シナリオ報酬や特別な訓練で（KPの判断）","v7":"","pos":50}}$j$::jsonb, 70),
    ('coc', '幸運', '運だけが頼りのとき', $j${"i1":{"k":"幸運ロール","v":"","v6":"幸運（POW×5）で判定","v7":"幸運の値で判定","pos":10},"i2":{"k":"幸運の消費","v":"","v6":"","v7":"オプションルール：判定後に幸運を消費して、その差分だけ出目を下げられる（KPの許可が必要）","pos":20}}$j$::jsonb, 80)
;
  end if;
  insert into public.app_settings (key, value) values ('migration_0_27', now()::text);
end $$;

drop trigger if exists trg_touch_rule_card on public.rule_cards;
create trigger trg_touch_rule_card before insert or update on public.rule_cards
for each row execute function public.touch_row();

drop trigger if exists trg_hist_rule_cards on public.rule_cards;
create trigger trg_hist_rule_cards after insert or update or delete on public.rule_cards
for each row execute function public.log_history();

alter table public.rule_cards enable row level security;
drop policy if exists rule_cards_read   on public.rule_cards;
drop policy if exists rule_cards_insert on public.rule_cards;
drop policy if exists rule_cards_update on public.rule_cards;
drop policy if exists rule_cards_delete on public.rule_cards;
create policy rule_cards_read   on public.rule_cards for select using (public.is_member() or public.has_view_token());
create policy rule_cards_insert on public.rule_cards for insert with check (public.is_member());
create policy rule_cards_update on public.rule_cards for update using (public.is_member()) with check (public.is_member());
create policy rule_cards_delete on public.rule_cards for delete using (public.is_member());

do $$
begin
  begin alter publication supabase_realtime add table public.rule_cards; exception when duplicate_object then null; end;
end $$;

-- merge_json で rule_cards.items も「その項目だけ」保存できるように（前の定義を置きかえ）
create or replace function public.merge_json(p_table text, p_id uuid, p_col text, p_val jsonb) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not ((p_table in ('characters', 'sessions') and p_col in ('coc', 'emo', 'extra'))
          or (p_table = 'rule_cards' and p_col = 'items')) then
    raise exception 'merge_json: % . % は対象外です', p_table, p_col;
  end if;
  execute format('update public.%I set %I = coalesce(%I, ''{}''::jsonb) || $1 where id = $2', p_table, p_col, p_col)
    using p_val, p_id;
end $$;

-- ---------- 0.28：技能一覧を編集できるように（Rules タブ） ----------
-- 1技能が1行。list：'emoklore'（Emoklore）/ 'coc'（CoC 6版と7版の名前）/ 'all'（用途で並べた対照表）
create table if not exists public.skill_rows (
  id          uuid primary key default gen_random_uuid(),
  list        text not null default 'emoklore',
  grp         text not null default '',   -- グループ（調査・戦闘など。対照表では用途の分類）
  name        text not null default '',   -- Emoklore の技能名
  val         text not null default '',   -- Emoklore の判定値
  note        text not null default '',   -- 用途
  emo         text not null default '',   -- 対照表：Emoklore の技能
  v6          text not null default '',   -- 6版の技能
  v7          text not null default '',   -- 7版の技能
  position    double precision,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- はじめの内容（rules-data.js と同じもの）を1回だけ入れる。履歴のトリガーを作る前に入れるので、更新ログには出ません
do $$
begin
  if exists (select 1 from public.app_settings where key = 'migration_0_28') then return; end if;
  if not exists (select 1 from public.skill_rows) then
    insert into public.skill_rows (list, grp, name, val, note, emo, v6, v7, position) values
    ('emoklore', '調査', '＊調査', '器用', '手がかり探し全般', '', '', '', 10),
    ('emoklore', '調査', '検索', '知力＋Lv', '必要な情報を探し出す', '', '', '', 20),
    ('emoklore', '調査', '洞察', '知力＋Lv', '手がかりから真相を推理', '', '', '', 30),
    ('emoklore', '調査', 'マッピング', '器用／五感＋Lv', '位置の把握・尾行・追跡', '', '', '', 40),
    ('emoklore', '調査', '直感', '精神／運勢＋Lv', '感覚で答えの見当をつける', '', '', '', 50),
    ('emoklore', '調査', '鑑定', '五感／知力＋Lv', '物の真贋や特徴を見極める', '', '', '', 60),
    ('emoklore', '知覚', '＊知覚', '五感', '周りの変化に気づく', '', '', '', 70),
    ('emoklore', '知覚', '観察眼', '五感＋Lv', '隠れたものや違和感を見つける', '', '', '', 80),
    ('emoklore', '知覚', '聞き耳', '五感＋Lv', '小さな音や会話を聞き取る', '', '', '', 90),
    ('emoklore', '知覚', '毒見', '五感＋Lv', '味やにおいの異変に気づく', '', '', '', 100),
    ('emoklore', '知覚', '危機察知', '五感／運勢＋Lv', '危険を先に察知。回避回数が増える', '', '', '', 110),
    ('emoklore', '知覚', '★霊感', '精神／運勢＋Lv', '怪異の気配や痕跡を感じ取る', '', '', '', 120),
    ('emoklore', '交渉', '＊交渉', '魅力', '会話や頼みごとを有利に進める', '', '', '', 130),
    ('emoklore', '交渉', '社交術', '社会＋Lv', '礼儀や人脈で有利に立つ', '', '', '', 140),
    ('emoklore', '交渉', 'ディベート', '知力＋Lv', '理屈で説得する', '', '', '', 150),
    ('emoklore', '交渉', '魅了', '魅力＋Lv', '魅力や人望で惹きつける', '', '', '', 160),
    ('emoklore', '交渉', '心理', '精神／知力＋Lv', '相手の感情を読む', '', '', '', 170),
    ('emoklore', '情報', '＊知識', '知力', '一般常識', '', '', '', 180),
    ('emoklore', '情報', '専門知識：○○', '知力＋Lv', '専門分野の知識', '', '', '', 190),
    ('emoklore', '情報', '＊ニュース', '社会', '時事や噂を知っているか', '', '', '', 200),
    ('emoklore', '情報', '事情通', '五感／社会＋Lv', '噂話や裏話に詳しい', '', '', '', 210),
    ('emoklore', '情報', '業界：○○', '社会／魅力＋Lv', '特定業界の人脈と情報', '', '', '', 220),
    ('emoklore', '運動', '＊運動', '身体', '走る・跳ぶ・登る・泳ぐ', '', '', '', 230),
    ('emoklore', '運動', 'スピード', '身体＋Lv', '素早さ。戦闘の行動順にも加算', '', '', '', 240),
    ('emoklore', '運動', 'ストレングス', '身体＋Lv', '力仕事。近接武器の威力にも加算', '', '', '', 250),
    ('emoklore', '運動', 'アクロバット', '身体／器用＋Lv', '身軽さ・バランス', '', '', '', 260),
    ('emoklore', '運動', 'ダイブ', '身体＋Lv', '水中・空中・雪上での動き', '', '', '', 270),
    ('emoklore', '運動', '＊格闘', '身体', '素手での攻撃', '', '', '', 280),
    ('emoklore', '運動', '武術：○○', '身体＋Lv', '武道・格闘技での攻撃', '', '', '', 290),
    ('emoklore', '運動', '★奥義：○○', '身体／精神／器用＋Lv', '極めた戦闘術（連撃など）', '', '', '', 300),
    ('emoklore', '運動', '＊投擲', '器用', '物を投げて当てる', '', '', '', 310),
    ('emoklore', '運動', '★射撃：○○', '器用／五感＋Lv', '銃や弓などの射撃', '', '', '', 320),
    ('emoklore', '生存', '＊生存', '身体', '生命力・病気や毒への抵抗', '', '', '', 330),
    ('emoklore', '生存', '耐久', '身体＋Lv', '負荷に耐える', '', '', '', 340),
    ('emoklore', '生存', '＊自我', '精神', '精神的ダメージや怪異への抵抗', '', '', '', 350),
    ('emoklore', '生存', '根性', '精神＋Lv', '気力で踏みとどまる', '', '', '', 360),
    ('emoklore', '生存', '＊手当て', '知力÷2', '応急手当でHP回復', '', '', '', 370),
    ('emoklore', '生存', '医術', '器用／知力＋Lv', '治療や診断', '', '', '', 380),
    ('emoklore', '生存', '★蘇生', '知力／精神÷2', '心肺停止からの蘇生', '', '', '', 390),
    ('emoklore', '特殊', '＊細工', '器用', '手先を使う作業', '', '', '', 400),
    ('emoklore', '特殊', '技巧：○○', '器用＋Lv', '専門的な手わざ（鍵開けなど）', '', '', '', 410),
    ('emoklore', '特殊', '芸術：○○', '器用／精神／五感＋Lv', '芸術の表現や知識', '', '', '', 420),
    ('emoklore', '特殊', '操縦：○○', '器用／五感／知力＋Lv', '乗り物や機械の操縦', '', '', '', 430),
    ('emoklore', '特殊', '暗号', '知力＋Lv', '暗号を作る・解く', '', '', '', 440),
    ('emoklore', '特殊', '電脳', '知力＋Lv', '専門的なコンピューター操作', '', '', '', 450),
    ('emoklore', '特殊', '隠匿', '器用／社会／運勢＋Lv', '隠れる・物を隠す', '', '', '', 460),
    ('emoklore', '特殊', '＊幸運', '運勢', '偶然に助けられる', '', '', '', 470),
    ('emoklore', '特殊', '★強運', '運勢＋Lv', '並外れた運', '', '', '', 480),
    ('emoklore', '特殊', '∞共鳴', '（共鳴判定の強度）', '怪異から受けた影響の大きさ', '', '', '', 490),
    ('coc', '戦闘', '', '', '攻撃を避ける', '', '回避', '回避', 10),
    ('coc', '戦闘', '', '', '素手で戦う', '', 'こぶし（パンチ）・キック・頭突き・組み付き', '近接戦闘（格闘）', 20),
    ('coc', '戦闘', '', '', '素手攻撃のダメージを増やす', '', 'マーシャルアーツ', '（近接戦闘に統合）', 30),
    ('coc', '戦闘', '', '', '武器で戦う', '', '各種武器（ナイフ・杖など）', '近接戦闘（各種）', 40),
    ('coc', '戦闘', '', '', '拳銃を撃つ', '', '拳銃', '射撃（拳銃）', 50),
    ('coc', '戦闘', '', '', '長物の銃を撃つ', '', 'ライフル・ショットガン', '射撃（ライフル／ショットガン）', 60),
    ('coc', '戦闘', '', '', '連射する銃を撃つ', '', 'サブマシンガン・マシンガン', '射撃（サブマシンガン）など', 70),
    ('coc', '戦闘', '', '', '物を投げる', '', '投擲', '投擲', 80),
    ('coc', '探索', '', '', '隠れたものを見つける', '', '目星', '目星', 90),
    ('coc', '探索', '', '', '音を聞き取る', '', '聞き耳', '聞き耳', 100),
    ('coc', '探索', '', '', '資料を調べる', '', '図書館', '図書館', 110),
    ('coc', '探索', '', '', '足跡などを追う', '', '追跡', '追跡', 120),
    ('coc', '探索', '', '', '道や方角を把握する', '', 'ナビゲート', 'ナビゲート', 130),
    ('coc', '探索', '', '', '身を隠す・音を立てずに動く', '', '隠れる・忍び歩き', '隠密', 140),
    ('coc', '探索', '', '', '物を隠す・すり替える', '', '隠す', '手さばき', 150),
    ('coc', '探索', '', '', '錠前を開ける', '', '鍵開け', '鍵開け', 160),
    ('coc', '探索', '', '', '写真を撮る・読み取る', '', '写真術', '芸術／製作（写真）', 170),
    ('coc', '対人', '', '', 'その場しのぎで丸め込む', '', '言いくるめ', '言いくるめ', 180),
    ('coc', '対人', '', '', '筋道立てて説得する', '', '説得', '説得', 190),
    ('coc', '対人', '', '', '社会的な立場・財力', '', '信用', '信用', 200),
    ('coc', '対人', '', '', '値段交渉', '', '値切り', '（説得などで代用）', 210),
    ('coc', '対人', '', '', '魅力で惹きつける', '', '（APPで代用）', '魅惑', 220),
    ('coc', '対人', '', '', '脅して従わせる', '', '（なし）', '威圧', 230),
    ('coc', '対人', '', '', '相手の本心を見抜く', '', '心理学', '心理学', 240),
    ('coc', '対人', '', '', '心の傷を癒やす', '', '精神分析', '精神分析', 250),
    ('coc', '対人', '', '', '別人になりすます', '', '変装', '変装', 260),
    ('coc', '行動', '', '', 'よじ登る', '', '登攀', '登攀', 270),
    ('coc', '行動', '', '', '跳ぶ', '', '跳躍', '跳躍', 280),
    ('coc', '行動', '', '', '泳ぐ', '', '水泳', '水泳', 290),
    ('coc', '行動', '', '', '車を運転する', '', '運転', '運転（自動車）', 300),
    ('coc', '行動', '', '', '飛行機や船を操縦する', '', '操縦', '操縦', 310),
    ('coc', '行動', '', '', '馬に乗る', '', '乗馬', '乗馬', 320),
    ('coc', '行動', '', '', '重機を動かす', '', '重機械操作', '重機械操作', 330),
    ('coc', '技術', '', '', '機械を直す', '', '機械修理', '機械修理', 340),
    ('coc', '技術', '', '', '電気製品を直す', '', '電気修理', '電気修理', 350),
    ('coc', '技術', '', '', '物を作る・表現する', '', '製作', '芸術／製作', 360),
    ('coc', '技術', '', '', '芸術の技能', '', '芸術', '芸術／製作', 370),
    ('coc', '技術', '', '', 'コンピューターを扱う', '', 'コンピューター', 'コンピューター', 380),
    ('coc', '技術', '', '', '電子機器を扱う', '', '電子工学', '電子工学', 390),
    ('coc', '医療', '', '', 'その場の手当て', '', '応急手当', '応急手当', 400),
    ('coc', '医療', '', '', '診断と治療', '', '医学', '医学', 410),
    ('coc', '医療', '', '', '薬の知識', '', '薬学', '科学（薬学）', 420),
    ('coc', '知識', '', '', '魔術や伝承の知識', '', 'オカルト', 'オカルト', 430),
    ('coc', '知識', '', '', '神話の知識。最大SANを下げる', '', 'クトゥルフ神話', 'クトゥルフ神話', 440),
    ('coc', '知識', '', '', '歴史の知識', '', '歴史', '歴史', 450),
    ('coc', '知識', '', '', '遺跡や遺物の知識', '', '考古学', '考古学', 460),
    ('coc', '知識', '', '', '文化や風習の知識', '', '人類学', '人類学', 470),
    ('coc', '知識', '', '', '法律の知識', '', '法律', '法律', 480),
    ('coc', '知識', '', '', 'お金と帳簿の知識', '', '経理', '経理', 490),
    ('coc', '知識', '', '', '自然科学の知識', '', '化学・物理学・生物学・地質学・天文学など', '科学（各種）', 500),
    ('coc', '知識', '', '', '動植物や自然の知識', '', '博物学', '自然', 510),
    ('coc', '知識', '', '', '野外で生き延びる', '', '（なし）', 'サバイバル（各種）', 520),
    ('coc', '知識', '', '', '物の価値を見極める', '', '（なし）', '鑑定', 530),
    ('coc', '言語', '', '', '読み書き・会話', '', '母国語', '言語（母国語）', 540),
    ('coc', '言語', '', '', '外国語', '', 'ほかの言語', '言語（ほかの言語）', 550),
    ('all', '探す', '', '', '手がかり探し全般', '＊調査', '目星', '目星', 10),
    ('all', '探す', '', '', '隠れたものを見つける', '観察眼', '目星', '目星', 20),
    ('all', '探す', '', '', '資料・情報を調べる', '検索', '図書館', '図書館', 30),
    ('all', '探す', '', '', '推理する', '洞察', 'アイデア（INT×5）', 'INTロール', 40),
    ('all', '探す', '', '', 'ひらめき・勘', '直感', 'アイデア・幸運', 'INTロール・幸運', 50),
    ('all', '探す', '', '', '位置把握・追跡', 'マッピング', '追跡・ナビゲート', '追跡・ナビゲート', 60),
    ('all', '探す', '', '', '鑑定する', '鑑定', '（各種知識で代用）', '鑑定', 70),
    ('all', '感じる', '', '', '周りに気づく', '＊知覚', '目星・聞き耳', '目星・聞き耳', 80),
    ('all', '感じる', '', '', '音を聞き取る', '聞き耳', '聞き耳', '聞き耳', 90),
    ('all', '感じる', '', '', '味・においの異変', '毒見', '（目星・薬学で代用）', '（目星などで代用）', 100),
    ('all', '感じる', '', '', '危険を察する', '危機察知', '（聞き耳・幸運で代用）', '（聞き耳・幸運で代用）', 110),
    ('all', '感じる', '', '', '超常の気配', '★霊感', '（なし）', '（なし）', 120),
    ('all', '話す', '', '', '交渉全般', '＊交渉', '説得・言いくるめ', '説得・言いくるめ', 130),
    ('all', '話す', '', '', '理屈で説得', 'ディベート', '説得', '説得', 140),
    ('all', '話す', '', '', '礼儀・人脈・地位', '社交術', '信用', '信用', 150),
    ('all', '話す', '', '', '魅力で惹きつける', '魅了', '（APPで代用）', '魅惑', 160),
    ('all', '話す', '', '', '本心を見抜く', '心理', '心理学', '心理学', 170),
    ('all', '話す', '', '', '脅す', '（交渉などで代用）', '（言いくるめで代用）', '威圧', 180),
    ('all', '知る', '', '', '一般常識', '＊知識', '知識（EDU×5）', 'EDUロール', 190),
    ('all', '知る', '', '', '専門分野', '専門知識：○○', '医学・歴史・オカルト・化学 など', '医学・歴史・オカルト・科学 など', 200),
    ('all', '知る', '', '', '時事・噂', '＊ニュース・事情通', '（知識で代用）', '（EDUで代用）', 210),
    ('all', '知る', '', '', '業界の人脈', '業界：○○', '信用', '信用', 220),
    ('all', '知る', '', '', '神話の知識', '（なし）', 'クトゥルフ神話', 'クトゥルフ神話', 230),
    ('all', '動く', '', '', '運動全般', '＊運動', '跳躍・登攀・水泳', '跳躍・登攀・水泳', 240),
    ('all', '動く', '', '', '素早さ・行動順', 'スピード', 'DEX', 'DEX', 250),
    ('all', '動く', '', '', '力仕事', 'ストレングス', 'STR（抵抗表）', 'STRロール', 260),
    ('all', '動く', '', '', '身軽さ', 'アクロバット', '跳躍・回避', '跳躍・回避', 270),
    ('all', '動く', '', '', '水中・空中', 'ダイブ', '水泳', '水泳', 280),
    ('all', '動く', '', '', '隠れる・隠す', '隠匿', '隠れる・忍び歩き・隠す', '隠密・手さばき', 290),
    ('all', '戦う', '', '', '素手で戦う', '＊格闘', 'こぶし・キック・組み付き・頭突き', '近接戦闘（格闘）', 300),
    ('all', '戦う', '', '', '武器・武道', '武術：○○', 'マーシャルアーツ・各種武器', '近接戦闘（各種）', 310),
    ('all', '戦う', '', '', '極めた戦闘術', '★奥義：○○', '（なし）', '（なし）', 320),
    ('all', '戦う', '', '', '投げる', '＊投擲', '投擲', '投擲', 330),
    ('all', '戦う', '', '', '撃つ', '★射撃：○○', '拳銃・ライフル など', '射撃（各種）', 340),
    ('all', '戦う', '', '', '攻撃を避ける', '＊運動・アクロバット・危機察知', '回避', '回避', 350),
    ('all', '耐える', '', '', '体の頑丈さ', '＊生存・耐久', 'CON×5', 'CONロール', 360),
    ('all', '耐える', '', '', '心の強さ', '＊自我・根性', 'POW×5', 'POWロール', 370),
    ('all', '耐える', '', '', '怪異からの影響', '∞共鳴（上がるほど危険）', '正気度（下がるほど危険）', '正気度（下がるほど危険）', 380),
    ('all', '治す', '', '', '応急手当', '＊手当て', '応急手当', '応急手当', 390),
    ('all', '治す', '', '', '治療・診断', '医術', '医学', '医学', 400),
    ('all', '治す', '', '', '蘇生', '★蘇生', '（応急手当・医学）', '応急手当（瀕死の安定）', 410),
    ('all', '治す', '', '', '心のケア', '（なし）', '精神分析', '精神分析', 420),
    ('all', '作る', '', '', '手先の作業', '＊細工', '製作・機械修理', '芸術／製作・機械修理', 430),
    ('all', '作る', '', '', '専門の手わざ', '技巧：○○', '鍵開け・機械修理・電気修理', '鍵開け・手さばき・電気修理', 440),
    ('all', '作る', '', '', '芸術', '芸術：○○', '芸術', '芸術／製作', 450),
    ('all', '作る', '', '', '乗り物・機械の操縦', '操縦：○○', '運転・操縦・重機械操作・乗馬', '運転・操縦・重機械操作・乗馬', 460),
    ('all', '作る', '', '', 'コンピューター', '電脳', 'コンピューター・電子工学', 'コンピューター・電子工学', 470),
    ('all', '作る', '', '', '暗号', '暗号', '（言語・知識で代用）', '（言語・知識で代用）', 480),
    ('all', '作る', '', '', '変装', '（技巧などで代用）', '変装', '変装', 490),
    ('all', '運', '', '', '運の良さ', '＊幸運・★強運', '幸運（POW×5）', '幸運', 500)
;
  end if;
  insert into public.app_settings (key, value) values ('migration_0_28', now()::text);
end $$;

drop trigger if exists trg_touch_skill_row on public.skill_rows;
create trigger trg_touch_skill_row before insert or update on public.skill_rows
for each row execute function public.touch_row();

drop trigger if exists trg_hist_skill_rows on public.skill_rows;
create trigger trg_hist_skill_rows after insert or update or delete on public.skill_rows
for each row execute function public.log_history();

alter table public.skill_rows enable row level security;
drop policy if exists skill_rows_read   on public.skill_rows;
drop policy if exists skill_rows_insert on public.skill_rows;
drop policy if exists skill_rows_update on public.skill_rows;
drop policy if exists skill_rows_delete on public.skill_rows;
create policy skill_rows_read   on public.skill_rows for select using (public.is_member() or public.has_view_token());
create policy skill_rows_insert on public.skill_rows for insert with check (public.is_member());
create policy skill_rows_update on public.skill_rows for update using (public.is_member()) with check (public.is_member());
create policy skill_rows_delete on public.skill_rows for delete using (public.is_member());

do $$
begin
  begin alter publication supabase_realtime add table public.skill_rows; exception when duplicate_object then null; end;
end $$;

-- ---------- 0.29：ランダムセリフ（Main のダッシュボード） ----------
-- 見えるのは編集者（ふみ・さよ）だけ。閲覧リンクの人には見えません
-- 話した人は character_id でキャラと紐づける。キャラにいない人のときは speaker に入れた文字をそのまま表示
-- （キャラを選んだときは speaker を空にする。公開範囲が自分だけのキャラの名前が、もう1人に見えないように）
-- 時間帯 slot：'all'（全日）/ 'morning'（朝 6〜10時）/ 'noon'（昼 11〜15時）/ 'evening'（夕方 16〜19時）/ 'night'（夜 20〜23時）/ 'late'（深夜 0〜5時）
create table if not exists public.lines (
  id            uuid primary key default gen_random_uuid(),
  body          text not null default '',
  character_id  uuid,                              -- 話した人（characters.id）。キャラを消してゴミ箱から戻しても紐づけが残るよう、外部キーにはしない
  speaker       text not null default '',          -- 話した人の名前（キャラにいない人のとき／キャラが見つからないとき）
  slot          text not null default 'all',
  position      double precision,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    text
);

drop trigger if exists trg_touch_line on public.lines;
create trigger trg_touch_line before insert or update on public.lines
for each row execute function public.touch_row();

drop trigger if exists trg_hist_lines on public.lines;
create trigger trg_hist_lines after insert or update or delete on public.lines
for each row execute function public.log_history();

alter table public.lines enable row level security;
drop policy if exists lines_all on public.lines;
create policy lines_all on public.lines for all using (public.is_member()) with check (public.is_member());

do $$
begin
  begin alter publication supabase_realtime add table public.lines; exception when duplicate_object then null; end;
end $$;

-- ---------- 0.30：セリフごとの画像（表情など） ----------
-- 空のときは、話した人のキャラの画像を使う。画像は avatars（キャラ画像と同じ置き場）に保存
alter table public.lines add column if not exists image text not null default '';

-- ---------- 0.35：メモの「自分だけ」のピン留め ----------
-- pinned（2人共通のピン留め）はそのまま使い、pinned_by に「自分だけ」でピン留めした人の名前を入れる（相方の画面には影響しない）
alter table public.memos add column if not exists pinned_by text[] not null default '{}';

-- ---------- 0.36：自分だけのメモ ----------
-- visibility：members＝2人（これまでどおり）／自分の名前＝自分だけ（相方からは見えない）
alter table public.memos add column if not exists visibility text not null default 'members';

drop policy if exists memos_all    on public.memos;
drop policy if exists memos_read   on public.memos;
drop policy if exists memos_insert on public.memos;
drop policy if exists memos_update on public.memos;
drop policy if exists memos_delete on public.memos;
create policy memos_read   on public.memos for select using (public.is_member() and public.can_see(visibility));
create policy memos_insert on public.memos for insert with check (public.is_member());
create policy memos_update on public.memos for update
  using (public.is_member() and public.can_see(visibility)) with check (public.is_member());
create policy memos_delete on public.memos for delete
  using (public.is_member() and public.can_see(visibility));

-- 変更履歴・ゴミ箱・最近の更新でも、自分だけのメモは相方に見せない
-- （visibility の列ができる前の記録は「2人」として扱う）
drop policy if exists history_read on public.history;
create policy history_read on public.history for select
  using (public.is_member()
         and (table_name not in ('sessions', 'characters', 'events', 'house_rules', 'links', 'songs', 'memos')
              or public.can_see(coalesce(snapshot ->> 'visibility', case when table_name = 'memos' then 'members' end))));
