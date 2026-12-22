import { useEffect, useState } from 'react';
import { money } from '../lib/format';

interface Props { counters: string; asOf?: string; dayMine: number; dayShare: number; monthMine: number; monthShare: number }
const ARC = Math.PI * 120;
const when = (d: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(d + 'T00:00:00'));

// Half dial: this person's counters as a share of the whole cafe's sales. Figures are for the last closed day (no live POS feed).
export function SalesGauge({ counters, asOf, dayMine, dayShare, monthMine, monthShare }: Props) {
  const [mode, setMode] = useState<'d' | 'm'>('d');
  const [ready, setReady] = useState(false);
  useEffect(() => { const t = setTimeout(() => setReady(true), 50); return () => clearTimeout(t); }, []);
  const share = mode === 'd' ? dayShare : monthShare;
  const mine = mode === 'd' ? dayMine : monthMine;
  const scale = Math.max(30, Math.ceil((Math.max(dayShare, monthShare) + 5) / 10) * 10);
  const f = ready ? Math.min(1, share / scale) : 0;
  const usual = Math.min(1, monthShare / scale);
  const ok = mode === 'm' || share >= monthShare;
  const total = share > 0 ? mine / (share / 100) : 0;
  const dayLabel = asOf ? when(asOf) : 'Last day';
  return (
    <div className="card" style={{ display: 'grid', gap: 4 }}>
      <p className="label">Sales of {counters || 'your counters'}</p>
      <div className="row" style={{ gap: 6, margin: '4px 0' }}>
        <button className={'btn' + (mode === 'd' ? ' primary' : '')} onClick={() => setMode('d')}>{dayLabel}</button>
        <button className={'btn' + (mode === 'm' ? ' primary' : '')} onClick={() => setMode('m')}>This month</button>
      </div>
      <svg viewBox="0 0 300 168" style={{ width: '100%', maxWidth: 290, margin: '0 auto', display: 'block' }} role="img" aria-label={`Your counters brought in ${share}% of the cafe's sales`}>
        <path d="M 30 150 A 120 120 0 0 1 270 150" fill="none" stroke="#E5E9E7" strokeWidth="22" strokeLinecap="round" />
        <path d="M 30 150 A 120 120 0 0 1 270 150" fill="none" stroke={ok ? '#1B6A4D' : '#9A4A06'} strokeWidth="22" strokeLinecap="round"
          style={{ strokeDasharray: ARC, strokeDashoffset: ARC * (1 - f), transition: 'stroke-dashoffset .9s cubic-bezier(.2,.8,.2,1)' }} />
        {mode === 'd' && monthShare > 0 && (
          <g transform={`rotate(${-90 + 180 * usual} 150 150)`}><line x1="150" y1="14" x2="150" y2="42" stroke="#17211C" strokeWidth="3" strokeLinecap="round" /></g>
        )}
        <g style={{ transformOrigin: '150px 150px', transform: `rotate(${-90 + 180 * f}deg)`, transition: 'transform .9s cubic-bezier(.2,.8,.2,1)' }}>
          <line x1="150" y1="150" x2="150" y2="48" stroke="#17211C" strokeWidth="3" strokeLinecap="round" /><circle cx="150" cy="150" r="7" fill="#17211C" />
        </g>
        <text x="30" y="167" textAnchor="middle" fontSize="11" fill="#6E7A75">0%</text>
        <text x="270" y="167" textAnchor="middle" fontSize="11" fill="#6E7A75">{scale}%</text>
      </svg>
      <div style={{ textAlign: 'center', marginTop: -6 }}>
        <b className="num" style={{ font: '500 26px/30px var(--font)' }}>{money(mine)}</b>
        <div className="small muted">{mode === 'd' ? `On ${dayLabel}` : 'This month so far'}{total > 0 ? `, of ${money(total)} cafe sales` : ''}</div>
        <div style={{ fontWeight: 700, color: 'var(--brand)', fontSize: 18, marginTop: 4 }}>{share}% of the cafe</div>
      </div>
      <p className="small muted row" style={{ justifyContent: 'space-between', margin: '2px 0 0' }}><span>Needle: share of cafe sales</span>{mode === 'd' && <span>Black tick: your usual</span>}</p>
      <p className="small" style={{ margin: '4px 0 0' }}>
        Your counters brought in {Math.round(share)} of every ₹100 the cafe sold{mode === 'd' ? (share >= monthShare ? `, better than your usual ${Math.round(monthShare)}.` : `. Your usual is ${Math.round(monthShare)}.`) : '.'}
      </p>
    </div>
  );
}
