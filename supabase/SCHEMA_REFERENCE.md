# Live Supabase schema reference (catalog snapshot)

> **Reference only — not a migration and not a restorable SQL dump.**
> Captured from read-only PostgreSQL catalog queries for project `sgclvofeonulndanlpcg` on 2026-12-09 (UTC). No schema or data was changed to produce this document.
> Use this inventory to compare a future `pg_dump --schema-only` / catalog export. Do not replay this Markdown as SQL and do not recreate missing migration files from these summaries.

## Scope and confidence

- Schemas inspected: `public`, `private`.
- Includes table/column inventory, keys, check constraints, RLS policies, indexes, views, routines, triggers, migration history and operational row-count observations.
- This is **not** a byte-for-byte DDL export. Role grants, ownership, event triggers outside the inspected schemas, extension-owned objects, Auth configuration, Storage policies and complete function bodies are not reproduced here.
- Table counts below are live observations only; they are not schema definitions and may change at any time.
- No user row values, email addresses, UUIDs, hashes, tokens or secrets are included.

## Live table inventory

All seven base tables below had RLS enabled at capture time.

| Schema.table | Observed rows | Primary key | Columns |
|---|---:|---|---|
| `public.admins` | 1 | `user_id uuid` | `user_id uuid NOT NULL` |
| `public.technician_applications` | 3 | `id uuid` | `id uuid NOT NULL DEFAULT gen_random_uuid()`; `name text NOT NULL`; `phone text NOT NULL`; `city text NOT NULL`; `areas text[] DEFAULT '{}'`; `categories text[] DEFAULT '{}'`; `description text DEFAULT ''`; `status text NOT NULL DEFAULT 'pending'`; `created_at timestamptz NOT NULL DEFAULT now()`; `reviewed_at timestamptz`; `photos text[] NOT NULL DEFAULT '{}'`; `user_id uuid` |
| `public.technician_profiles` | 3 | `id uuid` | `id uuid NOT NULL DEFAULT gen_random_uuid()`; `user_id uuid`; `application_id uuid`; `name text NOT NULL`; `phone text NOT NULL`; `city text NOT NULL`; `areas text[] NOT NULL DEFAULT '{}'`; `categories text[] NOT NULL DEFAULT '{}'`; `description text NOT NULL DEFAULT ''`; `photos text[] NOT NULL DEFAULT '{}'`; `is_published boolean NOT NULL DEFAULT false`; `created_at timestamptz NOT NULL DEFAULT now()`; `updated_at timestamptz NOT NULL DEFAULT now()` |
| `public.technician_notifications` | 3 | `id uuid` | `id uuid NOT NULL DEFAULT gen_random_uuid()`; `user_id uuid NOT NULL`; `application_id uuid`; `title text NOT NULL`; `message text NOT NULL`; `created_at timestamptz NOT NULL DEFAULT now()`; `read_at timestamptz` |
| `public.technician_reports` | **0** | `id uuid` | `id uuid NOT NULL DEFAULT gen_random_uuid()`; `profile_id uuid`; `technician_name text NOT NULL`; `reason text NOT NULL`; `details text NOT NULL DEFAULT ''`; `reporter_contact text`; `status text NOT NULL DEFAULT 'open'`; `created_at timestamptz NOT NULL DEFAULT now()`; `reviewed_at timestamptz`; `photo_path text` |
| `private.report_rate_limits` | 1 | `ip_hash text` | `ip_hash text NOT NULL`; `window_started_at timestamptz NOT NULL DEFAULT now()`; `request_count integer NOT NULL DEFAULT 0` |
| `private.report_photo_cleanup_queue` | 0 | `report_id uuid` | `report_id uuid NOT NULL`; `photo_path text NOT NULL`; `attempts integer NOT NULL DEFAULT 0`; `created_at timestamptz NOT NULL DEFAULT now()`; `lease_token uuid`; `lease_until timestamptz`; `last_error text` |

### Constraints and relationships

