import { useQtyGuard } from '../components/QtyGuard';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { errText } from '../lib/format';
import { useToast } from '../components/Toast';
import { Icon } from '../components/Icon';
import { getCounter } from '../components/StaffNav';
import '../counter-buttons.css';

interface HItem { id: number; name: string; unit: string; step: number; hint: string; kind: 'carry' | 'tea' }
interface Carry { id: number; name: string; unit: string; step: number; qty: number; left: number }
export interface HbHome { loc: number; name: string; closed: boolean; checked: boolean; carry: Carry[] }

const r1 = (n: number) => Math.round(n * 10) / 10;
const amt = (n: number, u: string) => `${u === 'g' ? Math.round(n) : r1(n)} ${u}`;
const short = (name: string) => name.split(' (')[0].toLowerCase();

function useLoc() {
  const { myLocations } = useSession();
  const [sp] = useSearchParams();
  const ids = myLocations.map((l) => l.id);
  return Number(sp.get('loc')) || getCounter(ids) || null;
}

function Head({ title, back }: { title: string; back: () => void }) {
  return <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><button className="btn quiet" onClick={back} aria-label="Back">←</button><h1 style={{ margin: 0 }}>{title}</h1></div>;
}

function Stepper({ v, set, step, max }: { v: number; set: (n: number) => void; step: number; max?: number }) {
  const clamp = (n: number) => Math.min(max ?? 100000, Math.max(0, r1(n)));
  return (
    <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
      <button className="btn secondary" style={{ width: 44, height: 44, borderRadius: '50%', fontSize: 22, padding: 0 }} onClick={() => set(clamp(v - step))} aria-label="Less">−</button>
      <input inputMode="decimal" value={v} onChange={(e) => set(clamp(parseFloat(e.target.value.replace(/[^0-9.]/g, '')) || 0))} style={{ width: 70, textAlign: 'center', fontWeight: 600, fontSize: 18 }} />
      <button className="btn secondary" style={{ width: 44, height: 44, borderRadius: '50%', fontSize: 22, padding: 0 }} onClick={() => set(clamp(v + step))} aria-label="More">+</button>
    </span>
  );
}

