-- PHYSICS DIGITAL HUB — Phase 4: Supabase Storage Video Integration
-- Apply this migration after 202611300001_six_member_roster_remove_khushi.sql.
-- Does not modify profiles, member codes, member roles, auth accounts, comments, likes, or analytics.

begin;

-- 1. Upgrade public.site_settings: remove obsolete Vimeo columns and add active Storage video metadata.
alter table public.site_settings
  drop column if exists active_vimeo_id,
  drop column if exists active_vimeo_hash,
  add column if not exists active_video_path text not null default '',
  add column if not exists active_video_name text not null default '',
  add column if not exists active_video_size_bytes bigint not null default 0,
  add column if not exists active_video_updated_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'site_settings_active_video_size_check'
      and conrelid = 'public.site_settings'::regclass
  ) then
    alter table public.site_settings
      add constraint site_settings_active_video_size_check
      check (active_video_size_bytes >= 0 and active_video_size_bytes <= 47185920);
  end if;
end $$;

-- 2. Track single-use server-authorized upload intents issued exclusively for Aman Alam (01 / admin).
create table if not exists public.video_upload_intents (
  id uuid primary key default gen_random_uuid(),
  object_path text not null unique,
  requested_by_profile_id uuid not null references public.profiles(id) on delete cascade,
  requested_by_auth_user_id uuid not null,
  expected_file_name text not null,
  expected_size_bytes bigint not null check (expected_size_bytes between 1 and 47185920),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz
);

create index if not exists video_upload_intents_expires_idx
  on public.video_upload_intents (expires_at);

alter table public.video_upload_intents enable row level security;
revoke all on table public.video_upload_intents from anon, authenticated;
grant all on table public.video_upload_intents to service_role;

-- 3. Provision and restrict the public-read / server-write Supabase Storage bucket `project-videos`.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-videos', 'project-videos', true, 47185920, array['video/mp4']::text[])
on conflict (id) do update
set name = excluded.name,
    public = true,
    file_size_limit = 47185920,
    allowed_mime_types = array['video/mp4']::text[];

-- Public visitors may read published objects in `project-videos` without logging in.
-- Public and non-service uploads, updates, and deletions remain disabled; all writes run via member-api after sole-admin verification.
drop policy if exists "Public read project videos" on storage.objects;
create policy "Public read project videos"
  on storage.objects
  for select
  to public
  using (bucket_id = 'project-videos');

drop policy if exists "Public upload project videos" on storage.objects;
drop policy if exists "Authenticated upload project videos" on storage.objects;
drop policy if exists "Public delete project videos" on storage.objects;
drop policy if exists "Authenticated delete project videos" on storage.objects;
drop policy if exists "Public update project videos" on storage.objects;
drop policy if exists "Authenticated update project videos" on storage.objects;

commit;
