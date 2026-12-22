import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { errText } from '../lib/format';
import { useToast } from '../components/Toast';
import { readScale, readStamp, shrinkPhoto } from '../lib/gasPhoto';

interface Home {
  full: { code: string; stamped_g: number | null; scale_g: number | null; short_g: number | null; at: string }[];
  empty: string[];
  in_use: { code: string; loc: number; left_g: number; tare_g: number; weighed: string | null }[];
  today: string[];
}
interface Rep { limits: { limit_one_pct?: number; limit_avg_pct?: number; supplier?: string }; rows: { code: string; stamped_g: number; scale_g: number; at: string }[] }
type View = 'home' | 'recv' | 'empties' | 'issue' | 'back' | 'report' | 'done';

const BANK = 19;
const HOT = 3;
const clean = (s: string) => s.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
const kg = (g: number | null | undefined, d = 2) => (g == null ? '' : (g / 1000).toFixed(d));
const placeName = (id: number) => (id === BANK ? 'the kitchen gas bank' : id === HOT ? 'Hot Brew' : 'the counter');

// ---------- Sheet (popup from the bottom) ----------
function Sheet({ children, onClose }: { children: React.ReactNode; onClose?: () => void }) {
  return <div className="mcsheetbg" onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}><div className="mcsheet">{children}</div></div>;
}

// ---------- Reading the scale: photo, "is this right?", typing only after 3 unclear photos ----------
function ScaleReader({ code, onRead, hint }: { code: string; onRead: (r: { kg: number; path: string; typed: boolean }) => void; hint?: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [fails, setFails] = useState(0);
  const [msg, setMsg] = useState('');
  const [ask, setAsk] = useState<{ kg: number; path: string } | null>(null);
  const [lastPath, setLastPath] = useState('');
  const [typed, setTyped] = useState('');
  async function onFile(f: File | undefined) {
    if (!f) return;
    setBusy(true); setMsg('');
    try {
      const p = await readScale(code, await shrinkPhoto(f));
      setLastPath(p.path);
      if (p.kg == null) { setFails((n) => n + 1); setMsg('The photo is not clear enough to read. Hold the phone steady, get the whole display in the picture, and take it again.'); }
      else setAsk({ kg: p.kg, path: p.path });
    } catch (e) { toast(errText(e)); }
    setBusy(false);
  }
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {hint && <p className="small muted" style={{ margin: 0 }}>{hint}</p>}
      <label className="gs-btn gs-p" style={{ cursor: 'pointer', opacity: busy ? 0.5 : 1 }}>
        {busy ? 'Reading the photo…' : fails ? 'Take the photo again' : 'Take photo of the scale'}
        <input type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {msg && <p className="small" style={{ margin: 0, color: 'var(--warn)' }}>{msg}</p>}
      {fails >= 3 && lastPath && (
        <div style={{ display: 'grid', gap: 6 }}>
          <p className="small muted" style={{ margin: 0 }}>The photo could not be read {fails} times. You can type the weight you see on the scale. The Admin will see it was typed.</p>
          <input className="gs-in" inputMode="decimal" placeholder="Weight on the scale (kg)" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <button className="gs-btn" disabled={!(parseFloat(typed) > 0)} onClick={() => onRead({ kg: parseFloat(typed), path: lastPath, typed: true })}>Use the typed weight</button>
        </div>
      )}
      {ask && (
        <Sheet onClose={() => setAsk(null)}>
          <p className="label">Check the reading</p>
          <p style={{ margin: 0 }}>Is this the number on the scale?</p>
          <div style={{ font: '700 36px/40px var(--font)' }}>{ask.kg.toFixed(2)} kg</div>
          <button className="gs-btn gs-p" onClick={() => { const a = ask; setAsk(null); onRead({ kg: a.kg, path: a.path, typed: false }); }}>Yes, that is right</button>
          <button className="gs-btn" onClick={() => setAsk(null)}>No, take the photo again</button>
        </Sheet>
      )}
    </div>
  );
}

