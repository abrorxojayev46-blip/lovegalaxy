-- LoveGalaxy — step 1: experiences, rate limits, private photo storage.
-- Design: docs/platform-spec.md (approved 2026-12-11).
--
-- Access model
--   * The public (anon) and signed-in (authenticated) Supabase roles can read or write NOTHING here:
--     RLS is on with no policies AND all table privileges are revoked.
--   * Only the Next.js server, using the service-role key (server-only), touches these tables.
--   * Recipients never query Supabase: the public page is rendered on the server from an
--     allow-list of public columns.

-- ─────────────────────────────────────────────────────────────────────────────
-- experiences
-- ─────────────────────────────────────────────────────────────────────────────
create table public.experiences (
  id                    uuid primary key default gen_random_uuid(),
  -- 12 random base58 characters (~70 bits): unguessable public link.
  slug                  text not null unique
                          check (slug ~ '^[1-9A-HJ-NP-Za-km-z]{12}$'),
  status                text not null default 'pending'
                          check (status in ('pending', 'published')),
  locale                text not null default 'en'
                          check (locale in ('en', 'uz')),

  -- Creator content (limits match src/features/experience/types.ts LETTER_LIMITS)
  sender_name           text not null default '' check (char_length(sender_name) <= 60),
  recipient_name        text not null check (char_length(btrim(recipient_name)) between 1 and 60),
  title                 text not null default '' check (char_length(title) <= 120),
  body                  text not null check (char_length(btrim(body)) between 1 and 5000),
  final_message         text not null default '' check (char_length(final_message) <= 280),
  auto_continue         boolean not null default false,
  auto_continue_seconds smallint not null default 30
                          check (auto_continue_seconds between 10 and 120),

  -- Look (values validated again on the server with Zod)
  color_mode            text not null default 'pastel'
                          check (color_mode in ('pastel', 'original', 'golden', 'moonlight', 'rose')),
  envelope_style        text not null default 'signature'
                          check (envelope_style ~ '^[a-z][a-z0-9-]{0,31}$'),
  music_track           text check (music_track is null or music_track ~ '^[a-z0-9-]{1,40}$'),

  -- Photo (private bucket "photos"; path is never sent to the browser)
  photo_path            text check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}/v[0-9]{1,4}\.webp$'),
  photo_width           integer check (photo_width is null or photo_width between 1 and 1600),
  photo_height          integer check (photo_height is null or photo_height between 1 and 1600),
  photo_version         smallint not null default 0 check (photo_version >= 0),

  -- HMAC-SHA256(edit token, EDIT_TOKEN_PEPPER). The token itself is never stored.
  edit_token_hash       bytea not null unique check (octet_length(edit_token_hash) = 32),

  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  published_at          timestamptz,

  constraint published_is_complete check (
    status <> 'published'
    or (photo_path is not null and photo_width is not null and photo_height is not null and published_at is not null)
  )
);

comment on table public.experiences is
  'LoveGalaxy experiences. Server-only access (service role). Public page reads an allow-list of columns.';
comment on column public.experiences.edit_token_hash is
  'HMAC-SHA256 of the private edit token with a server-only pepper. Never select this into public responses.';

-- Abandoned-upload cleanup scans pending rows by age.
create index experiences_pending_created_idx on public.experiences (created_at) where status = 'pending';

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger experiences_touch_updated_at
  before update on public.experiences
  for each row execute function public.touch_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- rate_limits — fixed windows keyed by a salted hash (never a raw IP). Purged after 30 days.
-- ─────────────────────────────────────────────────────────────────────────────
create table public.rate_limits (
  key_hash      bytea not null check (octet_length(key_hash) = 32),
  bucket        text not null check (bucket ~ '^[a-z][a-z0-9_:-]{0,63}$'),
  window_start  timestamptz not null,
  hits          integer not null default 0,
  primary key (key_hash, bucket, window_start)
);

create index rate_limits_window_idx on public.rate_limits (window_start);

-- Atomically counts one hit; returns true while the caller is within `p_max` hits per window.
create function public.rate_limit_hit(p_key bytea, p_bucket text, p_window_seconds integer, p_max integer)
returns boolean
language plpgsql set search_path = '' as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  n integer;
begin
  insert into public.rate_limits as r (key_hash, bucket, window_start, hits)
  values (p_key, p_bucket, w, 1)
  on conflict (key_hash, bucket, window_start) do update set hits = r.hits + 1
  returning hits into n;
  return n <= p_max;
end $$;

-- Removes rate-limit rows older than 30 days (called by the cleanup cron).
create function public.purge_rate_limits() returns integer
language sql set search_path = '' as $$
  with d as (delete from public.rate_limits where window_start < now() - interval '30 days' returning 1)
  select count(*)::integer from d;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Lock everything down: RLS on, no policies, no privileges for public roles.
-- (Supabase grants new public tables to anon/authenticated by default — revoke explicitly.)
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.experiences enable row level security;
alter table public.experiences force row level security;
alter table public.rate_limits enable row level security;
alter table public.rate_limits force row level security;

revoke all on table public.experiences from public, anon, authenticated;
revoke all on table public.rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table public.experiences to service_role;
grant select, insert, update, delete on table public.rate_limits to service_role;

revoke all on function public.rate_limit_hit(bytea, text, integer, integer) from public, anon, authenticated;
revoke all on function public.purge_rate_limits() from public, anon, authenticated;
revoke all on function public.touch_updated_at() from public, anon, authenticated;
grant execute on function public.rate_limit_hit(bytea, text, integer, integer) to service_role;
grant execute on function public.purge_rate_limits() to service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- Storage: private "photos" bucket.
-- No storage.objects policies are created, so anon/authenticated can neither list, read nor
-- upload. The server issues short-lived signed upload/read URLs with the service role.
-- file_size_limit MUST equal MAX_UPLOAD_BYTES in src/config/limits.ts (checked by a unit test).
-- ─────────────────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
