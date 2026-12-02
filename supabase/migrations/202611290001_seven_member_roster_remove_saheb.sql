-- PHYSICS DIGITAL HUB — Controlled Roster Update (Seven-Member Roster)
-- Permanently removes retired member Saheb Mukherjee (04 / saheb@physicsdigitalhub.test),
-- deletes his member-specific records while preserving shared project content and other members' records,
-- safely remaps members 05-08 -> 04-07, and enforces the seven-member check constraint.

begin;

-- 1. Permanently remove Saheb Mukherjee's member-specific audit/profile/auth records.
do $$
declare
  v_saheb_profile_id uuid;
  v_saheb_auth_user_id uuid;
begin
  select id, auth_user_id
    into v_saheb_profile_id, v_saheb_auth_user_id
  from public.profiles
  where lower(email_alias) = 'saheb@physicsdigitalhub.test'
     or display_name = 'Saheb Mukherjee'
  limit 1;

  delete from public.comment_deletion_audit
  where (v_saheb_profile_id is not null and deleted_by_profile_id = v_saheb_profile_id)
     or deleted_by_name = 'Saheb Mukherjee';

  delete from public.profiles
  where (v_saheb_profile_id is not null and id = v_saheb_profile_id)
     or lower(email_alias) = 'saheb@physicsdigitalhub.test'
     or display_name = 'Saheb Mukherjee';

  begin
    delete from auth.users
    where (v_saheb_auth_user_id is not null and id = v_saheb_auth_user_id)
       or lower(email) = 'saheb@physicsdigitalhub.test';
  exception
    when insufficient_privilege then
      raise notice 'auth.users deletion requires privileged role or scripts/bootstrap-members.mjs cleanup.';
  end;
end $$;

-- 2. Safely release the old eight-code constraint before shifting 05-08 -> 04-07.
alter table public.profiles
  drop constraint if exists profiles_member_code_check;

-- 3. Move shifted members to temporary unique codes so unique(member_code) cannot collide.
update public.profiles
set member_code = 'MIG-' || replace(auth_user_id::text, '-', '')
where lower(email_alias) in (
  'sandipan@physicsdigitalhub.test',
  'ananya@physicsdigitalhub.test',
  'neha@physicsdigitalhub.test',
  'khushi@physicsdigitalhub.test'
);

-- 4. Assign the approved seven-member codes (04-07).
update public.profiles
set member_code = case lower(email_alias)
  when 'sandipan@physicsdigitalhub.test' then '04'
  when 'ananya@physicsdigitalhub.test' then '05'
  when 'neha@physicsdigitalhub.test' then '06'
  when 'khushi@physicsdigitalhub.test' then '07'
end
where lower(email_alias) in (
  'sandipan@physicsdigitalhub.test',
  'ananya@physicsdigitalhub.test',
  'neha@physicsdigitalhub.test',
  'khushi@physicsdigitalhub.test'
);

-- 5. Enforce the updated seven-member code constraint (01 remains sole admin).
alter table public.profiles
  add constraint profiles_member_code_check
  check (member_code in ('01','02','03','04','05','06','07'));

commit;
