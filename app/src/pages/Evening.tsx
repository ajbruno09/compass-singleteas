import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSession } from '../lib/session';
import { getCounter } from '../components/StaffNav';
import { supabase } from '../lib/supabase';
import { errText } from '../lib/format';
import { useToast } from '../components/Toast';
import { Icon } from '../components/Icon';

export interface EvState {
  phase: 'before' | 'open' | 'late' | 'closed';
  wastage_entries: number; wastage_none: boolean; wastage_done: boolean;
  closing_required: boolean; closing_done: boolean; indent_done: boolean;
  override_closing: boolean; override_indent: boolean;
  applies: boolean;
  open_at: string; due_at: string; seal_at: string;
}

const tm = (iso: string) => {
  const d = new Date(iso); let h = d.getHours(); const m = d.getMinutes(); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12;
  return `${h}${m ? ':' + String(m).padStart(2, '0') : ''} ${ap}`.replace(/^12 am$/, '12 midnight');
};

export function useEvening(loc: number | null | undefined) {
  const [s, setS] = useState<EvState | null>(null);
  const load = useCallback(async () => {
    if (!loc) { setS(null); return; }
    const { data } = await supabase.rpc('evening_status', { p_location: loc });
    setS((data as EvState) ?? null);
  }, [loc]);
  useEffect(() => { void load(); }, [load]);
  return { s, reload: load };
}

// What stops a step: the one that has to be finished first.
export function lockReason(s: EvState | null, step: 'closing' | 'indent'): 'wastage' | 'closing' | null {
  if (!s || !s.applies) return null;
  if (step === 'closing') return s.wastage_done || s.override_closing || s.override_indent ? null : 'wastage';
  if (s.override_indent) return null;
  if (!s.wastage_done) return 'wastage';
  if (s.closing_required && !s.closing_done) return 'closing';
  return null;
}

export function LockedStep({ why, back }: { why: 'wastage' | 'closing'; back?: () => void }) {
  const nav = useNavigate();
  return (
    <div className="stack">
      <div className="card" style={{ textAlign: 'center', display: 'grid', gap: 10, padding: '26px 18px' }}>
        <div style={{ color: 'var(--warn)', display: 'grid', placeItems: 'center' }}><Icon name="clock" size={38} /></div>
        <b style={{ fontSize: 18 }}>{why === 'wastage' ? 'Please confirm wastage is complete first' : 'Please finish closing stock first'}</b>
        <p className="small muted">{why === 'wastage' ? 'Tap that all of today\'s wastage is done. Then closing stock opens.' : 'The indent is worked out from what is left in your store. Do closing stock, then come back.'}</p>
      </div>
      <button className="btn primary" onClick={() => nav(why === 'wastage' ? '/wastage-day' : '/closing')}>{why === 'wastage' ? 'Go to wastage' : 'Go to closing stock'}</button>
      <button className="btn secondary" onClick={() => (back ? back() : nav('/'))}>Back</button>
    </div>
  );
}

