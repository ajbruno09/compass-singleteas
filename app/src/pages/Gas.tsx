import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { errText } from '../lib/format';
import { useToast } from '../components/Toast';
import { GasStore } from './GasStore';

interface ToWeigh { code: string; location_id: number; location_name: string; tare_g: number; last_gross_g: number; weighed_today: boolean; empty_reported: boolean }

const BANK = 19;
const kg = (g: number | null | undefined, d = 2) => (g == null ? '' : (g / 1000).toFixed(d).replace(/\.?0+$/, ''));
const toG = (s: string) => Math.round((parseFloat(s) || 0) * 1000);

async function sendPhoto(code: string, f: File): Promise<string> {
  const ext = (f.name.split('.').pop() || 'jpg').toLowerCase();
  const path = `${code}/${Date.now()}.${ext}`;
  const up = await supabase.storage.from('cylinder-photos').upload(path, f, { upsert: false });
  if (up.error) throw up.error;
  return path;
}

function PhotoBtn({ file, set }: { file: File | null; set: (f: File | null) => void }) {
  return (
    <label className="gs-btn" style={{ cursor: 'pointer' }}>
      {file ? <><span style={{ color: 'var(--brand)' }}>✓</span> Photo of the scale taken. Retake</> : 'Take photo of the scale'}
      <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => set(e.target.files?.[0] ?? null)} />
    </label>
  );
}

