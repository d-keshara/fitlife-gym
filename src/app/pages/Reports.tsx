// Owner reports: where the money comes from, which plans people buy, who
// renews, when the gym is busy, and what trainers earned. Everything is
// computed from the store; the month picker re-runs it for an earlier month.
// Colourful on purpose (categorical chart palette, not the brand colours).

import { useMemo, useState } from 'react';
import { Card, Donut, Legend, Page, Segmented } from '@demo/shell';
import { addDays, addMonths, weekday } from '@demo/engine-membership';
import { incomeByMonth, isCurrent, planMix, ptCommission, retention } from '@demo/engine-gym';
import { useModel } from '../model.tsx';
import { lkr, methodLabel, month, timeLabel } from '../format.ts';
import { Heatmap, StackedColumns } from '../parts/charts.tsx';

// fixed order, so a colour always means the same thing on every chart
const C = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#4a3aa7'];
const KIND = [{ key: 'term', label: 'Plans', color: C[0]! }, { key: 'joining', label: 'Joining fees', color: C[1]! }, { key: 'pt', label: 'Personal training', color: C[2]! }] as const;
const METHODS = ['cash', 'card', 'lankaqr', 'bank', 'online'] as const;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_IDX = [1, 2, 3, 4, 5, 6, 0];
const HOURS = Array.from({ length: 17 }, (_, i) => i + 5);
const hr = (h: number) => timeLabel(`${String(h).padStart(2, '0')}:00`).replace(':00', '');
const k = (cents: number) => {
  const r = cents / 100;
  return r >= 1_000_000 ? `${(r / 1_000_000).toFixed(r >= 10_000_000 ? 0 : 1)}M` : r >= 1000 ? `${Math.round(r / 1000)}k` : String(Math.round(r));
};

