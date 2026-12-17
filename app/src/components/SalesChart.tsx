import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { RUN } from '../lib/runcost';
import '../sc.css';

// Owner dashboard: sales against break even. Built from the approved mock. Opens on the current month every time.
interface Raw { fixed: number; days: { d: string; a: number }[]; loc: { d: string; l: number; a: number }[]; cakes: { d: string; p: number }[] }
interface Pt { s: string; v: number | null; be: number; covered: boolean }
interface MPt { s: string; label: string; tot: number; n: number; v: number | null; be: number; partial: boolean }
interface Counter { id: number; name: string }

const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MF = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MAIN: [string, string][] = [['South Indian', 'South Indian'], ['Indian', 'Indian'], ['Snacks', 'Snacks Frozen'], ['Tandoor', 'Tandoor'], ['Continental', 'Continental'], ['Chinese', 'Chinese'], ['Hot Brew', 'Hot Brew'], ['Cold Beverages', 'Cold Beverages']];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dt = (s: string) => new Date(s + 'T00:00:00');
const add = (s: string, n: number) => { const d = dt(s); d.setDate(d.getDate() + n); return iso(d); };
const fmt = (s: string) => `${dt(s).getDate()} ${MN[dt(s).getMonth()]}`;
const dim = (s: string) => new Date(dt(s).getFullYear(), dt(s).getMonth() + 1, 0).getDate();
const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
const kfmt = (n: number) => { const a = Math.abs(n), sg = n < 0 ? '−' : ''; return sg + (a >= 100000 ? '₹' + (a / 100000).toFixed(a >= 1000000 ? 1 : 2).replace(/\.?0+$/, '') + 'L' : a >= 1000 ? '₹' + (a / 1000).toFixed(a >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k' : '₹' + Math.round(a)); };
const istToday = () => { const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })); return iso(d); };
const RUN_PCT = RUN.food + RUN.gas + RUN.pack;