- `admins.user_id` references `auth.users.id`.
- `technician_applications.user_id` references `auth.users.id`.
- `technician_profiles.user_id` references `auth.users.id`; `application_id` references `technician_applications.id` and is unique.
- `technician_notifications.user_id` references `auth.users.id`; `application_id` references `technician_applications.id`.
- `technician_reports.profile_id` references `technician_profiles.id`.
- `report_photo_cleanup_queue.report_id` is its primary key; `photo_path` is unique.
- `report_rate_limits.ip_hash` is its primary key.
- Application checks: name 1–120 chars; phone 8–30; city 1–100; areas and categories cardinality 1–20; description at most 1200; status in `pending|approved|rejected`; photos cardinality at most 6.
- Profile checks: name 1–120; phone 8–30; city 1–100; areas and categories cardinality 1–20; description at most 1200; photos cardinality at most 6.
- Report checks: reason in `معلومات غير صحيحة|رقم لا يعمل|محتوى مخالف|انتحال أو احتيال|أخرى`; details at most 700; reporter_contact null or at most 120; status in `open|reviewed|dismissed`.
- Cleanup queue check: `attempts >= 0`.

## View

- `public.published_technicians`: projects `id, name, phone, city, areas, categories, description, photos, created_at` from `public.technician_profiles` where `is_published = true`.
- The view is the public directory projection. Direct anonymous access to internal profile columns is intentionally restricted.

## RLS policies observed

| Table | Policy | Command / role |
|---|---|---|
| `private.report_photo_cleanup_queue` | Service role manages report photo cleanup queue | ALL / service_role |
| `public.admins` | Admins can read own admin record | SELECT / authenticated |
| `public.technician_applications` | Admins can delete applications | DELETE / authenticated |
| `public.technician_applications` | Admins can update applications | UPDATE / authenticated |
| `public.technician_applications` | Signed in technicians can submit applications | INSERT / authenticated |
| `public.technician_applications` | Technicians and admins can view permitted applications | SELECT / authenticated |
| `public.technician_notifications` | Technicians mark own notifications read | UPDATE / authenticated |
| `public.technician_notifications` | Technicians read own notifications | SELECT / authenticated |
| `public.technician_profiles` | Authenticated users can view permitted profiles | SELECT / authenticated |
| `public.technician_profiles` | Public can view published profiles | SELECT / anon |
| `public.technician_reports` | Admins can update technician reports | UPDATE / authenticated |
| `public.technician_reports` | Admins can view technician reports | SELECT / authenticated |

The catalog also showed RLS enabled on `private.report_rate_limits`; no direct client policy was listed for it.

## Indexes observed

- `admins_pkey`
- `technician_applications_created_at_idx`
- `technician_applications_one_pending_per_user` (partial unique index for non-null user_id with pending status)
- `technician_applications_pkey`
- `technician_applications_user_id_idx`
- `technician_notifications_application_id_idx`
- `technician_notifications_pkey`
- `technician_notifications_user_created_idx`
- `technician_profiles_application_id_key`
- `technician_profiles_pkey`
- `technician_profiles_published_idx`
- `technician_profiles_user_id_unique` (partial unique index for non-null user_id)
- `technician_reports_photo_path_unique` (partial unique index on trimmed non-empty photo_path)
- `technician_reports_pkey`
- `technician_reports_profile_id_idx`
- `technician_reports_status_created_idx`
- `report_photo_cleanup_queue_photo_path_key`
- `report_photo_cleanup_queue_pkey`
- `report_rate_limits_pkey`

## Routines observed

| Schema | Routine | Arguments → result | Security definer |
|---|---|---|---|
| private | `notify_technician_application_status` | () → trigger | yes |
| private | `sync_technician_profile_from_application` | () → trigger | yes |
| public | `admin_unpublish_technician_from_report` | (p_report_id uuid) → jsonb | no |
| public | `claim_report_photo_cleanup` | () → table(report_id, photo_path, lease_token) | no |
| public | `consume_report_rate_limit` | (p_ip_hash text) → boolean | yes |
| public | `delete_technician_report_atomic` | (p_report_id uuid) → jsonb | no |
| public | `enqueue_orphan_report_photo_cleanup` | (p_photo_path text) → jsonb | no |
| public | `fail_report_photo_cleanup` | (p_report_id uuid, p_lease_token uuid, p_error text) → boolean | no |
| public | `finish_report_photo_cleanup` | (p_report_id uuid, p_lease_token uuid) → boolean | no |
| public | `guard_report_photo_path_reuse` | () → trigger | no |
| public | `is_admin` | () → boolean | no |
| public | `list_report_photo_cleanups` | () → table(report_id, photo_path, attempts, created_at, last_error) | no |
| public | `rls_auto_enable` | () → event_trigger | yes |

Routine bodies were present in `pg_get_functiondef` during catalog inspection but are intentionally not copied into this inventory. Obtain a fresh reviewed schema-only dump before reconstructing any function or trigger.

