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
