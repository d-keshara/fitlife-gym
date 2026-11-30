-- Gym engine (FitLife): schema for a real client project on Supabase.
-- Mirrors packages/engine-gym/src/types.ts and its rules. A gym client gets its
-- own Supabase project (under the client's account), so this set of migrations
-- stands alone; it does not share tables with the class/institute engine.
--
-- Money is integer cents. Dates are Colombo calendar dates; times are
-- timestamptz, read in settings.time_zone. Membership status is never stored:
-- membership_status() works it out from terms and freezes, like the engine.


-- ---------------------------------------------------------------- settings
create table settings (
  id boolean primary key default true check (id),      -- single row
  name text not null,
  short_name text not null,
  site text not null,
  address text,
  phone text,
  receipt_prefix text not null default 'FL',
  member_prefix text not null default 'FL',
  time_zone text not null default 'Asia/Colombo',
  open jsonb not null default '[]',                     -- [{days:[1..6], start:'05:00', end:'22:00'}], 0 = Sunday
  ladies_only jsonb not null default '[]',
  off_peak jsonb not null default '[]',
  grace_days int not null default 5 check (grace_days >= 0),
  expiring_days int not null default 7 check (expiring_days >= 0),
  min_freeze_days int not null default 7 check (min_freeze_days >= 1),
  book_ahead_days int not null default 7 check (book_ahead_days >= 1),
  cancel_cutoff_min int not null default 120 check (cancel_cutoff_min >= 0),
  no_show_limit int not null default 3 check (no_show_limit >= 1),
  no_show_window_days int not null default 30,
  no_show_block_days int not null default 7,
  reminder_days int[] not null default '{7,1}',
  auto_reminders boolean not null default true
);

-- ---------------------------------------------------------------- people
create type app_role as enum ('owner', 'staff', 'trainer', 'member');

create table trainers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  gender text not null check (gender in ('f', 'm')),
  phone text not null,
  specialities text[] not null default '{}',
  commission_pct numeric(5,2) not null default 50 check (commission_pct between 0 and 100),
  active boolean not null default true
);

create table members (
  id uuid primary key default gen_random_uuid(),
  member_no text not null unique,                       -- "FL-0142", printed in the QR
  name text not null,
  gender text not null check (gender in ('f', 'm')),
  phone text not null,
  dob date,
  emergency_name text,
  emergency_phone text,
  joined_on date not null,
  status text not null default 'active' check (status in ('pending', 'active', 'left')),
  health_note text,                                     -- seen by desk and the member's own trainers only
  body_consent boolean not null default false           -- agreed to keep body measurements
);

create table profiles (
  user_id uuid primary key references auth.users on delete cascade,
  role app_role not null,
  full_name text not null,
  trainer_id uuid references trainers,
  member_id uuid references members,
  check ((role = 'trainer') = (trainer_id is not null)),
  check ((role = 'member') = (member_id is not null))
);

-- ---------------------------------------------------------------- plans and terms
create table plans (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  months int not null check (months between 1 and 24),
  price int not null check (price >= 0),
  joining_fee int not null default 0 check (joining_fee >= 0),
  access text not null default 'full' check (access in ('full', 'offpeak')),
  freeze_days_per_year int not null default 0 check (freeze_days_per_year >= 0),
  active boolean not null default true
);

create table charges (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members on delete cascade,
  kind text not null check (kind in ('term', 'joining', 'pt')),
  ref_id uuid,                                          -- term, plan or PT purchase
  label text not null,
  amount int not null check (amount >= 0),
  due_on date not null
);
create index on charges (member_id);

-- one row per paid period; renewing adds the next term
create table terms (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members on delete cascade,
  plan_id uuid not null references plans,
  starts_on date not null,
  ends_on date not null,                                -- inclusive, before freezes
  charge_id uuid not null references charges,
  check (ends_on >= starts_on)
);
create index on terms (member_id, starts_on);

create table freezes (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members on delete cascade,
  term_id uuid not null references terms on delete cascade,
  from_date date not null,
  to_date date not null,                                -- inclusive
  reason text not null default '',
  check (to_date >= from_date)
);
create index on freezes (member_id);

-- ---------------------------------------------------------------- money
create table payments (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique,
  member_id uuid not null references members,
  amount int not null check (amount > 0),
  method text not null check (method in ('cash', 'card', 'bank', 'online', 'lankaqr')),
  received_by text not null,
  at timestamptz not null default now(),
  gateway_ref text unique,                              -- PayHere payment_id: makes callbacks idempotent
  voided_at timestamptz,
  void_reason text,
  created_by uuid references auth.users default auth.uid()
);
create index on payments (member_id);
create index on payments (at);

