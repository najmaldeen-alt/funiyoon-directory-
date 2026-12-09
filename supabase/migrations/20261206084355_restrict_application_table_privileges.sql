
revoke all on public.technician_applications from public, anon, authenticated;
grant select, insert, update on public.technician_applications to authenticated;

revoke all on public.admins from public, anon, authenticated;
grant select on public.admins to authenticated;

drop policy if exists "Signed in technicians can submit applications" on public.technician_applications;
create policy "Signed in technicians can submit applications"
  on public.technician_applications
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending'
    and not exists (
      select 1 from unnest(photos) as photo_path
      where photo_path not like 'technicians/' || (select auth.uid())::text || '/%'
    )
  );

