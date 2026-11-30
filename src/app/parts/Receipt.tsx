// A printable receipt. Print shows only the receipt (see @media print in app.css).

import { Button, Modal, Pill } from '@demo/shell';
import { contact } from '../../config.ts';
import { useModel } from '../model.tsx';
import { dateLabel, lkr, methodLabel, timeLabel } from '../format.ts';
import { QrCode } from './QrCode.tsx';

export function ReceiptDialog({ paymentId, onClose }: { paymentId: string; onClose: () => void }) {
  const m = useModel();
  const p = m.doc.payments.find(x => x.id === paymentId);
  if (!p) return null;
  const member = m.memberById.get(p.memberId);
  const brand = m.doc.settings.brand;
  return (
    <Modal title={`Receipt ${p.receiptNo}`} onClose={onClose} foot={<>
      <Button kind="ghost" onClick={onClose}>Close</Button>
      <Button kind="fill" icon="printer" onClick={() => window.print()}>Print</Button>
    </>}>
      <article className="receipt">
        <header>
          <div><b>{brand.name}</b><small>{m.doc.settings.address}</small><small>Desk {contact.desk} · WhatsApp {contact.whatsapp}</small></div>
          <QrCode value={p.receiptNo} size={64} dark="#0B1B33" />
        </header>
        <dl className="kv">
          <dt>Receipt</dt><dd><b>{p.receiptNo}</b></dd>
          <dt>Date</dt><dd>{dateLabel(p.at, true)}, {timeLabel(p.at.slice(11, 16))}</dd>
          <dt>Member</dt><dd>{member?.name} · {member?.memberNo}</dd>
          <dt>Paid by</dt><dd>{methodLabel[p.method]} · received by {p.receivedBy}</dd>
        </dl>
        <table>
          <tbody>
            {p.allocations.map(a => (
              <tr key={a.chargeId}><td>{m.bal.get(a.chargeId)?.charge.label}</td><td>{lkr(a.amount)}</td></tr>
            ))}
          </tbody>
          <tfoot><tr><td>Total</td><td>{lkr(p.amount)}</td></tr></tfoot>
        </table>
        {p.voidedAt && <p><Pill tone="due">Void</Pill> {p.voidReason}</p>}
        <footer>Thank you for training with us. Keep this receipt for your records.</footer>
      </article>
    </Modal>
  );
}
