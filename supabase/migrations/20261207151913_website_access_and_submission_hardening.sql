
grant select on table public.technician_profiles to anon;
grant select on table public.published_technicians to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger
  on table public.published_technicians from anon, authenticated;
grant update (read_at) on table public.technician_notifications to authenticated;

create unique index if not exists technician_applications_one_pending_per_user
  on public.technician_applications (user_id)
  where user_id is not null and status = 'pending';
create index if not exists technician_applications_created_at_idx
  on public.technician_applications (created_at desc);

do $$
begin
  if not exists (select 1 from pg_constraint where conname='technician_applications_name_length_check' and conrelid='public.technician_applications'::regclass) then
    alter table public.technician_applications add constraint technician_applications_name_length_check check (char_length(btrim(name)) between 1 and 120) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='technician_applications_phone_length_check' and conrelid='public.technician_applications'::regclass) then
    alter table public.technician_applications add constraint technician_applications_phone_length_check check (char_length(btrim(phone)) between 8 and 30) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='technician_applications_city_length_check' and conrelid='public.technician_applications'::regclass) then
    alter table public.technician_applications add constraint technician_applications_city_length_check check (char_length(btrim(city)) between 1 and 100) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='technician_applications_areas_count_check' and conrelid='public.technician_applications'::regclass) then
    alter table public.technician_applications add constraint technician_applications_areas_count_check check (cardinality(areas) between 1 and 20) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='technician_applications_categories_count_check' and conrelid='public.technician_applications'::regclass) then
    alter table public.technician_applications add constraint technician_applications_categories_count_check check (cardinality(categories) between 1 and 20) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='technician_applications_photos_count_check' and conrelid='public.technician_applications'::regclass) then
    alter table public.technician_applications add constraint technician_applications_photos_count_check check (cardinality(photos) <= 6) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='technician_applications_description_length_check' and conrelid='public.technician_applications'::regclass) then
    alter table public.technician_applications add constraint technician_applications_description_length_check check (char_length(coalesce(description,'')) <= 1200) not valid;
  end if;

  if not exists (select 1 from pg_constraint where conname='technician_profiles_name_length_check' and conrelid='public.technician_profiles'::regclass) then
    alter table public.technician_profiles add constraint technician_profiles_name_length_check check (char_length(btrim(name)) between 1 and 120) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='technician_profiles_phone_length_check' and conrelid='public.technician_profiles'::regclass) then
    alter table public.technician_profiles add constraint technician_profiles_phone_length_check check (char_length(btrim(phone)) between 8 and 30) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='technician_profiles_city_length_check' and conrelid='public.technician_profiles'::regclass) then
    alter table public.technician_profiles add constraint technician_profiles_city_length_check check (char_length(btrim(city)) between 1 and 100) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='technician_profiles_areas_count_check' and conrelid='public.technician_profiles'::regclass) then
    alter table public.technician_profiles add constraint technician_profiles_areas_count_check check (cardinality(areas) between 1 and 20) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='technician_profiles_categories_count_check' and conrelid='public.technician_profiles'::regclass) then
    alter table public.technician_profiles add constraint technician_profiles_categories_count_check check (cardinality(categories) between 1 and 20) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='technician_profiles_photos_count_check' and conrelid='public.technician_profiles'::regclass) then
    alter table public.technician_profiles add constraint technician_profiles_photos_count_check check (cardinality(photos) <= 6) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='technician_profiles_description_length_check' and conrelid='public.technician_profiles'::regclass) then
    alter table public.technician_profiles add constraint technician_profiles_description_length_check check (char_length(coalesce(description,'')) <= 1200) not valid;
  end if;

  if not exists (select 1 from pg_constraint where conname='technician_reports_details_length_check' and conrelid='public.technician_reports'::regclass) then
    alter table public.technician_reports add constraint technician_reports_details_length_check check (char_length(coalesce(details,'')) <= 700) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='technician_reports_contact_length_check' and conrelid='public.technician_reports'::regclass) then
    alter table public.technician_reports add constraint technician_reports_contact_length_check check (reporter_contact is null or char_length(reporter_contact) <= 120) not valid;
  end if;
end
$$;

alter table public.technician_applications validate constraint technician_applications_name_length_check;
alter table public.technician_applications validate constraint technician_applications_phone_length_check;
alter table public.technician_applications validate constraint technician_applications_city_length_check;
alter table public.technician_applications validate constraint technician_applications_areas_count_check;
alter table public.technician_applications validate constraint technician_applications_categories_count_check;
alter table public.technician_applications validate constraint technician_applications_photos_count_check;
alter table public.technician_applications validate constraint technician_applications_description_length_check;
alter table public.technician_profiles validate constraint technician_profiles_name_length_check;
alter table public.technician_profiles validate constraint technician_profiles_phone_length_check;
alter table public.technician_profiles validate constraint technician_profiles_city_length_check;
alter table public.technician_profiles validate constraint technician_profiles_areas_count_check;
alter table public.technician_profiles validate constraint technician_profiles_categories_count_check;
alter table public.technician_profiles validate constraint technician_profiles_photos_count_check;
alter table public.technician_profiles validate constraint technician_profiles_description_length_check;
alter table public.technician_reports validate constraint technician_reports_details_length_check;
alter table public.technician_reports validate constraint technician_reports_contact_length_check;

