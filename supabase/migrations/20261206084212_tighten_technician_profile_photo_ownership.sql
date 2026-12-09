
drop policy if exists "Technicians can update their own profile" on public.technician_profiles;
create policy "Technicians can update their own profile"
  on public.technician_profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and not exists (
      select 1
      from unnest(photos) as photo_path
      where photo_path not like 'technicians/' || (select auth.uid())::text || '/%'
    )
  );

drop policy if exists "Public can view published technician photos" on storage.objects;
create policy "Public can view published technician photos"
  on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'technician-photos'
    and exists (
      select 1 from public.technician_profiles p
      where p.photos @> array[objects.name]::text[]
    )
  );

