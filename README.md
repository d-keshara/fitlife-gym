# FitLife Club — gym website & management system demo

A demo website and gym management system for a gym in Anuradhapura: public site, online joining, and a full system for the owner, front desk, trainers, members and the door tablet.
Built by D. Kezara (Oreveon Technologies). FitLife Club is not a real business; names, numbers and address are samples.

## What's inside
- **Public website** — plans and prices, opening and ladies-only hours with a "usually busy" chart, live class timetable with spots left, coaches and PT packs, map.
- **Join online** (`/join.html`) — plan picker, health questions and consent; the sign-up lands in the dashboard for the desk to approve.
- **Gym system** (`/app/`) — sign in as a role, no password:
  - **Owner** — everything, plus colourful reports (income, plan mix, renewals, busiest times, trainer commission) and settings (prices, hours, rules, reminders).
  - **Front desk** — members, payments and receipts, renewals and freezes, WhatsApp reminders, attendance, classes, personal training.
  - **Trainer phone** — today's sessions and classes, clients, earnings.
  - **Member app** — card with QR, renew online, book classes, progress.
  - **Door tablet** — scan a card: green, amber (grace days) or red, with the reason.
  - **Pay-by-link page** — what a member opens from a reminder.
- **Live link** — a sign-up, payment or check-in shows up in every open tab instantly (same browser).

Front end only: data is kept in the visitor's browser (localStorage) and resets daily. The rules live in small tested engines (`packages/engine-gym`, `packages/engine-membership`), and `supabase/` holds a ready database for a real gym: schema, row-level security per role, the same rules as SQL functions, and scheduled jobs.

## Run
```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # output in dist/
npm test         # engine and database tests
```

## Stack
Vite · React · TypeScript · Vitest · Supabase (Postgres) · Playwright (e2e)

Photos: Pexels.
