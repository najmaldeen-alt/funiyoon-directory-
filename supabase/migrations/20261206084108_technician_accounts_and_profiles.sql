
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

alter table public.technician_applications
  add column if not exists user_id uuid references auth.users(id) on delete set null;

create index if not exists technician_applications_user_id_idx
  on public.technician_applications(user_id);

create table if not exists public.technician_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  application_id uuid unique references public.technician_applications(id) on delete set null,
  name text not null,
  phone text not null,
  city text not null,
  areas text[] not null default '{}',
  categories text[] not null default '{}',
  description text not null default '',
  photos text[] not null default '{}',
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists technician_profiles_user_id_unique
  on public.technician_profiles(user_id)
  where user_id is not null;

create index if not exists technician_profiles_published_idx
  on public.technician_profiles(is_published, created_at desc);

alter table public.technician_profiles enable row level security;

drop policy if exists "Public can view approved technicians" on public.technician_applications;
drop policy if exists "Anyone can submit pending applications" on public.technician_applications;

create policy "Technicians can view their own applications"
  on public.technician_applications
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Signed in technicians can submit applications"
  on public.technician_applications
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending');

create policy "Public can view published technician profiles"
  on public.technician_profiles
  for select to anon, authenticated
  using (is_published = true);

create policy "Technicians can view their own profile"
  on public.technician_profiles
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Admins can view all technician profiles"
  on public.technician_profiles
  for select to authenticated
  using (public.is_admin());

create or replace view public.published_technicians
with (security_invoker = true)
as
select id, name, phone, city, areas, categories, description, photos, created_at
from public.technician_profiles
where is_published = true;

revoke all on public.technician_profiles from anon, authenticated;
grant select (id, name, phone, city, areas, categories, description, photos, created_at)
  on public.technician_profiles to anon;
grant select on public.technician_profiles to authenticated;
grant select on public.published_technicians to anon, authenticated;

revoke all on public.technician_applications from anon;
grant select, insert, update on public.technician_applications to authenticated;

revoke all on public.admins from anon;
revoke insert, update, delete, truncate, references, trigger on public.admins from authenticated;
grant select on public.admins to authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $function$
  select exists (
    select 1
    from public.admins
    where user_id = (select auth.uid())
  );
$function$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

revoke all on function public.rls_auto_enable() from public, anon, authenticated;

create or replace function private.sync_technician_profile_from_application()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status = 'approved' then
    if new.user_id is null then
      insert into public.technician_profiles (
        user_id, application_id, name, phone, city, areas,
        categories, description, photos, is_published, updated_at
      ) values (
        null, new.id, new.name, new.phone, new.city, new.areas,
        new.categories, new.description, new.photos, true, now()
      )
      on conflict (application_id) do update set
        name = excluded.name,
        phone = excluded.phone,
        city = excluded.city,
        areas = excluded.areas,
        categories = excluded.categories,
        description = excluded.description,
        photos = excluded.photos,
        is_published = true,
        updated_at = now();
    else
      insert into public.technician_profiles (
        user_id, application_id, name, phone, city, areas,
        categories, description, photos, is_published, updated_at
      ) values (
        new.user_id, new.id, new.name, new.phone, new.city, new.areas,
        new.categories, new.description, new.photos, true, now()
      )
      on conflict (user_id) where user_id is not null do update set
        application_id = excluded.application_id,
        name = excluded.name,
        phone = excluded.phone,
        city = excluded.city,
        areas = excluded.areas,
        categories = excluded.categories,
        description = excluded.description,
        photos = excluded.photos,
        is_published = true,
        updated_at = now();
    end if;
  elsif tg_op = 'UPDATE' then
    update public.technician_profiles
       set is_published = false, updated_at = now()
     where application_id = new.id;
  end if;
  return new;
end;
$function$;

revoke all on function private.sync_technician_profile_from_application() from public, anon, authenticated;

drop trigger if exists sync_technician_profile_from_application
  on public.technician_applications;

create trigger sync_technician_profile_from_application
after insert or update on public.technician_applications
for each row execute function private.sync_technician_profile_from_application();

insert into public.technician_profiles (
  user_id, application_id, name, phone, city, areas,
  categories, description, photos, is_published
)
select user_id, id, name, phone, city, areas, categories, description, photos, true
from public.technician_applications
where status = 'approved'
on conflict (application_id) do update set
  name = excluded.name,
  phone = excluded.phone,
  city = excluded.city,
  areas = excluded.areas,
  categories = excluded.categories,
  description = excluded.description,
  photos = excluded.photos,
  is_published = true,
  updated_at = now();

drop policy if exists "Allow application photo uploads" on storage.objects;
drop policy if exists "Public can view approved technician photos" on storage.objects;

create policy "Technicians can upload to their own folder"
  on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'technician-photos'
    and (storage.foldername(name))[1] = 'technicians'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

create policy "Public can view published technician photos"
  on storage.objects
  for select to anon, authenticated
  using (
    bucket_id = 'technician-photos'
    and exists (
      select 1
      from public.technician_profiles p
      where p.is_published = true
        and (
          p.application_id::text = (storage.foldername(objects.name))[2]
          or p.user_id::text = (storage.foldername(objects.name))[2]
        )
    )
  );