export function Reports() {
  const m = useModel();
  const { doc, today } = m;
  const settings = doc.settings;
  const [period, setPeriod] = useState(m.period);
  const months = [-5, -4, -3, -2, -1, 0].map(n => addMonths(m.period, n));
  const isNow = period === m.period;

  const d = useMemo(() => {
    const income = incomeByMonth(doc, today, 6);
    const sel = income.find(x => x.period === period)!;
    const prev = income.find(x => x.period === addMonths(period, -1));
    const ret = months.map(p => ({ p, ...retention(doc, p, today, settings) })).filter(r => r.renewed + r.lapsed > 0);
    const retSel = [...ret].reverse().find(r => r.p <= period);
    const mix = planMix(doc, today, settings);
    const current = doc.members.filter(x => x.status === 'active' && isCurrent(m.statusOf(x.id))).length;
    const joins = doc.members.filter(x => x.joinedOn.startsWith(period) && x.status !== 'pending').length;
    const received = doc.payments.filter(p => !p.voidedAt && p.at.startsWith(period));
    const byMethod = new Map<string, number>();
    for (const p of received) byMethod.set(p.method, (byMethod.get(p.method) ?? 0) + p.amount);
    const commission = ptCommission(period, { trainers: doc.trainers, purchases: doc.ptPurchases, sessions: doc.ptSessions });
    // average people per weekday x hour over the last four full weeks
    const from = addDays(today, -28), to = addDays(today, -1);
    const heat = DAY_IDX.map(() => HOURS.map(() => 0));
    for (const c of doc.checkins) {
      const day = c.at.slice(0, 10);
      if (c.result === 'denied' || day < from || day > to) continue;
      const h = Number(c.at.slice(11, 13));
      if (h < 5 || h > 21) continue;
      heat[DAY_IDX.indexOf(weekday(day))]![h - 5]! += 1 / 4;
    }
    let peak = { r: 0, c: 0, v: 0 };
    heat.forEach((row, r) => row.forEach((v, c) => { if (v > peak.v) peak = { r, c, v }; }));
    const visits = doc.checkins.filter(c => c.result !== 'denied' && c.at.slice(0, 10) >= from && c.at.slice(0, 10) <= to).length;
    const perWeek = Math.round(visits / 4 / Math.max(1, current) * 10) / 10;
    return { income, sel, prev, ret, retSel, mix, current, joins, received, byMethod, commission, heat, peak, perWeek };
  }, [doc, today, settings, period, m]);

  const vsPrev = d.prev?.total ? Math.round((d.sel.total / d.prev.total - 1) * 100) : null;
  const paidTotal = d.received.reduce((t, p) => t + p.amount, 0);
  const plans = doc.plans.filter(p => d.mix.has(p.id) || p.active);
  const mixTotal = [...d.mix.values()].reduce((a, b) => a + b, 0);
  const comTotal = d.commission.reduce((t, c) => t + c.commission, 0);
  const comSessions = d.commission.reduce((t, c) => t + c.sessions, 0);

  return (
    <Page className="reports" title="Reports" sub={
      <Segmented value={period} onChange={setPeriod} options={months.slice(-4).map(p => ({ value: p, label: month(p, p === m.period ? 'long' : 'short') }))} />
    }>
      <section className="pay-kpis">
        <div><span>Income in {month(period, 'long')}{isNow ? ' so far' : ''}</span><b>{lkr(d.sel.total)}</b>
          <em className={vsPrev === null || isNow ? '' : vsPrev >= 0 ? 'up' : 'down'}>{vsPrev === null ? `${d.received.length} receipts` : isNow ? `${month(addMonths(period, -1))} was ${lkr(d.prev!.total)}` : `${vsPrev >= 0 ? '▲' : '▼'} ${Math.abs(vsPrev)}% vs ${month(addMonths(period, -1))}`}</em></div>
        <div><span>Renewal rate</span><b>{d.retSel ? `${d.retSel.rate}%` : '–'}</b>
          <em>{d.retSel ? `${d.retSel.renewed} renewed, ${d.retSel.lapsed} left · plans ending ${month(d.retSel.p)}` : 'No plans have ended yet'}</em></div>
        <div><span>New members in {month(period)}</span><b>{d.joins}</b><em>{d.current} current members today</em></div>
        <div><span>Personal training in {month(period)}</span><b>{lkr(d.sel.byKind.pt)}</b><em>{lkr(comTotal)} commission · {comSessions} sessions</em></div>
        <div><span>Visits per member</span><b>{d.perWeek}</b><em>a week · busiest {DAYS[d.peak.r]} {hr(HOURS[d.peak.c]!)}</em></div>
      </section>

      <div className="rep-grid">
        <Card title="Income by month" extra={<Legend items={KIND.map(x => ({ label: x.label, color: x.color }))} />} className="fill">
          <StackedColumns format={v => k(v * 100)}
            series={KIND.map(x => ({ label: x.label, color: x.color }))}
            data={d.income.map(x => ({ label: month(x.period), highlight: x.period === period, values: KIND.map(t => x.byKind[t.key] / 100) }))} />
        </Card>

        <Card title="Plan mix" extra={<small>{mixTotal} current members</small>} className="fill">
          <div className="donut-row">
            <Donut size={140} parts={plans.map((p, i) => ({ label: p.name, value: d.mix.get(p.id) ?? 0, color: C[i % C.length]! }))}
              label={<span><b>{mixTotal}</b>members</span>} />
            <Legend items={plans.map((p, i) => {
              const n = d.mix.get(p.id) ?? 0;
              return { label: p.name, color: C[i % C.length]!, value: <>{n}<small> · {mixTotal ? Math.round(n / mixTotal * 100) : 0}%</small></> };
            })} />
          </div>
        </Card>

        <Card title="Renewals" extra={<small>plans that ended each month</small>} className="fill">
          <div className="ret">
            {d.ret.map(r => (
              <div key={r.p} className={r.p === d.retSel?.p ? 'on' : ''} title={`${r.renewed} renewed, ${r.lapsed} did not`}>
                <span>{month(r.p)}</span>
                <span className="bar"><i style={{ width: `${r.rate}%` }} /></span>
                <b>{r.rate}%</b>
                <small>{r.renewed}/{r.renewed + r.lapsed}</small>
              </div>
            ))}
            {!d.ret.length && <p className="muted small">No finished plans yet.</p>}
          </div>
          <p className="ret-key"><i className="r" />Renewed within {settings.graceDays} days <i />Did not renew</p>
        </Card>

        <Card title="Busiest times" extra={<small>average people per hour · last 4 weeks</small>} className="fill">
          <Heatmap rows={DAYS} cols={HOURS.map(hr)} values={d.heat}
            format={(r, c, v) => `${DAYS[r]} ${hr(HOURS[c]!)}: about ${Math.round(v)} people`} />
        </Card>

        <Card title="Trainer commission" extra={<small>{month(period, 'long')}</small>} className="fill">
          <div className="com">
            <div className="h"><span>Trainer</span><span>Sessions</span><span>Value</span><span>Commission</span></div>
            {d.commission.map(c => (
              <div key={c.trainer.id}>
                <span><b>{c.trainer.name}</b><small>{c.trainer.commissionPct}% of each session</small></span>
                <span>{c.sessions}</span><span>{lkr(c.value)}</span><b>{lkr(c.commission)}</b>
              </div>
            ))}
            <div className="tot"><span>Total to trainers</span><span>{comSessions}</span><span /><b>{lkr(comTotal)}</b></div>
          </div>
        </Card>

        <Card title="How people paid" extra={<small>{month(period, 'long')}</small>} className="fill">
          <div className="donut-row">
            <Donut size={140} parts={METHODS.map((x, i) => ({ label: x, value: d.byMethod.get(x) ?? 0, color: C[i]! }))}
              label={<span><b>{d.received.length}</b>receipts</span>} />
            <Legend items={METHODS.map((x, i) => ({
              label: methodLabel[x]!, color: C[i]!,
              value: <>{k(d.byMethod.get(x) ?? 0)}<small> · {paidTotal ? Math.round((d.byMethod.get(x) ?? 0) / paidTotal * 100) : 0}%</small></>,
            }))} />
          </div>
        </Card>
      </div>
    </Page>
  );
}
