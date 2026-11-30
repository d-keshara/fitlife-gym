import { Icon, useToast } from '@demo/shell';
import { contact } from '../../config.ts';
import { store } from '../../data/store.ts';

export function DemoBar() {
  const toast = useToast();
  return (
    <div className="demobar">
      <span><b>Demo system</b> · sample data, resets every day · messages are previews, nothing is sent</span>
      <span className="sp" />
      <a href="#/me" target="_blank" rel="noreferrer"><Icon name="phone" size={13} />Member app</a>
      <a href="#/door" target="_blank" rel="noreferrer"><Icon name="door" size={13} />Door screen</a>
      <a href="../" target="_blank" rel="noreferrer"><Icon name="ext" size={13} />Public website</a>
      <button onClick={async () => { await store.reset(); toast('Demo data reset'); }}><Icon name="refresh" size={13} />Reset</button>
      <a href={`https://wa.me/${contact.whatsappIntl}`} target="_blank" rel="noreferrer" className="by">Built by {contact.maker.name}</a>
    </div>
  );
}
