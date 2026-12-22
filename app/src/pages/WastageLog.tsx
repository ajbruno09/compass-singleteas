import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { errText, money } from '../lib/format';
import { useToast } from '../components/Toast';
import { Icon } from '../components/Icon';
import { getCounter } from '../components/StaffNav';

interface It { id: number; name: string; unit: string; cost: number; quick: number[] | null }
const REASONS = ['Dropped or spilled', 'Burnt', 'Spoiled', 'Past its date', 'Wrong order', 'Other'];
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
export function WastageLog() {
  const { myLocations } = useSession();
  const toast = useToast();
  const nav = useNavigate();
  const ids = myLocations.map((l) => l.id);
  const [loc, setLoc] = useState<number>(getCounter(ids));
  const [items, setItems] = useState<It[] | null>(null);
  const [q, setQ] = useState('');
  const [item, setItem] = useState<It | null>(null);
  const [qty, setQty] = useState(0);
  const [reason, setReason] = useState('');
  const [photo, setPhoto] = useState<{ f: File; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ name: string; value: number } | null>(null);
  useEffect(() => { setLoc(getCounter(ids)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ids.join(',')]);
  useEffect(() => {
    if (!loc) return;
    setItems(null);
    void supabase.rpc('wastage_items', { p_location: loc }).then(({ data, error }) => { if (error) toast(errText(error)); setItems((data as It[]) ?? []); });
  }, [loc, toast]);
  const list = useMemo(() => (items ?? []).filter((x) => x.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, q ? 40 : 12), [items, q]);
  const value = item ? Math.round(item.cost * qty * 100) / 100 : 0;
  const needPhoto = value >= PHOTO_FROM;
  const ok = !!item && qty > 0 && !!reason && (!needPhoto || !!photo);
  const step = item?.quick?.[0] ?? 1;
  const add = (n: number) => setQty((x) => Math.max(0, Math.round((x + n) * 1000) / 1000));
  const reset = () => { setItem(null); setQty(0); setReason(''); setPhoto(null); setQ(''); setDone(null); };

  async function send() {
    if (!item) return;
    setBusy(true);
    try {
      let path: string | null = null;
      if (photo) {
        const b = await shrink(photo.f);
        path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        const up = await supabase.storage.from('wastage-photos').upload(path, b, { contentType: 'image/jpeg', upsert: false });
        if (up.error) throw up.error;
      }
      const { data, error } = await supabase.rpc('log_wastage', { p_location: loc, p_item: item.id, p_qty: qty, p_reason: reason, p_photo: path, p_note: '' });
      if (error) throw error;
      setDone({ name: item.name, value: Number((data as { value: number }).value) });
    } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  }

  if (done) return (
    <div className="stack">
      <div className="card" style={{ textAlign: 'center', display: 'grid', gap: 8, padding: '28px 18px' }}>
        <div style={{ color: 'var(--brand)', display: 'grid', placeItems: 'center' }}><Icon name="check" size={40} /></div>
        <b style={{ fontSize: 18 }}>Thank you, it is recorded.</b>
        <p className="small muted">{money(done.value)} of {done.name.toLowerCase()} is on the wastage record for today. Admin can see it.</p>
      </div>
      <button className="btn primary" onClick={reset}>Log another</button>
      <button className="btn secondary" onClick={() => nav('/')}>Back to my work</button>
    </div>
  );

  if (!item) return (
    <div className="stack">
      <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><button className="btn quiet" onClick={() => nav('/')} aria-label="Back">←</button><h1 style={{ margin: 0 }}>What was wasted?</h1></div>
      {myLocations.length > 1 && <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>{myLocations.map((l) => <button key={l.id} className={'btn' + (loc === l.id ? ' primary' : ' secondary')} onClick={() => setLoc(l.id)}>{l.name}</button>)}</div>}
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the item" />
      {items === null ? <p className="muted">Loading…</p> : list.length === 0 ? <p className="empty card">No item found. Tell Admin if something is missing.</p> : (
        <div className="sosgrid">{list.map((x) => <button key={x.id} className="sosopt" onClick={() => { setItem(x); setQty(0); }} style={{ minHeight: 64 }}>{x.name}<br /><span className="small muted" style={{ fontWeight: 400 }}>{x.unit}</span></button>)}</div>
      )}
    </div>
  );

  return (
    <div className="stack">
      <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><button className="btn quiet" onClick={() => setItem(null)} aria-label="Back">←</button><h1 style={{ margin: 0 }}>{item.name}</h1></div>
      <div className="card" style={{ display: 'grid', gap: 12 }}>
        <p className="label">How much?</p>
        <div className="row" style={{ justifyContent: 'center', gap: 18, flexWrap: 'nowrap' }}>
          <button className="btn secondary" style={{ width: 52, height: 52, borderRadius: '50%', fontSize: 24 }} onClick={() => add(-step)} aria-label="Less">−</button>
          <div style={{ textAlign: 'center' }}><div style={{ font: '600 30px/34px var(--font)' }} className="num">{qty}</div><div className="small muted">{item.unit}</div></div>
          <button className="btn secondary" style={{ width: 52, height: 52, borderRadius: '50%', fontSize: 24 }} onClick={() => add(step)} aria-label="More">+</button>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{(item.quick ?? [1, 2, 5]).map((a) => <button key={a} className="btn secondary" onClick={() => add(a)}>+{a}</button>)}<button className="btn quiet" onClick={() => setQty(0)}>Clear</button></div>
      </div>
      <div className="card" style={{ display: 'grid', gap: 10 }}>
        <p className="label">What happened?</p>
        <div className="sosgrid">{REASONS.map((r) => <button key={r} className="sosopt" aria-pressed={reason === r} onClick={() => setReason(r)}>{r}</button>)}</div>
      </div>
      <div style={{ display: 'grid', gap: 6 }}>
        {photo && <img src={photo.url} alt="" style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 12 }} />}
        <label className="btn secondary" style={{ cursor: 'pointer' }}><Icon name="camera" /> {photo ? 'Take another photo' : needPhoto ? 'Take a photo (needed for this amount)' : 'Take a photo (optional)'}
          <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setPhoto({ f, url: URL.createObjectURL(f) }); e.target.value = ''; }} /></label>
        {qty > 0 && <p className="small muted">Worth about <b>{money(value)}</b>.{needPhoto && !photo ? ` A photo is needed when it is ${money(PHOTO_FROM)} or more.` : ''}</p>}
      </div>
      <button className="btn primary" style={{ minHeight: 52 }} disabled={!ok || busy} onClick={send}>{busy ? 'Sending…' : 'Send'}</button>
    </div>
  );
}
