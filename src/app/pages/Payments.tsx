// Money at the front desk: who owes, who renews this week, every receipt,
// and today's cash-up by method so the drawer balances at closing time.

import { useMemo, useState } from 'react';
import { Avatar, Button, Card, Chips, Empty, Field, HBars, Modal, Page, Pill, Search, Segmented, initialsOf } from '@demo/shell';
import { addDays, type PayMethod } from '@demo/engine-membership';
import { incomeByMonth, renewalTargets, type ChargeBalance } from '@demo/engine-gym';
import { useModel } from '../model.tsx';
import { avatarColor, dateLabel, lkr, methodLabel, relDay, stateLabel, stateTone, statusNote, timeLabel } from '../format.ts';
import { PayDialog, RenewDialog, VoidDialog } from '../parts/dialogs.tsx';
import { ReceiptDialog } from '../parts/Receipt.tsx';

type Tab = 'owed' | 'renewals' | 'receipts';
type Range = 'today' | 'week' | 'month' | 'all';

const METHOD_COLOR: Record<PayMethod, string> = { cash: '#16A34A', card: '#0B4FC4', lankaqr: '#7C3AED', bank: '#0891B2', online: '#12B5D6' };

export function Payments({ openMember }: { openMember: (id: string) => void }) {
  const m = useModel();
  const [tab, setTab] = useState<Tab>('owed');
  const [q, setQ] = useState('');
  const [range, setRange] = useState<Range>('today');
  const [method, setMethod] = useState<'all' | PayMethod>('all');
  const [dialog, setDialog] = useState<null | { kind: 'pay' | 'renew'; memberId?: string }>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [voiding, setVoiding] = useState<string | null>(null);
  const { doc, today } = m;

  const live = doc.payments.filter(p => !p.voidedAt);
  const sum = (list: typeof live) => list.reduce((t, p) => t + p.amount, 0);
  const todayPays = live.filter(p => p.at.startsWith(today));
  const monthPays = live.filter(p => p.at.startsWith(m.period));

  const owedRows = useMemo(() => {
    const byMember = new Map<string, ChargeBalance[]>();
    for (const b of m.bal.values()) {
      if (b.balance <= 0) continue;
      const l = byMember.get(b.charge.memberId);
      if (l) l.push(b); else byMember.set(b.charge.memberId, [b]);
    }
    return [...byMember.entries()].map(([memberId, items]) => ({
      member: m.memberById.get(memberId)!,
      items: items.sort((a, b) => a.charge.dueOn.localeCompare(b.charge.dueOn)),
      total: items.reduce((t, b) => t + b.balance, 0),
      oldest: items.reduce((d, b) => (b.charge.dueOn < d ? b.charge.dueOn : d), '9999'),
    })).sort((a, b) => a.oldest.localeCompare(b.oldest));
  }, [m]);
  const dueThisMonth = [...m.bal.values()].filter(b => b.charge.dueOn.startsWith(m.period) && b.balance > 0).reduce((t, b) => t + b.balance, 0);
  const overdue = owedRows.filter(r => r.oldest < today);
  const overdueTotal = overdue.reduce((t, r) => t + r.items.filter(b => b.charge.dueOn < today).reduce((s, b) => s + b.balance, 0), 0);
  const onlinePct = sum(monthPays) ? Math.round(sum(monthPays.filter(p => p.method === 'online' || p.method === 'lankaqr')) / sum(monthPays) * 100) : 0;

  const renewals = useMemo(() => renewalTargets(doc, today, doc.settings, 0), [doc, today]);

  const receipts = useMemo(() => {
    const from = range === 'today' ? today : range === 'week' ? addDays(today, -6) : range === 'month' ? `${m.period}-01` : '0000';
    const s = q.trim().toLowerCase();
    return doc.payments
      .filter(p => p.at.slice(0, 10) >= from && (method === 'all' || p.method === method))
      .filter(p => {
        if (!s) return true;
        const mem = m.memberById.get(p.memberId);
        return p.receiptNo.toLowerCase().includes(s) || !!mem && (mem.name.toLowerCase().includes(s) || mem.memberNo.toLowerCase().includes(s));
      })
      .sort((a, b) => b.at.localeCompare(a.at));
  }, [doc, today, range, method, q, m]);

  const matchMember = (id: string) => {
    const s = q.trim().toLowerCase();
    const mem = m.memberById.get(id);
    return !s || !!mem && (mem.name.toLowerCase().includes(s) || mem.memberNo.toLowerCase().includes(s) || mem.phone.replace(/\s/g, '').includes(s));
  };

  const cashUp = (['cash', 'card', 'lankaqr', 'bank', 'online'] as PayMethod[]).map(meth => {
    const list = todayPays.filter(p => p.method === meth);
    return { label: methodLabel[meth], value: sum(list), color: METHOD_COLOR[meth], note: `${lkr(sum(list))} · ${list.length}` };
  });
  const income = incomeByMonth(doc, today, 1)[0]!;
  const onlineRecent = live.filter(p => p.method === 'online' || p.method === 'lankaqr').sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4);

  return (
    <Page className="payments" title="Payments" sub={<span className="date-chip">{dateLabel(today, true)}</span>} actions={<>
      <Button icon="card" onClick={() => setDialog({ kind: 'pay' })}>Take payment</Button>
      <Button kind="fill" icon="refresh" onClick={() => setDialog({ kind: 'renew' })}>Renew + receipt</Button>
    </>}>
      <section className="pay-kpis">
        <div><span>Collected today</span><b>{lkr(sum(todayPays))}</b><em>{todayPays.length} receipts</em></div>
        <div><span>Collected this month</span><b>{lkr(sum(monthPays))}</b><em>{monthPays.length} receipts</em></div>
        <div><span>Still due this month</span><b className="warn">{lkr(dueThisMonth)}</b><em>{owedRows.length} members owe something</em></div>
        <div><span>Overdue</span><b className="due">{lkr(overdueTotal)}</b><em>{overdue.length} members past the due date</em></div>
        <div><span>Online and LankaQR</span><b>{onlinePct}%</b><em>of this month's money</em></div>
      </section>

      <div className="pay-grid">
        <div className="pay-main">
          <div className="tools">
            <Segmented value={tab} onChange={setTab} options={[
              { value: 'owed', label: <>Owed <i className="n">{owedRows.length}</i></> },
              { value: 'renewals', label: <>Renewals <i className="n">{renewals.length}</i></> },
              { value: 'receipts', label: 'Receipts' },
            ]} />
            <Search value={q} onChange={setQ} placeholder={tab === 'receipts' ? 'Receipt no., name or FL number' : 'Name, phone or FL number'} />
            {tab === 'receipts' && <>
              <Chips value={range} onChange={setRange} options={[{ value: 'today', label: 'Today' }, { value: 'week', label: '7 days' }, { value: 'month', label: 'This month' }, { value: 'all', label: 'All' }]} />
              <select className="sel" value={method} onChange={e => setMethod(e.target.value as 'all' | PayMethod)}>
                <option value="all">All methods</option>
                {(Object.keys(methodLabel) as PayMethod[]).map(k => <option key={k} value={k}>{methodLabel[k]}</option>)}
              </select>
            </>}
          </div>

          <div className="tbl grow">
            <div className="tbl-scroll">
              {tab === 'owed' && <>
                <div className="tr h owed-row"><span>Member</span><span>For</span><span>Oldest due</span><span className="end">Owes</span><span /></div>
                {owedRows.filter(r => matchMember(r.member.id)).map(r => (
                  <div key={r.member.id} className="tr owed-row">
                    <button className="who" onClick={() => openMember(r.member.id)}><Avatar initials={initialsOf(r.member.name)} color={avatarColor(r.member.id)} size={30} /><span><b>{r.member.name}</b><small>{r.member.memberNo} · {r.member.phone}</small></span></button>
                    <span className="items">{r.items.map(b => <span key={b.charge.id}>{b.charge.label}{b.paid ? ` (part paid ${lkr(b.paid)})` : ''}</span>)}</span>
                    <span>{r.oldest < today ? <Pill tone="due">{relDay(r.oldest, today)}</Pill> : <Pill tone="warn">{r.oldest === today ? 'Today' : dateLabel(r.oldest)}</Pill>}</span>
                    <b className="end owes">{lkr(r.total)}</b>
                    <span className="end"><Button kind="fill" className="sm" onClick={() => setDialog({ kind: 'pay', memberId: r.member.id })}>Take payment</Button></span>
                  </div>
                ))}
                {!owedRows.length && <Empty>Nobody owes anything. Every bill is paid.</Empty>}
              </>}

              {tab === 'renewals' && <>
                <div className="tr h ren-row"><span>Member</span><span>Plan</span><span>Status</span><span>Expiry</span><span className="end">Renewal</span><span /></div>
                {renewals.filter(r => matchMember(r.member.id)).map(({ member: x, status: s }) => {
                  const plan = s.planId ? m.planById.get(s.planId) : undefined;
                  return (
                    <div key={x.id} className="tr ren-row">
                      <button className="who" onClick={() => openMember(x.id)}><Avatar initials={initialsOf(x.name)} color={avatarColor(x.id)} size={30} /><span><b>{x.name}</b><small>{x.memberNo} · {x.phone}</small></span></button>
                      <span>{plan?.name}</span>
                      <span><Pill tone={stateTone(s.state)}>{stateLabel[s.state]}</Pill><small>{statusNote(s)}</small></span>
                      <span>{dateLabel(s.expiresOn!, true)}</span>
                      <b className="end">{plan ? lkr(plan.price) : '–'}</b>
                      <span className="end"><Button kind="fill" className="sm" onClick={() => setDialog({ kind: 'renew', memberId: x.id })}>Renew + receipt</Button></span>
                    </div>
                  );
                })}
                {!renewals.length && <Empty>No renewals due this week.</Empty>}
              </>}

              {tab === 'receipts' && <>
                <div className="tr h rec-row"><span>Receipt</span><span>Member</span><span>For</span><span>Method</span><span className="end">Amount</span><span /></div>
                {receipts.map(p => {
                  const x = m.memberById.get(p.memberId);
                  return (
                    <div key={p.id} className={`tr rec-row${p.voidedAt ? ' void' : ''}`}>
                      <span><b>{p.receiptNo}</b><small>{relDay(p.at, today)} · {timeLabel(p.at.slice(11, 16))}</small></span>
                      <button className="who" onClick={() => x && openMember(x.id)}><span><b>{x?.name}</b><small>{x?.memberNo}</small></span></button>
                      <span className="items">{p.allocations.map(a => <span key={a.chargeId}>{m.bal.get(a.chargeId)?.charge.label}</span>)}</span>
                      <span><i className="dot" style={{ background: METHOD_COLOR[p.method] }} /> {methodLabel[p.method]}</span>
                      <b className="end">{p.voidedAt ? <Pill tone="mute">Void</Pill> : lkr(p.amount)}</b>
                      <span className="end acts">
                        <button className="link" onClick={() => setReceipt(p.id)}>View</button>
                        {!p.voidedAt && <button className="link muted" onClick={() => setVoiding(p.id)}>Void</button>}
                      </span>
                    </div>
                  );
                })}
                {!receipts.length && <Empty icon="search">No receipts in this range.</Empty>}
              </>}
            </div>
          </div>
        </div>

        <aside className="pay-rail">
          <Card title="Today's cash-up" extra={<small>{todayPays.length} receipts</small>}>
            <HBars unit="lkr" rows={cashUp} />
            <p className="cashup-total"><span>Total</span><b>{lkr(sum(todayPays))}</b></p>
            <p className="muted small">Cash in the drawer should be {lkr(cashUp[0]!.value)}.</p>
          </Card>
          <Card title="This month by type">
            <HBars unit="lkr" rows={[
              { label: 'Memberships', value: income.byKind.term, color: '#0B4FC4', note: lkr(income.byKind.term) },
              { label: 'Personal training', value: income.byKind.pt, color: '#7C3AED', note: lkr(income.byKind.pt) },
              { label: 'Joining fees', value: income.byKind.joining, color: '#12B5D6', note: lkr(income.byKind.joining) },
            ]} />
          </Card>
          <Card title="Latest online payments">
            <div className="plist">
              {onlineRecent.map(p => (
                <div key={p.id}><span><b>{m.memberById.get(p.memberId)?.name}</b><small>{methodLabel[p.method]} · {relDay(p.at, today)} {timeLabel(p.at.slice(11, 16))}</small></span><span className="end">{lkr(p.amount)}</span></div>
              ))}
              {!onlineRecent.length && <p className="muted small">None yet.</p>}
            </div>
          </Card>
        </aside>
      </div>

      {dialog?.kind === 'pay' && (dialog.memberId
        ? <PayDialog memberId={dialog.memberId} onClose={() => setDialog(null)} />
        : <PickThenPay onClose={() => setDialog(null)} />)}
      {dialog?.kind === 'renew' && <RenewDialog memberId={dialog.memberId} onClose={() => setDialog(null)} />}
      {receipt && <ReceiptDialog paymentId={receipt} onClose={() => setReceipt(null)} />}
      {voiding && <VoidDialog paymentId={voiding} onClose={() => setVoiding(null)} />}
    </Page>
  );
}

