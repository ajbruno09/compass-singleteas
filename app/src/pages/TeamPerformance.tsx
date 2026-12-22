import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useToast } from '../components/Toast';
import { errText } from '../lib/format';

export interface Perf {
  id: string; name: string; sub: string; sales: number; located: number; food: number; food_pct: number | null;
  on_time: number; late: number; missed: number; timely_pct: number | null;
  counts: number; counts_late: number; count_lines: number; count_acc_pct: number | null; wastage?: number; wastage_n?: number; wastage_pct?: number | null;
}
const rs = (n: number) => 'Rs ' + Math.round(n).toLocaleString('en-IN');
const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
export type Period = 'mtd' | '7' | '30';

export function periodRange(p: Period): { from: string; to: string; label: string } {
  const now = new Date(); const to = ymd(new Date(now.getTime() - 3 * 3600000));
  if (p === 'mtd') return { from: to.slice(0, 8) + '01', to, label: 'This month so far' };
  const days = p === '7' ? 7 : 30;
  return { from: ymd(new Date(new Date(to + 'T00:00:00+05:30').getTime() - (days - 1) * 86400000)), to, label: `Last ${days} days` };
}
export function usePerf(p: Period) {
  const [rows, setRows] = useState<Perf[] | null>(null);
  const toast = useToast();
  const load = useCallback(async () => {
    const r = periodRange(p);
    const { data, error } = await supabase.rpc('team_performance', { p_from: r.from, p_to: r.to });
    if (error) { toast(errText(error)); setRows([]); return; }
    setRows((data as Perf[]) ?? []);
  }, [p, toast]);
  useEffect(() => { void load(); }, [load]);
  return rows;
}
// Colour only where there is something to act on.
export const toneFood = (v: number | null) => (v == null ? undefined : v > 45 ? 'var(--bad, #B42335)' : v > 38 ? '#B26A00' : undefined);
export const toneGood = (v: number | null) => (v == null ? undefined : v < 70 ? 'var(--bad, #B42335)' : v < 90 ? '#B26A00' : undefined);

export function PeriodSwitch({ p, set }: { p: Period; set: (p: Period) => void }) {
  return <div className="seg">{([['mtd', 'This month'], ['7', '7 days'], ['30', '30 days']] as [Period, string][]).map(([k, l]) => <button key={k} aria-pressed={p === k} onClick={() => set(k)}>{l}</button>)}</div>;
}

// Everyone who brings in revenue, side by side. Staff see only themselves (the server decides).
export function TeamPerformance() {
  const [p, setP] = useState<Period>('mtd');
  const rows = usePerf(p);
  const r = periodRange(p);
  const total = (rows ?? []).reduce((a, x) => a + x.sales, 0);
  return (
    <>
      <div className="pagehead">
        <div><p className="label">Performance</p><h1>Team performance</h1><p className="muted small" style={{ marginTop: 2 }}>{r.label}. Each person with sales credit, side by side.</p></div>
        <PeriodSwitch p={p} set={setP} />
      </div>
      <div className="tablewrap"><table>
        <thead><tr><th>Person</th><th className="r">Sales credited</th><th className="r">Share</th><th className="r">Food cost %</th><th className="r">Indents on time</th><th className="r">Late</th><th className="r">Missed</th><th className="r">Counts done</th><th className="r">Count accuracy</th><th className="r">Wastage</th></tr></thead>
        <tbody>
          {rows === null && <tr><td colSpan={10} className="muted">Loading…</td></tr>}
          {(rows ?? []).map((x) => (
            <tr key={x.id}>
              <td><b>{x.name}</b><br /><span className="muted small">{x.sub}</span></td>
              <td className="r num">{rs(x.sales)}</td>
              <td className="r num">{total > 0 ? Math.round((100 * x.sales) / total) + '%' : ''}</td>
              <td className="r num" style={{ color: toneFood(x.food_pct), fontWeight: toneFood(x.food_pct) ? 600 : undefined }}>{x.food_pct == null ? '' : x.food_pct + '%'}</td>
              <td className="r num" style={{ color: toneGood(x.timely_pct), fontWeight: toneGood(x.timely_pct) ? 600 : undefined }}>{x.timely_pct == null ? '' : x.timely_pct + '%'}</td>
              <td className="r num">{x.late || ''}</td>
              <td className="r num" style={{ color: x.missed ? 'var(--bad, #B42335)' : undefined, fontWeight: x.missed ? 600 : undefined }}>{x.missed || ''}</td>
              <td className="r num">{x.counts}{x.counts_late ? <span className="muted small"> ({x.counts_late} late)</span> : null}</td>
              <td className="r num" style={{ color: toneGood(x.count_acc_pct), fontWeight: toneGood(x.count_acc_pct) ? 600 : undefined }}>{x.count_acc_pct == null ? '' : x.count_acc_pct + '%'}</td>
              <td className="r num">{x.wastage ? <>{rs(x.wastage)}<br /><span className="muted small">{x.wastage_pct == null ? '' : x.wastage_pct + '% of sales'}</span></> : ''}</td>
            </tr>
          ))}
          {rows && !rows.length && <tr><td colSpan={10} className="muted">Nobody has sales credit yet. Set it on the Sales credit page.</td></tr>}
        </tbody>
      </table></div>
      <p className="muted small">Sales are the dishes credited to each person (combos are split by parts). Food cost % is food issued to their counters against those sales, an estimate, and food with no price counts as zero. Indents and counts are for the counters each person works at, so shared counters show for everyone on them. Count accuracy is the share of counted items within 5% of what the system expected. Wastage is what the person logged on their phone, at the item's last cost.</p>
    </>
  );
}
