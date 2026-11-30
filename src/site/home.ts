// Public home. Plans, hours, classes and coaches all render from the same
// store the dashboard uses, so a price or class changed there shows up here,
// and "spots left" and "usually busy" come from real bookings and check-ins.

import { addDays, weekday } from '@demo/engine-membership';
import { activeBookings, checkinsByHour, describeWindow, minutes, slotOn, type GymClass, type Plan } from '@demo/engine-gym';
import type { GymDoc } from '@demo/data';
import { store } from '../data/store.ts';
import { contact } from '../config.ts';
import { $, DAY, DAY3, esc, initials, lkr, openStrip, range, short } from './common.ts';

const ORDER = [1, 2, 3, 4, 5, 6, 0];
const TONE: Record<string, string> = {
  'cl-zumba': '#E8590C', 'cl-crossfit': '#0B4FC4', 'cl-ladiesyoga': '#C2255C', 'cl-ladiesstrength': '#AE3EC9',
  'cl-stretch': '#0CA678', 'cl-weekendyoga': '#12B5D6',
};
const COACH = ['#0B4FC4', '#C2255C', '#0CA678', '#E8590C'];
const tone = (k: GymClass) => TONE[k.id] ?? '#0B4FC4';
const wa = (text: string) => `https://wa.me/${contact.whatsappIntl}?text=${encodeURIComponent(text)}`;

let mobileDay = -1;

function perMonth(p: Plan) {
  return p.months > 1 ? `LKR ${lkr(p.price / p.months)} a month` : p.access === 'offpeak' ? 'Weekdays only' : 'Pay as you go';
}

function renderPlans(doc: GymDoc) {
  const plans = doc.plans.filter(p => p.active);
  const s = doc.settings;
  const offpeak = s.offPeak.map(describeWindow).join(', ').replace(/:00/g, '').replace(/ - /g, ' – ');
  const hero = ['monthly', 'quarter', 'annual', 'offpeak'].map(id => plans.find(p => p.id === id)).filter(Boolean) as Plan[];
  $('hero-plans').innerHTML = hero.map(p => `<a href="join.html?plan=${p.id}"><small>${esc(p.name)}</small><b>LKR ${lkr(p.price)}</b><em>${
    p.access === 'offpeak' ? 'Weekdays 9 am – 4 pm' : p.joiningFee ? (p.months > 1 ? perMonth(p) : `+ ${lkr(p.joiningFee)} joining fee`) : 'No joining fee'}</em></a>`).join('');

  // the plan that costs least per month among full plans is the one we point at
  const full = plans.filter(p => p.access === 'full');
  const best = full.reduce((a, b) => (b.price / b.months < a.price / a.months ? b : a), full[0]!);
  $('plan-grid').innerHTML = plans.map(p => {
    const rows = [
      p.access === 'offpeak' ? `Comes in ${esc(offpeak)}` : 'Any time the gym is open',
      p.access === 'offpeak' ? 'Daytime classes only' : 'All classes included',
      p.freezeDaysPerYear ? `Freeze up to ${p.freezeDaysPerYear} days a year` : 'No freeze on this plan',
      p.joiningFee ? `Joining fee LKR ${lkr(p.joiningFee)}` : 'No joining fee',
    ];
    return `<article class="plan${p.id === best.id ? ' best' : ''}">
      <h3>${esc(p.name)}</h3>
      ${p.id === best.id ? '<span class="tag">Best value</span>' : ''}
      <b class="price">LKR ${lkr(p.price)}</b>
      <span class="pm">${perMonth(p)}</span>
      <ul>${rows.map(r => `<li>${r}</li>`).join('')}</ul>
      <div class="first"><span>First payment</span><b>LKR ${lkr(p.price + p.joiningFee)}</b></div>
      <a class="btn ${p.id === best.id ? 'p' : 'g'}" href="join.html?plan=${p.id}">Join with ${esc(p.name.toLowerCase())}</a>
    </article>`;
  }).join('');
  $('plan-fine').textContent = `The joining fee covers your member card, a body check and a first-week plan with a coach. After your plan ends you have ${s.graceDays} days to renew before the card stops working.`;
}

