# FitLife gym: Supabase database

Ready for a real client, not wired into the demo (the demo runs in the browser).
One Supabase project per gym, created under the client's own account.

## Set up

1. Database > Extensions: enable `pg_cron`.
2. SQL editor: run `migrations/0001_gym.sql`, then `migrations/0002_gym_jobs.sql`.
3. Insert the `settings` row (name, short name, site, hours as JSON windows) and the plans, trainers and classes.
4. Auth: create logins, then a `profiles` row for each: `owner`, `staff` (also used by the door tablet),
   `trainer` (with `trainer_id`) or `member` (with `member_id`).
5. When importing existing members, set the sequences after the import:
   `select setval('member_seq', <highest member number>);` and the same for `receipt_seq`.

## What lives in the database

- Status is never stored: `membership_status(member, date)` works it out from terms and freezes, with the same
  rules as `packages/engine-gym` (the tests compare the two on today's sample gym).
- Money changes only through functions: `renew_membership`, `record_payment` (also used by the PayHere callback,
  idempotent on `gateway_ref`), `void_payment` (owner only). Payments are append-only.
- `door_check(member_no)` decides allowed / grace / denied and logs every scan of a known card.
- `request_freeze`, `book_class`, `cancel_booking`, `approve_join` apply the gym rules on the server.
- Row-level security: the desk sees everything; members see only their own records; trainers see only the people
  they coach and their own sessions; the public can read prices, hours and classes and submit a sign-up.
- Jobs: renewal reminders queued at 9 am (an Edge Function sends them by WhatsApp); unmarked class bookings
  become no-shows at 11 pm.

## Test

`npm test` runs the migrations in PGlite (in-process Postgres) with small stand-ins for
Supabase's `auth` and `cron` schemas.