export function SalesChart({ counters, compact }: { counters: Counter[]; compact?: boolean }) {
  const [raw, setRaw] = useState<Raw | null>(null);
  const [err, setErr] = useState('');
  const [ctr, setCtr] = useState('all');
  const [per, setPer] = useState('cur');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [view, setView] = useState<'day' | 'run'>(compact ? 'run' : 'day');
  const [showWk, setShowWk] = useState(false);
  const [mode, setMode] = useState<'chart' | 'table'>('chart');
  const [cmpOn, setCmpOn] = useState(false);
  const [hov, setHov] = useState<number | null>(null);
  const [narrow, setNarrow] = useState(typeof window !== 'undefined' && window.innerWidth < 620);
  useEffect(() => { const f = () => setNarrow(window.innerWidth < 620); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  useEffect(() => { void supabase.rpc('sales_chart').then(({ data, error }) => { if (error) { setErr(error.message); return; } setRaw(data as Raw); }); }, []);

  // everything that comes from the data
  const M = useMemo(() => {
    if (!raw || !raw.days.length) return null;
    const today = istToday();
    const first = raw.days[0].d;
    const last = raw.days[raw.days.length - 1].d;
    const allMap = new Map(raw.days.map((x) => [x.d, Number(x.a)]));
    const locMap = new Map<number, Map<string, number>>();
    for (const r of raw.loc) { const m = locMap.get(r.l) ?? new Map<string, number>(); m.set(r.d, Number(r.a)); locMap.set(r.l, m); }
    const salesByMonth = new Map<string, number>(), cakesByMonth = new Map<string, number>();
    for (const [d, a] of allMap) salesByMonth.set(d.slice(0, 7), (salesByMonth.get(d.slice(0, 7)) ?? 0) + a);
    for (const c of raw.cakes) cakesByMonth.set(c.d.slice(0, 7), (cakesByMonth.get(c.d.slice(0, 7)) ?? 0) + Number(c.p));
    const cmOf = (ym: string) => { const s = salesByMonth.get(ym) ?? 0; const cp = s > 0 ? ((cakesByMonth.get(ym) ?? 0) * 0.7 / s) * 100 : 0; return 1 - (RUN_PCT + cp) / 100; };
    const beDay = (s: string) => Number(raw.fixed) / cmOf(s.slice(0, 7)) / dim(s);
    const val = (c: string, s: string): number | null => {
      if (s < first || s > last) return null;
      const v = c === 'all' ? allMap.get(s) : locMap.get(Number(c))?.get(s);
      return v != null && v > 0 ? v : null;
    };
    return { today, first, last, val, beDay, cmOf, fixed: Number(raw.fixed), allVal: (s: string) => val('all', s) };
  }, [raw]);

  const opts = useMemo(() => {
    if (!M) return [] as { v: string; t: string; off?: boolean }[];
    const cur = M.today.slice(0, 7);
    const o: { v: string; t: string; off?: boolean }[] = [{ v: 'cur', t: `This month (${MF[Number(cur.slice(5))]})` }, { v: 'd7', t: 'Last 7 days' }, { v: 'd30', t: 'Last 30 days' }];
    let y = Number(cur.slice(0, 4)), m = Number(cur.slice(5)); const fm = M.first.slice(0, 7);
    let offN = 0;
    for (let i = 0; i < 8; i++) {
      m -= 1; if (m === 0) { m = 12; y -= 1; }
      const key = `${y}-${String(m).padStart(2, '0')}`; const off = key < fm;
      if (off) { if (offN >= 2) break; offN++; }
      o.push({ v: 'm:' + key, t: `${MF[m]} ${y}${off ? ' (no data)' : ''}`, off });
    }
    o.push({ v: 'ytd', t: 'Year to date, by month' }, { v: 'custom', t: 'Pick dates…' });
    return o;
  }, [M]);
  const ctrOpts = useMemo(() => [{ v: 'all', t: 'All counters' }, ...MAIN.flatMap(([label, name]) => { const c = counters.find((x) => x.name === name); return c ? [{ v: String(c.id), t: label }] : []; })], [counters]);

  const model = useMemo(() => {
    if (!M) return null;
    const { first, last, val, beDay, today } = M;
    const mk = (from_: string, to_: string): Pt[] => { const a: Pt[] = []; for (let s = from_; s <= to_; s = add(s, 1)) a.push({ s, v: val(ctr, s), be: beDay(s), covered: s >= first && s <= last }); return a; };
    let pts: Pt[] = [], cmp: Pt[] | null = null, title = '', ytd = false, month: string | null = null, mpts: MPt[] = [], daysAll: Pt[] = [];
    const curKey = today.slice(0, 7);
    if (per === 'cur' || per.startsWith('m:')) {
      const key = per === 'cur' ? curKey : per.slice(2); const y = Number(key.slice(0, 4)), m = Number(key.slice(5));
      const f = `${key}-01`; pts = mk(f, add(f, dim(f) - 1)); month = key;
      const pm = m === 1 ? [y - 1, 12] : [y, m - 1]; const pf = `${pm[0]}-${String(pm[1]).padStart(2, '0')}-01`; cmp = mk(pf, add(pf, dim(pf) - 1));
      title = `${MF[m]} ${y}`;
    } else if (per === 'd7' || per === 'd30') {
      const n = per === 'd7' ? 7 : 30; pts = mk(add(last, -(n - 1)), last); cmp = mk(add(last, -(2 * n - 1)), add(last, -n)); title = `the last ${n} days`;
    } else if (per === 'custom') {
      let f = from || add(last, -14), t = to || last; if (f > t) { const x = f; f = t; t = x; }
      pts = mk(f, t); const n = pts.length; cmp = mk(add(f, -n), add(f, -1)); title = `${fmt(f)} to ${fmt(t)}`;
    } else {
      ytd = true; title = 'year to date'; const yr = curKey.slice(0, 4);
      daysAll = mk(first > `${yr}-01-01` ? first : `${yr}-01-01`, last);
      for (let m = 0; m < 12; m++) {
        const f = `${yr}-${String(m + 1).padStart(2, '0')}-01`; const ds = daysAll.filter((p) => p.s.slice(0, 7) === f.slice(0, 7)); const live = ds.filter((p) => p.v != null);
        const tot = live.reduce((a, p) => a + (p.v as number), 0);
        mpts.push({ s: f, label: MN[m], tot, n: live.length, v: live.length ? tot / live.length : null, be: beDay(f), partial: f.slice(0, 7) === curKey });
      }
    }
    return { pts, cmp, title, ytd, month, mpts, daysAll, curKey };
  }, [M, ctr, per, from, to]);

  if (err) return <div className="sc sc-card"><div className="sc-empty">The sales chart could not load: {err}</div></div>;
  if (!M || !model) return raw ? <div className="sc sc-card"><div className="sc-empty">Sales will show here once the first day's POS report is in.</div></div> : null;

  const { pts, cmp, title, ytd, month, mpts, daysAll, curKey } = model;
  const isAll = ctr === 'all';
  const ctrName = ctrOpts.find((x) => x.v === ctr)?.t ?? 'All counters';
  const days: Pt[] = ytd ? daysAll : pts;
  const liveD = days.filter((p) => p.v != null) as (Pt & { v: number })[];
  let lastIdx = -1; days.forEach((p, i) => { if (p.v != null) lastIdx = i; });
  const seen = lastIdx >= 0 ? days.slice(0, lastIdx + 1).filter((p) => p.covered) : [];
  const tot = liveD.reduce((a, p) => a + p.v, 0), nd = liveD.length;
  const beSum = seen.reduce((a, p) => a + p.be, 0), gap = tot - beSum, above = liveD.filter((p) => p.v >= p.be).length;
  const canCmp = !ytd && !!cmp && cmp.some((x) => x.v != null);
  const showC = cmpOn && canCmp;
  const runV = view === 'run' && !ytd;
  const shareOf = () => { const a = days.reduce((x, p) => x + (M.allVal(p.s) ?? 0), 0); return a > 0 ? tot / a * 100 : 0; };

  const pickPer = (v: string) => { setPer(v); setHov(null); if (v === 'custom' && !from) { setFrom(add(M.last, -14)); setTo(M.last); } };

  // header numbers
  let pillCls = 'neu', pillTxt = '', proj = '';
  if (nd > 0) {
    if (isAll) {
      pillCls = gap >= 0 ? 'good' : 'bad'; pillTxt = (gap >= 0 ? '▲ Ahead of break even by ' : '▼ Behind break even by ') + kfmt(Math.abs(gap));
      if (!ytd && month === curKey && month === M.last.slice(0, 7)) { const p = tot + tot / nd * (dim(`${curKey}-01`) - lastIdx - 1); proj = `At this pace ${MF[Number(curKey.slice(5))]} ends near <b>${kfmt(p)}</b>, against <b>${kfmt(M.fixed / M.cmOf(curKey))}</b> needed.`; }
      else proj = `${above} of ${nd} trading days covered their share of costs.`;
    } else { pillTxt = `${shareOf().toFixed(1)}% of cafe sales`; proj = 'Break even is worked out for the whole cafe. Pick All counters to see it.'; }
  }
  // versus before
  let vsTxt: React.ReactNode = <span className="mut">—</span>, vsSub = '';
  if (!ytd && cmp && nd > 0) {
    const cov: number[] = []; for (let i = 0; i <= lastIdx; i++) if (cmp[i] && cmp[i].covered) cov.push(i);
    const cs = cov.reduce((a, i) => a + (cmp[i].v ?? 0), 0), cur = cov.reduce((a, i) => a + (pts[i].v ?? 0), 0);
    if (nd < 5) { vsTxt = <span className="mut">New</span>; vsSub = 'needs 5 trading days'; }
    else if (cov.length < 5) vsSub = 'not enough earlier data';
    else if (cs > 0) { const p = (cur - cs) / cs * 100; vsTxt = <span className={p >= 0 ? 'up' : 'dn'}>{p >= 0 ? '▲' : '▼'} {Math.abs(p).toFixed(0)}%</span>; vsSub = `same days, since ${fmt(M.first)}`; }
    else vsSub = 'no earlier data';
  }
  const best = liveD.reduce((a, p) => (p.v > a.v ? p : a), liveD[0]);
  const kp: { l: string; v: React.ReactNode; s: string; meter?: number }[] = nd === 0 ? [] : isAll ? [
    { l: 'Average a day', v: inr(tot / nd), s: 'Break even needs ' + kfmt(beSum / Math.max(seen.length, 1)) },
    { l: 'Days above break even', v: `${above} of ${nd}`, s: Math.round(above / nd * 100) + '% of trading days', meter: above / nd * 100 },
    { l: 'Break even to date', v: kfmt(beSum), s: `for ${seen.length} days` },
    { l: 'Versus before', v: vsTxt, s: vsSub }] : [
    { l: 'Average a day', v: inr(tot / nd), s: 'trading days only' },
    { l: 'Share of cafe sales', v: shareOf().toFixed(1) + '%', s: 'of all counters' },
    { l: 'Best day', v: fmt(best.s), s: inr(best.v) },
    { l: 'Versus before', v: vsTxt, s: vsSub }];

  // chart series
  const W = narrow ? 400 : compact ? 700 : 760, H = narrow ? 300 : compact ? 245 : 320, L = 50, R = 16, T = 20, B = 34;
  let ser: (number | null)[] = [], beSer: number[] | null = null, cmpSer: (number | null)[] | null = null, projSer: (number | null)[] | null = null;
  const n = ytd ? mpts.length : pts.length;
  if (ytd) { ser = mpts.map((p) => p.v); beSer = isAll ? mpts.map((p) => p.be) : null; }
  else if (runV) {
    let a = 0, b = 0; ser = pts.map((p) => { a += p.v ?? 0; return !p.covered ? null : a; }); beSer = isAll ? pts.map((p) => (b += p.be)) : null;
    if (showC && cmp) { let z = 0; cmpSer = cmp.map((p) => (z += p.v ?? 0)); }
    if (month === curKey && month === M.last.slice(0, 7) && nd > 0) { const avg = tot / nd; let a2 = ser[lastIdx] as number; projSer = pts.map((_, i) => (i < lastIdx ? null : i === lastIdx ? a2 : (a2 += avg))); }
  } else { ser = pts.map((p) => p.v); beSer = isAll ? pts.map((p) => p.be) : null; if (showC && cmp) cmpSer = cmp.map((p) => p.v); }
  const all = [...ser, ...(beSer ?? []), ...(cmpSer ?? []), ...(projSer ?? [])].filter((v): v is number => v != null);
  const raw_ = (all.length ? Math.max(...all) : 1) * 1.08, e10 = Math.pow(10, Math.floor(Math.log10(raw_ / 4))), f_ = raw_ / 4 / e10;
  const stp = (f_ <= 1.5 ? 1 : f_ <= 3 ? 2 : f_ <= 6 ? 5 : 10) * e10, nt = Math.ceil(raw_ / stp), mx = stp * nt;
  const xs = (i: number) => (ytd ? L + (i + 0.5) * (W - L - R) / n : L + i * (W - L - R) / Math.max(n - 1, 1));
  const ys = (v: number) => T + (H - T - B) * (1 - v / mx);
  const path = (a: (number | null)[]) => { let d = '', pen = false; a.forEach((v, i) => { if (v == null) return; d += (pen ? 'L' : 'M') + xs(i).toFixed(1) + ' ' + ys(v).toFixed(1); pen = true; }); return d; };
  const lp = ser.map((v, i) => ({ v, i })).filter((o): o is { v: number; i: number } => o.v != null);
  const dense = n > 20 && !ytd;
  const step = n > 20 ? Math.ceil(n / (narrow ? 5 : 8)) : 1;
  const labelOf = (i: number) => (ytd ? mpts[i].label : month ? String(dt(pts[i].s).getDate()) : fmt(pts[i].s));
  const endPt = lp[lp.length - 1];

  const onMove = (e: React.MouseEvent<SVGRectElement> | React.TouchEvent<SVGRectElement>) => {
    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const cx = 'touches' in e ? e.touches[0].clientX : e.clientX; const x = (cx - r.left) / r.width * W;
    let bi = 0, bd = 1e9; for (let i = 0; i < n; i++) { const d = Math.abs(xs(i) - x); if (d < bd) { bd = d; bi = i; } } setHov(bi);
  };
  const tip = (i: number): React.ReactNode => {
    if (ytd) { const p = mpts[i]; return <><b>{MF[i + 1]} {curKey.slice(0, 4)}</b><br />{p.v == null ? 'No data' : <>{inr(p.v)} per open day<br /><span className="m">{inr(p.tot)} in {p.n} days{p.partial ? ', in progress' : ''}</span></>}{isAll && p.v != null && <><br /><span className="m">Break even {inr(p.be)} a day</span></>}</>; }
    const p = pts[i];
    if (runV) { const sv = ser[i], bv = beSer ? beSer[i] : null; return <><b>{WD[dt(p.s).getDay()]} {fmt(p.s)}</b><br />{sv == null ? '—' : <>Running total {inr(sv)}{bv != null && <><br /><span className="m">Break even path {inr(bv)}</span><br />{sv >= bv ? <span className="g">▲ Ahead by {inr(sv - bv)}</span> : <span className="r">▼ Behind by {inr(bv - sv)}</span>}</>}</>}</>; }
    return <><b>{WD[dt(p.s).getDay()]} {fmt(p.s)}</b><br />{p.v == null ? (!p.covered ? 'Before sales data began' : p.s > M.last ? 'Not closed yet' : 'Closed or no sales') : inr(p.v)}
      {isAll && p.v != null && <><br /><span className="m">Break even {inr(p.be)}</span><br />{p.v >= p.be ? <span className="g">▲ Above by {inr(p.v - p.be)}</span> : <span className="r">▼ Below by {inr(p.be - p.v)}</span>}</>}
      {showC && cmp && cmp[i] && <><br /><span className="m">Period before: {cmp[i].v == null ? 'no data' : inr(cmp[i].v as number)}</span></>}</>;
  };

  // weekdays
  const wkOk = !ytd && liveD.length >= 7;
  const wk = (() => {
    if (!wkOk) return null;
    const sums = Array(7).fill(0) as number[], cnt = Array(7).fill(0) as number[]; liveD.forEach((p) => { const w = dt(p.s).getDay(); sums[w] += p.v; cnt[w]++; });
    const avg = sums.map((v, i) => (cnt[i] ? v / cnt[i] : null)); const beA = liveD.reduce((a, p) => a + p.be, 0) / liveD.length;
    const mxw = Math.max(...avg.filter((v): v is number => v != null), isAll ? beA : 0) * 1.12; const order = [1, 2, 3, 4, 5, 6, 0];
    const bestW = order.reduce<number | null>((a, w) => (avg[w] != null && (a == null || (avg[w] as number) > (avg[a] as number)) ? w : a), null);
    return { avg, cnt, beA, mxw, order, bestW };
  })();

  const hs = hov != null && hov < n ? hov : null;
  const lx = hs != null ? (xs(hs) / W) * 100 : 0;

  return (
    <div className={compact ? 'card sc sc-compact' : 'sc sc-card'}>
      <div className="sc-row">
        <div>{compact ? <h2>Sales against break even</h2> : <h1>Sales against break even</h1>}<div className="sc-sub">{ctrName} · {compact ? title : 'net sales before tax'}</div></div>
        <div className="sc-ctl">
          <select aria-label="Counter" value={ctr} onChange={(e) => { setCtr(e.target.value); setHov(null); }}>{ctrOpts.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}</select>
          <select aria-label="Period" value={per} onChange={(e) => pickPer(e.target.value)}>{opts.map((o) => <option key={o.v} value={o.v} disabled={o.off}>{o.t}</option>)}</select>
          <div className="sc-seg"><button className={mode === 'chart' ? 'on' : ''} onClick={() => setMode('chart')}>Chart</button><button className={mode === 'table' ? 'on' : ''} onClick={() => setMode('table')}>Table</button></div>
        </div>
      </div>
      {per === 'custom' && <div className="sc-custom">From <input type="date" value={from} min={M.first} max={M.today} onChange={(e) => setFrom(e.target.value)} /> to <input type="date" value={to} min={M.first} max={M.today} onChange={(e) => setTo(e.target.value)} /></div>}
      {nd === 0 ? <div className="sc-empty">No sales loaded for this period.</div> : <>
        {compact ? <div className="sc-line"><span className={'sc-pill ' + pillCls}>{pillTxt}</span><span className="sc-hs" dangerouslySetInnerHTML={{ __html: proj }} /></div> : <>
        <div className="sc-hero">
          <div><div className="sc-hl">Net sales, {title}</div><div className="sc-big">{inr(tot)}</div><div className="sc-hs">{nd} trading {nd === 1 ? 'day' : 'days'}</div></div>
          <div className="sc-hr"><span className={'sc-pill ' + pillCls}>{pillTxt}</span><div className="sc-hs" dangerouslySetInnerHTML={{ __html: proj }} /></div>
        </div>
        <div className="sc-kpis">{kp.map((a) => <div className="sc-kp" key={a.l}><div className="l">{a.l}</div><div className="v">{a.v}</div><div className="s">{a.s}</div>{a.meter != null && <div className="sc-meter" aria-hidden="true"><i style={{ width: a.meter + '%' }} /></div>}</div>)}</div>
        </>}
        {mode === 'chart' ? <>
          <div className="sc-tb">
            <div className="sc-seg"><button className={view === 'day' ? 'on' : ''} onClick={() => setView('day')}>Day by day</button><button className={view === 'run' ? 'on' : ''} disabled={ytd} onClick={() => setView('run')}>Running total</button></div>
            <div className="sc-ctl">{compact && wk && <button className="sc-link" onClick={() => setShowWk(!showWk)}>{showWk ? 'Hide weekdays' : 'Weekdays'}</button>}<label className={'sc-tog' + (canCmp ? '' : ' off')}><input type="checkbox" disabled={!canCmp} checked={showC} onChange={(e) => setCmpOn(e.target.checked)} /> Compare with the period before</label></div>
          </div>
          <div className="sc-cw">
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Sales chart, ${ctrName}, ${title}`}>
              {Array.from({ length: nt + 1 }, (_, g) => <g key={g}><line x1={L} x2={W - R} y1={ys(stp * g)} y2={ys(stp * g)} style={{ stroke: 'var(--sc-hair)' }} strokeWidth={1} /><text x={L - 10} y={ys(stp * g) + 4} textAnchor="end">{kfmt(stp * g)}</text></g>)}
              {Array.from({ length: n }, (_, i) => (i % step === 0 || i === n - 1) ? <text key={i} x={xs(i)} y={H - 12} textAnchor="middle">{labelOf(i)}</text> : null)}
              {cmpSer && <path d={path(cmpSer)} fill="none" style={{ stroke: 'var(--sc-ink3)' }} strokeWidth={2} strokeDasharray="5 4" strokeLinejoin="round" />}
              {!ytd && lp.length > 1 && <path d={`${path(ser)} L${xs(lp[lp.length - 1].i)} ${ys(0)} L${xs(lp[0].i)} ${ys(0)} Z`} style={{ fill: 'var(--sc-s10)' }} />}
              {beSer && <><path d={path(beSer)} fill="none" style={{ stroke: 'var(--sc-ink2)' }} strokeWidth={1.5} strokeDasharray="6 4" />
                {!runV && <text x={W - R} y={ys(beSer[beSer.length - 1]) - 8} textAnchor="end" style={{ fill: 'var(--sc-ink)' }}>{'Break even ' + kfmt(beSer[beSer.length - 1]) + ' a day'}</text>}</>}
              {projSer && <path d={path(projSer)} fill="none" style={{ stroke: 'var(--sc-s)' }} strokeWidth={2} strokeDasharray="1 5" strokeLinecap="round" />}
              <path d={path(ser)} fill="none" style={{ stroke: 'var(--sc-s)' }} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {lp.map((o) => {
                const bev = beSer ? beSer[o.i] : null; const below = isAll && bev != null && o.v < bev && !runV; const isEnd = o.i === endPt.i;
                if ((dense && !below && !isEnd) || (runV && !isEnd)) return null;
                const r = ytd ? 6 : dense ? 4 : 5;
                return <g key={o.i}><circle cx={xs(o.i)} cy={ys(o.v)} r={r + 2} style={{ fill: 'var(--sc-surface)' }} />{below ? <circle cx={xs(o.i)} cy={ys(o.v)} r={r} style={{ fill: 'var(--sc-surface)', stroke: 'var(--sc-bad)' }} strokeWidth={2} /> : <circle cx={xs(o.i)} cy={ys(o.v)} r={r} style={{ fill: 'var(--sc-s)' }} />}</g>;
              })}
              {endPt && !ytd && (runV ? <text x={xs(endPt.i)} y={ys(endPt.v) + 22} textAnchor={xs(endPt.i) > W - R - 60 ? 'end' : 'middle'} style={{ fill: 'var(--sc-ink)', fontWeight: 600 }}>{kfmt(endPt.v)}</text> : xs(endPt.i) < W - R - 60 ? <text x={xs(endPt.i) + 13} y={ys(endPt.v) + 4} style={{ fill: 'var(--sc-ink)', fontWeight: 600 }}>{kfmt(endPt.v)}</text> : <text x={xs(endPt.i)} y={ys(endPt.v) - 14} textAnchor="end" style={{ fill: 'var(--sc-ink)', fontWeight: 600 }}>{kfmt(endPt.v)}</text>)}
              {ytd && lp.map((o) => <text key={'v' + o.i} x={xs(o.i)} y={ys(o.v) - 14} textAnchor="middle" style={{ fill: 'var(--sc-ink)', fontWeight: 600 }}>{kfmt(o.v)}</text>)}
              {!ytd && !runV && pts.map((p, i) => (p.v == null && p.covered && p.s <= M.last) ? <text key={'x' + i} x={xs(i)} y={ys(0) - 5} textAnchor="middle" style={{ fill: 'var(--sc-ink3)', fontSize: 11 }}>×</text> : null)}
              {hs != null && <line x1={xs(hs)} x2={xs(hs)} y1={T} y2={H - B} style={{ stroke: 'var(--sc-ink3)' }} strokeWidth={1} strokeOpacity={0.6} />}
              <rect x={L} y={0} width={W - L - R} height={H} fill="transparent" onMouseMove={onMove} onTouchStart={onMove} onTouchMove={onMove} onMouseLeave={() => setHov(null)} />
            </svg>
            {hs != null && <div className="sc-tip" style={lx > 62 ? { right: (100 - lx) + '%', marginRight: 12 } : { left: lx + '%', marginLeft: 12 }}>{tip(hs)}</div>}
          </div>
          <div className="sc-key">
            {isAll && !runV && !ytd && <><span><i className="sc-kd" />At or above break even</span><span><i className="sc-kd h" />Below break even</span></>}
            {runV && beSer && <span><i className="sc-kl b" />Break even path, {kfmt(beSer[beSer.length - 1])} by month end</span>}
            {projSer && <span><i className="sc-kl" />At this pace</span>}
            {cmpSer && <span><i className="sc-kl c" />Period before</span>}
            {!ytd && !runV && <span>× Closed day</span>}
            <span className="mut">Food cost line: coming soon</span>
            {ytd && <span className="mut">The current month is still in progress</span>}
          </div>
          {wk && (!compact || showWk) && <div className="sc-wk">
            <h3>Which weekdays carry the cafe</h3>
            <div className="sc-sub">Average {isAll ? 'net sales' : ctrName + ' sales'} by weekday in this period. Best weekday: <b style={{ color: 'var(--sc-ink)' }}>{wk.bestW != null ? WD[wk.bestW] : '—'}</b>.</div>
            <div className="sc-wkg">{wk.order.map((w) => { const a = wk.avg[w]; return a == null ? <div className="sc-wkc" key={w}><div className="sc-wkb" /><b>—</b>{WD[w]}</div> : <div className="sc-wkc" key={w}><div className="sc-wkb"><i className={isAll && a < wk.beA ? 'low' : ''} style={{ height: a / wk.mxw * 100 + '%' }} />{isAll && <u style={{ bottom: wk.beA / wk.mxw * 100 + '%' }} />}</div><b>{kfmt(a)}</b>{WD[w]}<small>{wk.cnt[w]} {wk.cnt[w] === 1 ? 'day' : 'days'}</small></div>; })}</div>
            {isAll && <div className="sc-wkn"><span><s />At or above break even</span><span><s className="l" />Below break even</span><span>Dashed line: break even {kfmt(wk.beA)} a day</span></div>}
          </div>}
        </> : <div className="sc-tw"><table className="t"><tbody>
          {ytd ? <><tr><th>Month</th><th>Average per open day</th><th>Net sales</th><th>Open days</th>{isAll && <th>Break even a day</th>}</tr>
            {mpts.filter((p) => p.v != null).map((p) => <tr key={p.s}><td>{MF[dt(p.s).getMonth() + 1]}{p.partial ? ' (so far)' : ''}</td><td>{inr(p.v as number)}</td><td>{inr(p.tot)}</td><td>{p.n}</td>{isAll && <td>{inr(p.be)}</td>}</tr>)}</>
            : <><tr><th>Date</th><th>Net sales</th>{isAll && <><th>Break even</th><th>Difference</th></>}</tr>
              {pts.filter((p) => p.covered).map((p) => <tr key={p.s}><td>{WD[dt(p.s).getDay()]} {fmt(p.s)}</td><td>{p.v == null ? <span className="mut">Closed</span> : inr(p.v)}</td>{isAll && <><td>{inr(p.be)}</td><td className={p.v == null || p.v < p.be ? 'dn' : 'up'}>{p.v == null ? '−' + inr(p.be) : (p.v >= p.be ? '+' : '−') + inr(Math.abs(p.v - p.be))}</td></>}</tr>)}</>}
        </tbody></table></div>}
      </>}
      {!compact && <details><summary>How break even is worked out</summary>
        <table><tbody>
          <tr><td>Fixed costs a month: salaries, staff living, rent, power, water and the rest, from Monthly costs</td><td>{inr(M.fixed)}</td></tr>
          <tr><td>Running costs as a share of sales: food {RUN.food}% (assumed), gas {RUN.gas}%, packaging {RUN.pack}%, plus Cakes By M's 70%</td><td>{((1 - M.cmOf(curKey)) * 100).toFixed(1)}%</td></tr>
          <tr><td>Break even a month: fixed costs ÷ what is left of each sale ({(M.cmOf(curKey) * 100).toFixed(1)}%)</td><td>{inr(M.fixed / M.cmOf(curKey))}</td></tr>
          <tr><td>Break even a day, spread over every day of the month</td><td>{inr(M.beDay(`${curKey}-01`))} ({dim(`${curKey}-01`)} days)</td></tr>
        </tbody></table>
        <p style={{ margin: '10px 0 0', lineHeight: 1.5 }}>A day above the line paid its share of the month's costs. Closed days still carry their share of rent and salaries. Food cost is an assumption until recipes feed in, so the line will move when real food cost arrives. Earlier months use today's monthly costs.</p>
      </details>}
    </div>
  );
}
