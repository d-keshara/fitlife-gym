// Building blocks shared by every owner dashboard: frame, cards, pills,
// dialogs, toasts and small SVG charts. Styling lives in styles.css.

import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
  type ButtonHTMLAttributes, type ReactNode,
} from 'react';
import { Icon, type IconName } from './icons.tsx';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/* ------------------------------------------------------------------ routing */

export function useHashRoute(fallback = '/'): [string[], (path: string) => void] {
  const read = () => (location.hash.replace(/^#/, '') || fallback).split('?')[0]!.split('/').filter(Boolean);
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const on = () => setParts(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  });
  const go = useCallback((path: string) => { location.hash = path; }, []);
  return [parts, go];
}

/* ------------------------------------------------------------------ frame */

export interface NavItem {
  id: string;
  label: string;
  icon: IconName;
  badge?: number;
}

export function Shell({
  brand, nav, active, onNavigate, user, onLogout, banner, children,
}: {
  brand: ReactNode;
  nav: NavItem[];
  active: string;
  onNavigate: (id: string) => void;
  user: { name: string; role: string; initials: string; color: string };
  onLogout: () => void;
  banner?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="sh">
      <aside className="sh-side">
        <div className="sh-brand">{brand}</div>
        <nav className="sh-nav">
          {nav.map(n => (
            <button key={n.id} className={cx('sh-link', active === n.id && 'on')} onClick={() => onNavigate(n.id)}>
              <Icon name={n.icon} />
              <span>{n.label}</span>
              {!!n.badge && <em>{n.badge}</em>}
            </button>
          ))}
        </nav>
        <div className="sh-me">
          <Avatar initials={user.initials} color={user.color} />
          <div><b>{user.name}</b><small>{user.role}</small></div>
          <button className="sh-out" onClick={onLogout} title="Switch user"><Icon name="logout" size={16} /></button>
        </div>
      </aside>
      <div className="sh-body">
        {banner}
        {children}
      </div>
    </div>
  );
}

export function Page({ title, actions, sub, children, className }: {
  title: ReactNode; actions?: ReactNode; sub?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <main className={cx('pg', className)}>
      <header className="pg-top">
        <h1>{title}</h1>
        {sub}
        <span className="sp" />
        {actions}
      </header>
      {children}
    </main>
  );
}

/* ------------------------------------------------------------------ bits */

export function Avatar({ initials, color, size = 30 }: { initials: string; color: string; size?: number }) {
  return <span className="av" style={{ background: color, width: size, height: size, fontSize: size * 0.38 }}>{initials}</span>;
}

export const initialsOf = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('');

type Tone = 'paid' | 'due' | 'info' | 'mute' | 'warn';
export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={cx('pill', tone)}>{children}</span>;
}

export function Button({ kind = 'line', icon, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
  kind?: 'line' | 'fill' | 'wa' | 'ghost' | 'danger'; icon?: IconName;
}) {
  return (
    <button {...rest} className={cx('btn', kind, className)}>
      {icon && <Icon name={icon} size={16} />}
      {children}
    </button>
  );
}

export function Stat({ label, value, tone, foot, onClick }: {
  label: string; value: ReactNode; tone?: 'g' | 'r' | 'b'; foot?: ReactNode; onClick?: () => void;
}) {
  return (
    <div className={cx('stat', tone, onClick && 'click')} onClick={onClick}>
      <span>{label}</span>
      <b>{value}</b>
      {foot}
    </div>
  );
}

export function Meter({ pct, color = 'var(--paid)' }: { pct: number; color?: string }) {
  return <div className="meter"><i style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }} /></div>;
}

