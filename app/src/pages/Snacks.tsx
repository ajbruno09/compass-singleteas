import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { errText } from '../lib/format';
import { useToast } from '../components/Toast';
import { Icon } from '../components/Icon';
import { getCounter } from '../components/StaffNav';

interface SItem { id: number; name: string; grp: string }
interface SList { items: SItem[]; closed: boolean; counts: Record<string, number>; log: { at: string; lines: string }[]; last: Record<string, number> }
interface Gap { date: string; snack_id: number; name: string; had: number; sold: number; expected: number; counted: number; gap: number }

const tm = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();

function useLoc() {
  const { myLocations } = useSession();
  const [sp] = useSearchParams();
  const ids = myLocations.map((l) => l.id);
  return Number(sp.get('loc')) || getCounter(ids) || null;
}

function Stepper({ v, set, by }: { v: number; set: (n: number) => void; by: number }) {
  return (
    <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
      <button className="btn secondary" style={{ width: 44, height: 44, borderRadius: '50%', fontSize: 22, padding: 0 }} onClick={() => set(Math.max(0, v - by))} aria-label="Less">−</button>
      <input inputMode="numeric" value={v} onChange={(e) => set(Number(e.target.value.replace(/[^0-9]/g, '')) || 0)} style={{ width: 64, textAlign: 'center', fontWeight: 600, fontSize: 18 }} />
      <button className="btn secondary" style={{ width: 44, height: 44, borderRadius: '50%', fontSize: 22, padding: 0 }} onClick={() => set(v + by)} aria-label="More">+</button>
    </span>
  );
}

function SearchBox({ q, set }: { q: string; set: (s: string) => void }) {
  return (
    <div style={{ position: 'sticky', top: 0, zIndex: 5, background: 'var(--bg)', padding: '6px 0' }}>
      <div style={{ position: 'relative' }}>
        <input type="search" placeholder="Search a snack" value={q} onChange={(e) => set(e.target.value)} style={{ width: '100%', height: 46, padding: '0 40px 0 14px', fontSize: 16, borderRadius: 12 }} />
        {q && <button onClick={() => set('')} aria-label="Clear" style={{ position: 'absolute', right: 6, top: 7, width: 32, height: 32, border: 0, background: 'none', fontSize: 20, color: 'var(--ink-3)', cursor: 'pointer' }}>×</button>}
      </div>
    </div>
  );
}