// At closing the counter says how much milk, coffee decoction, brewed tea and grated ginger is left.
export function HotBrewClose() {
  const nav = useNavigate(); const toast = useToast(); const loc = useLoc();
  const [d, setD] = useState<{ items: HItem[]; closed: boolean } | null>(null);
  const [v, setV] = useState<Record<number, number>>({});
  const [act, setAct] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false); const [sent, setSent] = useState(false);
  useEffect(() => { if (!loc) return; void supabase.rpc('hb_list', { p_loc: loc }).then(({ data, error }) => { if (error) { toast(errText(error)); return; } setD(data as { items: HItem[]; closed: boolean }); }); }, [loc, toast]);
  const { guard, node: guardNode } = useQtyGuard();
  if (!d) return <div className="phone"><p className="muted">Loading…</p></div>;
  const actOf = (i: HItem) => act[i.id] ?? (i.kind === 'tea' ? 'throw' : 'keep');
  const wasted = d.items.filter((i) => (v[i.id] ?? 0) > 0 && actOf(i) === 'throw');
  const staff = d.items.filter((i) => (v[i.id] ?? 0) > 0 && actOf(i) === 'staff');
  async function send() {
    if (!d) return;
    const ans = await guard(d.items.filter((i) => (v[i.id] ?? 0) > 0).map((i) => ({ kind: 'qty' as const, id: i.id, qty: v[i.id] ?? 0, mode: 'count' as const, baseTyped: true, name: i.name })));
    if (!ans) return;
    const nv = { ...v }; d.items.forEach((i) => { const o = ans['q:' + i.id]; if (o != null) nv[i.id] = o; });
    if (Object.keys(ans).length) setV(nv);
    setBusy(true);
    const counts: Record<string, { qty: number; action: string }> = {};
    d.items.forEach((i) => { counts[String(i.id)] = { qty: nv[i.id] ?? 0, action: actOf(i) }; });
    const { error } = await supabase.rpc('hb_close', { p_loc: loc, p_counts: counts });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    setSent(true);
  }
  if (sent || d.closed) return (
    <div className="phone"><div className="card" style={{ textAlign: 'center', display: 'grid', gap: 8, padding: '24px 18px' }}>
      <div style={{ color: 'var(--brand)', display: 'grid', placeItems: 'center' }}><Icon name="check" size={40} /></div>
      <b style={{ fontSize: 18 }}>Leftovers sent. Thank you.</b>
      {sent && <div className="small" style={{ display: 'grid', gap: 4, textAlign: 'left', marginTop: 6 }}>
        {d.items.map((i) => { const q = v[i.id] ?? 0; return <span key={i.id} className="row" style={{ justifyContent: 'space-between' }}><span>{short(i.name)}</span><b>{amt(q, i.unit)}{q > 0 ? ' · ' + (actOf(i) === 'throw' ? (i.kind === 'tea' ? 'wasted' : 'thrown away') : actOf(i) === 'staff' ? 'given to staff' : 'for tomorrow') : ''}</b></span>; })}
      </div>}
      {wasted.length > 0 && <p className="small muted">Wastage recorded for today.</p>}
      {staff.length > 0 && <p className="small muted">Tea given to staff is recorded, not counted as wastage.</p>}
      <p className="small muted">Tomorrow morning the app will show "Left from last night" with the milk, coffee decoction and ginger kept for tomorrow, so the first batch uses them first.</p></div>
      <button className="btn primary" onClick={() => nav('/')}>Back to my work</button></div>
  );
  return (
    <div className="phone" style={{ display: 'grid', gap: 12 }}>
      <Head title="Hot Brew leftovers" back={() => nav('/')} />
      <p className="small muted" style={{ margin: 0 }}>Enter what is left now. Leave 0 if none. Then choose what you will do with it.</p>
      {d.items.map((i) => {
        const q = v[i.id] ?? 0;
        const opts: [string, string][] = i.kind === 'tea' ? [['throw', 'Wasted'], ['staff', 'Given to staff']] : [['keep', 'Use tomorrow'], ['throw', 'Throw away']];
        return (
          <div key={i.id} className="card stack" style={{ gap: 8 }}>
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}><span><b>{i.name}</b><span className="small muted" style={{ display: 'block' }}>{i.hint}</span></span><b className="small muted">{i.unit}</b></div>
            <div style={{ display: 'flex', justifyContent: 'center' }}><Stepper v={q} set={(n) => setV({ ...v, [i.id]: n })} step={i.step} /></div>
            {q > 0 && <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>{opts.map(([k, label]) => <button key={k} className={'btn ' + (actOf(i) === k ? 'primary' : 'secondary')} style={{ flex: 1 }} onClick={() => setAct({ ...act, [i.id]: k })}>{label}</button>)}</div>}
          </div>
        );
      })}
      {wasted.length > 0 && <p className="banner" style={{ background: '#E8F3EE' }}>✓ {wasted.map((i) => `${amt(v[i.id], i.unit)} ${short(i.name)}`).join(', ')} will be recorded as wastage for today with your name.</p>}
      {staff.length > 0 && <p className="banner" style={{ background: '#E8F3EE' }}>✓ {staff.map((i) => `${amt(v[i.id], i.unit)} ${short(i.name)}`).join(', ')} will be recorded as given to staff.</p>}
      <button className="btn primary" disabled={busy} onClick={() => void send()}>Send leftovers</button>
      {guardNode}
    </div>
  );
}

