
create table if not exists public.technician_reports (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.technician_profiles(id) on delete set null,
  technician_name text not null,
  reason text not null check (reason in ('معلومات غير صحيحة','رقم لا يعمل','محتوى مخالف','انتحال أو احتيال','أخرى')),
  details text not null default '',
  reporter_contact text,
  status text not null default 'open' check (status in ('open','reviewed','dismissed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists technician_reports_status_created_idx
  on public.technician_reports(status, created_at desc);
alter table public.technician_reports enable row level security;
revoke all on public.technician_reports from public, anon, authenticated;
grant select, update on public.technician_reports to authenticated;

drop policy if exists "Admins can view technician reports" on public.technician_reports;
create policy "Admins can view technician reports"
  on public.technician_reports for select to authenticated
  using ((select public.is_admin()));
drop policy if exists "Admins can update technician reports" on public.technician_reports;
create policy "Admins can update technician reports"
  on public.technician_reports for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create table if not exists private.report_rate_limits (
  ip_hash text primary key,
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0
);
revoke all on private.report_rate_limits from public, anon, authenticated, service_role;

create or replace function public.consume_report_rate_limit(p_ip_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count integer;
begin
  if p_ip_hash is null or length(p_ip_hash) < 32 then
    return false;
  end if;

  insert into private.report_rate_limits(ip_hash, window_started_at, request_count)
  values(p_ip_hash, now(), 1)
  on conflict (ip_hash) do update
    set window_started_at = case
          when private.report_rate_limits.window_started_at < now() - interval '1 hour'
          then now()
          else private.report_rate_limits.window_started_at
        end,
        request_count = case
          when private.report_rate_limits.window_started_at < now() - interval '1 hour'
          then 1
          else private.report_rate_limits.request_count + 1
        end
  returning request_count into v_count;

  return v_count <= 3;
end;
$function$;
revoke all on function public.consume_report_rate_limit(text) from public, anon, authenticated;
grant execute on function public.consume_report_rate_limit(text) to service_role;

