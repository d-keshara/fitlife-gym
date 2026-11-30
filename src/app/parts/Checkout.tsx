// Simulated PayHere checkout (sandbox look). The real build redirects to
// PayHere and trusts only its server-to-server notify callback; here the
// caller records the payment as "online" after a short fake processing step.

import { useState } from 'react';
import { Icon } from '@demo/shell';
import type { PayMethod } from '@demo/engine-membership';
import { lkr } from '../format.ts';

type Method = 'card' | 'lankaqr' | 'ezcash';

export function Checkout({ amount, what, onPay, onClose, onPaid }: {
  amount: number; what: string;
  onPay: (method: PayMethod) => Promise<{ receiptNo: string }>;
  onClose: () => void; onPaid: (receiptNo: string) => void;
}) {
  const [method, setMethod] = useState<Method>('card');
  const [state, setState] = useState<'form' | 'busy' | 'error'>('form');
  const [error, setError] = useState('');

  async function pay() {
    setState('busy');
    await new Promise(r => setTimeout(r, 1200));
    try {
      const r = await onPay(method === 'lankaqr' ? 'lankaqr' : 'online');
      onPaid(r.receiptNo);
    } catch (e) {
      setError((e as Error).message);
      setState('error');
    }
  }

  return (
    <div className="co-ov" onMouseDown={e => e.target === e.currentTarget && state !== 'busy' && onClose()}>
      <div className="co">
        <header><b>PayHere</b><span>Sandbox · demo payment</span><button onClick={onClose} disabled={state === 'busy'} aria-label="Close"><Icon name="x" /></button></header>
        <div className="co-amt"><small>FitLife Club · {what}</small><b>{lkr(amount)}</b></div>
        <div className="co-methods">
          {([['card', 'Visa / Mastercard'], ['lankaqr', 'LankaQR'], ['ezcash', 'eZ Cash']] as [Method, string][]).map(([v, l]) => (
            <button key={v} className={method === v ? 'on' : ''} onClick={() => setMethod(v)}>{l}</button>
          ))}
        </div>
        {method === 'card' && (
          <div className="co-card">
            <label>Card number<input defaultValue="4916 2178 0000 4242" inputMode="numeric" /></label>
            <div><label>Expiry<input defaultValue="12/29" /></label><label>CVV<input defaultValue="123" inputMode="numeric" /></label></div>
          </div>
        )}
        {method === 'lankaqr' && <div className="co-qr"><Icon name="qr" size={64} /><span>Scan with any banking app (demo)</span></div>}
        {method === 'ezcash' && <div className="co-card"><label>eZ Cash mobile<input defaultValue="077 000 0000" /></label></div>}
        {state === 'error' && <p className="co-err">{error || 'Payment could not be completed.'}</p>}
        <button className="co-pay" onClick={pay} disabled={state === 'busy'}>{state === 'busy' ? 'Processing…' : `Pay ${lkr(amount)}`}</button>
        <p className="co-note">Demo only: no card is charged and nothing leaves this browser.</p>
      </div>
    </div>
  );
}