// Morning: some of what was kept from last night is spoiled. The counter says how much, and wastage is recorded.
export function HotBrewSpoiled() {
  const nav = useNavigate(); const toast = useToast(); const loc = useLoc();
  const [carry, setCarry] = useState<Carry[] | null>(null);
  const [s, setS] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { void supabase.rpc('hb_home').then(({ data }) => { const m = (Array.isArray(data) ? (data as HbHome[]) : []).find((x) => x.loc === loc); setCarry(m?.carry ?? []); }); }, [loc]);
  if (!carry) return <div className="phone"><p className="muted">Loading…</p></div>;
  const bad = carry.filter((c) => (s[c.id] ?? 0) > 0);
  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc('hb_check_carry', { p_loc: loc, p_spoiled: Object.fromEntries(Object.entries(s).map(([k, x]) => [k, x])) });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    toast('Wastage recorded'); nav('/');
  }
  return (
    <div className="phone" style={{ display: 'grid', gap: 12 }}>
      <Head title="Left from last night" back={() => nav('/')} />
      <p className="small muted" style={{ margin: 0 }}>Enter how much of each is spoiled. Leave 0 for the ones that are fine.</p>
      <div className="card">
        {carry.map((c) => (
          <div key={c.id} className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap', padding: '8px 0', borderBottom: '1px solid var(--line, #eee)' }}>
            <span><b style={{ fontWeight: 500 }}>{c.name}</b><span className="small muted" style={{ display: 'block' }}>Left: {amt(c.qty, c.unit)}</span></span>
            <Stepper v={s[c.id] ?? 0} set={(n) => setS({ ...s, [c.id]: n })} step={c.step} max={c.qty} />
          </div>))}
      </div>
      {bad.length > 0 && <p className="banner" style={{ background: '#E8F3EE' }}>✓ {bad.map((c) => `${amt(s[c.id], c.unit)} ${short(c.name)}`).join(', ')} will be recorded as wastage for today with your name.</p>}
      <button className="btn primary" disabled={busy || !bad.length} onClick={() => void save()}>Record wastage</button>
      <button className="btn secondary" onClick={() => nav('/')}>Cancel</button>
    </div>
  );
}

interface Adm { counters: { id: number; name: string; on: boolean }[]; cost_dec: number | null; cost_tea: number | null; items: { id: number; name: string; unit: string }[];
  nights: { date: string; loc: string; rows: { id: number; qty: number; action: string }[]; spoiled: { id: number; qty: number }[]; value: number }[] }

// Owner: which counters have the leftovers closing, what the leftovers cost, and the last 7 nights.
export function HotBrewMenu() {
  const nav = useNavigate();
  const loc = useLoc();
  const [home, setHome] = useState<HbHome[] | null>(null);
  useEffect(() => { void supabase.rpc('hb_home').then(({ data }) => setHome(Array.isArray(data) ? (data as HbHome[]) : [])); }, []);
  if (!home) return <div className="phone"><p className="muted">Loading…</p></div>;
  const me = home.find((x) => x.loc === loc) ?? home[0];
  if (!me) return <div className="phone"><Head title="Hot Brew leftovers" back={() => nav('/')} /><p className="banner">Your counter does not have the leftovers closing.</p></div>;
  const q = `?loc=${me.loc}`;
  const card = (icon: string, name: string, sub: string, go: string, danger = false, chip?: string) => (
    <button className="mn-card" onClick={() => nav(go)} style={danger ? { borderColor: '#F1C2BC', background: 'var(--bad-bg)' } : undefined}>
      <Icon name={icon} size={26} stroke={1.6} />
      <span style={{ flex: 1, textAlign: 'left' }}><b>{name}</b><span className="s">{sub}</span></span>
      {chip && <span className={'chip ' + (me.closed ? 'done' : 'due')}>{chip}</span>}
    </button>
  );
  return (
    <div className="phone" style={{ display: 'grid', gap: 12 }}>
      <Head title="Hot Brew leftovers" back={() => nav('/')} />
      <p className="small muted" style={{ margin: 0 }}>{me.name}</p>
      {me.carry.length > 0 && !me.checked && card('box', "Check last night's leftovers", 'Is anything spoiled this morning?', `/hotbrew-spoiled${q}`, true)}
      {card('calbars', "Tonight's leftovers", 'Milk, decoction, tea, ginger. Keep or throw away.', `/hotbrew-closing${q}`, false, me.closed ? 'Sent' : 'Tonight')}
      {card('trash', 'Log wastage', 'Dropped, burnt or spoiled', '/wastage-log')}
    </div>
  );
}

