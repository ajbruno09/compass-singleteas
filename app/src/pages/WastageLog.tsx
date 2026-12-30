import { useQtyGuard } from '../components/QtyGuard';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { errText, money } from '../lib/format';
import { useToast } from '../components/Toast';
import { Icon } from '../components/Icon';
import { getCounter } from '../components/StaffNav';
import { ScaleReader } from '../components/GasBits';
import '../wastage-master.css';

interface It { id: number; name: string; unit: string; cost: number; quick: number[] | null; stock?: number | null; grp?: string }
interface Today { name: string; qty: number; unit: string; reason: string; value: number }
const REASONS = ['Dropped or spilled', 'Burnt', 'Spoiled', 'Past its date', 'Wrong order', 'Other'];
const STORE_REASONS = ['Past its date', 'Spoiled', 'Dropped or spilled', 'Other'];
const PHOTO_FROM = 100;

// Phone photos are big. Shrink to about 1280px so uploads are quick on mobile data.
async function shrink(f: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d')?.drawImage(bmp, 0, 0, c.width, c.height);
    const b: Blob | null = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
    return b ?? f;
  } catch { return f; }
}

// A chef tells us in about 20 seconds what was wasted. It is recorded for good and comes off the counter's stock.
export const StoreWastage = () => <WastageLog store />;

