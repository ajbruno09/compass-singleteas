import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { errText } from '../lib/format';
import { useToast } from '../components/Toast';
import '../wastage-master.css';

interface WItem { id: number | null; name: string; src: 'made' | 'stock'; item_id: number; unit: string; cost: number | null; counters: number[]; on: boolean }
interface Auto { item_id: number; name: string; unit: string; counters: number[] }
interface Counter { id: number; name: string }
interface StockItem { id: number; name: string; unit: string }
interface Draft { fixed?: boolean; id: number | null; src: 'made' | 'stock'; name: string; item: StockItem | null; unit: string; cost: string; counters: number[] }

const UNITS = ['kg', 'L', 'g', 'pcs'];

export function WastageMaster() {
  const toast = useToast();
  const [items, setItems] = useState<WItem[] | null>(null);
  const [counters, setCounters] = useState<Counter[]>([]);
  const [auto, setAuto] = useState<Auto[]>([]);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [tab, setTab] = useState<number | 0>(0);
  const [q, setQ] = useState('');
  const [d, setD] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('wm_list');
    if (error) { toast(errText(error)); return; }
    const x = data as { items: WItem[]; counters: Counter[]; auto: Auto[] };
    setItems(x.items); setCounters(x.counters); setAuto(x.auto);
  }, [toast]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void supabase.from('items').select('id, name, unit').eq('active', true).order('name').limit(2000).then(({ data }) => setStock((data as StockItem[]) ?? [])); }, []);

  const cname = (id: number) => counters.find((c) => c.id === id)?.name ?? '';
  const all = useMemo<WItem[]>(() => [...(items ?? []), ...auto.map((a) => ({ id: null, name: a.name, src: 'stock' as const, item_id: a.item_id, unit: a.unit, cost: null, counters: a.counters, on: true }))], [items, auto]);
  const list = useMemo(() => all.filter((i) => (tab === 0 || i.counters.includes(tab)) && (!q || i.name.toLowerCase().includes(q.toLowerCase()))), [all, tab, q]);

  async function flip(i: WItem) {
    let id = i.id;
    if (id == null) {
      const r = await supabase.rpc('wm_save', { p_id: null, p_name: i.name, p_src: 'stock', p_item: i.item_id, p_unit: i.unit, p_cost: null, p_counters: i.counters });
      if (r.error) { toast(errText(r.error)); return; }
      id = r.data as number;
    }
    const { error } = await supabase.rpc('wm_toggle', { p_id: id, p_on: !i.on });
    if (error) { toast(errText(error)); return; }
    toast(i.on ? `${i.name} is off, staff will not see it` : `${i.name} is on`); void load();
  }

  function open(i?: WItem) {
    if (i) setD({ fixed: i.src === 'stock', id: i.id, src: i.src, name: i.name, item: i.src === 'stock' ? { id: i.item_id, name: i.name, unit: i.unit } : null, unit: i.unit, cost: i.cost != null ? String(i.cost) : '', counters: [...i.counters] });
    else setD({ id: null, src: 'made', name: '', item: null, unit: 'kg', cost: '', counters: tab ? [tab] : [] });
  }

  async function save() {
    if (!d) return;
    if (d.src === 'stock' && !d.item) { toast('Please pick an item from the store list'); return; }
    if (d.src === 'made' && !d.name.trim()) { toast('Please type or pick an item name'); return; }
    if (!d.counters.length) { toast('Choose at least one counter'); return; }
    if (d.src === 'made' && (d.cost.trim() === '' || isNaN(Number(d.cost)))) { toast(`Please add the cost per ${d.unit}`); return; }
    setBusy(true);
    const { error } = await supabase.rpc('wm_save', { p_id: d.id, p_name: d.name.trim(), p_src: d.src, p_item: d.item?.id ?? null, p_unit: d.src === 'made' ? d.unit : d.item?.unit ?? null, p_cost: d.src === 'made' ? Number(d.cost) : null, p_counters: d.counters });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    toast(`${d.src === 'stock' ? d.item?.name : d.name.trim()} saved for ${d.counters.map(cname).join(', ')}`);
    setD(null); void load();
  }

  const sugg = d && d.src === 'stock' && !d.item && d.name.trim().length > 0 ? stock.filter((s) => s.name.toLowerCase().includes(d.name.trim().toLowerCase())).slice(0, 8) : [];
  const tg = (id: number) => d && setD({ ...d, counters: d.counters.includes(id) ? d.counters.filter((x) => x !== id) : [...d.counters, id] });

  if (!items) return <div className="stack"><p className="muted">Loading…</p></div>;
  return (
    <div className="stack" style={{ maxWidth: 680 }}>
      <div className="card" style={{ display: 'grid', gap: 10 }}>
        <div><h2 style={{ margin: 0 }}>Wastage master</h2><div className="wm-sub">Items staff can pick when they log wastage, and which counters see them.</div></div>
        <div className="wm-note">Items the store issues to a counter still show up on their own. This list adds the rest, like things made at the counter.</div>
        <label className="field"><span>Search</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search an item" /></label>
        <div className="wm-tabs">{[{ id: 0, name: 'All' }, ...counters].map((c) => <button key={c.id} className={'wm-tab' + (tab === c.id ? ' on' : '')} onClick={() => setTab(c.id)}>{c.name}</button>)}</div>
        <div>
          {list.length === 0 && <div className="wm-sub" style={{ padding: '14px 0' }}>No item here yet. Tap Add wastage item.</div>}
          {list.map((i) => (
            <div key={i.id ?? 'a' + i.item_id} className={'wm-row' + (i.on ? '' : ' wm-off')}>
              <div onClick={() => open(i)} style={{ cursor: 'pointer' }}>
                <div className="wm-name">{i.name}</div>
                <div className="wm-sub">{i.src === 'made' ? 'Made here' : 'From store stock'} · {i.unit} · {i.src === 'made' ? `Rs ${i.cost} per ${i.unit}` : 'cost from store price'}</div>
                <div className="wm-chips">{i.counters.map((c) => <span key={c} className="wm-c">{cname(c)}</span>)}</div>
              </div>
              <button className={'wm-sw' + (i.on ? ' on' : '')} aria-label={i.on ? 'Switch off' : 'Switch on'} onClick={() => void flip(i)} />
            </div>))}
        </div>
      </div>
      <div className="wm-fab"><button className="btn primary" onClick={() => open()}>+ Add wastage item</button></div>

      {d && (
        <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) setD(null); }}>
          <div className="sheet">
            <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>{d.fixed || d.id ? 'Edit item' : 'Add wastage item'}</h2><button className="btn quiet" onClick={() => setD(null)}>Close</button></div>
            <div style={{ display: 'grid', gap: 14 }}>
              {!d.fixed && !d.id && <div className="field"><span>Where does it come from?</span><div className="seg"><button aria-pressed={d.src === 'stock'} onClick={() => setD({ ...d, src: 'stock', name: '', item: null })}>From store stock</button><button aria-pressed={d.src === 'made'} onClick={() => setD({ ...d, src: 'made', name: '', item: null })}>Made here</button></div></div>}
              {d.src === 'made' ? (<>
                <label className="field"><span>Name</span><input value={d.name} placeholder="For example Chicken Gravy" onChange={(e) => setD({ ...d, name: e.target.value })} /></label>
                <div className="wm-two">
                  <div className="field"><span>Counted in</span><div className="seg">{UNITS.map((u) => <button key={u} aria-pressed={d.unit === u} onClick={() => setD({ ...d, unit: u })}>{u}</button>)}</div></div>
                  <label className="field"><span>Cost per {d.unit} (Rs)</span><input inputMode="decimal" value={d.cost} placeholder="0" onChange={(e) => setD({ ...d, cost: e.target.value })} /></label>
                </div></>) : d.fixed ? (<div><b>{d.name}</b><div className="wm-sub">Cost comes from the store price.</div></div>) : (<>
                <label className="field"><span>Pick the store item</span><input value={d.item ? d.item.name : d.name} placeholder="Search a store item" onChange={(e) => setD({ ...d, item: null, name: e.target.value })} /></label>
                {sugg.length > 0 && <div className="wm-sugg">{sugg.map((s) => <button key={s.id} onClick={() => setD({ ...d, item: s, name: s.name })}>{s.name} <span className="wm-sub">{s.unit}</span></button>)}</div>}
                <div className="wm-sub">Cost comes from the store price, nothing to type.</div></>)}
              <div className="field"><span>Which counters can log this? (tap to choose)</span><div className="wm-pick">{counters.map((c) => <button key={c.id} className={d.counters.includes(c.id) ? 'on' : ''} onClick={() => tg(c.id)}>{c.name}</button>)}</div></div>
              <button className="btn primary" disabled={busy} onClick={() => void save()}>Save item</button>
            </div>
          </div>
        </div>)}
    </div>
  );
}
