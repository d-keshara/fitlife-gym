// Public pay page: the link in WhatsApp reminders (fitlife.oreveon.com/pay/FL-0123).
// No login: the member number shows only the first name, the plan and what is due.

import { useState } from 'react';
import { Icon } from '@demo/shell';
import { renewalStart, termEndDate } from '@demo/engine-gym';
import { store } from '../../data/store.ts';
import { useModel } from '../model.tsx';
import { dateLabel, lkr, statusNote } from '../format.ts';
import { Checkout } from '../parts/Checkout.tsx';
import { Brand } from '../parts/Brand.tsx';

export function PayPage({ memberNo }: { memberNo: string }) {
  const m = useModel();
  const [code, setCode] = useState(memberNo);
  const [planId, setPlanId] = useState<string | null>(null);
  const [checkout, setCheckout] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const x = m.doc.members.find(y => y.memberNo.toUpperCase() === code.trim().toUpperCase());
  const s = x ? m.statusOf(x.id) : undefined;
  const open = x ? m.chargesOf(x.id).filter(b => b.balance > 0) : [];
  const owed = open.reduce((t, b) => t + b.balance, 0);
  const pid = planId ?? (s?.planId && m.planById.get(s.planId)?.active ? s.planId : 'monthly');
  const plan = m.planById.get(pid)!;
  const start = s ? renewalStart(s, m.today, m.doc.settings) : m.today;
  const end = termEndDate(start, plan.months);

  return (
    <div className="paypage">
      <div className="pp-card">
        <Brand dark />
        <h1>{owed ? 'Pay your balance' : 'Renew your membership'}</h1>
        <label className="pp-in">Member number<input value={code} onChange={e => { setCode(e.target.value); setDone(null); }} placeholder="FL-0123" /></label>
        {x && s ? (
          done ? (
            <div className="pp-done"><Icon name="check" size={28} /><b>Thank you, {x.name.split(' ')[0]}!</b><span>Receipt {done} was sent on WhatsApp.</span><a href="#/me">Open the member app</a></div>
          ) : <>
            <p className="pp-who"><b>{x.name.split(' ')[0]}</b> ({x.memberNo}) · {statusNote(s)}</p>
            {owed ? (
              <ul className="pp-list">{open.map(b => <li key={b.charge.id}><span>{b.charge.label}<small>Due {dateLabel(b.charge.dueOn, true)}</small></span><b>{lkr(b.balance)}</b></li>)}</ul>
            ) : (
              <div className="ma-plans">
                {m.doc.plans.filter(p => p.active).map(p => (
                  <button key={p.id} className={p.id === pid ? 'on' : ''} onClick={() => setPlanId(p.id)}><b>{p.name}</b><span>{lkr(p.price)}</span></button>
                ))}
              </div>
            )}
            {!owed && <p className="pp-who small">{dateLabel(start, true)} – {dateLabel(end, true)}</p>}
            <button className="pp-pay" onClick={() => setCheckout(true)}>Pay {lkr(owed || plan.price)}</button>
          </>
        ) : code.trim().length >= 4 ? <p className="pp-who">No member with that number.</p> : <p className="pp-who">Enter the FL number on your card or in the reminder message.</p>}
        <p className="pp-note">Demo payment page by <a href="https://www.oreveon.com">D. Kezara</a>. No card is charged.</p>
      </div>
      {checkout && x && (
        <Checkout amount={owed || plan.price} what={owed ? 'balance' : `${plan.name} membership`} onClose={() => setCheckout(false)}
          onPay={async method => {
            if (owed) {
              const p = await store.recordPayment({ memberId: x.id, method, receivedBy: 'Online (PayHere)', chargeIds: open.map(b => b.charge.id) });
              return { receiptNo: p.receiptNo };
            }
            const r = await store.renewMembership({ memberId: x.id, planId: pid, pay: { method, receivedBy: 'Online (PayHere)' } });
            return { receiptNo: r.payment!.receiptNo };
          }}
          onPaid={no => { setCheckout(false); setDone(no); }} />
      )}
    </div>
  );
}