function Grouped({ items, row, search = '' }: { items: SItem[]; row: (i: SItem) => JSX.Element; search?: string }) {
  const f = search.trim().toLowerCase();
  const groups = useMemo(() => { const m = new Map<string, SItem[]>(); items.filter((i) => !f || i.name.toLowerCase().includes(f)).forEach((i) => { m.set(i.grp, [...(m.get(i.grp) ?? []), i]); }); return [...m.entries()]; }, [items, f]);
  if (!groups.length) return <p className="small muted" style={{ margin: '10px 0' }}>No snack found. Try another word.</p>;
  return <>{groups.map(([g, xs]) => (
    <div key={g}><div className="hsec" style={{ margin: '12px 0 2px' }}>{g}</div>
      {xs.map((i) => <div key={i.id} className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap', padding: '8px 0', borderBottom: '1px solid var(--line, #eee)' }}><b style={{ fontWeight: 500 }}>{i.name}</b>{row(i)}</div>)}
    </div>))}</>;
}

function Head({ title, back }: { title: string; back: () => void }) {
  return <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><button className="btn quiet" onClick={back} aria-label="Back">←</button><h1 style={{ margin: 0 }}>{title}</h1></div>;
}

// The Snacks button on the home screen opens this page.
export function SnacksMenu() {
  const nav = useNavigate(); const { myLocations } = useSession();
  const [sp] = useSearchParams();
  const [home, setHome] = useState<SnackHome[] | null>(null);
  useEffect(() => { void supabase.rpc('snack_home').then(({ data }) => setHome(Array.isArray(data) ? (data as SnackHome[]) : [])); }, []);
  const ids = myLocations.map((l) => l.id);
  const loc = Number(sp.get('loc')) || getCounter(ids) || null;
  if (!home) return <div className="phone"><p className="muted">Loading…</p></div>;
  const me = home.find((x) => x.loc === loc) ?? home[0];
  if (!me) return <div className="phone"><Head title="Snacks" back={() => nav('/')} /><p className="banner">Your counter does not have the snacks shelf.</p></div>;
  const q = `?loc=${me.loc}`;
  const card = (icon: string, name: string, sub: string, chip: string | null, cls: string, go: string, danger = false) => (
    <button className="countercard" onClick={() => nav(go)} style={danger ? { borderColor: 'var(--bad)', background: 'var(--bad-bg)' } : undefined}>
      <Icon name={icon} size={26} stroke={1.6} />
      <span style={{ flex: 1, textAlign: 'left' }}><span className="name" style={{ display: 'block', fontSize: 16 }}>{name}</span><span className="small muted">{sub}</span></span>
      {chip && <span className={'chip ' + cls}>{chip}</span>}
    </button>
  );
  return (
    <div className="phone" style={{ display: 'grid', gap: 12 }}>
      <Head title="Snacks" back={() => nav('/')} />
      <p className="small muted" style={{ margin: 0 }}>{me.name}</p>
      {me.open_gaps > 0 && card('box', "Yesterday's snacks did not match", 'Tell us what happened to them. Do this first.', `${me.open_gaps} to answer`, 'late', `/snacks-gaps${q}`, true)}
      {card('inbox', 'Snacks received', 'Add each time the kitchen sends snacks', me.received ? `${me.received} entries today` : 'None yet', 'done', `/snacks-received${q}`)}
      {card('calbars', 'Snacks closing count', 'Count what is left on the counter', me.closed ? 'Sent' : 'Tonight', me.closed ? 'done' : 'due', `/snacks-closing${q}`)}
      {me.open_gaps > 0 && <p className="small muted" style={{ margin: 0 }}>New snacks received can be added again once yesterday's mismatches are answered.</p>}
    </div>
  );
}

// Each time the kitchen sends snacks, the counter adds them here.
export function SnacksReceive() {
  const nav = useNavigate(); const toast = useToast(); const loc = useLoc();
  const [d, setD] = useState<SList | null>(null);
  const [q, setQ] = useState<Record<number, number>>({});
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { if (!loc) return; const { data, error } = await supabase.rpc('snack_list', { p_loc: loc }); if (error) { toast(errText(error)); return; } setD(data as SList); }, [loc, toast]);
  useEffect(() => { void load(); }, [load]);
  const lines = Object.entries(q).filter(([, n]) => n > 0).map(([id, qty]) => ({ id: Number(id), qty }));
  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc('snack_receive', { p_loc: loc, p_lines: lines });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    toast('Saved'); setQ({}); setFind(''); void load();
  }
  if (!d) return <div className="phone"><p className="muted">Loading…</p></div>;
  return (
    <div className="phone">
      <Head title="Snacks received" back={() => nav('/')} />
      {d.closed ? <p className="banner" style={{ background: '#E8F3EE' }}>Closing is already sent for today. Thank you.</p> : <>
        <p className="small muted">Tap + for each snack the kitchen sent, or search for one. Press Save. You can do this many times in the day.</p>
        <SearchBox q={find} set={setFind} />
        <div className="card"><Grouped search={find} items={d.items} row={(i) => <Stepper v={q[i.id] ?? 0} set={(n) => setQ({ ...q, [i.id]: n })} by={1} />} /></div>
        <button className="btn primary" disabled={busy || !lines.length} onClick={() => void save()}>Save what came{lines.length ? ` (${lines.length} ${lines.length === 1 ? 'snack' : 'snacks'})` : ''}</button>
      </>}
      <div className="card"><b>Today so far</b>
        {d.log.length === 0 ? <p className="small muted" style={{ margin: '6px 0 0' }}>Nothing yet.</p> : <div className="small" style={{ display: 'grid', gap: 4, marginTop: 6 }}>{d.log.map((l) => <span key={l.at}>{tm(l.at)} · {l.lines}</span>)}</div>}
      </div>
    </div>
  );
}

// At closing, the counter counts what is left. The check with the POS happens in the morning.
export function SnacksClose() {
  const nav = useNavigate(); const toast = useToast(); const loc = useLoc();
  const [d, setD] = useState<SList | null>(null);
  const [v, setV] = useState<Record<number, number>>({});
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState(false); const [sent, setSent] = useState(false);
  useEffect(() => { if (!loc) return; void supabase.rpc('snack_list', { p_loc: loc }).then(({ data, error }) => { if (error) { toast(errText(error)); return; } setD(data as SList); }); }, [loc, toast]);
  async function send() {
    setBusy(true);
    const { error } = await supabase.rpc('snack_close', { p_loc: loc, p_counts: v });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    setSent(true);
  }
  if (!d) return <div className="phone"><p className="muted">Loading…</p></div>;
  if (sent || d.closed) return (
    <div className="phone"><div className="card" style={{ textAlign: 'center', display: 'grid', gap: 8, padding: '28px 18px' }}>
      <div style={{ color: 'var(--brand)', display: 'grid', placeItems: 'center' }}><Icon name="check" size={40} /></div>
      <b style={{ fontSize: 18 }}>Snacks closing is sent. Thank you.</b>
      <p className="small muted">Tomorrow morning we check it with the POS sales. If something does not match, we will ask you what happened.</p></div>
      <button className="btn primary" onClick={() => nav('/')}>Back to my work</button></div>
  );
  return (
    <div className="phone">
      <Head title="Snacks closing count" back={() => nav('/')} />
      <p className="small muted">Count what is left on the counter now. Leave 0 if none. You can search for one snack.</p>
      <SearchBox q={find} set={setFind} />
      <div className="card"><Grouped search={find} items={d.items} row={(i) => <Stepper v={v[i.id] ?? 0} set={(n) => setV({ ...v, [i.id]: n })} by={1} />} /></div>
      <button className="btn primary" disabled={busy} onClick={() => void send()}>Send closing count</button>
    </div>
  );
}

// Next morning: the snacks that did not match the POS. The counter says what happened.
export function SnacksGaps() {
  const nav = useNavigate(); const toast = useToast(); const loc = useLoc();
  const [gaps, setGaps] = useState<Gap[] | null>(null);
  const load = useCallback(async () => { if (!loc) return; const { data, error } = await supabase.rpc('snack_open_gaps', { p_loc: loc }); if (error) { toast(errText(error)); return; } setGaps(data as Gap[]); }, [loc, toast]);
  useEffect(() => { void load(); }, [load]);
  async function say(g: Gap, reason: string) {
    const { error } = await supabase.rpc('snack_explain', { p_loc: loc, p_date: g.date, p_snack: g.snack_id, p_reason: reason });
    if (error) { toast(errText(error)); return; }
    toast(reason === 'Wasted' ? 'Wastage recorded' : 'Thank you'); void load();
  }
  const day = (s: string) => new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <div className="phone">
      <Head title="Yesterday's snacks" back={() => nav('/')} />
      <p className="small muted">We compared your count with what was received and what the POS sold. These did not match.</p>
      {gaps === null ? <p className="muted">Loading…</p> : gaps.length === 0 ? <div className="card" style={{ color: 'var(--brand)' }}><b>✓ All done. Everything is answered.</b></div> : gaps.map((g) => (
        <div key={g.date + g.snack_id} className="card stack" style={{ gap: 8, borderColor: '#F3B48E' }}>
          <b>{g.name}: {Math.abs(g.gap)} {g.gap < 0 ? 'fewer' : 'more'} than expected</b>
          <p className="small muted" style={{ margin: 0 }}>{day(g.date)} · had {g.had}, sold {g.sold}, should be {g.expected}, you counted {g.counted}</p>
          <p className="small" style={{ margin: 0 }}>{g.gap < 0 ? 'What happened to them?' : 'Why are there more?'}</p>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {(g.gap < 0 ? ['Wasted', 'Given free', 'Staff ate', 'Not sure'] : ['Kitchen sent more', 'Sale not rung', 'Not sure']).map((o) => <button key={o} className="btn secondary" onClick={() => void say(g, o)}>{o}</button>)}
          </div>
          {g.gap < 0 && <p className="small muted" style={{ margin: 0 }}>"Wasted" is recorded as wastage for that day, with your name.</p>}
        </div>
      ))}
    </div>
  );
}

interface Adm { tol: number; counters: { id: number; name: string; on: boolean }[]; items: { id: number; name: string; grp: string; active: boolean }[];
  gaps: { date: string; name: string; gap: number; status: string; reason: string | null; value: number }[]; days_checked: number }

// Admin: which counters have the snacks shelf, which snacks, and last week's gaps.
export function SnacksAdmin() {
  const toast = useToast();
  const [a, setA] = useState<Adm | null>(null);
  const [on, setOn] = useState<Record<number, boolean>>({}); const [off, setOff] = useState<Record<number, boolean>>({}); const [tol, setTol] = useState(1);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('snack_admin'); if (error) { toast(errText(error)); return; }
    const x = data as Adm; setA(x); setTol(x.tol);
    setOn(Object.fromEntries(x.counters.map((c) => [c.id, c.on]))); setOff(Object.fromEntries(x.items.filter((i) => !i.active).map((i) => [i.id, true])));
  }, [toast]);
  useEffect(() => { void load(); }, [load]);
  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc('snack_admin_save', { p_counters: Object.entries(on).filter(([, v]) => v).map(([k]) => Number(k)), p_off: Object.entries(off).filter(([, v]) => v).map(([k]) => Number(k)), p_tol: tol });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    toast('Saved'); void load();
  }
  if (!a) return <div className="stack"><p className="muted">Loading…</p></div>;
  const groups = [...new Set(a.items.map((i) => i.grp))];
  const unsure = a.gaps.filter((g) => g.status === 'open' || g.status === 'unsure');
  const lost = unsure.reduce((s, g) => s + (g.gap < 0 ? g.value : 0), 0);
  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <h1>Snacks counter</h1>
      <div className="card stack" style={{ gap: 6 }}>
        <b>Last 7 days</b>
        <p className="small muted" style={{ margin: 0 }}>{a.days_checked} days checked with the POS. {unsure.length ? `${unsure.length} gaps not explained, about Rs ${lost} of stock.` : 'No unexplained gaps.'}</p>
        {a.gaps.length > 0 && <table style={{ width: '100%', fontSize: 14, borderCollapse: 'collapse' }}><tbody>{a.gaps.map((g, i) => (
          <tr key={i} style={{ borderTop: '1px solid #eee' }}><td style={{ padding: '6px 0' }}>{g.date.slice(5)}</td><td>{g.name}</td><td style={{ color: g.gap < 0 ? 'var(--bad)' : 'var(--info)' }}>{g.gap > 0 ? '+' : ''}{g.gap}</td>
            <td style={{ textAlign: 'right' }}>{g.status === 'open' ? 'Waiting' : g.status === 'unsure' ? 'Not sure' : g.reason}</td></tr>))}</tbody></table>}
      </div>
      <div className="card stack" style={{ gap: 6 }}>
        <b>Counters that have the snacks shelf</b>
        <p className="small muted" style={{ margin: 0 }}>These counters get "Snacks received" and "Snacks closing count".</p>
        {a.counters.map((c) => <label key={c.id} className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}><span>{c.name}</span><input type="checkbox" checked={!!on[c.id]} onChange={(e) => setOn({ ...on, [c.id]: e.target.checked })} style={{ width: 22, height: 22 }} /></label>)}
      </div>
      <div className="card stack" style={{ gap: 6 }}>
        <b>Snacks on the shelf</b>
        <p className="small muted" style={{ margin: 0 }}>Tap one to leave it out.</p>
        {groups.map((g) => <div key={g}><p className="small muted" style={{ margin: '6px 0 4px' }}>{g}</p><div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>{a.items.filter((i) => i.grp === g).map((i) => <button key={i.id} className={'btn ' + (off[i.id] ? 'secondary' : 'primary')} onClick={() => setOff({ ...off, [i.id]: !off[i.id] })}>{i.name}</button>)}</div></div>)}
      </div>
      <div className="card"><div className="row" style={{ justifyContent: 'space-between' }}><span>Allow a difference of up to <b>{tol}</b> pieces per snack</span>
        <span className="row" style={{ gap: 6 }}><button className="btn secondary" onClick={() => setTol(Math.max(0, tol - 1))}>−</button><button className="btn secondary" onClick={() => setTol(Math.min(20, tol + 1))}>+</button></span></div></div>
      <button className="btn primary" disabled={busy} onClick={() => void save()}>Save</button>
    </div>
  );
}

// The rows shown on the staff home screen.
export interface SnackHome { loc: number; name: string; closed: boolean; received: number; open_gaps: number }
