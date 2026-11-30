// Small SVG charts for the light dashboard. They measure their box, so the
// text stays crisp at any size (no stretched viewBox).

import { Fragment, useEffect, useRef, useState } from 'react';

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e!.contentRect.width), h: Math.round(e!.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

const path = (pts: [number, number][]) => 'M' + pts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('L');

export function Spark({ values, color, width = 110, height = 40 }: { values: number[]; color: string; width?: number; height?: number }) {
  if (values.length < 2) return <svg width={width} height={height} />;
  const min = Math.min(...values), max = Math.max(...values);
  const pts = values.map((v, i) => [i / (values.length - 1) * width, height - 4 - (v - min) / (max - min || 1) * (height - 8)] as [number, number]);
  return (
    <svg width={width} height={height} className="spark" aria-hidden>
      <path d={`${path(pts)}L${width},${height}L0,${height}Z`} fill={color} opacity={0.1} />
      <path d={path(pts)} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
    </svg>
  );
}

/** Area line with labelled x axis and a few gridlines; the last point is labelled. */
export function LineArea({ points, color = '#0B4FC4', unit = '', lastLabel }: {
  points: { label: string; value: number }[]; color?: string; unit?: string; lastLabel?: string;
}) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const values = points.map(p => p.value);
  const lo = Math.min(...values), hi = Math.max(...values);
  const step = niceStep((hi - lo) / 3 || 1);
  const min = Math.floor(lo / step) * step - (lo % step === 0 ? step : 0), max = Math.ceil(hi / step) * step;
  const pad = { l: 36, r: 24, t: 22, b: 22 };
  const x = (i: number) => pad.l + i / Math.max(1, points.length - 1) * (w - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min || 1)) * (h - pad.t - pad.b);
  const pts = points.map((p, i) => [x(i), y(p.value)] as [number, number]);
  const ticks: number[] = [];
  for (let v = min; v <= max + 1e-9; v += step) ticks.push(v);
  const gid = `g${color.replace('#', '')}`;
  return (
    <div ref={ref} className="chart-box">
      {w > 0 && h > 0 && (
        <svg width={w} height={h}>
          <defs><linearGradient id={gid} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".2" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
          {ticks.map(t => (
            <g key={t}>
              <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke="#EEF2F7" />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize={10} fill="#94A3B8">{t}{unit}</text>
            </g>
          ))}
          <path d={`${path(pts)}L${x(points.length - 1)},${y(min)}L${x(0)},${y(min)}Z`} fill={`url(#${gid})`} />
          <path d={path(pts)} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" />
          {pts.map((p, i) => (
            <g key={i}>
              <circle cx={p[0]} cy={p[1]} r={i === pts.length - 1 ? 5 : 3.5} fill="#fff" stroke={color} strokeWidth={2} />
              <text x={p[0]} y={h - 6} textAnchor="middle" fontSize={11} fill="#64748B">{points[i]!.label}</text>
            </g>
          ))}
          {lastLabel && pts.length > 0 && (
            <text x={pts.at(-1)![0] - 8} y={pts.at(-1)![1] - 10} textAnchor="end" fontSize={12} fontWeight={700} fill="#0F172A">{lastLabel}</text>
          )}
        </svg>
      )}
    </div>
  );
}

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/** Check-ins per hour: grey bars for a usual day, blue bars for today, current hour highlighted. */
export function HourBars({ usual, today, from = 5, to = 21, nowHour }: {
  usual: number[]; today: number[]; from?: number; to?: number; nowHour?: number;
}) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const max = Math.max(1, ...hours.map(hr => Math.max(usual[hr] ?? 0, today[hr] ?? 0))) * 1.1;
  const pad = { l: 6, r: 6, t: 6, b: 20 };
  const bw = (w - pad.l - pad.r) / hours.length;
  const bh = (v: number) => v / max * (h - pad.t - pad.b);
  return (
    <div ref={ref} className="chart-box">
      {w > 0 && h > 0 && (
        <svg width={w} height={h}>
          {hours.map((hr, i) => {
            const x0 = pad.l + i * bw;
            const u = usual[hr] ?? 0, t = today[hr] ?? 0;
            const showToday = nowHour === undefined || hr <= nowHour;
            return (
              <g key={hr}>
                <title>{`${label(hr)}: ${t} today, about ${Math.round(u)} usually`}</title>
                <rect x={x0 + bw * 0.12} y={h - pad.b - bh(u)} width={bw * 0.76} height={bh(u)} rx={3} fill="#E2E8F0" />
                {showToday && t > 0 && <rect x={x0 + bw * 0.28} y={h - pad.b - bh(t)} width={bw * 0.44} height={bh(t)} rx={2.5} fill={hr === nowHour ? '#12B5D6' : '#0B4FC4'} />}
                {i % 2 === 0 && <text x={x0 + bw / 2} y={h - 5} textAnchor="middle" fontSize={10} fill="#94A3B8">{label(hr)}</text>}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

const label = (hr: number) => `${hr % 12 || 12}${hr < 12 ? 'a' : 'p'}`;

/** Stacked columns (one per month), 2px gaps between segments, hover shows the split. Values in display units. */
export function StackedColumns({ data, series, format }: {
  data: { label: string; values: number[]; highlight?: boolean }[];
  series: { label: string; color: string }[];
  format: (v: number) => string;
}) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const totals = data.map(d => d.values.reduce((a, b) => a + b, 0));
  const step = niceStep(Math.max(1, ...totals) / 3);
  const max = Math.ceil(Math.max(1, ...totals) / step) * step;
  const pad = { l: 44, r: 8, t: 18, b: 22 };
  const cw = (w - pad.l - pad.r) / Math.max(1, data.length);
  const bw = Math.min(56, cw * 0.56);
  const y = (v: number) => pad.t + (1 - v / max) * (h - pad.t - pad.b);
  const ticks: number[] = [];
  for (let v = 0; v <= max + 1e-9; v += step) ticks.push(v);
  return (
    <div ref={ref} className="chart-box" onMouseLeave={() => setHover(null)}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h}>
          {ticks.map(t => (
            <g key={t}>
              <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke="#EEF2F7" />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize={10} fill="#94A3B8">{format(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = pad.l + i * cw + cw / 2;
            let acc = 0;
            return (
              <g key={d.label} onMouseEnter={() => setHover(i)} opacity={hover === null || hover === i ? 1 : 0.55}>
                <rect x={pad.l + i * cw} y={pad.t} width={cw} height={h - pad.t - pad.b} fill="transparent" />
                {d.values.map((v, s) => {
                  if (v <= 0) return null;
                  const y0 = y(acc), y1 = y(acc + v);
                  acc += v;
                  const top = d.values.slice(s + 1).every(x => x <= 0);
                  const hgt = Math.max(0, y0 - y1 - (s > 0 ? 2 : 0));
                  return top
                    ? <path key={s} d={`M${cx - bw / 2},${y1 + hgt}V${y1 + 4}Q${cx - bw / 2},${y1} ${cx - bw / 2 + 4},${y1}H${cx + bw / 2 - 4}Q${cx + bw / 2},${y1} ${cx + bw / 2},${y1 + 4}V${y1 + hgt}Z`} fill={series[s]!.color} />
                    : <rect key={s} x={cx - bw / 2} y={y1} width={bw} height={hgt} fill={series[s]!.color} />;
                })}
                <text x={cx} y={y(totals[i]!) - 6} textAnchor="middle" fontSize={11} fontWeight={d.highlight ? 700 : 500} fill={d.highlight ? '#0F172A' : '#64748B'}>{format(totals[i]!)}</text>
                <text x={cx} y={h - 6} textAnchor="middle" fontSize={11} fontWeight={d.highlight ? 700 : 400} fill={d.highlight ? '#0F172A' : '#64748B'}>{d.label}</text>
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && w > 0 && (
        <div className="viz-tip" style={{ left: Math.min(w - 198, pad.l + hover * cw + cw / 2 + bw / 2 + 8), top: pad.t }}>
          <b>{data[hover]!.label}</b>
          {series.map((s, i) => <span key={s.label}><i style={{ background: s.color }} />{s.label}<em>{format(data[hover]!.values[i]!)}</em></span>)}
          <span className="tot">Total<em>{format(totals[hover]!)}</em></span>
        </div>
      )}
    </div>
  );
}

/** Weekday x hour grid, one blue (light to dark) for how many came in on average. */
export function Heatmap({ rows, cols, values, format }: {
  rows: string[]; cols: string[]; values: number[][]; format: (r: number, c: number, v: number) => string;
}) {
  const max = Math.max(1, ...values.flat());
  const ramp = ['#EEF4FC', '#CFE0F7', '#A3C3EE', '#6E9DE0', '#3C76CF', '#1A55B0', '#0B3C8C'];
  const color = (v: number) => (v <= 0 ? '#F5F7FA' : ramp[Math.min(ramp.length - 1, Math.floor(v / max * (ramp.length - 1) + 0.5))]!);
  return (
    <div className="heat" style={{ gridTemplateColumns: `36px repeat(${cols.length}, minmax(0, 1fr))` }}>
      <span />
      {cols.map((c, i) => <span key={i} className="hx">{i % 2 === 0 ? c : ''}</span>)}
      {rows.map((r, ri) => (
        <Fragment key={r}>
          <span className="hy">{r}</span>
          {cols.map((_, ci) => <i key={ci} style={{ background: color(values[ri]![ci]!) }} title={format(ri, ci, values[ri]![ci]!)} />)}
        </Fragment>
      ))}
      <div className="heat-key"><span>Quiet</span>{ramp.map(c => <i key={c} style={{ background: c }} />)}<span>Busy</span></div>
    </div>
  );
}
