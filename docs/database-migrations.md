# Database migrations

The Preview schema baseline is stored in `db/schema/preview-baseline-2026-12-09.sql`.
It is a schema-only snapshot, not a migration to replay against an existing database.
It was applied to an empty Neon test database and its schema signature matched the
Preview source (71 tables, 698 columns, 354 constraints, 198 indexes, 2 functions,
1 trigger, 2 sequences, 2 enum types, 1 extension).

## Safety model

- The runner is Preview-only. It requires `DB_TARGET=preview` and a
  `DATABASE_URL` for `telegram_saas` connected as `telegram_saas_owner`.
- It refuses Main/Production and does not run during Worker deployment.
- `apply-baseline` is only for an empty database.
- For an existing database, run `verify-baseline` first, then
  `mark-baseline`. The latter records history only; it does not apply schema DDL.
- New incremental migrations start at `0011_*.sql` in `db/migrations/`.
  Historical `0002`–`0010` files and the date-stamped `migrations/` directory
  are retained for audit but are not replayed by this runner.
- Each incremental migration is applied in a transaction and recorded with a
  SHA-256 checksum. Editing an already-applied migration is rejected.
- The runner uses a PostgreSQL advisory lock to prevent concurrent migration runs.

## Commands

```bash
DB_TARGET=preview DATABASE_URL="$DATABASE_URL" npm run db:migrate -- verify-baseline
DB_TARGET=preview DATABASE_URL="$DATABASE_URL" npm run db:migrate -- mark-baseline
DB_TARGET=preview DATABASE_URL="$DATABASE_URL" npm run db:migrate -- status
DB_TARGET=preview DATABASE_URL="$DATABASE_URL" npm run db:migrate -- apply
```

For a clean, empty database only:

```bash
DB_TARGET=preview DATABASE_URL="$DATABASE_URL" npm run db:migrate -- apply-baseline
```

Do not point this runner at Production. Do not execute the baseline snapshot on
an existing Preview database; record it with `mark-baseline` after verification.
