import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

interface Cyl { code: string; location_id: number; gross_g: number | null; tare_g: number; left_g: number; issued_at: string | null; last_weigh_date: string | null; morning_done: boolean; night_done: boolean; loss_g: number | null }
interface Day { day: string; used_kg: number; loss_g: number | null; weighs: number; morning: number; night: number }
interface Dash { rate_kg_h: number; in_use: Cyl[]; spares: { code: string; gross_g: number | null; received_at: string }[]; empty: string[]; supplier: string[]; days: Day[] }

const LIMIT = 200;
const kg = (g: number, d = 1) => (g / 1000).toFixed(d);
const dayName = (d: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric' }).format(new Date(d + 'T00:00:00'));
const since = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso)) : '');

function CylRow({ c }: { c: Cyl }) {
  const never = !c.last_weigh_date;
  const low = c.location_id === 19 ? false : c.left_g <= 8000;
  return (
    <div className="lpcyl">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>{c.code}</b>
        {never ? <span className="chip warn">Not weighed yet</span> : <span className={'chip ' + (low ? 'warn' : 'ok')}>{kg(c.left_g)} kg left</span>}
      </div>
      <span className="small muted">
        {never ? 'In since ' + since(c.issued_at) + ', no weighing recorded' : `Gross ${kg(c.gross_g ?? 0)} kg`}
        {c.loss_g != null ? ` · last night loss ${Math.round(Math.max(0, c.loss_g))} g${c.loss_g > LIMIT ? ', check' : ''}` : ''}
        {c.issued_at && !never ? ' · in since ' + since(c.issued_at) : ''}
      </span>
    </div>
  );
}

export function Lpg() {
  const [d, setD] = useState<Dash | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('gas_dashboard');
    if (error) setErr(error.message); else setD(data as Dash);
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (err) return <div className="phone"><p className="small muted">You cannot see this page.</p></div>;
  if (!d) return <div className="phone"><p className="small muted">Loading…</p></div>;

  const bank = d.in_use.filter((c) => c.location_id === 19);
  const hot = d.in_use.filter((c) => c.location_id === 3);
  const weighedBank = bank.filter((c) => c.last_weigh_date);
  const left = weighedBank.reduce((a, c) => a + c.left_g, 0);
  const hours = Math.round(left / 1000 / d.rate_kg_h);
  const pct = Math.min(100, Math.round((left / 38000) * 100));
  const bankTone = !weighedBank.length ? 'warn' : left <= 5000 ? 'bad' : left <= 25000 ? 'warn' : 'ok';

  return (
    <div className="lpg phone" style={{ display: 'grid', gap: 12, maxWidth: 560, margin: '0 auto' }}>
      <div><h2 style={{ margin: 0 }}>LPG today</h2><p className="small muted" style={{ margin: 0 }}>From the last weighings. Kitchen cooks 10:00 am to 11:30 pm.</p></div>

      <div className="card" style={{ display: 'grid', gap: 4, borderColor: d.spares.length === 0 ? 'var(--bad)' : undefined }}>
        <div className="row" style={{ justifyContent: 'space-between' }}><b>Full cylinders in the store</b><span className={'chip ' + (d.spares.length === 0 ? 'bad' : d.spares.length === 1 ? 'warn' : 'ok')}>{d.spares.length === 0 ? '0 spare' : d.spares.length + ' spare'}</span></div>
        <div style={{ font: '700 38px/42px var(--font)', color: d.spares.length === 0 ? 'var(--bad)' : 'var(--ink)' }}>{d.spares.length}</div>
        {d.spares.length === 0
          ? <p className="small" style={{ margin: 0 }}>If the bank runs out, there is nothing to change to. Place the cylinder indent today.</p>
          : d.spares.map((s) => <div key={s.code} className="row" style={{ justifyContent: 'space-between' }}><b>{s.code}</b><span className="small muted">{s.gross_g ? kg(s.gross_g) + ' kg · ' : ''}in store since {since(s.received_at)}</span></div>)}
      </div>

      <div className="hsec">Kitchen gas bank</div>
      <div className="card" style={{ display: 'grid', gap: 8 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}><span>Gas left, {bank.length === 1 ? 'one cylinder' : 'both cylinders'}</span><b>{weighedBank.length ? kg(left) + ' kg' : 'Not weighed'}</b></div>
        <div className="lpgauge"><i className={bankTone} style={{ width: pct + '%' }} /></div>
        <p className="small muted" style={{ margin: 0 }}>{weighedBank.length ? `About ${hours} cooking hours at ${d.rate_kg_h} kg an hour. Warning at 25 kg, urgent below 5 kg.` : 'No weighing has been recorded since the cylinders went in.'}</p>
        {bank.map((c) => <CylRow key={c.code} c={c} />)}
        {!bank.length && <p className="small muted" style={{ margin: 0 }}>No cylinder is connected.</p>}
      </div>

      <div className="hsec">Hot Brew (its own cylinder)</div>
      <div className="card" style={{ display: 'grid', gap: 8 }}>
        {hot.map((c) => <CylRow key={c.code} c={c} />)}
        {!hot.length && <p className="small muted" style={{ margin: 0 }}>No cylinder is connected.</p>}
      </div>

      <div className="hsec">Days, side by side</div>
      <div className="card" style={{ overflowX: 'auto' }}>
        <table className="lptable"><thead><tr><th>Day</th><th>Used</th><th>Night loss</th><th></th></tr></thead>
          <tbody>{d.days.map((x, i) => {
            const missed = i > 0 && x.weighs === 0;
            const chk = (x.loss_g ?? 0) > LIMIT;
            return <tr key={x.day}><td>{i === 0 ? 'Today' : dayName(x.day)}</td><td>{x.weighs ? Number(x.used_kg).toFixed(1) + ' kg' : '–'}</td><td>{x.loss_g == null ? '–' : Math.round(Math.max(0, x.loss_g)) + ' g'}</td>
              <td>{missed ? <span className="chip bad">Missed</span> : chk ? <span className="chip warn">Check</span> : x.weighs ? <span className="chip ok">OK</span> : <span className="chip">Waiting</span>}</td></tr>;
          })}</tbody></table>
      </div>

      <div className="hsec">Other cylinders</div>
      <div className="card" style={{ display: 'grid', gap: 4 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}><span>Empty, waiting for the supplier</span><b>{d.empty.length}</b></div>
        <p className="small muted" style={{ margin: 0 }}>{d.empty.join(', ') || 'None'}</p>
        <div className="row" style={{ justifyContent: 'space-between', marginTop: 6 }}><span>With the supplier</span><b>{d.supplier.length}</b></div>
        <p className="small muted" style={{ margin: 0 }}>{d.supplier.join(', ') || 'None'}</p>
      </div>
    </div>
  );
}
