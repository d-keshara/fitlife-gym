// The gym's rules in one place: plan prices, opening / ladies-only / off-peak
// hours, membership and class rules, and automatic reminders. Saved changes
// reach the door screen, member app and public website straight away.

import { useEffect, useState } from 'react';
import { Button, Card, Field, Page, useToast } from '@demo/shell';
import { rupees } from '@demo/engine-membership';
import { minutes, type Plan, type TimeWindow } from '@demo/engine-gym';
import type { GymConfig } from '@demo/data';
import { store } from '../../data/store.ts';
import { useModel } from '../model.tsx';
import { stampLabel } from '../format.ts';

const DAY1 = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const digits = (v: string) => v.replace(/\D/g, '');
const rs = (cents: number) => String(Math.round(cents / 100));

/** "5" -> "05:00", "530" -> "05:30", "17:30" stays. Undefined when it isn't a time. */
function parseTime(v: string): string | undefined {
  const t = v.trim().replace('.', ':');
  const m = /^(\d{1,2})(?::?(\d{2}))?$/.exec(t);
  if (!m) return undefined;
  const h = Number(m[1]), mm = Number(m[2] ?? 0);
  if (h > 24 || mm > 59 || (h === 24 && mm > 0)) return undefined;
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function Settings() {
  const m = useModel();
  const s = m.doc.settings;
  return (
    <Page className="settings" title="Settings" sub={<span className="muted small">Changes reach the door screen, member app and website straight away.</span>}>
      <div className="set-grid">
        <div className="set-col">
          <PlansCard plans={m.doc.plans} />
          <RemindersCard s={s} />
        </div>
        <HoursCard s={s} />
        <div className="set-col">
          <RulesCard s={s} />
          <Card title="Activity log" extra={<small>who changed what</small>} className="fill">
            <div className="plist log">
              {m.doc.audit.slice(0, 40).map((a, i) => (
                <div key={i}><span>{a.action}<small>{a.detail}</small></span><span className="end muted small">{a.actor} · {stampLabel(a.at)}</span></div>
              ))}
              {!m.doc.audit.length && <p className="muted small">Payments, voids, sign-ups and setting changes are recorded here.</p>}
            </div>
          </Card>
        </div>
      </div>
    </Page>
  );
}

/* ------------------------------------------------------------ plans */

type PlanRow = { price: string; joining: string; freeze: string; active: boolean };
const rowOf = (p: Plan): PlanRow => ({ price: rs(p.price), joining: rs(p.joiningFee), freeze: String(p.freezeDaysPerYear), active: p.active });

function PlansCard({ plans }: { plans: Plan[] }) {
  const toast = useToast();
  const [rows, setRows] = useState(() => Object.fromEntries(plans.map(p => [p.id, rowOf(p)])));
  useEffect(() => setRows(Object.fromEntries(plans.map(p => [p.id, rowOf(p)]))), [plans]);
  const dirty = plans.filter(p => JSON.stringify(rows[p.id]) !== JSON.stringify(rowOf(p)));
  const set = (id: string, patch: Partial<PlanRow>) => setRows(r => ({ ...r, [id]: { ...r[id]!, ...patch } }));

  const save = async () => {
    if (plans.some(p => !Number(rows[p.id]!.price))) return toast('Every plan needs a price', 'err');
    for (const p of dirty) {
      const r = rows[p.id]!;
      await store.savePlan({ ...p, price: rupees(Number(r.price)), joiningFee: rupees(Number(r.joining) || 0), freezeDaysPerYear: Number(r.freeze) || 0, active: r.active });
    }
    toast(`${dirty.length} plan${dirty.length === 1 ? '' : 's'} saved. New prices apply from the next renewal.`);
  };

  return (
    <Card title="Plans and prices" extra={<small>LKR</small>}>
      <div className="plan-tbl">
        <div className="h"><span>Plan</span><span>Price</span><span>Joining</span><span>Freeze days</span><span>On sale</span></div>
        {plans.map(p => {
          const r = rows[p.id]!;
          return (
            <div key={p.id} className={r.active ? '' : 'off'}>
              <span><b>{p.name}</b><small>{p.months} month{p.months > 1 ? 's' : ''}{p.access === 'offpeak' ? ' · off-peak hours' : ''}</small></span>
              <input inputMode="numeric" aria-label={`${p.name} price`} value={r.price} onChange={e => set(p.id, { price: digits(e.target.value) })} />
              <input inputMode="numeric" aria-label={`${p.name} joining fee`} value={r.joining} onChange={e => set(p.id, { joining: digits(e.target.value) })} />
              <input inputMode="numeric" aria-label={`${p.name} freeze days a year`} value={r.freeze} onChange={e => set(p.id, { freeze: digits(e.target.value) })} />
              <button className={`switch${r.active ? ' on' : ''}`} role="switch" aria-checked={r.active} aria-label={`${p.name} on sale`} onClick={() => set(p.id, { active: !r.active })}><i /></button>
            </div>
          );
        })}
      </div>
      <div className="set-foot">
        <small className="muted">Members keep the price they paid until they renew.</small>
        <Button kind="fill" disabled={!dirty.length} onClick={save}>Save plans</Button>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------ hours */

type Group = 'open' | 'ladiesOnly' | 'offPeak';
type WinRow = { days: number[]; start: string; end: string };
const GROUPS: { key: Group; title: string; note: string; tone: string }[] = [
  { key: 'open', title: 'Opening hours', note: 'The door lets nobody in outside these hours.', tone: 'o' },
  { key: 'ladiesOnly', title: 'Ladies-only hours', note: 'Men are stopped at the door, with the time it opens again.', tone: 'la' },
  { key: 'offPeak', title: 'Off-peak plan hours', note: 'Off-peak members can come in only during these hours.', tone: 'op' },
];
const toRows = (ws: TimeWindow[]): WinRow[] => ws.map(w => ({ days: [...w.days], start: w.start, end: w.end }));

function HoursCard({ s }: { s: GymConfig }) {
  const toast = useToast();
  const init = () => ({ open: toRows(s.open), ladiesOnly: toRows(s.ladiesOnly), offPeak: toRows(s.offPeak) });
  const [g, setG] = useState(init);
  useEffect(() => setG(init()), [s]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(g) !== JSON.stringify(init());
  const edit = (k: Group, i: number, patch: Partial<WinRow>) => setG(x => ({ ...x, [k]: x[k].map((w, j) => (j === i ? { ...w, ...patch } : w)) }));

  const save = async () => {
    const out = {} as Record<Group, TimeWindow[]>;
    for (const { key, title } of GROUPS) {
      out[key] = [];
      for (const w of g[key]) {
        const start = parseTime(w.start), end = parseTime(w.end);
        if (!start || !end) return toast(`${title}: use times like 5:30 or 17:00`, 'err');
        if (minutes(start) >= minutes(end)) return toast(`${title}: ${start} must be before ${end}`, 'err');
        if (!w.days.length) return toast(`${title}: pick at least one day`, 'err');
        out[key].push({ days: ORDER.filter(d => w.days.includes(d)), start, end });
      }
    }
    if (!out.open.length) return toast('Add at least one opening time', 'err');
    // ladies-only and off-peak hours must sit inside opening hours
    for (const key of ['ladiesOnly', 'offPeak'] as const) {
      for (const w of out[key]) {
        const bad = w.days.find(d => !out.open.some(o => o.days.includes(d) && minutes(o.start) <= minutes(w.start) && minutes(w.end) <= minutes(o.end)));
        if (bad !== undefined) return toast(`${GROUPS.find(x => x.key === key)!.title} on ${DAY_NAMES[bad]} are outside opening hours`, 'err');
      }
    }
    await store.updateSettings(out);
    toast('Hours saved. The door screen and website use them now.');
  };

  return (
    <Card title="Hours" extra={<small>24-hour times</small>} className="fill hours-card">
      <div className="hours-groups">
        {GROUPS.map(({ key, title, note, tone }) => (
          <div key={key} className="hg">
            <h4><i className={tone} />{title}</h4>
            <p className="muted small">{note}</p>
            {g[key].map((w, i) => (
              <div key={i} className="win">
                <div className="days">
                  {ORDER.map(d => (
                    <button key={d} title={DAY_NAMES[d]} className={w.days.includes(d) ? 'on' : ''}
                      onClick={() => edit(key, i, { days: w.days.includes(d) ? w.days.filter(x => x !== d) : [...w.days, d] })}>{DAY1[d]}</button>
                  ))}
                </div>
                <input aria-label={`${title} from`} value={w.start} onChange={e => edit(key, i, { start: e.target.value })} onBlur={e => { const t = parseTime(e.target.value); if (t) edit(key, i, { start: t }); }} />
                <span className="muted">to</span>
                <input aria-label={`${title} until`} value={w.end} onChange={e => edit(key, i, { end: e.target.value })} onBlur={e => { const t = parseTime(e.target.value); if (t) edit(key, i, { end: t }); }} />
                <button className="link muted" onClick={() => setG(x => ({ ...x, [key]: x[key].filter((_, j) => j !== i) }))}>Remove</button>
              </div>
            ))}
            <button className="link" onClick={() => setG(x => ({ ...x, [key]: [...x[key], { days: [1, 2, 3, 4, 5], start: '09:00', end: '12:00' }] }))}>+ Add time</button>
          </div>
        ))}
      </div>
      <div className="set-foot">
        <Button kind="ghost" disabled={!dirty} onClick={() => setG(init())}>Undo</Button>
        <Button kind="fill" disabled={!dirty} onClick={save}>Save hours</Button>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------ rules */

const RULES = [
  { key: 'graceDays', label: 'Grace after a plan ends', unit: 'days, let in on amber' },
  { key: 'expiringDays', label: '"Expiring" warning', unit: 'days before the end' },
  { key: 'minFreezeDays', label: 'Shortest freeze', unit: 'days' },
  { key: 'bookAheadDays', label: 'Book classes up to', unit: 'days ahead' },
  { key: 'cancelCutoffMin', label: 'Cancel a class up to', unit: 'hours before' },
  { key: 'noShowLimit', label: 'No-shows before a block', unit: 'times' },
  { key: 'noShowWindowDays', label: 'No-shows counted over', unit: 'days' },
  { key: 'noShowBlockDays', label: 'Booking block lasts', unit: 'days' },
] as const;
type RuleKey = typeof RULES[number]['key'];

function RulesCard({ s }: { s: GymConfig }) {
  const toast = useToast();
  const init = () => Object.fromEntries(RULES.map(r => [r.key, String(r.key === 'cancelCutoffMin' ? s[r.key] / 60 : s[r.key])])) as Record<RuleKey, string>;
  const [f, setF] = useState(init);
  useEffect(() => setF(init()), [s]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(f) !== JSON.stringify(init());
  const save = async () => {
    const patch = Object.fromEntries(RULES.map(r => [r.key, (Number(f[r.key]) || 0) * (r.key === 'cancelCutoffMin' ? 60 : 1)])) as Record<RuleKey, number>;
    if (patch.bookAheadDays < 1 || patch.noShowLimit < 1) return toast('Booking days and the no-show limit must be at least 1', 'err');
    await store.updateSettings(patch);
    toast('Rules saved');
  };
  return (
    <Card title="Membership and class rules">
      <div className="rules">
        {RULES.map(r => (
          <Field key={r.key} label={r.label}>
            <span className="unit"><input inputMode="numeric" value={f[r.key]} onChange={e => setF(x => ({ ...x, [r.key]: digits(e.target.value).slice(0, 3) }))} /><em>{r.unit}</em></span>
          </Field>
        ))}
      </div>
      <div className="set-foot">
        <small className="muted">Freeze allowance per year is set on each plan.</small>
        <Button kind="fill" disabled={!dirty} onClick={save}>Save rules</Button>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------ reminders */

function RemindersCard({ s }: { s: GymConfig }) {
  const toast = useToast();
  return (
    <Card title="Automatic reminders" extra={
      <button className={`switch${s.autoReminders ? ' on' : ''}`} role="switch" aria-checked={s.autoReminders} aria-label="Automatic reminders"
        onClick={async () => { await store.updateSettings({ autoReminders: !s.autoReminders }); toast(s.autoReminders ? 'Automatic reminders paused' : 'Automatic reminders on'); }}><i /></button>
    }>
      <p className="muted small">{s.autoReminders ? 'A WhatsApp reminder goes out at 9 am this many days before a plan ends:' : 'Paused. The desk can still send reminders from the Reminders page.'}</p>
      <div className="chips">
        {[14, 7, 3, 1, 0].map(dd => {
          const on = s.reminderDays.includes(dd);
          return (
            <button key={dd} className={`chip${on ? ' on' : ''}`} disabled={!s.autoReminders} onClick={async () => {
              const next = on ? s.reminderDays.filter(x => x !== dd) : [...s.reminderDays, dd].sort((a, b) => b - a);
              if (!next.length) return toast('Keep at least one day', 'err');
              await store.updateSettings({ reminderDays: next });
            }}>{dd === 0 ? 'On the day' : `${dd} day${dd === 1 ? '' : 's'}`}</button>
          );
        })}
      </div>
    </Card>
  );
}