function renderHours(doc: GymDoc, today: string, nowMin: number) {
  const s = doc.settings;
  const from = 5 * 60, to = 22 * 60;
  const pos = (hhmm: string) => ((minutes(hhmm) - from) / (to - from)) * 100;
  const band = (cls: string, start: string, end: string, label = '') =>
    `<i class="${cls}" style="left:${pos(start)}%;width:${pos(end) - pos(start)}%"${label ? ` title="${label}"` : ''}></i>`;
  const td = weekday(today);
  const ticks = [5, 9, 13, 17, 21].map(h => `<span style="left:${((h * 60 - from) / (to - from)) * 100}%">${short(`${String(h).padStart(2, '0')}:00`)}</span>`).join('');
  $('week').innerHTML = `<div class="wrow head"><span></span><div class="ticks">${ticks}</div><span></span></div>` + ORDER.map(d => {
    const open = s.open.filter(w => w.days.includes(d));
    const ladies = s.ladiesOnly.filter(w => w.days.includes(d));
    const off = s.offPeak.filter(w => w.days.includes(d));
    const now = d === td && nowMin >= from && nowMin <= to ? `<em class="now" style="left:${((nowMin - from) / (to - from)) * 100}%"></em>` : '';
    return `<div class="wrow${d === td ? ' today' : ''}">
      <span class="dn">${DAY3[d]}${d === td ? '<small>Today</small>' : ''}</span>
      <div class="track">${open.map(w => band('o', w.start, w.end)).join('')}${off.map(w => band('op', w.start, w.end, 'Off-peak plan hours')).join('')}${ladies.map(w => band('la', w.start, w.end, 'Ladies only')).join('')}${now}</div>
      <span class="dh">${open.length ? open.map(range).join(', ') : 'Closed'}</span>
    </div>`;
  }).join('') + `<div class="legend"><span><i class="o"></i>Open</span><span><i class="la"></i>Ladies only</span><span><i class="op"></i>Off-peak plan</span></div>`;

  const todays = s.open.filter(w => w.days.includes(td));
  $('today-hours').textContent = todays.length ? `${DAY[td]} ${todays.map(range).join(', ')}` : `Closed on ${DAY[td]}s`;

  // average check-ins per hour on this weekday over the last four weeks
  const counts = Array<number>(24).fill(0);
  for (let w = 1; w <= 4; w++) {
    const d = addDays(today, -7 * w);
    checkinsByHour(doc.checkins, d).forEach((n, h) => { counts[h] += n / 4; });
  }
  const hours = Array.from({ length: 17 }, (_, i) => i + 5);
  const max = Math.max(1, ...hours.map(h => counts[h]!));
  const nowH = Math.floor(nowMin / 60);
  const isOpen = (h: number) => todays.some(w => minutes(w.start) <= h * 60 && h * 60 < minutes(w.end));
  const ladiesH = (h: number) => s.ladiesOnly.some(w => w.days.includes(td) && minutes(w.start) < (h + 1) * 60 && h * 60 < minutes(w.end));
  $('busy-title').textContent = `Usually busy on ${DAY[td]}s`;
  $('busy-chart').innerHTML = hours.map(h => {
    const n = counts[h]!;
    const level = !isOpen(h) ? 'shut' : n / max > 0.7 ? 'hi' : n / max > 0.4 ? 'mid' : 'lo';
    return `<span class="${level}${ladiesH(h) ? ' la' : ''}${h === nowH ? ' cur' : ''}" style="height:${isOpen(h) ? Math.max(6, (n / max) * 100) : 4}%" title="${short(`${String(h).padStart(2, '0')}:00`)}: about ${Math.round(n)} people"></span>`;
  }).join('');
  // quietest two open hours for everyone (ladies-only hours look quiet but aren't open to men)
  let quiet = -1, best = Infinity;
  for (const h of hours) {
    if (h < 6 || !isOpen(h) || !isOpen(h + 1) || ladiesH(h) || ladiesH(h + 1)) continue;
    const v = counts[h]! + counts[h + 1]!;
    if (v < best) { best = v; quiet = h; }
  }
  const hh = (h: number) => short(`${String(h).padStart(2, '0')}:00`);
  $('busy-note').textContent = quiet < 0 ? 'Closed today' : `Quietest ${hh(quiet)} – ${hh(quiet + 2)}`;
}

