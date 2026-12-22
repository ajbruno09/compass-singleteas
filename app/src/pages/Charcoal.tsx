import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { errText } from '../lib/format';
import { useToast } from '../components/Toast';
import { shrinkPhoto } from '../lib/gasPhoto';
import { Head, Note, ScaleReader } from '../components/GasBits';

interface Home {
  stock_kg: number; avg_kg: number | null; days_left: number | null; counted_today: boolean; ever_counted: boolean;
  last_count: { day: string; kg: number } | null; settings: { limit_pct?: number; bag_kg?: number; low_days?: number; supplier?: string };
  days: { day: string; used: number | null; received: number }[];
  receipts: { at: string; total: number; claimed: number | null; short: number | null; pct: number | null }[];
}
type V = 'home' | 'recv' | 'report' | 'done';

const BAG = 4;
const r1 = (n: number) => Math.round(n * 10) / 10;
const bagsTxt = (kg: number) => { const f = Math.floor(kg / BAG + 1e-9); const r = r1(kg - f * BAG); return `${f} full bag${f === 1 ? '' : 's'}${r > 0 ? ` and a ${r} kg part bag` : ''}`; };
const dayLabel = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' });

function useHome() {
  const [h, setH] = useState<Home | null>(null);
  const load = useCallback(async () => { const { data } = await supabase.rpc('charcoal_home'); if (data) setH(data as Home); }, []);
  useEffect(() => { void load(); }, [load]);
  return { h, load };
}

// ---------- Store side ----------
export function CharcoalStore({ onBack }: { onBack: () => void }) {
  const { h, load } = useHome();
  const [view, setView] = useState<V>('home');
  const [log, setLog] = useState<string[]>([]);
  if (!h) return <p className="muted">Loading…</p>;
  const go = (v: V) => { setView(v); if (v === 'home') void load(); window.scrollTo(0, 0); };
  if (view === 'recv') return <Receive h={h} go={go} done={(l) => { setLog(l); setView('done'); void load(); }} />;
  if (view === 'report') return <Report h={h} go={go} />;
  if (view === 'done') return (
    <>
      <div className="gs-card" style={{ textAlign: 'center', display: 'grid', gap: 4 }}>
        <div style={{ fontSize: 40, color: 'var(--brand)' }}>✓</div><h2 style={{ margin: 0 }}>Saved</h2>
        {log.map((l, i) => <p key={i} className="small" style={{ margin: 0 }}>{l}</p>)}
      </div>
      <button className="gs-btn gs-p" onClick={() => go('home')}>Back to charcoal</button>
    </>
  );
  const f = Math.floor(h.stock_kg / BAG + 1e-9), part = r1(h.stock_kg - f * BAG);
  const low = h.settings.low_days ?? 3;
  const tone = h.days_left == null ? 'i' : h.days_left < 1 ? 'b' : h.days_left < low ? 'w' : 'g';
  return (
    <>
      <button className="gs-link" style={{ justifySelf: 'start' }} onClick={onBack}>‹ Fuel</button>
      <Head t="Charcoal, store" s="Ground floor store" />
      <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div><div style={{ font: '700 36px/40px var(--font)' }}>{Math.round(h.stock_kg)} kg</div><div className="small muted">{bagsTxt(h.stock_kg)}</div></div>
          <div style={{ textAlign: 'right' }}><div style={{ font: '700 28px/32px var(--font)' }}>{h.days_left ?? '·'}</div><div className="small muted">days left</div></div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
          {Array.from({ length: Math.min(f, 80) }).map((_, i) => <span key={i} style={{ width: 14, height: 18, borderRadius: 3, background: '#3b3f44', display: 'inline-block' }} />)}
          {part > 0 && <span style={{ width: 14, height: 18, borderRadius: 3, background: '#9aa3a0', display: 'inline-block' }} />}
        </div>
        {!h.ever_counted ? <Note tone="i">No count yet. Tonight's closing count by the tandoor chef sets the starting stock.</Note>
          : h.days_left == null ? <Note tone="i">Days left will show after a few days of counts.</Note>
          : <Note tone={tone}>{h.days_left < 1 ? 'Less than a day of charcoal. Order now.' : h.days_left < low ? `About ${h.days_left} days left. Time to order.` : `Enough for about ${h.days_left} days at the usual ${Math.round(h.avg_kg ?? 0)} kg a day.`}</Note>}
      </div>
      <button className="gs-btn gs-p" onClick={() => go('recv')}>Receive charcoal</button>
      <button className="gs-btn" onClick={() => go('report')}>Use and supplier report</button>
      {h.last_count && <div className="gs-card"><p className="label">Last count by the tandoor chef</p><div className="row" style={{ justifyContent: 'space-between' }}><span>{dayLabel(h.last_count.day)}, at closing</span><b>{Math.round(h.last_count.kg * 10) / 10} kg</b></div></div>}
    </>
  );
}