export function HotBrewAdmin() {
  const toast = useToast();
  const [a, setA] = useState<Adm | null>(null);
  const [on, setOn] = useState<Record<number, boolean>>({});
  const [cd, setCd] = useState(''); const [ct, setCt] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('hb_admin'); if (error) { toast(errText(error)); return; }
    const x = data as Adm; setA(x); setOn(Object.fromEntries(x.counters.map((c) => [c.id, c.on]))); setCd(x.cost_dec ? String(x.cost_dec) : ''); setCt(x.cost_tea ? String(x.cost_tea) : '');
  }, [toast]);
  useEffect(() => { void load(); }, [load]);
  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc('hb_admin_save', { p_counters: Object.entries(on).filter(([, v]) => v).map(([k]) => Number(k)), p_cost_dec: parseFloat(cd) || 0, p_cost_tea: parseFloat(ct) || 0 });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    toast('Saved'); void load();
  }
  if (!a) return <div className="stack"><p className="muted">Loading…</p></div>;
  const nm = (id: number) => a.items.find((i) => i.id === id);
  const lab = (id: number, q: number) => { const i = nm(id); return i ? `${amt(q, i.unit)} ${short(i.name)}` : ''; };
  const act = (x: string) => (x === 'keep' ? 'for tomorrow' : x === 'staff' ? 'given to staff' : x === 'throw' ? 'wasted' : '');
  return (
    <div className="stack" style={{ maxWidth: 680 }}>
      <h1>Hot Brew leftovers</h1>
      <div className="card stack" style={{ gap: 6 }}>
        <b>Last 7 nights</b>
        {a.nights.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Nothing sent yet.</p> : a.nights.map((n) => (
          <div key={n.date + n.loc} style={{ borderTop: '1px solid #eee', paddingTop: 8 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}><b>{new Date(n.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })} · {n.loc}</b>{n.value > 0 && <span className="chip late">Wasted Rs {n.value}</span>}</div>
            <div className="small" style={{ display: 'grid', gap: 2, marginTop: 4 }}>
              {n.rows.filter((r) => r.qty > 0).map((r) => <span key={r.id}>{lab(r.id, r.qty)} · {act(r.action)}</span>)}
              {n.rows.every((r) => r.qty === 0) && <span className="muted">Nothing left</span>}
              {n.spoiled.length > 0 && <span style={{ color: 'var(--bad)' }}>Next morning spoiled: {n.spoiled.map((s) => lab(s.id, s.qty)).join(', ')}</span>}
            </div>
          </div>))}
      </div>
      <div className="card stack" style={{ gap: 6 }}>
        <b>Counters that have the leftovers closing</b>
        {a.counters.map((c) => <label key={c.id} className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}><span>{c.name}</span><input type="checkbox" checked={!!on[c.id]} onChange={(e) => setOn({ ...on, [c.id]: e.target.checked })} style={{ width: 22, height: 22 }} /></label>)}
      </div>
      <div className="card stack" style={{ gap: 8 }}>
        <b>Cost of what is made here</b>
        <p className="small muted" style={{ margin: 0 }}>Used to show the rupee value of wastage. Milk and ginger use their normal item cost.</p>
        <label className="row" style={{ justifyContent: 'space-between' }}><span>1 L coffee decoction (Rs)</span><input inputMode="decimal" value={cd} onChange={(e) => setCd(e.target.value)} style={{ width: 90, textAlign: 'right' }} /></label>
        <label className="row" style={{ justifyContent: 'space-between' }}><span>1 L brewed tea (Rs)</span><input inputMode="decimal" value={ct} onChange={(e) => setCt(e.target.value)} style={{ width: 90, textAlign: 'right' }} /></label>
      </div>
      <button className="btn primary" disabled={busy} onClick={() => void save()}>Save</button>
    </div>
  );
}
