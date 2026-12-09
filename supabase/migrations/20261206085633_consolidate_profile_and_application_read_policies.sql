
drop policy if exists "Admins can view all applications" on public.technician_applications;
drop policy if exists "Technicians can view their own applications" on public.technician_applications;
create policy "Technicians and admins can view permitted applications"
  on public.technician_applications
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.is_admin())
  );

drop policy if exists "Public can view published technician profiles" on public.technician_profiles;
drop policy if exists "Technicians can view their own profile" on public.technician_profiles;
drop policy if exists "Admins can view all technician profiles" on public.technician_profiles;
create policy "Public can view published profiles"
  on public.technician_profiles
  for select to anon
  using (is_published = true);
create policy "Authenticated users can view permitted profiles"
  on public.technician_profiles
  for select to authenticated
  using (
    is_published = true
    or user_id = (select auth.uid())
    or (select public.is_admin())
  );

create index if not exists technician_notifications_application_id_idx
  on public.technician_notifications(application_id);