function Receive({ h, go, done }: { h: Home; go: (v: V) => void; done: (l: string[]) => void }) {
  const toast = useToast();
  const [step, setStep] = useState<1 | 2>(1);
  const [lots, setLots] = useState<{ kg: number; path: string; typed: boolean }[]>([]);
  const [claim, setClaim] = useState('');
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(0);
  const tot = r1(lots.reduce((a, b) => a + b.kg, 0));
  const cl = parseFloat(claim) || 0;
  const sh = cl > 0 ? Math.max(0, cl - tot) : 0;
  const pc = cl > 0 ? (sh / cl) * 100 : 0;
  const lim = h.settings.limit_pct ?? 2;
  const fb = Math.floor(tot / BAG + 1e-9), rem = r1(tot - fb * BAG);
  async function save() {
    setBusy(true);
    const { data, error } = await supabase.rpc('charcoal_receive', { p_lots: lots.map((l) => l.kg), p_claimed: cl || null, p_photos: lots.map((l) => l.path), p_typed: lots.some((l) => l.typed) });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    const r = data as { total: number; stock_kg: number; over: boolean };
    done([`Charcoal received: ${r.total} kg.`, `The store now holds ${r1(r.stock_kg)} kg, ${bagsTxt(r.stock_kg)}.`, r.over ? 'It was over the limit. J has been told.' : 'Tonight the tandoor chef counts what is left, so we can see the day\'s use.']);
  }
  if (step === 1) return (
    <>
      <button className="gs-link" style={{ justifySelf: 'start' }} onClick={() => go('home')}>‹ Back</button>
      <Head t="Receive charcoal" s="Step 1 of 2. Weigh what came in." />
      <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
        <p className="small" style={{ margin: 0 }}>Put the sacks on the scale. If the scale is too small, weigh them in lots, one after the other. Take a clear photo of the display each time.</p>
        {lots.length > 0 && (
          <div style={{ display: 'grid', gap: 4 }}>
            {lots.map((l, i) => <div key={i} className="row" style={{ justifyContent: 'space-between' }}><span>Lot {i + 1}{l.typed ? ' (typed)' : ''}</span><b>{l.kg.toFixed(1)} kg</b></div>)}
            <div className="row" style={{ justifyContent: 'space-between' }}><b>Total</b><b>{tot.toFixed(1)} kg</b></div>
            <button className="gs-link" style={{ justifySelf: 'start' }} onClick={() => setLots((l) => l.slice(0, -1))}>Remove the last lot</button>
          </div>
        )}
        <ScaleReader key={key} code="charcoal" max={300} onRead={(r) => { setLots((l) => [...l, r]); setKey((k) => k + 1); }} />
        {lots.length > 0 && <button className="gs-btn gs-p" onClick={() => setStep(2)}>Done weighing, next</button>}
      </div>
    </>
  );
  return (
    <>
      <button className="gs-link" style={{ justifySelf: 'start' }} onClick={() => setStep(1)}>‹ Back</button>
      <Head t="Receive charcoal" s="Step 2 of 2. Check and save." />
      <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}><span>Our scale, total</span><b>{tot.toFixed(1)} kg</b></div>
        <label className="gs-l">Weight the supplier says (kg), you can skip this</label>
        <input className="gs-in" inputMode="decimal" value={claim} placeholder="60" onChange={(e) => setClaim(e.target.value)} />
        {cl > 0 && (
          <>
            <div className="row" style={{ justifyContent: 'space-between' }}><span>Short by</span><b>{sh.toFixed(1)} kg ({pc.toFixed(1)}%)</b></div>
            <Note tone={pc > lim ? 'b' : pc > lim / 2 ? 'w' : 'g'}>{pc > lim ? `More than ${lim}% short. It goes in the supplier report and J is told.` : pc > lim / 2 ? 'A little short. It goes in the supplier report.' : 'Matches what the supplier said.'}</Note>
          </>
        )}
      </div>
      <div className="gs-card" style={{ display: 'grid', gap: 4 }}>
        <p className="label">What goes into the store</p>
        <div style={{ font: '700 28px/32px var(--font)' }}>{fb} bags{rem > 0 ? ` + ${rem} kg` : ''}</div>
        <div className="small muted">{fb} full bags of 4 kg{rem > 0 ? ` and one part bag of ${rem} kg` : ''}. The store will then hold {r1(h.stock_kg + tot)} kg, {bagsTxt(h.stock_kg + tot)}.</div>
      </div>
      <button className="gs-btn gs-p" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save, charcoal is in the store'}</button>
    </>
  );
}