create table allocations (
  payment_id uuid not null references payments on delete cascade,
  charge_id uuid not null references charges,
  amount int not null check (amount > 0),
  primary key (payment_id, charge_id)
);

-- payments are append-only: only voiding is allowed after insert
create function payments_append_only() returns trigger language plpgsql as $$
begin
  if (new.amount, new.member_id, new.method, new.at, new.receipt_no)
     is distinct from (old.amount, old.member_id, old.method, old.at, old.receipt_no) then
    raise exception 'payments are append-only; void and re-enter instead';
  end if;
  return new;
end $$;
create trigger payments_append_only before update on payments
  for each row execute function payments_append_only();

create view charge_balances with (security_invoker = true) as
select c.*,
       least(coalesce(sum(a.amount) filter (where p.voided_at is null), 0), c.amount) as paid,
       c.amount - least(coalesce(sum(a.amount) filter (where p.voided_at is null), 0), c.amount) as balance
from charges c
left join allocations a on a.charge_id = c.id
left join payments p on p.id = a.payment_id
group by c.id;

-- ---------------------------------------------------------------- door
create table checkins (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members on delete cascade,
  at timestamptz not null default now(),
  result text not null check (result in ('allowed', 'grace', 'denied')),
  reason text not null
);
create index on checkins (member_id, at);
create index on checkins (at);

-- ---------------------------------------------------------------- personal training
create table pt_packages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sessions int not null check (sessions > 0),
  price int not null check (price >= 0),
  valid_days int not null check (valid_days > 0),
  active boolean not null default true
);

create table pt_purchases (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members on delete cascade,
  trainer_id uuid not null references trainers,
  package_id uuid references pt_packages,
  sessions int not null check (sessions > 0),
  price int not null check (price >= 0),               -- copied at purchase, so later price changes don't move commission
  bought_on date not null,
  expires_on date not null,
  charge_id uuid not null references charges
);
create index on pt_purchases (member_id);
create index on pt_purchases (trainer_id);

create table pt_sessions (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references pt_purchases on delete cascade,
  member_id uuid not null references members on delete cascade,
  trainer_id uuid not null references trainers,
  at timestamptz not null,
  status text not null default 'booked' check (status in ('booked', 'done', 'cancelled', 'noshow'))
);
create index on pt_sessions (trainer_id, at);

-- ---------------------------------------------------------------- classes
create table gym_classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  trainer_id uuid not null references trainers,
  room text,
  slots jsonb not null default '[]',                    -- [{day, start, end}]
  capacity int not null check (capacity > 0),
  access text not null default 'all' check (access in ('all', 'ladies', 'daytime')),
  active boolean not null default true
);

