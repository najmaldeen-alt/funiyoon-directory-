# Supabase migration history recovery

## Live migration history

The production database currently records 16 applied migrations. The repository now tracks the new hardening migration and the three report-photo cleanup migrations, but the following 12 original SQL files are not present in Git:

- `20261206084108_technician_accounts_and_profiles.sql`
- `20261206084123_technician_profile_owner_access.sql`
- `20261206084212_tighten_technician_profile_photo_ownership.sql`
- `20261206084355_restrict_application_table_privileges.sql`
- `20261206084425_grant_public_profile_visibility_flag.sql`
- `20261206085349_technician_notifications_and_admin_cleanup.sql`
- `20261206085633_consolidate_profile_and_application_read_policies.sql`
- `20261206085716_limit_notification_updates_to_read_flag.sql`
- `20261206090015_technician_reports_and_rate_limit.sql`
- `20261206090125_index_technician_report_profile_reference.sql`
- `20261207094238_restore_scoped_technician_profile_and_notification_updates.sql`
- `20261207151913_website_access_and_submission_hardening.sql`

## Important

The migration history table stores version/name metadata, not the original SQL text. These files cannot be reconstructed faithfully from their names or from the final schema. Do not create guessed files and do not mark these versions reverted/applied to hide the discrepancy.

## Safe recovery path

1. Recover the exact original SQL from the authoring workspace, backup, or original source-control export.
2. Compare each recovered file against the live schema, policies, triggers, functions, indexes, and grants before committing it.
3. If exact originals cannot be recovered, take a reviewed schema-only baseline snapshot from the live database using the current Supabase CLI `supabase db dump --remote` / `supabase db pull --remote` workflow in a controlled local environment. Verify the output and the migration-history alignment before any `db push`.
4. Never run `db reset --remote` against production. It is destructive.

Reference: https://supabase.com/docs/guides/deployment/database-migrations