function Report({ h, go }: { h: Home; go: (v: V) => void }) {
  const toast = useToast();
  const [msg, setMsg] = useState(false);
  const lim = h.settings.limit_pct ?? 2;
  const withClaim = h.receipts.filter((r) => r.claimed && r.pct != null);
  const avgShort = withClaim.length ? withClaim.reduce((a, r) => a + (r.pct ?? 0), 0) / withClaim.length : 0;
  const used = h.days.filter((d) => d.used != null);
  const sup = h.settings.supplier || 'supplier';
  const text = `Dear ${sup},\n\nIn the last month we received ${withClaim.length} lots of charcoal. On average they were ${avgShort.toFixed(1)}% below the weight you told us.\n${withClaim.filter((r) => (r.pct ?? 0) > lim).map((r) => `${new Date(r.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}: you said ${r.claimed} kg, our scale ${r.total} kg, short ${r.short} kg`).join('\n')}\n\nPlease check your weighing and send the full weight.\n\nSingle Teas`;
  return (
    <>
      <button className="gs-link" style={{ justifySelf: 'start' }} onClick={() => go('home')}>‹ Back</button>
      <Head t="Charcoal use" s="Last 7 counts" />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, textAlign: 'center' }}>
        <div className="gs-card"><b style={{ fontSize: 24 }}>{h.avg_kg != null ? Math.round(h.avg_kg) : '·'}</b><div className="small muted">kg a day</div></div>
        <div className="gs-card"><b style={{ fontSize: 24 }}>{h.avg_kg != null ? r1(h.avg_kg / BAG) : '·'}</b><div className="small muted">bags a day</div></div>
        <div className="gs-card"><b style={{ fontSize: 24 }}>{h.days_left ?? '·'}</b><div className="small muted">days left</div></div>
      </div>
      <div className="gs-card" style={{ display: 'grid', gap: 6 }}>
        <div className="row small muted" style={{ justifyContent: 'space-between' }}><span>Day</span><span>Used · Received</span></div>
        {h.days.map((d) => <div key={d.day} className="row" style={{ justifyContent: 'space-between' }}><span>{dayLabel(d.day)}</span><span><b>{d.used != null ? `${r1(d.used)} kg` : 'start'}</b> · {d.received ? `${r1(d.received)} kg` : '·'}</span></div>)}
        {!used.length && <p className="small muted" style={{ margin: 0 }}>Use shows from the second night's count.</p>}
      </div>
      <div className="gs-card" style={{ display: 'grid', gap: 6 }}>
        <p className="label">Supplier shortfall, last 31 days</p>
        <div className="row" style={{ justifyContent: 'space-between' }}><span>Lots with a supplier weight</span><b>{withClaim.length}</b></div>
        <div className="row" style={{ justifyContent: 'space-between' }}><span>Average short</span><b>{avgShort.toFixed(1)}%</b></div>
        <div className="row" style={{ justifyContent: 'space-between' }}><span>Limit</span><b>{lim}%</b></div>
        {withClaim.length > 0 && <button className="gs-btn" onClick={() => setMsg(true)}>Draft a message to the supplier</button>}
      </div>
      {msg && (
        <>
          <div className="gs-card small" style={{ whiteSpace: 'pre-wrap', border: '1px dashed var(--line-strong)' }}>{text}</div>
          <button className="gs-btn" onClick={() => { void navigator.clipboard.writeText(text).then(() => toast('Copied. Send it yourself.')); }}>Copy message (J sends it himself)</button>
        </>
      )}
    </>
  );
}

