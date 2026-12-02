-- PHYSICS DIGITAL HUB — Controlled Roster Update (Six-Member Roster)
-- Permanently removes retired member Khushi Rawani (07 / khushi@physicsdigitalhub.test),
-- deletes her member-specific records while preserving shared project content and remaining members' records,
-- ensures members 01-06 hold their approved codes cleanly, and enforces the six-member check constraint.
-- Safe to apply after 202611290001_seven_member_roster_remove_saheb.sql (pending or already applied).

begin;

-- 1. Unambiguously identify and permanently remove Khushi Rawani's member-specific audit/profile/auth records.
do $$
declare
  v_khushi_match_count integer;
  v_khushi_profile_id uuid;
  v_khushi_auth_user_id uuid;
begin
  select count(*)
    into v_khushi_match_count
  from public.profiles
  where lower(email_alias) = 'khushi@physicsdigitalhub.test'
     or display_name = 'Khushi Rawani';

  if v_khushi_match_count > 1 then
    raise exception 'Ambiguous profile match for Khushi Rawani (% rows found); aborting deletion.', v_khushi_match_count;
  end if;

  select id, auth_user_id
    into v_khushi_profile_id, v_khushi_auth_user_id
  from public.profiles
  where lower(email_alias) = 'khushi@physicsdigitalhub.test'
     or display_name = 'Khushi Rawani'
  limit 1;

  delete from public.comment_deletion_audit
  where (v_khushi_profile_id is not null and deleted_by_profile_id = v_khushi_profile_id)
     or deleted_by_name = 'Khushi Rawani';

  delete from public.profiles
  where (v_khushi_profile_id is not null and id = v_khushi_profile_id)
     or lower(email_alias) = 'khushi@physicsdigitalhub.test'
     or display_name = 'Khushi Rawani';

  begin
    delete from auth.users
    where (v_khushi_auth_user_id is not null and id = v_khushi_auth_user_id)
       or lower(email) = 'khushi@physicsdigitalhub.test';
  exception
    when insufficient_privilege then
      raise notice 'auth.users deletion requires privileged role or scripts/bootstrap-members.mjs cleanup.';
  end;
end $$;

-- 2. Safely release the old member-code check constraint before normalizing 04-06.
alter table public.profiles
  drop constraint if exists profiles_member_code_check;

-- 3. Move 04-06 to temporary unique codes so unique(member_code) cannot collide during idempotent re-runs.
update public.profiles
set member_code = 'MIG-' || replace(auth_user_id::text, '-', '')
where lower(email_alias) in (
  'sandipan@physicsdigitalhub.test',
  'ananya@physicsdigitalhub.test',
  'neha@physicsdigitalhub.test'
);

-- 4. Ensure approved six-member codes (04-06) while keeping 01-03 untouched.
update public.profiles
set member_code = case lower(email_alias)
  when 'sandipan@physicsdigitalhub.test' then '04'
  when 'ananya@physicsdigitalhub.test' then '05'
  when 'neha@physicsdigitalhub.test' then '06'
end
where lower(email_alias) in (
  'sandipan@physicsdigitalhub.test',
  'ananya@physicsdigitalhub.test',
  'neha@physicsdigitalhub.test'
);

-- 5. Enforce the updated six-member code constraint (01 remains sole admin).
alter table public.profiles
  add constraint profiles_member_code_check
  check (member_code in ('01','02','03','04','05','06'));

commit;