// ---------- Closing: weigh the cylinders at your counter ----------
function WeighCard({ onDone }: { onDone?: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<ToWeigh[] | null>(null);
  const [val, setVal] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<Record<string, File | null>>({});
  const [again, setAgain] = useState<Record<string, boolean>>({});
  const [pickEmpty, setPickEmpty] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const { data } = await supabase.rpc('gas_to_weigh'); setRows((data ?? []) as ToWeigh[]); }, []);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 20000); return () => clearInterval(t); }, [load]);

  if (rows === null) return <p className="muted">Loading…</p>;
  if (!rows.length) return <div className="gs-card"><p>No gas cylinder is connected for your counter right now.</p><p className="small muted">When the Store puts a cylinder in, it will show here for weighing.</p></div>;

  const reported = rows.filter((r) => r.empty_reported);
  const live = rows.filter((r) => !r.empty_reported);
  const todo = live.filter((r) => !r.weighed_today || again[r.code]);
  const ready = todo.length > 0 && todo.every((r) => parseFloat(val[r.code]) > 0 && photo[r.code]);
  const used = todo.reduce((t, r) => t + (parseFloat(val[r.code]) > 0 ? Math.max(0, r.last_gross_g / 1000 - parseFloat(val[r.code])) : 0), 0);
  const tooHigh = todo.some((r) => parseFloat(val[r.code]) > r.last_gross_g / 1000 + 0.15);

  async function save() {
    setBusy(true);
    let total = 0;
    try {
      for (const r of todo) {
        const path = await sendPhoto(r.code, photo[r.code] as File);
        const { data, error } = await supabase.rpc('gas_weigh', { p_code: r.code, p_gross_g: toG(val[r.code]), p_photo: path, p_correction: !!again[r.code], p_note: null });
        if (error) throw error;
        total += Number(data) || 0;
      }
      setMsg(`About ${kg(total, 2) || '0'} kg of gas used since last time. Done for tonight.`);
      setVal({}); setPhoto({}); setAgain({}); await load(); onDone?.();
    } catch (e) { toast(errText(e)); await load(); } finally { setBusy(false); }
  }
  async function empty(code: string) {
    const { error } = await supabase.rpc('gas_report_empty', { p_code: code });
    if (error) { toast(errText(error)); return; }
    setPickEmpty(false); toast('Store has been told'); await load(); onDone?.();
  }

  const bank = live.some((r) => r.location_id === BANK) || reported.some((r) => r.location_id === BANK);
  return (
    <div className="gs-stack">
      <div className="gs-card">
        <div className="small muted">{bank ? 'Kitchen gas bank' : 'Your gas cylinder'}</div>
        <div className="gs-big">{bank ? 'Two cylinders connected' : rows[0].location_name}</div>
        {bank && <div className="small muted">Used by Indian, South Indian, Continental and Staff Food</div>}
      </div>
      {reported.length > 0 && (
        <div className="gs-card">
          <span className="gs-chip w">Waiting for the Store</span>
          <div className="small muted" style={{ marginTop: 6 }}>{reported.map((r) => r.code).join(', ')} {reported.length > 1 ? 'are' : 'is'} marked empty. {live.length ? `${live.map((r) => r.code).join(', ')} ${live.length > 1 ? 'are' : 'is'} still connected.` : ''} The Store will put in a new cylinder.</div>
        </div>
      )}
      {todo.length === 0 && live.length > 0 && (
        <div className="gs-card gs-done"><div className="gs-tick">✓</div><div className="gs-big">{msg ? 'Saved, thank you' : 'All weighed for tonight'}</div><div className="small muted">{msg || 'Thank you. See you tomorrow.'}</div>
          <div className="gs-rows" style={{ marginTop: 10 }}>{live.map((r) => <div key={r.code} className="gs-wr"><span><b>{r.code}</b></span><button className="gs-link" onClick={() => setAgain((a) => ({ ...a, [r.code]: true }))}>Wrong number? Weigh again</button></div>)}</div></div>
      )}
      {todo.length > 0 && (
        <div className="gs-card" style={{ display: 'grid', gap: 10 }}>
          <div className="gs-big">{todo.length > 1 ? 'Weigh both tonight' : 'Weigh it tonight'}</div>
          {todo.map((r) => (
            <div key={r.code} className="gs-slot">
              <div className="gs-sh"><b>{r.code}</b><span className="gs-chip ok">In use</span></div>
              <div className="small muted">Last weight {kg(r.last_gross_g)} kg</div>
              {again[r.code] && <div className="small" style={{ color: 'var(--bad)' }}>Already weighed tonight. Saving again is a correction and the Admin will see it.</div>}
              <input className="gs-in" inputMode="decimal" placeholder="Weight on the scale (kg)" value={val[r.code] ?? ''} onChange={(e) => setVal((v) => ({ ...v, [r.code]: e.target.value }))} />
              <PhotoBtn file={photo[r.code] ?? null} set={(f) => setPhoto((p) => ({ ...p, [r.code]: f }))} />
            </div>
          ))}
          {used > 0 && !tooHigh && <div className="gs-sum"><span className="small">Gas used since last weighing</span> <b>{used.toFixed(2)} kg</b></div>}
          {tooHigh && <div className="small" style={{ color: 'var(--bad)' }}>That is more than last time. Check the number, or tell the Store the cylinder was changed.</div>}
          <button className="gs-btn gs-p" disabled={!ready || tooHigh || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      )}
      {live.length > 0 && (pickEmpty ? (
        <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
          <div className="small muted">Which cylinder is empty?</div>
          {live.map((r) => <button key={r.code} className="gs-btn" onClick={() => void empty(r.code)}>{r.code} is empty</button>)}
          <button className="gs-btn" style={{ border: 0, color: 'var(--ink-3)' }} onClick={() => setPickEmpty(false)}>Cancel</button>
        </div>
      ) : <button className="gs-btn gs-dash" onClick={() => setPickEmpty(true)}>A cylinder is empty</button>)}
    </div>
  );
}

export function Gas() {
  const { profile } = useSession();
  const admin = profile?.role === 'owner' || profile?.role === 'manager' || profile?.role === 'store';
  return (
    <div className={'gs ' + (admin ? '' : 'phone')}>
      {admin ? <GasStore /> : <><div className="pagehead"><div><p className="label">Fuel</p><h1>Gas cylinders</h1></div></div><WeighCard /></>}
    </div>
  );
}
