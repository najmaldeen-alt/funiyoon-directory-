
grant delete on public.technician_applications to authenticated;

create table if not exists public.technician_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  application_id uuid references public.technician_applications(id) on delete set null,
  title text not null,
  message text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists technician_notifications_user_created_idx
  on public.technician_notifications(user_id, created_at desc);
alter table public.technician_notifications enable row level security;
revoke all on public.technician_notifications from public, anon, authenticated;
grant select, update on public.technician_notifications to authenticated;

drop policy if exists "Technicians read own notifications" on public.technician_notifications;
create policy "Technicians read own notifications"
  on public.technician_notifications for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "Technicians mark own notifications read" on public.technician_notifications;
create policy "Technicians mark own notifications read"
  on public.technician_notifications for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create or replace function private.notify_technician_application_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  notification_title text;
  notification_message text;
begin
  if new.user_id is null or old.status is not distinct from new.status then
    return new;
  end if;

  if new.status = 'approved' then
    notification_title := 'تمت الموافقة على طلبك';
    notification_message := 'تهانينا! تمت الموافقة على بياناتك ونشر ملفك في دليل الفنيين.';
  elsif new.status = 'rejected' then
    notification_title := 'تحديث بخصوص طلبك';
    notification_message := 'لم تتم الموافقة على الطلب الحالي. يمكنك مراجعة بياناتك والتواصل مع إدارة الموقع عند الحاجة.';
  elsif new.status = 'pending' then
    notification_title := 'أعيد طلبك للمراجعة';
    notification_message := 'أعيد طلبك إلى قائمة المراجعة لدى الإدارة.';
  else
    return new;
  end if;

  insert into public.technician_notifications(user_id, application_id, title, message)
  values(new.user_id, new.id, notification_title, notification_message);
  return new;
end;
$function$;
revoke all on function private.notify_technician_application_status() from public, anon, authenticated;

drop trigger if exists notify_technician_application_status on public.technician_applications;
create trigger notify_technician_application_status
after update of status on public.technician_applications
for each row execute function private.notify_technician_application_status();

