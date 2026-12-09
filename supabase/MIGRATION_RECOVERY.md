# Supabase migration history recovery

## Live migration history

The production database records 16 applied migrations. The repository previously contained only the last four migration files.

**Recovery completed from the live migration ledger:** the table `supabase_migrations.schema_migrations` contains the recorded SQL text in its `statements` array, in addition to version and name metadata. The twelve missing files have been reconstructed from those recorded SQL statements in PR #13:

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

The reconstructed files preserve the SQL text stored for each migration, joined in recorded statement order. The ledger stores executed statement text, not necessarily the byte-for-byte original source-file whitespace or comments.

## Safety and validation

1. These are historical migration sources for repository completeness and fresh-environment reproducibility. **Do not replay them against the already-migrated production database.**
2. The recovery process used read-only queries against migration history. No migration was applied, rolled back, or marked as newly applied.
3. After PR #13 was merged, the comprehensive audit successfully parsed all 16 migration files. The restored files were also compared against the SQL text recorded for each version in the live migration ledger.
4. If a future schema-only baseline is needed, generate it separately and review it against this history. Do not replace historical migrations with a guessed baseline.
5. Never run `supabase db reset --remote` against production. It is destructive.

Reference: https://supabase.com/docs/guides/deployment/database-migrations
