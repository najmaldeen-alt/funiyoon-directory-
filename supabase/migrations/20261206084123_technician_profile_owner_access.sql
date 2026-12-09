
drop policy if exists "Technicians can update their own profile" on public.technician_profiles;
create policy "Technicians can update their own profile"
  on public.technician_profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant update (name, phone, city, areas, categories, description, photos, updated_at)
  on public.technician_profiles to authenticated;

drop policy if exists "Technicians can view their own uploaded photos" on storage.objects;
create policy "Technicians can view their own uploaded photos"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'technician-photos'
    and (storage.foldername(name))[1] = 'technicians'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

drop policy if exists "Technicians can delete their own uploaded photos" on storage.objects;
create policy "Technicians can delete their own uploaded photos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'technician-photos'
    and (storage.foldername(name))[1] = 'technicians'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

drop policy if exists "Public can view published technician photos" on storage.objects;
create policy "Public can view published technician photos"
  on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'technician-photos'
    and exists (
      select 1 from public.technician_profiles p
      where p.is_published = true
        and p.photos @> array[objects.name]::text[]
    )
  );