// ---------- Tandoor chef: closing count ----------
export function CharcoalCount() {
  const toast = useToast();
  const { h, load } = useHome();
  const [bags, setBags] = useState(0);
  const [part, setPart] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ left_kg: number; used_kg: number | null; first: boolean } | null>(null);
  const [touched, setTouched] = useState(false);
  useEffect(() => { if (h && !touched && h.last_count) setBags(Math.floor(h.last_count.kg / BAG)); }, [h, touched]);
  if (!h) return <div className="phone"><p className="small muted">Loading…</p></div>;
  const left = bags * BAG + part;
  const exp = Math.max(0, h.stock_kg);
  const used = h.ever_counted ? exp - left : null;
  const first = !h.ever_counted;
  const tooMuch = !first && left > exp + 2;
  const big = used != null && h.avg_kg != null && used > h.avg_kg * 2;
  async function save() {
    setBusy(true);
    try {
      let path: string | null = null;
      if (file) {
        const b = await shrinkPhoto(file);
        path = `charcoal/${Date.now()}.jpg`;
        const up = await supabase.storage.from('cylinder-photos').upload(path, b, { upsert: false, contentType: 'image/jpeg' });
        if (up.error) throw up.error;
      }
      const { data, error } = await supabase.rpc('charcoal_count', { p_bags: bags, p_part: part, p_photo: path });
      if (error) throw error;
      setRes(data as { left_kg: number; used_kg: number | null; first: boolean }); void load();
    } catch (e) { toast(errText(e)); }
    setBusy(false);
  }
  if (res) return (
    <div className="phone" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
      <div className="gs-card" style={{ textAlign: 'center', display: 'grid', gap: 4 }}>
        <div style={{ fontSize: 40, color: 'var(--brand)' }}>✓</div><h2 style={{ margin: 0 }}>Saved</h2>
        <p className="small" style={{ margin: 0 }}>Tonight: {r1(res.left_kg)} kg left ({bagsTxt(res.left_kg)}).</p>
        {res.used_kg != null && <p className="small" style={{ margin: 0 }}>Used today: {r1(res.used_kg)} kg.</p>}
        {res.first && <p className="small" style={{ margin: 0 }}>This is the starting count. Use shows from tomorrow night.</p>}
        <p className="small" style={{ margin: 0 }}>Thank you.</p>
      </div>
    </div>
  );
  return (
    <div className="phone" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
      <div><div className="small muted">Tandoor · Closing tonight</div><h2 style={{ margin: 0 }}>Count the charcoal</h2><p className="small muted" style={{ margin: 0 }}>Go to the small store on the ground floor and count what is left.</p></div>
      {h.counted_today && <Note tone="i">Tonight's count is already done. Saving again replaces it.</Note>}
      <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
        <p className="label">Full 4 kg bags left</p>
        <div className="row" style={{ gap: 8 }}>
          <button className="gs-btn" style={{ width: 52, fontSize: 24 }} onClick={() => { setTouched(true); setBags((b) => Math.max(0, b - 1)); }}>−</button>
          <input className="gs-in" style={{ textAlign: 'center', fontSize: 28, fontWeight: 700 }} inputMode="numeric" value={bags} onChange={(e) => { setTouched(true); setBags(Math.max(0, parseInt(e.target.value.replace(/\D/g, '')) || 0)); }} />
          <button className="gs-btn" style={{ width: 52, fontSize: 24 }} onClick={() => { setTouched(true); setBags((b) => b + 1); }}>+</button>
        </div>
        <p className="label">Part bag, if any (kg)</p>
        <div className="row" style={{ gap: 8 }}>
          <button className="gs-btn" style={{ width: 52, fontSize: 24 }} onClick={() => setPart((p) => Math.max(0, p - 0.5))}>−</button>
          <div style={{ flex: 1, textAlign: 'center', font: '700 28px/48px var(--font)' }}>{part.toFixed(1)}</div>
          <button className="gs-btn" style={{ width: 52, fontSize: 24 }} onClick={() => setPart((p) => Math.min(3.5, p + 0.5))}>+</button>
        </div>
        <div className="row" style={{ justifyContent: 'space-between' }}><span>Total left</span><b>{left.toFixed(1)} kg</b></div>
      </div>
      <div className="gs-card" style={{ display: 'grid', gap: 8 }}>
        {first ? <Note tone="i">This is the first count. It sets the starting stock.</Note> : (
          <>
            <div className="row" style={{ justifyContent: 'space-between' }}><span>The system expected</span><b>{r1(exp)} kg</b></div>
            <div className="row" style={{ justifyContent: 'space-between' }}><span>Used today</span><b>{r1(Math.max(0, used ?? 0))} kg</b></div>
            {tooMuch ? <Note tone="b">That is more than the system expected. Count again, or ask the Store to record the charcoal received.</Note> : big ? <Note tone="w">That is a lot for one day. Count again to be sure.</Note> : <Note tone="g">Looks right.</Note>}
          </>
        )}
      </div>
      <label className="gs-btn" style={{ cursor: 'pointer' }}>{file ? '✓ Photo of the shelf taken. Retake' : 'Take a photo of the store shelf (optional)'}
        <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <button className="gs-btn gs-p" disabled={tooMuch || busy} onClick={() => void save()}>{busy ? 'Saving…' : "Save tonight's count"}</button>
    </div>
  );
}
