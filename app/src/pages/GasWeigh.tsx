import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { errText } from '../lib/format';
import { useToast } from '../components/Toast';
import { readScale, shrinkPhoto } from '../lib/gasPhoto';

interface ToWeigh { code: string; location_id: number; location_name: string; tare_g: number; last_gross_g: number }
interface InUse { code: string; morning_done: boolean; night_done: boolean }
interface Res { used_g: number; loss_g: number | null; left_g: number; leak: boolean; flag: boolean }

// 3 am to 3 pm is the morning weighing, 3 pm to 3 am is the night weighing (the business day ends at 3 am).
const istHour = () => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date())) % 24;
const sessionNow = (): 'morning' | 'night' => { const h = istHour(); return h >= 3 && h < 15 ? 'morning' : 'night'; };
const kg1 = (g: number) => (g / 1000).toFixed(1);

export function GasWeigh() {
  const toast = useToast();
  const [rows, setRows] = useState<ToWeigh[] | null>(null);
  const [state, setState] = useState<Record<string, InUse>>({});
  const [session, setSession] = useState<'morning' | 'night'>(sessionNow());
  const [cur, setCur] = useState<ToWeigh | null>(null);
  const [fix, setFix] = useState(false);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<{ path: string; kg: number | null; sure: boolean } | null>(null);
  const [fails, setFails] = useState(0);
  const [typed, setTyped] = useState('');
  const [res, setRes] = useState<{ row: ToWeigh; r: Res } | null>(null);
  const [msg, setMsg] = useState('');
  const [lastPath, setLastPath] = useState('');

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([supabase.rpc('gas_to_weigh'), supabase.rpc('gas_dashboard')]);
    setRows((a.data ?? []) as ToWeigh[]);
    const m: Record<string, InUse> = {};
    for (const c of ((b.data as { in_use?: InUse[] } | null)?.in_use ?? [])) m[c.code] = c;
    setState(m);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const done = (c: ToWeigh) => (session === 'morning' ? state[c.code]?.morning_done : state[c.code]?.night_done);
  const start = (c: ToWeigh, correction = false) => { setCur(c); setFix(correction); setPhoto(null); setFails(0); setTyped(''); setMsg(''); setRes(null); setLastPath(''); };

  async function onFile(f: File | undefined) {
    if (!f || !cur) return;
    setBusy(true); setMsg('');
    try {
      const b = await shrinkPhoto(f);
      const p = await readScale(cur.code, b);
      setLastPath(p.path);
      if (p.kg == null) { setFails((n) => n + 1); setPhoto(null); setMsg('The photo is not clear enough to read. Switch on the flash if it is dark, hold the phone straight above the display, and keep it steady. Or type the number below.'); }
      else setPhoto(p);
    } catch (e) { toast(errText(e)); }
    setBusy(false);
  }
  async function save(kg: number, path: string, read: number | null) {
    if (!cur) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('gas_weigh2', { p_code: cur.code, p_gross_g: Math.round(kg * 1000), p_photo: path, p_session: session, p_correction: fix, p_note: read == null ? 'Typed by hand after the photo could not be read' : null, p_read_g: read == null ? null : Math.round(read * 1000) });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    setRes({ row: cur, r: data as Res }); setCur(null); setPhoto(null); void load();
  }
  async function typedSave() {
    const v = parseFloat(typed);
    if (!(v > 0)) { toast('Type the number shown on the scale'); return; }
    if (!lastPath) { toast('Take a photo of the scale first'); return; }
    const path = lastPath;
    await save(v, path, null);
  }

  if (!rows) return <div className="phone"><p className="small muted">Loading…</p></div>;
  const title = session === 'morning' ? 'Morning weighing' : 'Night weighing';

  // ---- result
  if (res) {
    const { row, r } = res;
    return (
      <div className="phone" style={{ display: 'grid', gap: 12 }}>
        <div className="card" style={{ display: 'grid', gap: 6, textAlign: 'center' }}>
          <div style={{ fontSize: 40, color: 'var(--brand)' }}>✓</div>
          <h2 style={{ margin: 0 }}>{row.code} saved</h2>
          <p className="small muted" style={{ margin: 0 }}>{row.location_name}</p>
        </div>
        <div className="card" style={{ display: 'grid', gap: 6 }}>
          <p className="label">Gas left in this cylinder</p>
          <div style={{ font: '700 36px/40px var(--font)' }}>{kg1(r.left_g)} kg</div>
          {session === 'morning' && r.loss_g != null && <div className="row" style={{ justifyContent: 'space-between' }}><span>Lost overnight</span><b>{Math.round(Math.max(0, r.loss_g))} g</b></div>}
          {session === 'night' && <div className="row" style={{ justifyContent: 'space-between' }}><span>Gas used since the last weighing</span><b>{kg1(r.used_g)} kg</b></div>}
          {r.leak ? <div className="chip bad">Possible leak. The kitchen team and the Admin have been told.</div> : session === 'morning' && r.loss_g != null ? <div className="chip ok">No leak found</div> : null}
        </div>
        <button className="btn primary" onClick={() => setRes(null)}>Done</button>
      </div>
    );
  }

  // ---- one cylinder
  if (cur) {
    return (
      <div className="phone" style={{ display: 'grid', gap: 12 }}>
        <button className="btn" style={{ width: 'auto', justifySelf: 'start' }} onClick={() => setCur(null)}>‹ Back</button>
        <div><h2 style={{ margin: 0 }}>{cur.code}</h2><p className="small muted" style={{ margin: 0 }}>{cur.location_name} · {title}</p></div>
        {fix && <div className="chip warn">Weighing again. The Admin will see this as a correction.</div>}
        <div className="card" style={{ display: 'grid', gap: 8 }}>
          <p className="small" style={{ margin: 0 }}>Put the cylinder on the scale. Take a clear photo with the whole display in it.</p>
          <label className="btn primary" style={{ cursor: 'pointer', textAlign: 'center', opacity: busy ? 0.5 : 1 }}>
            {busy ? 'Reading the photo…' : photo || fails ? 'Take the photo again' : 'Take photo of the scale'}
            <input type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {msg && <p className="small" style={{ margin: 0, color: 'var(--warn)' }}>{msg}</p>}
          {fails >= 1 && !photo && (
            <div style={{ display: 'grid', gap: 6 }}>
              <p className="small muted" style={{ margin: 0 }}>Type the number you see on the scale. The Admin will see it was typed.</p>
              <input className="gs-in" inputMode="decimal" placeholder="Weight on the scale (kg)" value={typed} onChange={(e) => setTyped(e.target.value)} />
              <button className="btn" disabled={busy} onClick={() => void typedSave()}>Save the typed number</button>
            </div>
          )}
        </div>
        {photo && photo.kg != null && (
          <div className="mcsheetbg" onClick={(e) => { if (e.target === e.currentTarget) setPhoto(null); }}>
            <div className="mcsheet" style={{ textAlign: 'center', display: 'grid', gap: 10 }}>
              <p className="label">Check the reading</p>
              <p style={{ margin: 0 }}>Is this the number on the scale?</p>
              {!photo.sure && <p className="small" style={{ margin: 0, color: 'var(--warn)' }}>The photo was a little blurry. Look at every digit on the scale before you say yes.</p>}
              <div style={{ font: '700 44px/48px var(--font)' }}>{photo.kg.toFixed(photo.kg % 1 === 0 ? 0 : 2).replace(/(\.\d)0$/, '$1')} kg</div>
              <button className="btn primary" disabled={busy} onClick={() => void save(photo.kg as number, photo.path, photo.kg)}>Yes, that is right</button>
              <button className="btn" disabled={busy} onClick={() => { setPhoto(null); setFails((n) => n + 1); }}>No, take the photo again</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---- list
  const groups = [...new Set(rows.map((r) => r.location_name))];
  return (
    <div className="phone" style={{ display: 'grid', gap: 12 }}>
      <div><h2 style={{ margin: 0 }}>Weigh the gas</h2>
        <div className="row" style={{ gap: 6, marginTop: 6 }}>
          <button className={'btn' + (session === 'morning' ? ' primary' : '')} onClick={() => setSession('morning')}>Morning</button>
          <button className={'btn' + (session === 'night' ? ' primary' : '')} onClick={() => setSession('night')}>Night</button>
        </div>
        <p className="small muted" style={{ margin: '6px 0 0' }}>{session === 'morning' ? 'Morning weighing, before 11:00 am. It also shows what was lost overnight.' : 'Night weighing, after closing. It shows how much gas the day used.'}</p>
      </div>
      {!rows.length && <div className="card"><p className="small" style={{ margin: 0 }}>No gas cylinder is connected for you right now.</p></div>}
      {groups.map((g) => (
        <div className="card" key={g} style={{ display: 'grid', gap: 8 }}>
          <p className="label">{g}</p>
          {rows.filter((r) => r.location_name === g).map((c) => (
            <div key={c.code} style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 10, display: 'grid', gap: 4 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}><b>{c.code}</b>{done(c) ? <span className="chip ok">Weighed</span> : <span className="chip warn">To weigh</span>}</div>
              <span className="small muted">Last weight {kg1(c.last_gross_g)} kg</span>
              {done(c)
                ? <button className="btn" onClick={() => start(c, true)}>Wrong number? Weigh again</button>
                : <button className="btn primary" onClick={() => start(c)}>Weigh {c.code}</button>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