## Triggers observed

- `technician_applications`: AFTER INSERT and AFTER UPDATE → `private.sync_technician_profile_from_application()`.
- `technician_applications`: AFTER UPDATE → `private.notify_technician_application_status()`.
- `technician_reports`: BEFORE INSERT and BEFORE UPDATE → `guard_report_photo_path_reuse()`.

## Migration history

The live database migration history contained 16 entries:

| Version | Name |
|---|---|
| 20261206084108 | technician_accounts_and_profiles |
| 20261206084123 | technician_profile_owner_access |
| 20261206084212 | tighten_technician_profile_photo_ownership |
| 20261206084355 | restrict_application_table_privileges |
| 20261206084425 | grant_public_profile_visibility_flag |
| 20261206085349 | technician_notifications_and_admin_cleanup |
| 20261206085633 | consolidate_profile_and_application_read_policies |
| 20261206085716 | limit_notification_updates_to_read_flag |
| 20261206090015 | technician_reports_and_rate_limit |
| 20261206090125 | index_technician_report_profile_reference |
| 20261207094238 | restore_scoped_technician_profile_and_notification_updates |
| 20261207151913 | website_access_and_submission_hardening |
| 20261207220522 | safe_report_photo_deletion |
| 20261207220902 | queue_orphan_report_uploads |
| 20261207221211 | add_service_role_policy_to_report_photo_queue |
| 20261208162724 | harden_technician_profile_public_read_and_atomic_unpublish |

At capture time, the repository contained only the last four migration files. The first twelve entries above were absent from Git. They were subsequently restored in PR #13 from the SQL text retained in `supabase_migrations.schema_migrations.statements`; the repository now contains all 16 recorded migrations. The restored files were compared against the recorded statement text and passed the comprehensive SQL parser. No migration was replayed on production. **Do not invent replacement migrations or replay historical files against the live database.**

## Operational discrepancy requiring separate investigation

- Live catalog row counts reported `public.technician_reports = 0`, `public.technician_applications = 3`, `public.technician_profiles = 3`, and `public.technician_notifications = 3`.
- Earlier project notes stated that three older reports had existed and were to be preserved. The current zero count conflicts with that expectation.
- A read-only log query for the available recent window found the Dec 8 schema migration touching `technician_reports`, but no logged DELETE statement for that table in the returned records. The Storage delete-log query returned no rows in that window.
- This does **not** prove that no earlier deletion occurred, does not reveal the cause of the zero count, and does not prove that old report photos were deleted or retained. Log retention and audit coverage are limited.
- The Storage inventory previously showed one bucket, `technician-photos`, with six objects; no dedicated report-photo bucket was listed.
- No DELETE, UPDATE, migration, Storage mutation, or account mutation was performed during this investigation.

## Outstanding platform settings (not accessible through the current database catalog tools)

- Supabase Auth leaked-password protection was reported disabled by the project security checks.
- Auth email templates and the technician redirect URL still require configuration in the Supabase Dashboard; do not attempt to emulate Auth configuration by editing internal Auth tables.
- Google Search Console sitemap fetch/indexing status must be checked in Search Console. A successful GitHub Pages deployment or HTTP 200 response does not prove indexing.

## Reproduction queries (read-only)

```sql
-- Tables, columns, defaults, nullability
select table_schema, table_name, ordinal_position, column_name,
       data_type, udt_name, is_nullable, column_default
from information_schema.columns
where table_schema in ('public', 'private')
order by table_schema, table_name, ordinal_position;

-- Constraints
select n.nspname as schema_name, c.relname as table_name,
       con.conname, con.contype, pg_get_constraintdef(con.oid, true) as definition
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname in ('public', 'private')
order by 1, 2, 3;

-- RLS policies
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname in ('public', 'private')
order by 1, 2, 3;

-- Indexes, views, triggers and routines
select schemaname, tablename, indexname, indexdef
from pg_indexes where schemaname in ('public', 'private') order by 1, 2, 3;
select schemaname, viewname, definition
from pg_views where schemaname in ('public', 'private') order by 1, 2;
select event_object_schema, event_object_table, trigger_name, event_manipulation,
       action_timing, action_orientation, action_statement
from information_schema.triggers
where event_object_schema in ('public', 'private')
order by 1, 2, 3, 4;
select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid),
       pg_get_functiondef(p.oid)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'private') and p.prokind in ('f', 'p')
order by 1, 2, 3;
```
