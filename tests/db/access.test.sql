-- Access-control and integrity tests for supabase/migrations (run by scripts/db/test.sh).
-- Any failed check raises an exception and stops the run (ON_ERROR_STOP).

create schema t;
create function t.denied(sql text, role_name text, label text) returns void language plpgsql as $$
begin
  execute format('set local role %I', role_name);
  begin
    execute sql;
    raise exception 'FAIL: % — % was allowed', label, role_name;
  exception
    when insufficient_privilege then null;      -- permission denied / RLS violation
  end;
  reset role;
  raise notice 'ok   % blocked for %', label, role_name;
end $$;

create function t.rejected(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
    raise exception 'FAIL: % — accepted', label;
  exception
    when check_violation or unique_violation or not_null_violation then null;
  end;
  raise notice 'ok   % rejected', label;
end $$;

create function t.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if not coalesce(cond, false) then raise exception 'FAIL: %', label; end if;
  raise notice 'ok   %', label;
end $$;

grant usage on schema t to anon, authenticated, service_role;
grant execute on all functions in schema t to anon, authenticated, service_role;

-- A valid published row, written as the server would.
begin;
set local role service_role;
insert into public.experiences
  (slug, status, recipient_name, body, photo_path, photo_width, photo_height, photo_version, edit_token_hash, published_at)
values
  ('7fQk2mXp9aRt', 'published', 'Malika', 'Baʼzi tunlari…', '00000000-0000-4000-8000-000000000001/v1.webp',
   1200, 1600, 1, decode(repeat('ab', 32), 'hex'), now());
commit;
select t.ok((select count(*) = 1 from public.experiences), 'service role can insert a published experience');

-- ── Public roles: no access at all ────────────────────────────────────────────
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    perform t.denied('select * from public.experiences', r, 'read experiences');
    perform t.denied('select slug from public.experiences', r, 'read experience slugs');
    perform t.denied('select edit_token_hash from public.experiences', r, 'read edit token hashes');
    perform t.denied($q$insert into public.experiences (slug, recipient_name, body, edit_token_hash)
                       values ('AAAAAAAAAAAA', 'x', 'x', decode(repeat('00', 32), 'hex'))$q$, r, 'create experience');
    perform t.denied($q$update public.experiences set body = 'hacked'$q$, r, 'edit experience');
    perform t.denied('delete from public.experiences', r, 'delete experience');
    perform t.denied('select * from public.rate_limits', r, 'read rate limits');
    perform t.denied($q$select public.rate_limit_hit(decode(repeat('00', 32), 'hex'), 'create', 60, 5)$q$, r, 'call rate_limit_hit');
    perform t.denied('select public.purge_rate_limits()', r, 'call purge_rate_limits');
  end loop;
end $$;

-- ── Storage: private bucket, no public listing / reading / uploading ─────────────
insert into storage.objects (bucket_id, name) values ('photos', '00000000-0000-4000-8000-000000000001/v1.webp');
select t.ok((select public = false and file_size_limit = 10485760
                    and allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
             from storage.buckets where id = 'photos'), 'photos bucket is private, 10 MB, JPG/PNG/WebP only');

do $$
declare r text; n int;
begin
  foreach r in array array['anon', 'authenticated'] loop
    execute format('set local role %I', r);
    select count(*) into n from storage.objects where bucket_id = 'photos';
    reset role;
    perform t.ok(n = 0, format('%s cannot list or read photos (sees %s objects)', r, n));
    perform t.denied($q$insert into storage.objects (bucket_id, name) values ('photos', 'evil/v1.webp')$q$, r, 'upload photo');
  end loop;
end $$;

-- ── Integrity: the database itself refuses bad data, even from the server ───────
set role service_role;
select t.rejected($q$insert into public.experiences (slug, recipient_name, body, edit_token_hash)
  values ('short', 'A', 'B', decode(repeat('01', 32), 'hex'))$q$, 'malformed slug');
select t.rejected($q$insert into public.experiences (slug, recipient_name, body, edit_token_hash)
  values ('0OIl00000000', 'A', 'B', decode(repeat('01', 32), 'hex'))$q$, 'slug with confusable characters');
select t.rejected($q$insert into public.experiences (slug, recipient_name, body, edit_token_hash)
  values ('7fQk2mXp9aRt', 'A', 'B', decode(repeat('02', 32), 'hex'))$q$, 'duplicate slug');
select t.rejected($q$insert into public.experiences (slug, recipient_name, body, edit_token_hash)
  values ('BBBBBBBBBBBB', 'A', 'B', decode(repeat('ab', 32), 'hex'))$q$, 'duplicate edit token hash');
select t.rejected($q$insert into public.experiences (slug, recipient_name, body, edit_token_hash)
  values ('BBBBBBBBBBBB', 'A', 'B', decode(repeat('01', 31), 'hex'))$q$, 'edit token hash of wrong length');
select t.rejected($q$insert into public.experiences (slug, recipient_name, body, edit_token_hash)
  values ('BBBBBBBBBBBB', '   ', 'B', decode(repeat('01', 32), 'hex'))$q$, 'blank recipient name');
select t.rejected($q$insert into public.experiences (slug, recipient_name, body, edit_token_hash)
  values ('BBBBBBBBBBBB', 'A', repeat('x', 5001), decode(repeat('01', 32), 'hex'))$q$, 'letter over 5000 characters');
select t.rejected($q$insert into public.experiences (slug, recipient_name, body, final_message, edit_token_hash)
  values ('BBBBBBBBBBBB', 'A', 'B', repeat('x', 281), decode(repeat('01', 32), 'hex'))$q$, 'final message over 280 characters');
select t.rejected($q$insert into public.experiences (slug, recipient_name, body, auto_continue_seconds, edit_token_hash)
  values ('BBBBBBBBBBBB', 'A', 'B', 5, decode(repeat('01', 32), 'hex'))$q$, 'auto-continue under 10 s');
select t.rejected($q$insert into public.experiences (slug, recipient_name, body, auto_continue_seconds, edit_token_hash)
  values ('BBBBBBBBBBBB', 'A', 'B', 121, decode(repeat('01', 32), 'hex'))$q$, 'auto-continue over 120 s');
select t.rejected($q$insert into public.experiences (slug, recipient_name, body, locale, edit_token_hash)
  values ('BBBBBBBBBBBB', 'A', 'B', 'ru', decode(repeat('01', 32), 'hex'))$q$, 'unsupported locale');
select t.rejected($q$insert into public.experiences (slug, recipient_name, body, color_mode, edit_token_hash)
  values ('BBBBBBBBBBBB', 'A', 'B', 'neon', decode(repeat('01', 32), 'hex'))$q$, 'unknown colour mode');
select t.rejected($q$insert into public.experiences (slug, status, recipient_name, body, edit_token_hash)
  values ('BBBBBBBBBBBB', 'published', 'A', 'B', decode(repeat('01', 32), 'hex'))$q$, 'published without a photo');
select t.rejected($q$insert into public.experiences (slug, recipient_name, body, photo_path, edit_token_hash)
  values ('BBBBBBBBBBBB', 'A', 'B', '../other/v1.webp', decode(repeat('01', 32), 'hex'))$q$, 'photo path outside its folder');

-- A pending draft with a valid shape is accepted; updated_at moves on update.
insert into public.experiences (slug, recipient_name, body, edit_token_hash)
  values ('CCCCCCCCCCCC', 'Sam', 'Hello', decode(repeat('03', 32), 'hex'));
select t.ok((select status = 'pending' and auto_continue = false and auto_continue_seconds = 30 and color_mode = 'pastel'
             from public.experiences where slug = 'CCCCCCCCCCCC'), 'defaults: pending, auto-continue off (30 s), pastel');
update public.experiences set updated_at = now() - interval '1 day' where slug = 'CCCCCCCCCCCC';
select t.ok((select updated_at > now() - interval '1 minute' from public.experiences where slug = 'CCCCCCCCCCCC'),
            'updated_at is maintained by the database');

-- ── Rate limiting ─────────────────────────────────────────────────────────────
select t.ok((select bool_and(public.rate_limit_hit(decode(repeat('aa', 32), 'hex'), 'create', 3600, 3)) from generate_series(1, 3)),
            'rate limit allows hits up to the maximum');
select t.ok(not public.rate_limit_hit(decode(repeat('aa', 32), 'hex'), 'create', 3600, 3), 'rate limit blocks the next hit');
select t.ok(public.rate_limit_hit(decode(repeat('bb', 32), 'hex'), 'create', 3600, 3), 'other visitors are not affected');
insert into public.rate_limits (key_hash, bucket, window_start, hits)
  values (decode(repeat('cc', 32), 'hex'), 'create', now() - interval '31 days', 1);
select t.ok(public.purge_rate_limits() = 1, 'rate-limit rows older than 30 days are purged');
reset role;

select 'ALL DATABASE TESTS PASSED' as result;
