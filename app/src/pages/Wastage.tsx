import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { money } from '../lib/format';
import { PeriodSwitch, periodRange, type Period } from './TeamPerformance';

interface E { id: string; at: string; who: string; counter: string; item: string; unit: string; qty: number; reason: string; value: number; photo: string | null; capture: 'scale' | 'typed' | null }
const when = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso));

const amt = (x: E) => { const q = Number(x.qty); if (x.unit === 'kg') return q < 1 ? `${Math.round(q * 1000)} g` : `${q} kg`; if (x.unit === 'L') return q < 1 ? `${Math.round(q * 1000)} ml` : `${q} L`; return `${q} ${x.unit}`; };

// Every wastage entry with its photo. Nothing here can be changed or removed.
export function Wastage() {
  const [p, setP] = useState<Period>('mtd');
  const [rows, setRows] = useState<E[] | null>(null);
  const [pic, setPic] = useState<string | null>(null);
  useEffect(() => {
    setRows(null);
    const r = periodRange(p);
    void supabase.rpc('wastage_entries', { p_from: r.from, p_to: r.to }).then(({ data }) => setRows((data as E[]) ?? []));
  }, [p]);
  async function show(path: string) {
    const { data } = await supabase.storage.from('wastage-photos').createSignedUrl(path, 600);
    setPic(data?.signedUrl ?? null);
  }
  const total = (rows ?? []).reduce((a, x) => a + Number(x.value), 0);
  const byReason = Object.entries((rows ?? []).reduce<Record<string, number>>((m, x) => { m[x.reason] = (m[x.reason] ?? 0) + Number(x.value); return m; }, {})).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <div className="pagehead">
        <div><p className="label">Performance</p><h1>Wastage</h1><p className="muted small" style={{ marginTop: 2 }}>{periodRange(p).label}. {rows ? `${rows.length} entries, ${money(total)}.` : ''}</p></div>
        <PeriodSwitch p={p} set={setP} />
      </div>
      {rows && rows.some((x) => x.capture) && <p className="muted small" style={{ margin: 0 }}>{rows.filter((x) => x.capture === 'scale').length} of {rows.filter((x) => x.capture).length} entries were weighed on the scale photo. The rest were typed.</p>}
      {byReason.length > 0 && <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{byReason.map(([r, v]) => <span key={r} className="chip off">{r} {money(v)}</span>)}</div>}
      <div className="tablewrap"><table>
        <thead><tr><th>When</th><th>Who</th><th>Item</th><th className="r">Amount</th><th>What happened</th><th className="r">Worth</th><th>Photo</th></tr></thead>
        <tbody>
          {rows === null && <tr><td colSpan={7} className="muted">Loading…</td></tr>}
          {(rows ?? []).map((x) => (
            <tr key={x.id}><td>{when(x.at)}</td><td><b>{x.who}</b><br /><span className="muted small">{x.counter}</span></td><td>{x.item}</td><td className="r num">{amt(x)}{x.capture && <><br /><span className={'chip ' + (x.capture === 'scale' ? 'done' : 'off')}>{x.capture === 'scale' ? 'Scale photo' : 'Typed'}</span></>}</td><td>{x.reason}</td><td className="r num">{money(Number(x.value))}</td>
              <td>{x.photo ? <button className="btn quiet" onClick={() => void show(x.photo!)}>View</button> : ''}</td></tr>
          ))}
          {rows && !rows.length && <tr><td colSpan={7} className="muted">Nothing logged yet.</td></tr>}
        </tbody>
      </table></div>
      <p className="muted small">Staff log wastage from their home screen. Each entry also comes off that counter's stock, so counts stay fair.</p>
      {pic && <div role="dialog" onClick={() => setPic(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', display: 'grid', placeItems: 'center', zIndex: 50 }}><img src={pic} alt="Wastage" style={{ maxWidth: '92%', maxHeight: '88%', borderRadius: 12 }} /></div>}
    </>
  );
}
