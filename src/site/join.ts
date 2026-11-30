// Online joining form. Saves a sign-up through the store; the front desk sees
// it under Members -> Online sign-ups (live in another tab via BroadcastChannel)
// and approves it when the person pays at the desk.

import type { Plan } from '@demo/engine-gym';
import { store } from '../data/store.ts';
import { $, esc, lkr, openStrip } from './common.ts';
import { writeSession } from '../app/session.ts';

const form = $('form') as HTMLFormElement;
const err = $('err');
let plans: Plan[] = [];

const phoneOk = (v: string) => /^07\d{8}$/.test(v.replace(/\D/g, '').replace(/^94/, '0'));
const phoneFmt = (v: string) => {
  const d = v.replace(/\D/g, '').replace(/^94/, '0');
  return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
};

function summary() {
  const p = plans.find(x => x.id === new FormData(form).get('plan'));
  $('sum').innerHTML = p
    ? `<div class="row"><span>${esc(p.name)} plan</span><b>${lkr(p.price)}</b></div>
       <div class="row"><span>Joining fee</span><b>${p.joiningFee ? lkr(p.joiningFee) : 'Free'}</b></div>
       <div class="row tot"><span>Total (LKR)</span><b>${lkr(p.price + p.joiningFee)}</b></div>`
    : '<p class="muted">Pick a plan to see the total.</p>';
}

store.snapshot().then(doc => {
  openStrip(doc);
  plans = doc.plans.filter(p => p.active);
  const want = new URLSearchParams(location.search).get('plan');
  const chosen = plans.some(p => p.id === want) ? want : 'monthly';
  $('pick').innerHTML = plans.map(p => `<label class="pc"><input type="radio" name="plan" value="${p.id}"${p.id === chosen ? ' checked' : ''}>
    <span><b>${esc(p.name)}</b><strong>LKR ${lkr(p.price)}</strong><small>${p.access === 'offpeak' ? 'Mon–Fri daytime' : p.months > 1 ? `${lkr(p.price / p.months)} a month` : 'All hours'}</small></span></label>`).join('');
  summary();
});

form.addEventListener('change', e => {
  const t = e.target as HTMLInputElement;
  if (t.name === 'plan') summary();
  if (t.name === 'gender') $('ladies-hint').hidden = t.value !== 'f';
});

// date of birth: move to the next box once a part is complete
form.querySelectorAll<HTMLInputElement>('.dob input').forEach((input, i, all) => {
  input.addEventListener('input', () => {
    input.value = input.value.replace(/\D/g, '');
    if (input.value.length === input.maxLength && all[i + 1]) all[i + 1]!.focus();
  });
});

function dob(f: FormData): string | undefined | false {
  const [d, m, y] = ['dd', 'mm', 'yyyy'].map(k => String(f.get(k) ?? '').trim());
  if (!d && !m && !y) return undefined;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  const key = `${y}-${m!.padStart(2, '0')}-${d!.padStart(2, '0')}`;
  const ok = y!.length === 4 && date.toISOString().slice(0, 10) === key;
  const age = new Date().getUTCFullYear() - Number(y);
  return ok && age >= 14 && age <= 90 ? key : false;
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(form);
  const v = (k: string) => String(f.get(k) ?? '').trim();
  const birth = dob(f);
  const problems = [
    !f.get('plan') && 'a plan',
    v('name').length < 3 && 'your full name',
    !f.get('gender') && 'female or male',
    birth === false && 'a real date of birth (age 14 or over)',
    !phoneOk(v('phone')) && 'a valid mobile (07X XXX XXXX)',
    v('ename').length < 3 && 'an emergency contact name',
    !phoneOk(v('ephone')) && 'a valid emergency mobile',
    !f.get('consent') && 'your agreement',
  ].filter(Boolean) as string[];
  if (problems.length) {
    err.hidden = false;
    err.textContent = `Please add ${problems.length > 1 ? `${problems.slice(0, -1).join(', ')} and ${problems.at(-1)}` : problems[0]}.`;
    err.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }
  err.hidden = true;
  const health = [...f.getAll('health').map(String), v('note')].filter(Boolean).join('; ');
  const phone = phoneFmt(v('phone'));
  const join = await store.submitJoin({
    name: v('name'), gender: v('gender') === 'm' ? 'm' : 'f', phone, dob: birth || undefined, planId: v('plan'),
    emergency: { name: v('ename'), phone: phoneFmt(v('ephone')) }, healthNote: health || undefined, consent: true,
  });
  const doc = await store.snapshot();
  const msg = doc.messages.find(x => x.template === 'join_received' && x.to === phone);
  const plan = plans.find(p => p.id === join.planId)!;
  // the hand-off button opens the dashboard already signed in as the front desk
  writeSession({ role: 'desk', name: 'Shanika' });
  form.hidden = true;
  $('done').hidden = false;
  $('done-text').textContent = `Thank you, ${join.name.split(' ')[0]}. Bring your NIC to the front desk any time we're open. Your ${plan.name.toLowerCase()} plan starts the day you pay LKR ${lkr(plan.price + plan.joiningFee)}.`;
  $('wa-to').textContent = phone;
  $('wa-body').textContent = msg?.body ?? '';
  window.scrollTo({ top: 0 });
});