export function WastageLog({ store = false }: { store?: boolean } = {}) {
  const { myLocations } = useSession();
  const toast = useToast();
  const nav = useNavigate();
  const ids = myLocations.map((l) => l.id);
  const [loc, setLoc] = useState<number>(store ? 1 : getCounter(ids));
  const [tab, setTab] = useState('All');
  const [today, setToday] = useState<Today[]>([]);
  const reasons = store ? STORE_REASONS : REASONS;
  const [items, setItems] = useState<It[] | null>(null);
  const [q, setQ] = useState('');
  const [item, setItem] = useState<It | null>(null);
  const [txt, setTxt] = useState('');
  const [du, setDu] = useState('');
  const [how, setHow] = useState<'' | 'scale' | 'type'>('');
  const [scale, setScale] = useState<{ path: string; base: number } | null>(null);
  const [reason, setReason] = useState('');
  const [photo, setPhoto] = useState<{ f: File; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ name: string; value: number; shown: string } | null>(null);
  useEffect(() => { if (!store) setLoc(getCounter(ids)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ids.join(',')]);
  useEffect(() => {
    if (!loc) return;
    setItems(null);
    void supabase.rpc(store ? 'store_wastage_items' : 'wastage_items', store ? undefined : { p_location: loc }).then(({ data, error }) => { if (error) toast(errText(error)); setItems((data as It[]) ?? []); });
  }, [loc, toast, store]);
  const loadToday = () => { if (store) void supabase.rpc('store_wastage_today').then(({ data }) => setToday((data as Today[]) ?? [])); };
  useEffect(() => { loadToday(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [store]);
  const groups = useMemo(() => ['All', ...Array.from(new Set((items ?? []).map((x) => x.grp ?? 'Other'))).sort()], [items]);
  const list = useMemo(() => (items ?? []).filter((x) => (!store || tab === 'All' || (x.grp ?? 'Other') === tab) && x.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, store ? 60 : q ? 40 : 12), [items, q, tab, store]);
  const fam = !item ? 'count' : item.unit === 'kg' || item.unit === 'g' ? 'weight' : item.unit === 'L' ? 'volume' : 'count';
  const units = fam === 'weight' ? ['g', 'kg'] : fam === 'volume' ? ['ml', 'L'] : [item?.unit ?? ''];
  const unitNow = du || (fam === 'count' ? item?.unit ?? '' : units[0]);
  // everything is saved in the item's own unit (kg, g or L); the chef can think in grams, kg, ml or litres
  const factor: Record<string, number> = { g: item?.unit === 'g' ? 1 : 0.001, kg: item?.unit === 'g' ? 1000 : 1, ml: 0.001, L: 1 };
  const qty = parseFloat(txt) || 0;
  const base = fam === 'count' ? qty : Math.round(qty * (factor[unitNow] ?? 1) * 10000) / 10000;
  const value = item ? Math.round(item.cost * base * 100) / 100 : 0;
  const hasPhoto = !!photo || !!scale;
  const needPhoto = value >= PHOTO_FROM;
  const ok = !!item && base > 0 && !!reason && (!needPhoto || hasPhoto);
  const stepBy = fam === 'weight' ? (unitNow === 'g' ? 50 : 0.25) : fam === 'volume' ? (unitNow === 'ml' ? 100 : 0.5) : item?.quick?.[0] ?? 1;
  const chips = fam === 'weight' ? (unitNow === 'g' ? [50, 100, 250, 500] : [0.25, 0.5, 1, 2]) : fam === 'volume' ? (unitNow === 'ml' ? [100, 250, 500, 1000] : [0.5, 1, 2]) : item?.quick ?? [1, 2, 5];
  const setQty = (n: number) => setTxt(n > 0 ? String(Math.round(n * 1000) / 1000) : '');
  const add = (n: number) => setQty(Math.max(0, qty + n));
  const switchUnit = (u: string) => { if (u === unitNow) return; const inBase = base; setDu(u); const nf = factor[u] ?? 1; setQty(inBase / nf); };
  const showAmount = (b: number) => { if (fam === 'weight') { const kgv = item?.unit === 'g' ? b / 1000 : b; return kgv < 1 ? `${Math.round(kgv * 1000)} g` : `${Math.round(kgv * 1000) / 1000} kg`; } if (fam === 'volume') return b < 1 ? `${Math.round(b * 1000)} ml` : `${b} L`; return `${b} ${item?.unit ?? ''}`; };
  const reset = () => { setTab('All'); setItem(null); setTxt(''); setDu(''); setHow(''); setScale(null); setReason(''); setPhoto(null); setQ(''); setDone(null); };
  const capture: 'scale' | 'typed' = scale && Math.abs(scale.base - base) < 0.0005 ? 'scale' : 'typed';

  const { guard, node: guardNode } = useQtyGuard();
  async function send() {
    if (!item) return;
    let qtyBase = base;
    const ans = await guard([{ kind: 'qty', id: item.id, qty: base, mode: 'issue', baseTyped: true }]);
    if (!ans) return;
    if (ans['q:' + item.id] != null) { qtyBase = ans['q:' + item.id]; setQty(qtyBase / (factor[unitNow] ?? 1)); }
    setBusy(true);
    try {
      let path: string | null = scale?.path ?? null;
      if (!path && photo) {
        const b = await shrink(photo.f);
        path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        const up = await supabase.storage.from('wastage-photos').upload(path, b, { contentType: 'image/jpeg', upsert: false });
        if (up.error) throw up.error;
      }
      const { data, error } = await supabase.rpc('log_wastage', { p_location: loc, p_item: item.id, p_qty: qtyBase, p_reason: reason, p_photo: path, p_note: '', p_capture: capture });
      if (error) throw error;
      setDone({ name: item.name, value: Number((data as { value: number }).value), shown: showAmount(qtyBase) }); loadToday();
    } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  }

  if (done) return (
    <div className="stack">
      <div className="card" style={{ textAlign: 'center', display: 'grid', gap: 8, padding: '28px 18px' }}>
        <div style={{ color: 'var(--brand)', display: 'grid', placeItems: 'center' }}><Icon name="check" size={40} /></div>
        <b style={{ fontSize: 18 }}>Thank you, it is recorded.</b>
        <p className="small muted">{money(done.value)} of {done.name.toLowerCase()} ({done.shown}) is on the wastage record for today. Admin can see it.</p>
        {store && today.length > 0 && <div style={{ textAlign: 'left', display: 'grid', gap: 4, borderTop: '1px solid var(--line)', paddingTop: 8 }}><b className="small">Recorded in the store today</b>{today.map((t, i) => <span key={i} className="small muted">{t.name}, {t.qty} {t.unit}, {t.reason}, {money(t.value)}</span>)}</div>}
      </div>
      <button className="btn primary" onClick={reset}>Log another</button>
      <button className="btn secondary" onClick={() => nav('/')}>Back to my work</button>
    </div>
  );

  if (!item) return (
    <div className="stack">
      <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><button className="btn quiet" onClick={() => nav('/')} aria-label="Back">←</button><h1 style={{ margin: 0 }}>{store ? 'Store wastage' : 'What was wasted?'}</h1></div>
      {store && <p className="small muted" style={{ margin: 0 }}>Everything held in the store. Tap what was thrown away.{today.length > 0 ? ` Recorded today: ${today.length}.` : ''}</p>}
      {store && <div className="wm-tabs">{groups.map((g) => <button key={g} className={'wm-tab' + (tab === g ? ' on' : '')} onClick={() => setTab(g)}>{g}</button>)}</div>}
      {!store && myLocations.length > 1 && <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>{myLocations.map((l) => <button key={l.id} className={'btn' + (loc === l.id ? ' primary' : ' secondary')} onClick={() => setLoc(l.id)}>{l.name}</button>)}</div>}
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the item" />
      {items === null ? <p className="muted">Loading…</p> : list.length === 0 ? <p className="empty card">No item found. Tell Admin if something is missing.</p> : (
        <div className="sosgrid">{list.map((x) => <button key={x.id} className="sosopt" onClick={() => { setItem(x); setTxt(''); setDu(''); setHow(''); setScale(null); }} style={{ minHeight: 64 }}>{x.name}<br /><span className="small muted" style={{ fontWeight: 400 }}>{store && x.stock != null ? `In store ${x.stock} ${x.unit}` : x.unit}</span></button>)}</div>
      )}
    </div>
  );

  return (
    <div className="stack">
      <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><button className="btn quiet" onClick={() => setItem(null)} aria-label="Back">←</button><h1 style={{ margin: 0 }}>{item.name}</h1></div>
      <div className="card" style={{ display: 'grid', gap: 12 }}>
        <p className="label">How much?</p>
        {fam === 'weight' && !scale && (
          <div style={{ display: 'grid', gap: 8 }}>
            <button className="sosopt" aria-pressed={how === 'scale'} onClick={() => setHow('scale')} style={{ textAlign: 'left' }}><b>Weigh it on the scale</b><br /><span className="small muted" style={{ fontWeight: 400 }}>Put it on the scale and take a photo. Compass reads the weight, grams and all.</span></button>
            <button className="sosopt" aria-pressed={how === 'type'} onClick={() => setHow('type')} style={{ textAlign: 'left' }}><b>Type the amount</b><br /><span className="small muted" style={{ fontWeight: 400 }}>If there is no scale handy.</span></button>
          </div>
        )}
        {fam === 'weight' && how === 'scale' && !scale && (
          <ScaleReader code="scale" bucket="wastage-photos" noType onRead={(r) => { const b = item?.unit === 'g' ? r.kg * 1000 : r.kg; setScale({ path: r.path, base: Math.round(b * 10000) / 10000 }); setDu('g'); setTxt(String(Math.round(r.kg * 1000 * 10) / 10)); setHow('type'); }} hint="Hold the phone steady with the whole display in the picture. If it keeps failing, choose Type the amount." />
        )}
        {(fam !== 'weight' || how === 'type' || scale) && (
          <>
            <div className="row" style={{ justifyContent: 'center', gap: 14, flexWrap: 'nowrap' }}>
              <button className="btn secondary" style={{ width: 52, height: 52, borderRadius: '50%', fontSize: 24 }} onClick={() => add(-stepBy)} aria-label="Less">−</button>
              <input inputMode="decimal" value={txt} placeholder="0" onChange={(e) => setTxt(e.target.value.replace(/[^0-9.]/g, ''))} style={{ width: 120, textAlign: 'center', font: '600 30px/34px var(--font)', minHeight: 52 }} />
              <button className="btn secondary" style={{ width: 52, height: 52, borderRadius: '50%', fontSize: 24 }} onClick={() => add(stepBy)} aria-label="More">+</button>
            </div>
            {fam === 'count' ? <div className="small muted" style={{ textAlign: 'center' }}>{item.unit}</div> : (
              <div className="row" style={{ gap: 0, flexWrap: 'nowrap' }}>{units.map((u) => <button key={u} className={'btn ' + (unitNow === u ? 'primary' : 'secondary')} style={{ flex: 1, borderRadius: u === units[0] ? '10px 0 0 10px' : '0 10px 10px 0' }} onClick={() => switchUnit(u)}>{u}</button>)}</div>
            )}
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{chips.map((a) => <button key={a} className="btn secondary" onClick={() => add(a)}>+{a}</button>)}<button className="btn quiet" onClick={() => { setTxt(''); setScale(null); setHow(fam === 'weight' ? 'scale' : ''); }}>Clear</button></div>
            {scale && <p className="small" style={{ margin: 0, color: 'var(--brand)' }}>Weight read from the scale photo. You can still fix it.</p>}
            {fam !== 'count' && base > 0 && <p className="small muted" style={{ margin: 0 }}>That is {showAmount(base)}.</p>}
          </>
        )}
      </div>
      <div className="card" style={{ display: 'grid', gap: 10 }}>
        <p className="label">What happened?</p>
        <div className="sosgrid">{reasons.map((r) => <button key={r} className="sosopt" aria-pressed={reason === r} onClick={() => setReason(r)}>{r}</button>)}</div>
      </div>
      <div style={{ display: 'grid', gap: 6 }}>
        {photo && !scale && <img src={photo.url} alt="" style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 12 }} />}
        {scale ? <p className="small" style={{ margin: 0, color: 'var(--brand)' }}>The scale photo is saved as the photo for this entry.</p> : <label className="btn secondary" style={{ cursor: 'pointer' }}><Icon name="camera" /> {photo ? 'Take another photo' : needPhoto ? 'Take a photo (needed for this amount)' : 'Take a photo (optional)'}
          <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setPhoto({ f, url: URL.createObjectURL(f) }); e.target.value = ''; }} /></label>}
        {store && item?.stock != null && base > Number(item.stock) + 0.0005 && <p className="small" style={{ margin: 0, color: 'var(--warn)' }}>The store shows only {item.stock} {item.unit}. Please check the number.</p>}
        {base > 0 && <p className="small muted">Worth about <b>{money(value)}</b>.{needPhoto && !hasPhoto ? ` A photo is needed when it is ${money(PHOTO_FROM)} or more.` : ''}</p>}
      </div>
      <button className="btn primary" style={{ minHeight: 52 }} disabled={!ok || busy} onClick={send}>{busy ? 'Sending…' : 'Send'}</button>
      {guardNode}
    </div>
  );
}