/** "Take payment" without a member chosen yet: pick from those who owe. */
function PickThenPay({ onClose }: { onClose: () => void }) {
  const m = useModel();
  const [id, setId] = useState<string | null>(null);
  if (id) return <PayDialog memberId={id} onClose={onClose} />;
  const owing = m.doc.members.filter(x => m.owed(x.id) > 0).sort((a, b) => m.owed(b.id) - m.owed(a.id));
  return <PickOwing owing={owing.map(x => x.id)} onPick={setId} onClose={onClose} />;
}

function PickOwing({ owing, onPick, onClose }: { owing: string[]; onPick: (id: string) => void; onClose: () => void }) {
  const m = useModel();
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase();
  const list = owing.map(id => m.memberById.get(id)!).filter(x => !s || x.name.toLowerCase().includes(s) || x.memberNo.toLowerCase().includes(s));
  return (
    <Modal title="Take payment" onClose={onClose}>
      <Field label="Member who owes"><input value={q} onChange={e => setQ(e.target.value)} placeholder="Name or FL number" /></Field>
      <div className="picker">
        {list.slice(0, 8).map(x => (
          <button key={x.id} onClick={() => onPick(x.id)}>
            <Avatar initials={initialsOf(x.name)} color={avatarColor(x.id)} size={26} />
            <span>{x.name}<small>{x.memberNo}</small></span>
            <b className="owes">{lkr(m.owed(x.id))}</b>
          </button>
        ))}
        {!list.length && <p className="muted small" style={{ padding: 10 }}>Nobody matching owes anything.</p>}
      </div>
    </Modal>
  );
}