function Step({ n, label, state, sub, go }: { n: number; label: string; state: 'done' | 'now' | 'locked' | 'late'; sub?: string; go: () => void }) {
  const chip = state === 'done' ? 'Done' : state === 'now' ? 'Do this now' : state === 'late' ? 'Late, do now' : 'Locked';
  const cls = state === 'done' ? 'ok' : state === 'locked' ? '' : state === 'late' ? 'late' : 'due';
  return (
    <button onClick={go} style={{ background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer', textAlign: 'left', display: 'grid', gap: 2, opacity: state === 'locked' ? 0.6 : 1 }}>
      <span className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
        <span className="lbl"><b style={{ width: 22, height: 22, borderRadius: '50%', background: state === 'done' ? 'var(--brand)' : '#E6E6E0', color: state === 'done' ? '#fff' : 'inherit', display: 'inline-grid', placeItems: 'center', fontSize: 13 }}>{state === 'done' ? '✓' : n}</b> {label}</span>
        <span className={'chip ' + cls}>{chip}</span>
      </span>
      {sub && <span className="small muted" style={{ paddingLeft: 30 }}>{sub}</span>}
    </button>
  );
}

// The three steps, for one counter. Wastage, then closing stock, then the indent.
export function EveningCard({ loc, name }: { loc: number; name?: string }) {
  const nav = useNavigate();
  const { s, reload } = useEvening(loc);
  useEffect(() => { const t = window.setInterval(() => void reload(), 60000); return () => window.clearInterval(t); }, [reload]);
  if (!s || !s.applies) return null;
  const late = s.phase === 'late';
  const wl = lockReason(s, 'closing'), il = lockReason(s, 'indent');
  const act = (r: 'wastage' | 'closing' | null) => (r === null ? 'now' : 'locked') as 'now' | 'locked';
  const fin = (s.wastage_done && (s.closing_done || !s.closing_required) && s.indent_done);
  const wsub = s.wastage_done ? (s.wastage_entries > 0 ? `${s.wastage_entries} logged, confirmed complete` : 'You said no wastage today') : s.wastage_entries > 0 ? `${s.wastage_entries} logged. Confirm when all is done` : 'Log it through the day, then confirm';
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>{name ? `Tonight, ${name}` : 'Tonight'}</b>
        {s.phase === 'before' && <span className="small muted">Opens {tm(s.open_at)}</span>}
      </div>
      {s.phase === 'closed' && !fin && <p className="banner warn">The window is over. Steps not finished are marked missed and Admin is told.</p>}
      {(s.phase === 'open' || late) && !fin && <p className="small muted" style={{ margin: 0 }}>{late ? `Late. Please finish now. It shuts at ${tm(s.seal_at)}.` : `Open until ${tm(s.due_at)}. Do all three before then.`}</p>}
      {fin && <p className="small" style={{ margin: 0, color: 'var(--brand)' }}>All three are done. Thank you.</p>}
      <Step n={1} label="Wastage" state={s.wastage_done ? 'done' : late ? 'late' : 'now'} sub={wsub} go={() => nav(`/wastage-day?loc=${loc}`)} />
      <Step n={2} label="Closing stock" state={(s.closing_done || !s.closing_required) ? 'done' : wl ? 'locked' : late ? 'late' : 'now'}
        sub={s.closing_required ? (wl ? 'Confirm wastage first' : undefined) : 'Nothing to count'} go={() => (wl ? nav(`/wastage-day?loc=${loc}`) : nav('/closing'))} />
      <Step n={3} label="Indent" state={s.indent_done ? 'done' : il ? 'locked' : late ? 'late' : act(il)}
        sub={il === 'wastage' ? 'Confirm wastage first' : il === 'closing' ? 'Finish closing stock first' : undefined}
        go={() => (il === 'wastage' ? nav(`/wastage-day?loc=${loc}`) : il === 'closing' ? nav('/closing') : nav(`/indent?loc=${loc}`))} />
    </div>
  );
}

// Step 1 screen: log wastage, or say there is none.
export function WastageDay() {
  const nav = useNavigate();
  const toast = useToast();
  const { myLocations } = useSession();
  const [sp] = useSearchParams();
  const myLoc = Number(sp.get('loc')) || getCounter(myLocations.map((l) => l.id)) || null;
  const { s, reload } = useEvening(myLoc);
  const [busy, setBusy] = useState(false);
  const none = async () => {
    if (!myLoc) return; setBusy(true);
    const { error } = await supabase.rpc('evening_no_wastage', { p_location: myLoc });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    await reload();
  };
  return (
    <div className="stack">
      <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><button className="btn quiet" onClick={() => nav('/')} aria-label="Back">←</button><h1 style={{ margin: 0 }}>Wastage today</h1></div>
      {s?.wastage_done && <p className="banner" style={{ background: '#E8F3EE' }}>{s.wastage_entries > 0 ? `You told us wastage is complete for today (${s.wastage_entries} logged). Closing stock is open.` : 'You said there was no wastage today. Closing stock is open.'}</p>}
      <p className="muted small">Log wastage any time in the day, as it happens. Before closing stock, confirm that all of today's wastage is done.</p>
      <button className="btn primary" onClick={() => nav('/wastage-log')}>Log wastage</button>
      {s && !s.wastage_done && (
        <>
          <button className="btn secondary" disabled={busy} onClick={() => void none()}>{s.wastage_entries > 0 ? 'That is all the wastage for today' : 'No wastage today'}</button>
          <p className="small muted">{s.wastage_entries > 0 ? `${s.wastage_entries} logged so far. Tap this only when nothing more will be wasted today.` : 'Admin can see that you said so.'}</p>
        </>
      )}
      {s?.wastage_done && <button className="btn primary" onClick={() => nav('/closing')}>Go to closing stock</button>}
    </div>
  );
}

interface Row extends EvState { id: number; name: string; none_days: number; missed_days: number }
// Admin: where every counter is tonight.
export function EveningAdmin() {
  const toast = useToast();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [ask, setAsk] = useState<{ id: number; name: string; step: 'closing' | 'indent' } | null>(null);
  const [why, setWhy] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('evening_overview');
    if (error) { toast(errText(error)); return; }
    setRows(((data as { counters: Row[] }).counters) ?? []);
  }, [toast]);
  useEffect(() => { void load(); }, [load]);
  const open = async () => {
    if (!ask) return;
    const { error } = await supabase.rpc('evening_override_open', { p_location: ask.id, p_step: ask.step, p_reason: why });
    if (error) { toast(errText(error)); return; }
    toast('Opened'); setAsk(null); setWhy(''); void load();
  };
  const w = (r: Row) => r.wastage_done ? (r.wastage_entries > 0 ? `${r.wastage_entries} logged, confirmed` : 'None today') : r.wastage_entries > 0 ? `${r.wastage_entries} logged, not confirmed` : 'Not yet';
  return (
    <div className="stack">
      <h1>Tonight's steps by counter</h1>
      <p className="muted small">Wastage, then closing stock, then the indent.</p>
      {rows === null ? <p className="muted">Loading…</p> : rows.map((r) => (
        <div key={r.id} className="card stack" style={{ gap: 6 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}><b>{r.name}</b><span className="small muted">No wastage days: {r.none_days} of last 7{r.missed_days ? ` · missed ${r.missed_days}` : ''}</span></div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <span className={'chip ' + (r.wastage_done ? 'ok' : 'late')}>Wastage: {w(r)}</span>
            <span className={'chip ' + ((r.closing_done || !r.closing_required) ? 'ok' : 'late')}>Closing: {r.closing_done ? 'Done' : r.closing_required ? 'Not yet' : 'Nothing to count'}</span>
            <span className={'chip ' + (r.indent_done ? 'ok' : 'late')}>Indent: {r.indent_done ? 'Done' : 'Not yet'}</span>
          </div>
          {!r.indent_done && <div className="row" style={{ gap: 6 }}>
            {!r.wastage_done && !r.override_closing && <button className="btn secondary" onClick={() => setAsk({ id: r.id, name: r.name, step: 'closing' })}>Open closing early</button>}
            {!r.override_indent && <button className="btn secondary" onClick={() => setAsk({ id: r.id, name: r.name, step: 'indent' })}>Open indent early</button>}
            {(r.override_closing || r.override_indent) && <span className="small muted">Opened early by Admin</span>}
          </div>}
        </div>
      ))}
      {ask && (
        <div className="card stack">
          <b>{ask.step === 'closing' ? 'Open closing' : 'Open the indent'} for {ask.name}</b>
          <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why? For example: chef was on leave" />
          <button className="btn primary" disabled={!why.trim()} onClick={() => void open()}>Open it</button>
          <button className="btn secondary" onClick={() => setAsk(null)}>Cancel</button>
        </div>
      )}
    </div>
  );
}