const Back = ({ go }: { go: (v: View) => void }) => <button className="gs-link" style={{ justifySelf: 'start' }} onClick={() => go('home')}>‹ Back</button>;
const Head = ({ t, s }: { t: string; s?: string }) => <div><h2 style={{ margin: 0, fontSize: 18 }}>{t}</h2>{s && <p className="small muted" style={{ margin: 0 }}>{s}</p>}</div>;
const Note = ({ tone, children }: { tone: 'i' | 'w' | 'b' | 'g'; children: React.ReactNode }) => {
  const c = { i: ['var(--info-bg)', 'var(--info)'], w: ['var(--warn-bg)', 'var(--warn)'], b: ['var(--bad-bg)', 'var(--bad)'], g: ['var(--ok-bg)', 'var(--brand)'] }[tone];
  return <div className="small" style={{ background: c[0], color: c[1], borderRadius: 10, padding: '8px 10px' }}>{children}</div>;
};

// ---------- Receive a full cylinder ----------
function Receive({ home, go, done }: { home: Home; go: (v: View) => void; done: (l: string[]) => void }) {
  const toast = useToast();
  const [step, setStep] = useState<1 | '1m' | 2>(1);
  const [code, setCode] = useState('');
  const [gross, setGross] = useState('');
  const [how, setHow] = useState<'read' | 'type'>('type');
  const [stampPath, setStampPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<null | { ok: boolean; code?: string; gross?: number }>(null);
  const [scale, setScale] = useState<{ kg: number; path: string; typed: boolean } | null>(null);
  const dup = !!code && home.in_use.some((c) => c.code === code);
  const g = parseFloat(gross);
  const bad = g > 0 && (g < 19.5 || g > 45);
  const ok = !!code && g > 19 && !bad && !dup;

  async function onStamp(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    try {
      const p = await readStamp(await shrinkPhoto(f));
      setStampPath(p.path);
      setAsk(p.code && p.gross ? { ok: true, code: p.code, gross: p.gross } : { ok: false });
    } catch (e) { toast(errText(e)); }
    setBusy(false);
  }
  const typeIt = () => { setHow('type'); setStep('1m'); setAsk(null); };

  async function save() {
    if (!scale) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('gas_receive3', { p_code: code, p_stamped_g: Math.round(g * 1000), p_scale_g: Math.round(scale.kg * 1000), p_stamp_photo: stampPath || null, p_scale_photo: scale.path, p_stamp_typed: how === 'type', p_scale_typed: scale.typed });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    const r = data as { short_g: number; pct: number; over: boolean };
    done([`${code} is in the store as a full cylinder.`, r.short_g > 0 ? `Shortfall ${Math.round(r.short_g)} g added to the supplier report.` : 'No shortfall.', r.over ? 'It is over the limit. J has been told.' : `${home.today.length + 1} full received today. Next: give ${home.today.length + 1} empties to the supplier.`]);
  }

  if (step === 1) return (
    <>
      <Back go={go} />
      <Head t="Receive a full cylinder" s="Step 1 of 2. The stamp on the cylinder." />
      <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
        <p className="small" style={{ margin: 0 }}>Take a close photo of the top of the cylinder, with the code and the gross weight in it.</p>
        <label className="gs-btn gs-p" style={{ cursor: 'pointer', opacity: busy ? 0.5 : 1 }}>
          {busy ? 'Reading the stamp…' : 'Take photo of the stamp'}
          <input type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={(e) => { void onStamp(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        <button className="gs-btn" onClick={typeIt}>Type it myself</button>
      </div>
      {ask && (ask.ok ? (
        <Sheet onClose={() => setAsk(null)}>
          <p className="label">Check the stamp</p>
          <p style={{ margin: 0 }}>Is this right?</p>
          <div className="gs-card" style={{ textAlign: 'left' }}>Code: <b>{ask.code}</b><br />Gross weight: <b>{ask.gross} kg</b></div>
          <button className="gs-btn gs-p" onClick={() => { setCode(ask.code!); setGross(String(ask.gross)); setHow('read'); setStep('1m'); setAsk(null); }}>Yes, that is right</button>
          <button className="gs-btn" onClick={typeIt}>No, let me type it</button>
          <button className="gs-btn" onClick={() => setAsk(null)}>Take the photo again</button>
        </Sheet>
      ) : (
        <Sheet onClose={() => setAsk(null)}>
          <p className="label">Could not read the stamp</p>
          <p style={{ margin: 0 }}>The stamp may be faded or scratched, so another photo may not help. You can take the photo again, or type the code and the gross weight yourself.</p>
          <button className="gs-btn" onClick={() => setAsk(null)}>Take the photo again</button>
          <button className="gs-btn gs-p" onClick={typeIt}>Type it myself</button>
        </Sheet>
      ))}
    </>
  );

  if (step === '1m') return (
    <>
      <Back go={go} />
      <Head t="Receive a full cylinder" s={`Step 1 of 2. ${how === 'read' ? 'Check what the camera read. Fix anything that is wrong.' : 'Type what is stamped on the cylinder.'}`} />
      <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
        <label className="gs-l">Cylinder code (no spaces)</label>
        <input className="gs-in" value={code} onChange={(e) => setCode(clean(e.target.value))} placeholder="A30" autoCapitalize="characters" autoComplete="off" />
        <label className="gs-l">Gross weight stamped on it (kg)</label>
        <input className="gs-in" inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} placeholder="38.3" />
        {dup && <Note tone="b">{code} is already connected in the kitchen or Hot Brew. Check the code.</Note>}
        {!dup && bad && <Note tone="w">That gross weight looks wrong. A full cylinder is about 38 kg. Check the number.</Note>}
        <button className="gs-btn gs-p" disabled={!ok} onClick={() => setStep(2)}>Next, weigh it</button>
        <p className="small muted" style={{ margin: 0 }}>Next stays locked until the code and the gross weight are filled. The empty weight is worked out for you, gross weight minus 19 kg.</p>
      </div>
    </>
  );

  const sh = scale ? Math.max(0, Math.round(g * 1000 - scale.kg * 1000)) : 0;
  const pc = sh / 190;
  const tone = pc > 1 ? 'b' : pc > 0.5 ? 'w' : 'g';
  return (
    <>
      <button className="gs-link" style={{ justifySelf: 'start' }} onClick={() => { setScale(null); setStep('1m'); }}>‹ Back</button>
      <Head t={code} s="Step 2 of 2. Weigh it on our scale." />
      <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}><span>Stamped gross</span><b>{g.toFixed(1)} kg</b></div>
        <div className="row" style={{ justifyContent: 'space-between' }}><span>Empty weight, worked out</span><b>{(g - 19).toFixed(1)} kg</b></div>
        {!scale ? <ScaleReader code={code} onRead={setScale} /> : <div className="row" style={{ justifyContent: 'space-between' }}><span>Scale shows</span><b>{scale.kg.toFixed(2)} kg{scale.typed ? ' (typed)' : ''}</b></div>}
      </div>
      {scale && (
        <>
          <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}><span>Short by</span><b>{sh} g ({pc.toFixed(1)}%)</b></div>
            <Note tone={tone}>{pc > 1 ? 'More than 1% short. This goes in the supplier report, and J is told now.' : pc > 0.5 ? 'A little short. It goes in the supplier report.' : 'Full. This matches the stamp.'}</Note>
          </div>
          <button className="gs-btn gs-p" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : `Save, ${code} is now in the store`}</button>
          <button className="gs-btn" onClick={() => setScale(null)}>Weigh it again</button>
        </>
      )}
    </>
  );
}

