import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { money } from '../lib/format';
import { Icon } from './Icon';
import { PeriodSwitch, periodRange, usePerf, type Period } from '../pages/TeamPerformance';

interface Ctr { loc: number; name: string; sales: number; food_pct: number | null; ind_ok: number; ind_total: number }
const TARGET = 35;
const foodTone = (v: number) => (v > 42 ? 'bad' : v > 35 ? 'warn' : 'ok');
const goodTone = (v: number) => (v < 70 ? 'bad' : v < 90 ? 'warn' : 'ok');
const toneColor = { bad: 'var(--bad)', warn: 'var(--warn)', ok: 'var(--ok)' } as const;

// The My Compass boxes on the counter home: pace, food cost, penalty and bonus (coming), plus the person's own record.
export function MyRecord() {
  const [per, setPer] = useState<Period>('mtd');
  const [sheet, setSheet] = useState<'' | 'pace' | 'food' | 'indent' | 'count'>('');
  const perf = usePerf(per);
  const me = perf && perf[0];
  const [ctr, setCtr] = useState<Ctr[]>([]);
  useEffect(() => {
    const r = periodRange(per);
    void supabase.rpc('my_counter_record', { p_from: r.from, p_to: r.to }).then(({ data }) => setCtr((data as Ctr[]) ?? []));
  }, [per]);
  // Month figures are what the home shows. The sheet has the switch.
  const [home, setHome] = useState<typeof me>(null);
  useEffect(() => { if (per === 'mtd' && me) setHome(me); }, [per, me]);
  const h = home ?? me;
  if (!h) return null;
  const food = h.food_pct;
  const foodBoxTone = food == null ? undefined : toneColor[foodTone(food)];
  const soon = (icon: string, title: string) => (
    <div className="soonbox" style={{ padding: '10px 8px' }}><div style={{ color: 'var(--brand)', display: 'grid', placeItems: 'center', marginBottom: 2 }}><Icon name={icon} size={22} stroke={1.6} /></div><b style={{ fontWeight: 500, fontSize: 13 }}>{title}</b><div className="small muted">Coming soon</div></div>
  );
  const sel = me ?? h;
  return (
    <>
      <div className="mcsoon">
        <button className="mcbox" onClick={() => { setPer('mtd'); setSheet('pace'); }}><span style={{ color: 'var(--brand)' }}><Icon name="target" size={22} stroke={1.6} /></span><b>Your pace this month</b><span className="mcv num">{money(h.sales)}</span><span className="small muted">credited to you</span></button>
        {soon('coin', 'Your bonus')}
        <button className="mcbox" onClick={() => { setPer('mtd'); setSheet('food'); }}><span style={{ color: 'var(--brand)' }}><Icon name="trenddown" size={22} stroke={1.6} /></span><b>Food cost</b><span className="mcv num" style={{ color: foodBoxTone }}>{food == null ? '' : food + '%'}</span><span className="small muted">of sales · target {TARGET}%</span></button>
        {soon('alert', 'Penalty')}
      </div>

      <div className="card" style={{ display: 'grid', gap: 2 }}>
        <p className="label" style={{ marginBottom: 4 }}>My record this month</p>
        <button className="mcrow" onClick={() => { setPer('mtd'); setSheet('indent'); }}><span>Indents sent on time<br /><span className="small muted">{h.on_time} of {h.on_time + h.late + h.missed} days</span></span><b style={{ color: h.timely_pct == null ? undefined : toneColor[goodTone(h.timely_pct)] }}>{h.timely_pct == null ? '' : h.timely_pct + '%'}</b></button>
        <button className="mcrow" onClick={() => { setPer('mtd'); setSheet('count'); }}><span>Stock counts that matched<br /><span className="small muted">{h.counts} counts done{h.counts_late ? `, ${h.counts_late} late` : ''}</span></span><b style={{ color: h.count_acc_pct == null ? undefined : toneColor[goodTone(h.count_acc_pct)] }}>{h.count_acc_pct == null ? '' : h.count_acc_pct + '%'}</b></button>
      </div>

      {sheet && (
        <div className="mcsheetbg" onClick={(e) => { if (e.target === e.currentTarget) setSheet(''); }}>
          <div className="mcsheet" role="dialog" aria-modal="true">
            <div className="row" style={{ justifyContent: 'space-between' }}><b style={{ fontSize: 17 }}>{{ pace: 'Your pace', food: 'Food cost', indent: 'Indents', count: 'Stock counts' }[sheet]}</b><button className="btn secondary" onClick={() => setSheet('')}>Close</button></div>
            <PeriodSwitch p={per} set={setPer} />
            {sheet === 'pace' && <>
              <div><p className="label">Credited to you, {periodRange(per).label.toLowerCase()}</p><p style={{ font: '600 30px/34px var(--font)' }} className="num">{money(sel.sales)}</p></div>
              <p className="small muted">These are the dishes counted to you. Combos are shared by parts: gravies to the Indian chef, parotta and dosa to the South Indian chef, roti and naan to the Tandoor chef.</p>
              <p className="small muted">Your target will show here once it is set.</p></>}
            {sheet === 'food' && <>
              <div><p className="label">Food cost, as a share of your sales</p>
                <p style={{ font: '600 30px/34px var(--font)', color: sel.food_pct == null ? undefined : toneColor[foodTone(sel.food_pct)] }} className="num">{sel.food_pct == null ? '' : sel.food_pct + '%'}</p></div>
              <div style={{ height: 10, borderRadius: 6, background: 'var(--sunken)', position: 'relative', overflow: 'hidden' }}>
                <i style={{ display: 'block', height: '100%', width: Math.min(100, sel.food_pct ?? 0) + '%', background: sel.food_pct == null ? 'var(--brand)' : toneColor[foodTone(sel.food_pct)] }} />
                <u style={{ position: 'absolute', left: TARGET + '%', top: 0, bottom: 0, width: 2, background: 'var(--ink)' }} /></div>
              <p className="small muted">Target: {TARGET}% or less (the line on the bar).</p>
              <div>{ctr.filter((c) => c.food_pct != null).map((c) => <div key={c.loc} className="mcrow" style={{ cursor: 'default' }}><span>{c.name}</span><b style={{ color: toneColor[foodTone(c.food_pct as number)] }}>{c.food_pct}%</b></div>)}</div>
              <p className="small muted">Food left over at closing counts as used, so ordering more than you need raises this number. It is an estimate, and food with no price counts as zero.</p></>}
            {sheet === 'indent' && <>
              <div><p className="label">Sent on time</p><p style={{ font: '600 30px/34px var(--font)', color: sel.timely_pct == null ? undefined : toneColor[goodTone(sel.timely_pct)] }} className="num">{sel.timely_pct == null ? '' : sel.timely_pct + '%'}</p><p className="small muted">{sel.on_time} of {sel.on_time + sel.late + sel.missed} days. {sel.late} late, {sel.missed} missed.</p></div>
              <div><p className="label" style={{ marginBottom: 4 }}>By counter</p>{ctr.filter((c) => c.ind_total > 0).map((c) => <div key={c.loc} className="mcrow" style={{ cursor: 'default' }}><span>{c.name}</span><b style={{ color: toneColor[goodTone((100 * c.ind_ok) / c.ind_total)] }}>{c.ind_ok} of {c.ind_total}</b></div>)}</div>
              <p className="small muted">A late indent means the store cannot get your things ready for the morning.</p></>}
            {sheet === 'count' && <>
              <div><p className="label">Counts that matched</p><p style={{ font: '600 30px/34px var(--font)', color: sel.count_acc_pct == null ? undefined : toneColor[goodTone(sel.count_acc_pct)] }} className="num">{sel.count_acc_pct == null ? '' : sel.count_acc_pct + '%'}</p>
                <p className="small muted">{sel.counts} counts done{sel.counts_late ? `, ${sel.counts_late} late` : ''}. A count matches when it is within 5% of what the system expected.</p></div>
              <p className="small muted">When counts do not match we cannot tell what was wasted or taken, and the next indent comes out wrong. Count kg items in kg, not grams.</p></>}
          </div>
        </div>
      )}
    </>
  );
}