function renderClasses(doc: GymDoc, today: string, now: string) {
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  const label = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  $('week-range').textContent = `${label(monday)} – ${label(addDays(monday, 6))}`;
  $('fact-classes').textContent = `${doc.classes.reduce((n, k) => n + k.slots.length, 0)} classes a week`;
  const trainer = (id: string) => doc.trainers.find(t => t.id === id)?.name.split(' ')[0] ?? '';
  const access = (k: GymClass) => k.access === 'ladies' ? '<em class="acc la">Ladies only</em>' : k.access === 'daytime' ? '<em class="acc op">Off-peak OK</em>' : '';

  const dayItems = (date: string) => doc.classes
    .flatMap(k => { const s = slotOn(k, date); return s ? [{ k, s }] : []; })
    .sort((a, b) => a.s.start.localeCompare(b.s.start))
    .map(({ k, s }) => {
      const past = date < today || (date === today && s.end <= now);
      const left = k.capacity - activeBookings(k.id, date, doc.bookings).length;
      const spots = past ? 'Done' : left <= 0 ? 'Full' : `${left} of ${k.capacity} spots left`;
      return { k, s, past, html: `<b>${esc(k.name)}</b><small>${short(s.start)} – ${short(s.end)} · ${esc(trainer(k.trainerId))}</small>${access(k)}<span class="sp${!past && left <= 3 ? ' few' : ''}">${spots}</span>` };
    });

  $('tt').innerHTML = ORDER.map((d, i) => {
    const date = addDays(monday, i);
    const items = dayItems(date);
    return `<div class="tcol${date === today ? ' today' : ''}${date < today ? ' gone' : ''}">
      <h4>${DAY3[d]} <span>${label(date)}</span></h4>
      ${items.map(x => `<div class="cls${x.past ? ' past' : ''}" style="--c:${tone(x.k)}">${x.html}</div>`).join('') || '<p class="none">No classes</p>'}
    </div>`;
  }).join('');

  // phones get one day at a time instead of seven squeezed columns
  if (mobileDay < 0) mobileDay = weekday(today);
  const mdate = addDays(monday, ORDER.indexOf(mobileDay));
  const items = dayItems(mdate);
  $('ttm').innerHTML = `<div class="ttm-days">${ORDER.map(d => `<button data-day="${d}" class="${d === mobileDay ? 'on' : ''}">${DAY3[d]}</button>`).join('')}</div>`
    + (items.map(x => `<div class="cls${x.past ? ' past' : ''}" style="--c:${tone(x.k)}">${x.html}</div>`).join('') || '<p class="none">No classes on this day.</p>');
}

function renderTraining(doc: GymDoc) {
  $('coaches').innerHTML = doc.trainers.map((t, i) => {
    const runs = doc.classes.filter(k => k.trainerId === t.id).map(k => k.name);
    return `<article class="coach">
      <span class="av" style="background:${COACH[i % COACH.length]}">${initials(t.name)}</span>
      <div><h3>${esc(t.name)}</h3><p>${t.specialities.map(esc).join(' · ')}</p>${runs.length ? `<small>Runs ${runs.map(esc).join(', ')}</small>` : ''}</div>
    </article>`;
  }).join('');
  $('packs').innerHTML = '<h3 class="ph">Packages</h3>' + doc.ptPackages.map(p => `<div class="pack">
      <span><b>${esc(p.name)}</b><small>${p.sessions > 1 ? `LKR ${lkr(p.price / p.sessions)} a session · use within ${Math.round(p.validDays / 7)} weeks` : `Try a coach for one session`}</small></span>
      <b class="pp">LKR ${lkr(p.price)}</b>
    </div>`).join('') + `<a class="btn p" href="${wa('Hi FitLife, I would like to book personal training.')}">Book a coach on WhatsApp</a>
    <p class="fine">Members can also buy a package and book sessions in the member app.</p>`;
}

async function render() {
  const doc = await store.snapshot();
  const { date, time, minutesNow } = openStrip(doc);
  renderPlans(doc);
  renderHours(doc, date, minutesNow);
  renderClasses(doc, date, time);
  renderTraining(doc);
}

$('ttm').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-day]');
  if (!b) return;
  mobileDay = Number(b.dataset.day);
  render();
});

// the nav underlines the section on screen (normal scrolling, nothing pinned)
const links = [...document.querySelectorAll<HTMLAnchorElement>('nav.top a.l')];
const spy = new IntersectionObserver(entries => {
  for (const en of entries) {
    if (!en.isIntersecting) continue;
    links.forEach(a => a.classList.toggle('on', a.hash === `#${en.target.id}`));
  }
}, { rootMargin: '-45% 0px -50% 0px' });
['home', 'plans', 'hours', 'classes', 'training', 'contact'].forEach(id => spy.observe($(id)));

// sections fade up once as they come into view
const io = new IntersectionObserver(entries => entries.forEach(en => {
  if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
}), { rootMargin: '0px 0px -10% 0px' });
document.querySelectorAll('.reveal').forEach(el => io.observe(el));

store.subscribe(() => render());
render();
setInterval(render, 60_000);