// ---------- Give empties to the supplier ----------
function Empties({ home, go, done }: { home: Home; go: (v: View) => void; done: (l: string[]) => void }) {
  const toast = useToast();
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const flip = (c: string) => setPick((p) => { const n = new Set(p); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc('gas_give_empties', { p_codes: [...pick] });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    done([[...pick].join(', ') + ' handed to the supplier and closed.', 'They no longer show in the store.']);
  }
  return (
    <>
      <Back go={go} />
      <Head t="Give empties to the supplier" s="Tick the empty cylinders he is taking away." />
      {home.today.length > 0 && <Note tone="i">{home.today.length} full received today ({home.today.join(', ')}). The supplier should take {home.today.length} empties.</Note>}
      <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
        {home.empty.map((c) => (
          <label key={c} className={'gs-opt' + (pick.has(c) ? ' sel' : '')}><input type="checkbox" checked={pick.has(c)} onChange={() => flip(c)} /><b>{c}</b><span className="small muted" style={{ marginLeft: 'auto' }}>empty, in store</span></label>
        ))}
        {!home.empty.length && <p className="small muted" style={{ margin: 0 }}>No empty cylinders in the store.</p>}
      </div>
      {home.today.length > 0 && pick.size > 0 && pick.size !== home.today.length && <Note tone="w">You ticked {pick.size}, but {home.today.length} full were received. Check that none is missing.</Note>}
      <button className="gs-btn gs-p" disabled={!pick.size || busy} onClick={() => void save()}>{busy ? 'Saving…' : `Supplier took ${pick.size || ''} empties`}</button>
    </>
  );
}

// ---------- Issue a cylinder ----------
function Issue({ home, go, done }: { home: Home; go: (v: View) => void; done: (l: string[]) => void }) {
  const toast = useToast();
  const [where, setWhere] = useState<number>(BANK);
  const [sel, setSel] = useState('');
  const [busy, setBusy] = useState(false);
  const here = home.in_use.filter((c) => c.loc === where);
  const max = where === BANK ? 2 : 1;
  const old = here.length >= max ? [...here].sort((a, b) => a.left_g - b.left_g)[0] : undefined;
  const f = home.full.find((x) => x.code === sel);
  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc('gas_issue2', { p_code: sel, p_location: where, p_close_code: old?.code ?? null });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    done([`${sel} issued to ${placeName(where)}.`, old ? `${old.code} is out. It waits in the store as empty.` : 'Nothing came out, there was room.', 'Kitchen team and Vikas are told.']);
  }
  return (
    <>
      <Back go={go} />
      <Head t="Issue a cylinder" s="No photo and no typing. The old cylinder's last weight is already in Compass." />
      <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
        <p className="label">1. Where is it going?</p>
        <button className={'gs-opt' + (where === BANK ? ' sel' : '')} onClick={() => { setWhere(BANK); setSel(''); }}><b>Kitchen gas bank</b><span className="small muted" style={{ marginLeft: 'auto' }}>{home.in_use.filter((c) => c.loc === BANK).length} connected</span></button>
        <button className={'gs-opt' + (where === HOT ? ' sel' : '')} onClick={() => { setWhere(HOT); setSel(''); }}><b>Hot Brew</b><span className="small muted" style={{ marginLeft: 'auto' }}>{home.in_use.filter((c) => c.loc === HOT).length} connected</span></button>
      </div>
      <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
        <p className="label">2. Which full cylinder?</p>
        {home.full.map((c) => <button key={c.code} className={'gs-opt' + (sel === c.code ? ' sel' : '')} onClick={() => setSel(c.code)}><b>{c.code}</b><span className="small muted" style={{ marginLeft: 'auto' }}>{kg(c.scale_g)} kg on our scale</span></button>)}
        {!home.full.length && <Note tone="b">No full cylinder in the store. Receive one first.</Note>}
      </div>
      {sel && f && (
        <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
          <p className="label">What will happen</p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 24px 1fr', alignItems: 'center', textAlign: 'center', gap: 6 }}>
            <div>{old ? <><b>{old.code}</b><div className="small muted">comes out</div><div className="small">{(old.left_g / 1000).toFixed(1)} kg left</div></> : <span className="small muted">Nothing comes out</span>}</div>
            <span>→</span>
            <div><b>{sel}</b><div className="small muted">goes in</div><div className="small">full</div></div>
          </div>
          <div className="small muted">{old ? `${old.code} is closed with its last weight. ` : ''}{sel} starts at the weight you recorded when it came in. The kitchen and Vikas are told.</div>
        </div>
      )}
      <button className="gs-btn gs-p" disabled={!sel || busy} onClick={() => void save()}>{busy ? 'Saving…' : `Issue ${sel || 'cylinder'}`}</button>
    </>
  );
}

