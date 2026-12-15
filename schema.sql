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

-- ---------- 0.27：ランダムセリフ（Main のダッシュボード） ----------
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