create table class_bookings (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references gym_classes on delete cascade,
  date date not null,
  member_id uuid not null references members on delete cascade,
  status text not null default 'booked' check (status in ('booked', 'cancelled', 'attended', 'noshow')),
  booked_at timestamptz not null default now()
);
-- one live booking per member per class date (cancelled ones don't count)
create unique index class_bookings_one_live on class_bookings (class_id, date, member_id) where status <> 'cancelled';
create index on class_bookings (member_id, date);

-- ---------------------------------------------------------------- progress
create table body_logs (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members on delete cascade,
  date date not null,
  weight_kg numeric(5,1) not null check (weight_kg between 20 and 300),
  body_fat_pct numeric(4,1) check (body_fat_pct between 2 and 70),
  waist_cm numeric(5,1),
  chest_cm numeric(5,1),
  arm_cm numeric(4,1),
  note text,
  entered_by text not null                              -- trainer id or 'member'
);
create index on body_logs (member_id, date);

-- ---------------------------------------------------------------- website sign-ups, messages, audit
create table join_requests (
  id uuid primary key default gen_random_uuid(),
  submitted_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new', 'approved', 'rejected')),
  name text not null check (length(name) between 3 and 80),
  gender text not null check (gender in ('f', 'm')),
  phone text not null check (phone ~ '^0?7\d[\d ]{7,10}$'),
  dob date,
  plan_id uuid not null references plans,
  emergency_name text not null,
  emergency_phone text not null,
  health_note text,
  consent boolean not null check (consent),             -- PDPA: explicit consent on the form
  member_id uuid references members
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references members on delete set null,
  channel text not null check (channel in ('whatsapp', 'sms', 'email')),
  template text not null,
  body text not null,
  to_address text not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  provider_ref text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index on messages (member_id, created_at);

create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid default auth.uid(),
  action text not null,
  entity text not null,
  entity_id text,
  detail jsonb
);

-- ---------------------------------------------------------------- role helpers
create function my_role() returns app_role language sql stable security definer set search_path = public as
  $$ select role from profiles where user_id = auth.uid() $$;
create function is_desk() returns boolean language sql stable as
  $$ select coalesce(my_role() in ('owner', 'staff'), false) $$;
create function my_trainer_id() returns uuid language sql stable security definer set search_path = public as
  $$ select trainer_id from profiles where user_id = auth.uid() $$;
create function my_member_id() returns uuid language sql stable security definer set search_path = public as
  $$ select member_id from profiles where user_id = auth.uid() $$;
-- a trainer works with a member who bought PT from them or booked one of their classes
create function trains_member(mid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select my_trainer_id() is not null and (
    exists (select 1 from pt_purchases p where p.member_id = mid and p.trainer_id = my_trainer_id())
    or exists (select 1 from class_bookings b join gym_classes c on c.id = b.class_id
               where b.member_id = mid and c.trainer_id = my_trainer_id()))
$$;

-- ---------------------------------------------------------------- time helpers
create function local_now() returns timestamp language sql stable as
  $$ select now() at time zone coalesce((select time_zone from settings), 'Asia/Colombo') $$;
create function local_today() returns date language sql stable as $$ select local_now()::date $$;

/** Last day of a term: Jan 15 + 1 month -> Feb 14; Nov 29 + 3 months -> Feb 28 (no lost day). */
create function term_end_date(p_start date, p_months int) returns date language sql immutable as $$
  select case when extract(day from s) < extract(day from p_start) then s else s - 1 end
  from (select (p_start + make_interval(months => p_months))::date as s) x
$$;

create function in_windows(ws jsonb, d date, t time) returns boolean language sql immutable as $$
  select exists (select 1 from jsonb_array_elements(ws) w
                 where w->'days' @> to_jsonb(extract(dow from d)::int)
                   and t >= (w->>'start')::time and t < (w->>'end')::time)
$$;
create function window_end(ws jsonb, d date, t time) returns time language sql immutable as $$
  select (w->>'end')::time from jsonb_array_elements(ws) w
  where w->'days' @> to_jsonb(extract(dow from d)::int) and t >= (w->>'start')::time and t < (w->>'end')::time
  limit 1
$$;
create function clock(t time) returns text language sql immutable as $$ select to_char(t, 'FMHH12:MI am') $$;
create function short_day(d date) returns text language sql immutable as $$ select to_char(d, 'FMDD Mon') $$;

-- ---------------------------------------------------------------- membership status (same rules as engine-gym/terms.ts)
/**
 * Terms with freezes applied, oldest first. Back-to-back terms form a chain; a
 * freeze pushes back its own term and every later term of the chain; a gap
 * starts a new chain.
 */
create function effective_terms(p_member uuid)
returns table (term_id uuid, plan_id uuid, eff_start date, eff_end date)
language plpgsql stable security definer set search_path = public as $$
declare t record; shift int := 0; prev_end date;
begin
  for t in
    select x.id, x.plan_id as pid, x.starts_on, x.ends_on,
           coalesce((select sum(f.to_date - f.from_date + 1) from freezes f where f.term_id = x.id), 0)::int as frozen
    from terms x where x.member_id = p_member order by x.starts_on
  loop
    if prev_end is not null and t.starts_on > prev_end + 1 then shift := 0; end if;
    term_id := t.id; plan_id := t.pid;
    eff_start := t.starts_on + shift;
    shift := shift + t.frozen;
    eff_end := t.ends_on + shift;
    prev_end := t.ends_on;
    return next;
  end loop;
end $$;

create type member_status as (state text, plan_id uuid, starts_on date, expires_on date, days_left int, frozen_until date);

create function membership_status(p_member uuid, p_today date default null)
returns member_status language plpgsql stable security definer set search_path = public as $$
declare
  s settings; r member_status; today date := coalesce(p_today, local_today());
  starts date[]; ends date[]; pl uuid[]; n int; cur int := 0; i int; fz date;
begin
  select * into s from settings;
  select array_agg(e.eff_start order by e.ord), array_agg(e.eff_end order by e.ord), array_agg(e.plan_id order by e.ord), count(*)
    into starts, ends, pl, n
  from effective_terms(p_member) with ordinality as e(term_id, plan_id, eff_start, eff_end, ord);
  if n = 0 then r.state := 'none'; r.days_left := 0; return r; end if;

  for i in 1..n loop if starts[i] <= today then cur := i; end if; end loop;
  if cur = 0 then
    r.state := 'upcoming'; r.plan_id := pl[1]; r.starts_on := starts[1]; r.expires_on := ends[1]; r.days_left := ends[1] - today;
    return r;
  end if;
  -- follow the chain forward for the real expiry, and back for when it started
  i := cur; r.expires_on := ends[cur];
  while i < n and starts[i + 1] <= r.expires_on + 1 loop i := i + 1; r.expires_on := ends[i]; end loop;
  i := cur; r.starts_on := starts[cur];
  while i > 1 and ends[i - 1] >= starts[i] - 1 loop i := i - 1; r.starts_on := starts[i]; end loop;
  r.plan_id := pl[cur];
  r.days_left := r.expires_on - today;

  select f.to_date into fz from freezes f where f.member_id = p_member and f.from_date <= today and today <= f.to_date limit 1;
  if fz is not null then r.state := 'frozen'; r.frozen_until := fz; return r; end if;
  if today <= r.expires_on then
    r.state := case when r.days_left < s.expiring_days then 'expiring' else 'active' end;
  else
    r.state := case when -r.days_left <= s.grace_days then 'grace' else 'expired' end;
  end if;
  return r;
end $$;

-- one row per member with today's status, for the desk's lists
create view member_statuses with (security_invoker = true) as
select m.id as member_id, m.member_no, m.name, st.* from members m cross join lateral membership_status(m.id) st;

-- ---------------------------------------------------------------- row-level security
alter table settings enable row level security;
alter table trainers enable row level security;
alter table members enable row level security;
alter table profiles enable row level security;
alter table plans enable row level security;
alter table charges enable row level security;
alter table terms enable row level security;
alter table freezes enable row level security;
alter table payments enable row level security;
alter table allocations enable row level security;
alter table checkins enable row level security;
alter table pt_packages enable row level security;
alter table pt_purchases enable row level security;
alter table pt_sessions enable row level security;
alter table gym_classes enable row level security;
alter table class_bookings enable row level security;
alter table body_logs enable row level security;
alter table join_requests enable row level security;
alter table messages enable row level security;
alter table audit_log enable row level security;

-- public website: hours, plans, classes, coaches and PT prices
create policy "public read" on settings for select using (true);
create policy "public read" on plans for select using (active or is_desk());
create policy "public read" on gym_classes for select using (active or is_desk());
create policy "public read" on trainers for select using (active or is_desk());
create policy "public read" on pt_packages for select using (active or is_desk());
create policy "owner writes" on settings for all using (my_role() = 'owner') with check (my_role() = 'owner');
create policy "owner writes" on plans for all using (my_role() = 'owner') with check (my_role() = 'owner');
create policy "desk writes" on gym_classes for all using (is_desk()) with check (is_desk());
create policy "desk writes" on trainers for all using (is_desk()) with check (is_desk());
create policy "owner writes" on pt_packages for all using (my_role() = 'owner') with check (my_role() = 'owner');

create policy "own profile" on profiles for select using (user_id = auth.uid() or is_desk());
create policy "owner manages" on profiles for all using (my_role() = 'owner') with check (my_role() = 'owner');

-- members: the desk sees everyone, a member sees themself, a trainer sees the people they coach
create policy "read members" on members for select using (is_desk() or id = my_member_id() or trains_member(id));
create policy "desk writes" on members for all using (is_desk()) with check (is_desk());

create policy "read terms" on terms for select using (is_desk() or member_id = my_member_id());
create policy "read freezes" on freezes for select using (is_desk() or member_id = my_member_id());
create policy "read charges" on charges for select using (is_desk() or member_id = my_member_id());
create policy "read payments" on payments for select using (is_desk() or member_id = my_member_id());
create policy "read allocations" on allocations for select using (
  is_desk() or exists (select 1 from payments p where p.id = payment_id and p.member_id = my_member_id()));
create policy "read checkins" on checkins for select using (is_desk() or member_id = my_member_id());
-- terms, freezes, charges, payments and check-ins are written only by the
-- functions below (renew_membership, request_freeze, record_payment, door_check)

create policy "read pt" on pt_purchases for select using (is_desk() or member_id = my_member_id() or trainer_id = my_trainer_id());
create policy "read sessions" on pt_sessions for select using (is_desk() or member_id = my_member_id() or trainer_id = my_trainer_id());
create policy "desk sessions" on pt_sessions for all using (is_desk()) with check (is_desk());
create policy "trainer marks" on pt_sessions for update using (trainer_id = my_trainer_id()) with check (trainer_id = my_trainer_id());

create policy "read bookings" on class_bookings for select using (
  is_desk() or member_id = my_member_id()
  or exists (select 1 from gym_classes c where c.id = class_id and c.trainer_id = my_trainer_id()));
create policy "desk bookings" on class_bookings for all using (is_desk()) with check (is_desk());
create policy "trainer roster" on class_bookings for update
  using (exists (select 1 from gym_classes c where c.id = class_id and c.trainer_id = my_trainer_id()))
  with check (status in ('attended', 'noshow', 'booked'));

-- body logs need the member's consent; trainers log only for their own clients
create policy "read body" on body_logs for select using (is_desk() or member_id = my_member_id() or trains_member(member_id));
create policy "log body" on body_logs for insert with check (
  exists (select 1 from members m where m.id = member_id and m.body_consent)
  and (is_desk() or member_id = my_member_id() or trains_member(member_id)));

-- anyone may sign up on the website; only the desk reads sign-ups
create policy "sign up" on join_requests for insert with check (status = 'new' and member_id is null);
create policy "desk reads" on join_requests for select using (is_desk());
create policy "desk updates" on join_requests for update using (is_desk());

create policy "desk" on messages for all using (is_desk()) with check (is_desk());
create policy "owner reads" on audit_log for select using (my_role() = 'owner');

-- ---------------------------------------------------------------- server-side actions
create sequence receipt_seq;
create sequence member_seq;

/** One atomic call: payment + allocations + receipt number. Allocations: [{chargeId, amount}]. */
create function record_payment(
  p_member uuid, p_method text, p_allocations jsonb, p_received_by text, p_gateway_ref text default null
) returns payments language plpgsql security definer set search_path = public as $$
declare pay payments; total int; s settings;
begin
  -- the desk, or the payment gateway's callback (Edge Function with the service key)
  if not is_desk() and p_gateway_ref is null then raise exception 'not allowed'; end if;
  if p_gateway_ref is not null then
    select * into pay from payments where gateway_ref = p_gateway_ref;
    if found then return pay; end if;                 -- the same callback twice records nothing new
  end if;
  select coalesce(sum((x->>'amount')::int), 0) into total from jsonb_array_elements(p_allocations) x;
  if total <= 0 then raise exception 'nothing to pay'; end if;
  if exists (select 1 from jsonb_array_elements(p_allocations) x
             join charges c on c.id = (x->>'chargeId')::uuid where c.member_id <> p_member) then
    raise exception 'charge belongs to another member';
  end if;
  select * into s from settings;
  insert into payments (receipt_no, member_id, amount, method, received_by, gateway_ref)
  values (s.receipt_prefix || '-' || to_char(local_now(), 'YYMM') || '-' || lpad(nextval('receipt_seq')::text, 4, '0'),
          p_member, total, p_method, p_received_by, p_gateway_ref)
  returning * into pay;
  insert into allocations (payment_id, charge_id, amount)
  select pay.id, (x->>'chargeId')::uuid, (x->>'amount')::int from jsonb_array_elements(p_allocations) x;
  if exists (select 1 from charge_balances b
             where b.id in (select (x->>'chargeId')::uuid from jsonb_array_elements(p_allocations) x)
               and b.amount < (select coalesce(sum(a.amount), 0) from allocations a join payments p on p.id = a.payment_id
                               where a.charge_id = b.id and p.voided_at is null)) then
    raise exception 'allocation exceeds balance';
  end if;
  insert into audit_log (action, entity, entity_id, detail) values ('payment', 'payments', pay.id, to_jsonb(pay));
  return pay;
end $$;

create function void_payment(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
begin
  if my_role() is distinct from 'owner' then raise exception 'only the owner can void payments'; end if;
  update payments set voided_at = now(), void_reason = p_reason where id = p_id and voided_at is null;
  insert into audit_log (action, entity, entity_id, detail) values ('void', 'payments', p_id, jsonb_build_object('reason', p_reason));
end $$;

/**
 * Adds the next term (engine-gym renew): it starts the day after expiry when
 * renewed early or within grace, otherwise today. The joining fee is charged on
 * the first term only. With p_method it also takes the money (one tap at the desk).
 */
create function renew_membership(p_member uuid, p_plan uuid, p_method text default null, p_received_by text default null)
returns terms language plpgsql security definer set search_path = public as $$
declare
  s settings; pl plans; st member_status; today date := local_today();
  v_start date; t terms; ch uuid := gen_random_uuid(); tid uuid := gen_random_uuid(); jid uuid := gen_random_uuid(); is_first boolean; alloc jsonb;
begin
  if not is_desk() then raise exception 'not allowed'; end if;
  select * into s from settings;
  select * into pl from plans where id = p_plan and active;
  if not found then raise exception 'plan not on sale'; end if;
  st := membership_status(p_member, today);
  v_start := case
    when st.expires_on is null or st.state = 'none' then today
    when st.state = 'upcoming' or today <= st.expires_on then st.expires_on + 1
    when today - st.expires_on <= s.grace_days then st.expires_on + 1
    else today end;
  is_first := not exists (select 1 from terms where member_id = p_member);
  insert into charges (id, member_id, kind, ref_id, label, amount, due_on)
  values (ch, p_member, 'term', tid, pl.name || ' (' || to_char(v_start, 'FMDD Mon YYYY') || ' - ' || to_char(term_end_date(v_start, pl.months), 'FMDD Mon YYYY') || ')',
          pl.price, greatest(v_start, today));
  insert into terms (id, member_id, plan_id, starts_on, ends_on, charge_id)
  values (tid, p_member, p_plan, v_start, term_end_date(v_start, pl.months), ch) returning * into t;
  alloc := jsonb_build_array(jsonb_build_object('chargeId', ch, 'amount', pl.price));
  if is_first and pl.joining_fee > 0 then
    insert into charges (id, member_id, kind, ref_id, label, amount, due_on)
    values (jid, p_member, 'joining', p_plan, 'Joining fee', pl.joining_fee, today);
    alloc := alloc || jsonb_build_array(jsonb_build_object('chargeId', jid, 'amount', pl.joining_fee));
  end if;
  if p_method is not null and (pl.price + (case when is_first then pl.joining_fee else 0 end)) > 0 then
    perform record_payment(p_member, p_method,
      (select jsonb_agg(x) from jsonb_array_elements(alloc) x where (x->>'amount')::int > 0), coalesce(p_received_by, 'Front desk'));
  end if;
  insert into audit_log (action, entity, entity_id, detail) values ('renew', 'terms', t.id, to_jsonb(t));
  return t;
end $$;

/** Freeze for travel or injury (engine-gym requestFreeze): the expiry moves forward by itself. */
create function request_freeze(p_member uuid, p_from date, p_days int, p_reason text)
returns freezes language plpgsql security definer set search_path = public as $$
declare s settings; e record; allowance int; used int; f freezes; p_to date := p_from + p_days - 1;
begin
  if not (is_desk() or p_member = my_member_id()) then raise exception 'not allowed'; end if;
  select * into s from settings;
  if p_from < local_today() then raise exception 'A freeze can only start today or later.'; end if;
  if p_days < s.min_freeze_days then raise exception 'The shortest freeze is % days.', s.min_freeze_days; end if;
  select * into e from effective_terms(p_member) x where x.eff_start <= p_from and p_from <= x.eff_end limit 1;
  if not found then raise exception 'There is no paid membership on that date.'; end if;
  select freeze_days_per_year into allowance from plans where id = e.plan_id;
  if coalesce(allowance, 0) = 0 then raise exception 'This plan can''t be frozen.'; end if;
  select coalesce(sum(x.to_date - x.from_date + 1), 0) into used from freezes x
  where x.member_id = p_member and x.to_date >= p_from - 365 and x.from_date <= p_from;
  if used + p_days > allowance then raise exception 'Only % freeze days left this year.', greatest(allowance - used, 0); end if;
  if exists (select 1 from freezes x where x.member_id = p_member and x.from_date <= p_to and p_from <= x.to_date) then
    raise exception 'This overlaps an existing freeze.';
  end if;
  insert into freezes (member_id, term_id, from_date, to_date, reason) values (p_member, e.term_id, p_from, p_to, p_reason) returning * into f;
  insert into audit_log (action, entity, entity_id, detail) values ('freeze', 'freezes', f.id, to_jsonb(f));
  return f;
end $$;

/**
 * The door rule (engine-gym canEnter). The entrance tablet signs in as staff
 * and calls this with the scanned member number; every scan of a known card
 * is recorded, allowed or not.
 */
create function door_check(p_code text, p_at timestamptz default now())
returns table (result text, reason text, member_id uuid, member_name text)
language plpgsql security definer set search_path = public as $$
declare
  s settings; m members; st member_status; pl plans; d date; t time; i int; nxt time; nd date; ladies time;
  res text; why text;
begin
  if not is_desk() then raise exception 'not allowed'; end if;
  select * into s from settings;
  d := (p_at at time zone s.time_zone)::date;
  t := (p_at at time zone s.time_zone)::time;
  select * into m from members where upper(member_no) = upper(trim(p_code));
  if not found then
    return query select 'denied'::text, 'Card not recognised. Please see the front desk.'::text, null::uuid, null::text;
    return;
  end if;
  st := membership_status(m.id, d);
  select * into pl from plans where id = st.plan_id;

  if not in_windows(s.open, d, t) then
    for i in 0..7 loop
      nd := d + i;
      select min((w->>'start')::time) into nxt from jsonb_array_elements(s.open) w
      where w->'days' @> to_jsonb(extract(dow from nd)::int) and (i > 0 or (w->>'start')::time > t);
      exit when nxt is not null;
    end loop;
    res := 'denied';
    why := 'Closed now. Opens ' || case when nxt is null then 'later' when nd = d then 'today at ' || clock(nxt)
                                         else trim(to_char(nd, 'Day')) || ' at ' || clock(nxt) end || '.';
  elsif m.status = 'pending' then res := 'denied'; why := 'Online sign-up not approved yet. Please see the front desk.';
  elsif m.status = 'left' then res := 'denied'; why := 'This membership was closed.';
  elsif st.state = 'none' then res := 'denied'; why := 'No membership yet. Please see the front desk.';
  elsif st.state = 'upcoming' then res := 'denied'; why := 'Membership starts on ' || short_day(st.starts_on) || '.';
  elsif st.state = 'frozen' then res := 'denied'; why := 'Membership frozen until ' || short_day(st.frozen_until) || '.';
  elsif st.state = 'expired' then res := 'denied'; why := 'Membership expired on ' || short_day(st.expires_on) || '. Please renew.';
  else
    ladies := window_end(s.ladies_only, d, t);
    if ladies is not null and m.gender = 'm' then res := 'denied'; why := 'Ladies-only hours until ' || clock(ladies) || '.';
    elsif pl.access = 'offpeak' and not in_windows(s.off_peak, d, t) then res := 'denied'; why := 'Off-peak plan: off-peak hours only.';
    elsif st.state = 'grace' then
      res := 'grace'; why := 'Expired ' || -st.days_left || ' day' || case when -st.days_left = 1 then '' else 's' end || ' ago. Please renew today.';
    elsif st.state = 'expiring' then
      res := 'allowed'; why := case when st.days_left = 0 then 'Last day of membership. Renew today.'
                                    else st.days_left || ' day' || case when st.days_left = 1 then '' else 's' end || ' left. Renew soon.' end;
    else res := 'allowed'; why := 'Welcome! Valid until ' || short_day(st.expires_on) || '.';
    end if;
  end if;

  insert into checkins (member_id, at, result, reason) values (m.id, p_at, res, why);
  return query select res, why, m.id, m.name;
end $$;

/** Class booking (engine-gym canBookClass); members book for themselves, the desk for anyone. */
create function book_class(p_class uuid, p_date date, p_member uuid default null)
returns class_bookings language plpgsql security definer set search_path = public as $$
declare
  s settings; c gym_classes; m members; st member_status; pl plans; slot jsonb; mins int; misses date[]; b class_bookings;
  who uuid := coalesce(p_member, my_member_id()); now_l timestamp := local_now();
begin
  if who is null or not (is_desk() or who = my_member_id()) then raise exception 'not allowed'; end if;
  select * into s from settings;
  select * into c from gym_classes where id = p_class and active;
  if not found then raise exception 'No such class.'; end if;
  select * into m from members where id = who;
  select x into slot from jsonb_array_elements(c.slots) x where (x->>'day')::int = extract(dow from p_date)::int limit 1;
  if slot is null then raise exception '% doesn''t run on that day.', c.name; end if;
  mins := (p_date - now_l::date) * 1440 + extract(epoch from (slot->>'start')::time - now_l::time)::int / 60;
  if mins <= 0 then raise exception 'This class has already started.'; end if;
  if p_date - now_l::date > s.book_ahead_days then raise exception 'Bookings open % days before the class.', s.book_ahead_days; end if;
  st := membership_status(who, now_l::date);
  if st.state not in ('active', 'expiring') then raise exception 'An active membership is needed to book.'; end if;
  if p_date > st.expires_on then raise exception 'Your membership ends before this class. Renew to book.'; end if;
  if c.access = 'ladies' and m.gender <> 'f' then raise exception 'This is a ladies-only class.'; end if;
  select * into pl from plans where id = st.plan_id;
  if pl.access = 'offpeak' and not (c.access = 'daytime' and in_windows(s.off_peak, p_date, (slot->>'start')::time)) then
    raise exception 'Off-peak members can book daytime classes only.';
  end if;
  select array_agg(x.date order by x.date) into misses from class_bookings x
  where x.member_id = who and x.status = 'noshow' and x.date between now_l::date - s.no_show_window_days and now_l::date;
  if coalesce(array_length(misses, 1), 0) >= s.no_show_limit and misses[array_length(misses, 1)] + s.no_show_block_days >= now_l::date then
    raise exception 'Booking paused until % after % missed classes.', misses[array_length(misses, 1)] + s.no_show_block_days, s.no_show_limit;
  end if;
  perform 1 from gym_classes where id = p_class for update;  -- serialise bookings so the last seat isn't sold twice
  if exists (select 1 from class_bookings x where x.class_id = p_class and x.date = p_date and x.member_id = who and x.status <> 'cancelled') then
    raise exception 'You are already booked.';
  end if;
  if (select count(*) from class_bookings x where x.class_id = p_class and x.date = p_date and x.status <> 'cancelled') >= c.capacity then
    raise exception 'Class is full.';
  end if;
  insert into class_bookings (class_id, date, member_id) values (p_class, p_date, who) returning * into b;
  return b;
end $$;

create function cancel_booking(p_booking uuid) returns void language plpgsql security definer set search_path = public as $$
declare s settings; b class_bookings; slot jsonb; mins int; now_l timestamp := local_now();
begin
  select * into b from class_bookings where id = p_booking;
  if not found or not (is_desk() or b.member_id = my_member_id()) then raise exception 'not allowed'; end if;
  if b.status <> 'booked' then raise exception 'This booking is not active.'; end if;
  select * into s from settings;
  select x into slot from gym_classes c, jsonb_array_elements(c.slots) x
  where c.id = b.class_id and (x->>'day')::int = extract(dow from b.date)::int limit 1;
  mins := (b.date - now_l::date) * 1440 + extract(epoch from (slot->>'start')::time - now_l::time)::int / 60;
  if not is_desk() and mins < s.cancel_cutoff_min then
    raise exception 'Cancel at least % hours before the class.', s.cancel_cutoff_min / 60;
  end if;
  update class_bookings set status = 'cancelled' where id = p_booking;
end $$;

/** Website sign-up -> member: next member number, first term, optional first payment. */
create function approve_join(p_join uuid, p_method text default null, p_received_by text default null)
returns members language plpgsql security definer set search_path = public as $$
declare j join_requests; s settings; m members;
begin
  if not is_desk() then raise exception 'not allowed'; end if;
  select * into j from join_requests where id = p_join for update;
  if not found or j.status <> 'new' then raise exception 'Already handled'; end if;
  select * into s from settings;
  insert into members (member_no, name, gender, phone, dob, emergency_name, emergency_phone, joined_on, status, health_note)
  values (s.member_prefix || '-' || lpad(nextval('member_seq')::text, 4, '0'), j.name, j.gender, j.phone, j.dob,
          j.emergency_name, j.emergency_phone, local_today(), 'active', j.health_note)
  returning * into m;
  perform renew_membership(m.id, j.plan_id, p_method, p_received_by);
  update join_requests set status = 'approved', member_id = m.id where id = p_join;
  insert into audit_log (action, entity, entity_id, detail) values ('sign-up approved', 'members', m.id, jsonb_build_object('join', p_join));
  return m;
end $$;

-- ---------------------------------------------------------------- reports
/** Trainer commission per month: done sessions x session value x commission %, in whole rupees. */
create view pt_commission with (security_invoker = true) as
select t.id as trainer_id, t.name, to_char(s.at at time zone 'Asia/Colombo', 'YYYY-MM') as period,
       count(*)::int as sessions,
       sum(floor(p.price::numeric / p.sessions))::int as value,
       (round(sum(floor(p.price::numeric / p.sessions)) * t.commission_pct / 100 / 100) * 100)::int as commission
from pt_sessions s
join pt_purchases p on p.id = s.purchase_id
join trainers t on t.id = s.trainer_id
where s.status = 'done'
group by t.id, t.name, t.commission_pct, period;

/** Queues today's renewal reminders (run by pg_cron at 9 am; an Edge Function sends the queue). */
create function queue_renewal_reminders() returns int language plpgsql security definer set search_path = public as $$
declare s settings; n int;
begin
  select * into s from settings;
  if not s.auto_reminders then return 0; end if;
  insert into messages (member_id, channel, template, to_address, body)
  select m.id, 'whatsapp', 'renewal_due', m.phone,
         'Hi ' || split_part(m.name, ' ', 1) || ', your ' || s.short_name || ' ' || p.name || ' membership ends on '
         || short_day(st.expires_on) || case when st.days_left > 0 then ' (in ' || st.days_left || ' day' || case when st.days_left = 1 then '' else 's' end || ')' else ' (today)' end
         || '. Renew at the desk or online: ' || s.site || '/pay/' || m.member_no
  from members m
  cross join lateral membership_status(m.id) st
  join plans p on p.id = st.plan_id
  where m.status = 'active' and st.state in ('active', 'expiring') and st.days_left = any (s.reminder_days)
    and not exists (select 1 from messages x where x.member_id = m.id and x.template = 'renewal_due'
                    and (x.created_at at time zone s.time_zone)::date = local_today());
  get diagnostics n = row_count;
  insert into audit_log (action, entity, detail) values ('auto reminders', 'messages', jsonb_build_object('queued', n));
  return n;
end $$;