// ---------- Empty cylinder back from the kitchen ----------
function BackIn({ home, go, done }: { home: Home; go: (v: View) => void; done: (l: string[]) => void }) {
  const toast = useToast();
  const [sel, setSel] = useState('');
  const [scale, setScale] = useState<{ kg: number; path: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const c = home.in_use.find((x) => x.code === sel);
  const left = c && scale ? Math.max(0, scale.kg * 1000 - c.tare_g) : 0;
  async function save() {
    if (!scale) return;
    setBusy(true);
    const { error } = await supabase.rpc('gas_receive_back', { p_code: sel, p_scale_g: Math.round(scale.kg * 1000), p_photo: scale.path });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    done([`${sel} is back in the store as empty.`]);
  }
  return (
    <>
      <Back go={go} />
      <Head t="Receive an empty cylinder back" s="If the kitchen brings one back without a new one going in. Weigh it to see if gas is left." />
      <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
        <p className="label">1. Which cylinder?</p>
        {home.in_use.map((x) => <button key={x.code} className={'gs-opt' + (sel === x.code ? ' sel' : '')} onClick={() => { setSel(x.code); setScale(null); }}><span><b>{x.code}</b> <span className="small muted">from {x.loc === BANK ? 'Kitchen bank' : 'Hot Brew'}</span></span><span className="small muted" style={{ marginLeft: 'auto' }}>{(x.left_g / 1000).toFixed(1)} kg left at last weighing</span></button>)}
        {!home.in_use.length && <p className="small muted" style={{ margin: 0 }}>No cylinder is in use.</p>}
      </div>
      <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
        <p className="label">2. Weigh it</p>
        {!sel ? <p className="small muted" style={{ margin: 0 }}>Choose the cylinder first.</p> : !scale ? <ScaleReader code={sel} onRead={setScale} /> : (
          <>
            <div className="row" style={{ justifyContent: 'space-between' }}><span>Gas still inside</span><b>{(left / 1000).toFixed(1)} kg</b></div>
            {left > 1000 ? <Note tone="w">More than 1 kg of gas is still inside. The Admin is told so it is not wasted.</Note> : <Note tone="g">Properly empty.</Note>}
          </>
        )}
      </div>
      <button className="gs-btn gs-p" disabled={!scale || busy} onClick={() => void save()}>{busy ? 'Saving…' : `Save, ${sel || 'cylinder'} is back in the store`}</button>
    </>
  );
}

// ---------- Supplier shortfall report ----------
function Report({ go }: { go: (v: View) => void }) {
  const toast = useToast();
  const [rep, setRep] = useState<Rep | null>(null);
  const [msg, setMsg] = useState(false);
  useEffect(() => { void supabase.rpc('gas_supplier_report', { p_days: 31 }).then(({ data }) => setRep(data as Rep)); }, []);
  if (!rep) return <p className="muted">Loading…</p>;
  const L1 = rep.limits.limit_one_pct ?? 1, LM = rep.limits.limit_avg_pct ?? 0.5, sup = rep.limits.supplier || 'the supplier';
  const rows = rep.rows.map((r) => { const sh = Math.max(0, r.stamped_g - r.scale_g); return { ...r, sh, pc: sh / 190 }; });
  const avg = rows.length ? rows.reduce((a, x) => a + x.pc, 0) / rows.length : 0;
  const over = rows.filter((x) => x.pc > L1);
  const text = `Dear ${sup},\n\nIn the last month we received ${rows.length} cylinders. The average shortfall against the stamped gross weight is ${avg.toFixed(1)}%.\n${over.map((x) => `${x.code}: stamped ${kg(x.stamped_g)} kg, our scale ${kg(x.scale_g)} kg, short ${Math.round(x.sh)} g`).join('\n')}\n\nPlease look into this and make sure full weight cylinders are delivered.\n\nSingle Teas`;
  const chip = (p: number) => <span className={'gs-chip ' + (p > L1 ? 'b' : p > 0.5 ? 'w' : 'ok')}>{p.toFixed(1)}%</span>;
  return (
    <>
      <Back go={go} />
      <Head t="Supplier shortfall" s={`${sup} · last 31 days`} />
      {!rows.length ? <Note tone="i">No cylinders received with the new stamp check yet. They will show here as the Store receives them.</Note> : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, textAlign: 'center' }}>
            <div className="gs-card"><b style={{ fontSize: 24 }}>{rows.length}</b><div className="small muted">Received</div></div>
            <div className="gs-card"><b style={{ fontSize: 24, color: avg > LM ? 'var(--bad)' : 'var(--brand)' }}>{avg.toFixed(1)}%</b><div className="small muted">Average short</div></div>
            <div className="gs-card"><b style={{ fontSize: 24, color: over.length ? 'var(--bad)' : 'var(--brand)' }}>{over.length}</b><div className="small muted">Over {L1}%</div></div>
          </div>
          {avg > LM ? <Note tone="b">The average is above {LM}%. Time to talk to the supplier.</Note> : <Note tone="g">Within the limit.</Note>}
          <div className="gs-card" style={{ display: 'grid', gap: 6 }}>
            <div className="row small muted" style={{ justifyContent: 'space-between' }}><span>Code, stamped, scale</span><span>Short</span></div>
            {rows.map((x, i) => <div key={x.code + i} className="row" style={{ justifyContent: 'space-between' }}><span><b>{x.code}</b> <span className="small muted">{kg(x.stamped_g)} · {kg(x.scale_g)}</span></span><span>{Math.round(x.sh)} g {chip(x.pc)}</span></div>)}
          </div>
          <div className="gs-card" style={{ display: 'grid', gap: 4 }}>
            <p className="label">Limits</p>
            <div className="row" style={{ justifyContent: 'space-between' }}><span>One cylinder short by more than</span><b>{L1}%</b></div>
            <div className="row" style={{ justifyContent: 'space-between' }}><span>Monthly average more than</span><b>{LM}%</b></div>
          </div>
          <button className="gs-btn gs-p" onClick={() => setMsg(true)}>Draft a message to the supplier</button>
          {msg && (
            <>
              <div className="gs-card small" style={{ whiteSpace: 'pre-wrap', border: '1px dashed var(--line-strong)' }}>{text}</div>
              <button className="gs-btn" onClick={() => { void navigator.clipboard.writeText(text).then(() => toast('Copied. Send it yourself.')); }}>Copy message (J sends it himself)</button>
            </>
          )}
        </>
      )}
    </>
  );
}