export function Segmented<T extends string>({ value, options, onChange }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void;
}) {
  return (
    <div className="seg">
      {options.map(o => (
        <button key={o.value} className={cx(o.value === value && 'on')} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Chips<T extends string>({ value, options, onChange }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void;
}) {
  return (
    <div className="chips">
      {options.map(o => (
        <button key={o.value} className={cx('chip', o.value === value && 'on')} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Search box; press "/" anywhere on the page to jump into it. */
export function Search({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key !== '/' || t.closest('input, textarea, select, [contenteditable]') || document.querySelector('.ov')) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <label className="search">
      <Icon name="search" size={15} />
      <input ref={input} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        onKeyDown={e => e.key === 'Escape' && (onChange(''), e.currentTarget.blur())} />
      <kbd className="kbd">/</kbd>
      {value && <button onClick={() => onChange('')} aria-label="Clear"><Icon name="x" size={14} /></button>}
    </label>
  );
}

export function Card({ title, extra, children, className }: { title?: ReactNode; extra?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('card', className)}>
      {(title || extra) && <header className="card-h"><h3>{title}</h3>{extra}</header>}
      {children}
    </section>
  );
}

export function Empty({ icon = 'check', children }: { icon?: IconName; children: ReactNode }) {
  return <div className="empty"><Icon name={icon} size={22} /><p>{children}</p></div>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

/* ------------------------------------------------------------------ dialogs */

export function Modal({ title, onClose, children, foot, wide }: {
  title: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    ref.current?.querySelector<HTMLElement>('input, select, textarea, button.fill')?.focus();
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="ov" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className={cx('modal', wide && 'wide')} ref={ref} role="dialog" aria-modal>
        <header><h2>{title}</h2><button className="x" onClick={onClose} aria-label="Close"><Icon name="x" /></button></header>
        <div className="modal-b">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </div>
  );
}

export function Drawer({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="ov side" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="drawer">
        <button className="x" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        {children}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ toasts */

interface ToastItem { id: number; text: ReactNode; tone: 'ok' | 'err' }
const ToastCtx = createContext<(text: ReactNode, tone?: 'ok' | 'err') => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((text: ReactNode, tone: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setItems(list => [...list, { id, text, tone }]);
    setTimeout(() => setItems(list => list.filter(t => t.id !== id)), 3800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map(t => <div key={t.id} className={cx('toast', t.tone)}><Icon name={t.tone === 'ok' ? 'check' : 'alert'} size={16} />{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}

/* ------------------------------------------------------------------ WhatsApp preview */

export function WaBubble({ from, to, body, time }: { from: string; to: string; body: string; time: string }) {
  const parts = body.split(/(\S+\.\S+\/\S+)/g);
  return (
    <div className="wa-prev">
      <div className="wa-hd"><span className="wa-dot"><Icon name="whatsapp" size={13} /></span>{from} · to {to}</div>
      <div className="bubble">
        {parts.map((p, i) => (i % 2 ? <span key={i} className="link">{p}</span> : p))}
        <span className="tm">{time} ✓✓</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ charts */

export function HBars({ rows, unit = '%', max }: {
  rows: { label: string; value: number; color: string; note?: string }[]; unit?: string; max?: number;
}) {
  const top = max ?? Math.max(1, ...rows.map(r => r.value));
  return (
    <div className="hbars">
      {rows.map(r => (
        <div key={r.label} title={r.note}>
          <span>{r.label}</span>
          <span className="track"><i style={{ width: `${(r.value / top) * 100}%`, background: r.color }} /></span>
          <b>{unit === '%' ? `${r.value}%` : r.note ?? r.value}</b>
        </div>
      ))}
    </div>
  );
}

/** Vertical columns with labels; values already in display units. */
export function Columns({ data, color = 'var(--accent)', format = (v: number) => String(v), height = 150 }: {
  data: { label: string; value: number; highlight?: boolean }[]; color?: string; format?: (v: number) => string; height?: number;
}) {
  const top = Math.max(1, ...data.map(d => d.value));
  return (
    <div className="cols" style={{ height }}>
      {data.map(d => (
        <div key={d.label} className={cx(d.highlight && 'hi')}>
          <em>{format(d.value)}</em>
          <i style={{ height: `${(d.value / top) * 100}%`, background: color }} />
          <span>{d.label}</span>
        </div>
      ))}
    </div>
  );
}

export function Donut({ parts, size = 132, label }: {
  parts: { value: number; color: string; label: string }[]; size?: number; label?: ReactNode;
}) {
  const total = parts.reduce((t, p) => t + p.value, 0) || 1;
  const r = 42, c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="donut" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--track)" strokeWidth="12" />
        {parts.map(p => {
          const len = (p.value / total) * c;
          const el = (
            <circle key={p.label} cx="50" cy="50" r={r} fill="none" stroke={p.color} strokeWidth="12"
              strokeDasharray={`${Math.max(0, len - 1.2)} ${c}`} strokeDashoffset={-offset} transform="rotate(-90 50 50)" />
          );
          offset += len;
          return el;
        })}
      </svg>
      {label && <div className="donut-l">{label}</div>}
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string; value?: ReactNode }[] }) {
  return (
    <ul className="legend">
      {items.map(i => <li key={i.label}><i style={{ background: i.color }} />{i.label}{i.value != null && <b>{i.value}</b>}</li>)}
    </ul>
  );
}

/* ------------------------------------------------------------------ data hook */

/** Subscribes a component to a store snapshot; re-reads on any change event. */
export function useSnapshot<T>(load: () => Promise<T>, subscribe: (fn: () => void) => () => void): T | null {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    let live = true;
    const pull = () => load().then(d => live && setData(d));
    pull();
    const off = subscribe(pull);
    return () => { live = false; off(); };
  }, [load, subscribe]);
  return data;
}

export function useSelection<T extends string>() {
  const [set, setSet] = useState<Set<T>>(new Set());
  return useMemo(() => ({
    has: (id: T) => set.has(id),
    toggle: (id: T) => setSet(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; }),
    setAll: (ids: T[], on: boolean) => setSet(s => { const n = new Set(s); ids.forEach(i => (on ? n.add(i) : n.delete(i))); return n; }),
    clear: () => setSet(new Set()),
    size: set.size,
    ids: [...set],
  }), [set]);
}
