-- Database setup for History timelines on Supabase.
-- Run it in the Supabase dashboard: SQL Editor > New query > paste > Run.
-- It is safe to run again: it creates what is missing and replaces the rules.
--
-- Rules: anyone can read every timeline and create new ones. Only the browser
-- that created a timeline can change or delete it. Each browser sends a random
-- key in the x-editor-key header; the table keeps only the key's SHA-256, so
-- the key itself is never stored or shown.

-- The SHA-256 of this request's editor key, or null if it has none. Keys
-- shorter than 32 characters count as none, so nobody can edit with an empty key.
create or replace function public.request_editor_hash()
returns text
language sql
stable
as $$
  select case
    when length(coalesce(current_setting('request.headers', true)::json ->> 'x-editor-key', '')) >= 32
    then encode(sha256(convert_to(current_setting('request.headers', true)::json ->> 'x-editor-key', 'UTF8')), 'hex')
  end
$$;

-- One row per saved timeline. The full timeline is the JSON in `document`;
-- the other columns let the Timelines page sort and list without opening it.
create table if not exists public.timelines (
  id          uuid primary key,
  title       text not null default '',
  description text not null default '',
  creator     text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  document    jsonb not null,
  constraint document_size check (pg_column_size(document) < 1000000)
);

-- Filled in from the request on insert; the app never sends it.
alter table public.timelines
  add column if not exists editor_hash text not null default public.request_editor_hash();

alter table public.timelines enable row level security;

drop policy if exists "Anyone can read timelines" on public.timelines;
drop policy if exists "Anyone can create timelines" on public.timelines;
drop policy if exists "Anyone can update timelines" on public.timelines;
drop policy if exists "Only the creating browser can update" on public.timelines;
drop policy if exists "Only the creating browser can delete" on public.timelines;

create policy "Anyone can read timelines"
  on public.timelines for select to anon
  using (true);

create policy "Anyone can create timelines"
  on public.timelines for insert to anon
  with check (editor_hash = public.request_editor_hash());

create policy "Only the creating browser can update"
  on public.timelines for update to anon
  using (editor_hash = public.request_editor_hash())
  with check (editor_hash = public.request_editor_hash());

create policy "Only the creating browser can delete"
  on public.timelines for delete to anon
  using (editor_hash = public.request_editor_hash());

grant select, insert, update, delete on public.timelines to anon;

-- How often each timeline is opened: one row per timeline and day (UTC).
-- Only counts are kept, never who opened it. The page can't read or write the
-- table; it can only call record_view below. To see the numbers, run in the
-- SQL Editor, for example:
--
--   select t.title, sum(v.views) as views, max(v.day) as last_viewed
--   from public.timeline_views v join public.timelines t on t.id = v.timeline_id
--   group by t.id, t.title order by views desc;
create table if not exists public.timeline_views (
  timeline_id uuid not null references public.timelines (id) on delete cascade,
  day         date not null default current_date,
  views       integer not null default 0,
  primary key (timeline_id, day)
);

alter table public.timeline_views enable row level security;
revoke all on public.timeline_views from anon, authenticated;

-- Adds one view to today's count. It skips timelines that don't exist and
-- visits by the browser that created the timeline, so owners don't count
-- themselves. It runs with the owner's rights, which is why the page needs
-- no access to the table itself.
create or replace function public.record_view(timeline uuid)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.timeline_views (timeline_id, day, views)
  select t.id, current_date, 1
  from public.timelines t
  where t.id = timeline
    and t.editor_hash is distinct from public.request_editor_hash()
  on conflict (timeline_id, day) do update set views = timeline_views.views + 1;
$$;

revoke all on function public.record_view(uuid) from public;
grant execute on function public.record_view(uuid) to anon;

-- Each timeline's total views, for the Timelines page. Totals are public, like
-- the timelines; the counts per day stay private.
create or replace function public.view_counts()
returns table (timeline_id uuid, views bigint)
language sql
stable
security definer
set search_path = public
as $$
  select timeline_id, sum(views) from public.timeline_views group by timeline_id;
$$;

revoke all on function public.view_counts() from public;
grant execute on function public.view_counts() to anon;