// ---------- Store gas home ----------
export function GasStore() {
  const [home, setHome] = useState<Home | null>(null);
  const [view, setView] = useState<View>('home');
  const [log, setLog] = useState<string[]>([]);
  const load = useCallback(async () => { const { data } = await supabase.rpc('gas_store_home'); if (data) setHome(data as Home); }, []);
  useEffect(() => { void load(); }, [load]);
  const go = (v: View) => { setView(v); if (v === 'home') void load(); window.scrollTo(0, 0); };
  const done = (l: string[]) => { setLog(l); setView('done'); void load(); window.scrollTo(0, 0); };
  if (!home) return <div className="phone"><p className="muted">Loading…</p></div>;
  const spares = home.full.length;
  return (
    <div className="phone" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
      {view === 'home' && (
        <>
          <Head t="Gas, store" />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, textAlign: 'center' }}>
            <div className="gs-card"><b style={{ fontSize: 26, color: spares ? 'var(--brand)' : 'var(--bad)' }}>{spares}</b><div className="small muted">Full in store</div></div>
            <div className="gs-card"><b style={{ fontSize: 26 }}>{home.empty.length}</b><div className="small muted">Empty in store</div></div>
            <div className="gs-card"><b style={{ fontSize: 26 }}>{home.in_use.length}</b><div className="small muted">In use</div></div>
          </div>
          {spares === 0 && <Note tone="b">No full cylinder in the store. Call Murthy Gas Service.</Note>}
          <button className="gs-btn gs-p" onClick={() => go('recv')}>Receive a full cylinder</button>
          <button className="gs-btn gs-p" onClick={() => go('empties')}>Give empties to the supplier</button>
          <button className="gs-btn gs-p" onClick={() => go('issue')}>Issue a cylinder to the kitchen or Hot Brew</button>
          <button className="gs-btn" onClick={() => go('back')}>Receive an empty cylinder back from the kitchen</button>
          <button className="gs-btn" onClick={() => go('report')}>Supplier shortfall report</button>
          <div className="gs-card" style={{ display: 'grid', gap: 6 }}>
            <p className="label">Full cylinders in store</p>
            {home.full.map((c) => <div key={c.code} className="row" style={{ justifyContent: 'space-between' }}><b>{c.code}</b><span className="small muted">{c.stamped_g ? `stamped ${kg(c.stamped_g)} · ` : ''}scale {kg(c.scale_g)} kg</span></div>)}
            {!home.full.length && <p className="small muted" style={{ margin: 0 }}>None.</p>}
          </div>
          <div className="gs-card" style={{ display: 'grid', gap: 6 }}>
            <p className="label">In use</p>
            {home.in_use.map((c) => <div key={c.code} className="row" style={{ justifyContent: 'space-between' }}><span><b>{c.code}</b> <span className="small muted">{c.loc === BANK ? 'Kitchen bank' : 'Hot Brew'}</span></span><span className="small muted">{c.weighed ? `${(c.left_g / 1000).toFixed(1)} kg left` : 'not weighed yet'}</span></div>)}
          </div>
          <div className="gs-card"><p className="label">Empty, waiting for the supplier</p><p className="small" style={{ margin: 0 }}>{home.empty.join(', ') || 'None'}</p></div>
        </>
      )}
      {view === 'recv' && <Receive home={home} go={go} done={done} />}
      {view === 'empties' && <Empties home={home} go={go} done={done} />}
      {view === 'issue' && <Issue home={home} go={go} done={done} />}
      {view === 'back' && <BackIn home={home} go={go} done={done} />}
      {view === 'report' && <Report go={go} />}
      {view === 'done' && (
        <>
          <div className="gs-card" style={{ textAlign: 'center', display: 'grid', gap: 4 }}>
            <div style={{ fontSize: 40, color: 'var(--brand)' }}>✓</div>
            <h2 style={{ margin: 0 }}>Saved</h2>
            {log.map((l, i) => <p key={i} className="small" style={{ margin: 0 }}>{l}</p>)}
          </div>
          <button className="gs-btn gs-p" onClick={() => go('home')}>Back to gas</button>
        </>
      )}
    </div>
  );
}
