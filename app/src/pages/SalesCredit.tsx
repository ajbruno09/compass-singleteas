import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { errText } from '../lib/format';
import { useToast } from '../components/Toast';
import '../people.css';

interface Chef { id: string; name: string; sub: string }
interface Row { category: string; item: string; net: number; is_set: boolean; profile_id: string | null; mixed?: boolean }
const NONE = '__none';
const MIX = '__mix';
const key = (r: { category: string; item: string }) => r.category + '\u0001' + r.item;
const rs = (n: number) => 'Rs ' + Math.round(n).toLocaleString('en-IN');

// Which chef each dish counts toward on the chef's own sales graph. Nothing else uses this.
export function SalesCredit() {
  const { profile } = useSession();
  const toast = useToast();
  const [chefs, setChefs] = useState<Chef[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [cur, setCur] = useState<Record<string, string | null>>({});
  const [saved, setSaved] = useState<Record<string, string | null>>({});
  const [view, setView] = useState<'dish' | 'chef'>('dish');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  async function load() {
    const [c, l] = await Promise.all([supabase.rpc('credit_chefs'), supabase.rpc('credit_list')]);
    if (c.error || l.error) { toast(errText(c.error ?? l.error)); return; }
    const rr = (l.data as Row[]) ?? [];
    const m: Record<string, string | null> = {};
    rr.forEach((r) => { m[key(r)] = r.is_set ? (r.mixed ? MIX : (r.profile_id ?? NONE)) : null; });
    setChefs((c.data as Chef[]) ?? []); setRows(rr); setCur(m); setSaved(m); setLoaded(true);
  }
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const cats = useMemo(() => [...new Set(rows.map((r) => r.category))], [rows]);
  const changed = rows.filter((r) => cur[key(r)] !== saved[key(r)]);
  const unset = rows.filter((r) => cur[key(r)] == null);

  const totals = (m: Record<string, string | null>) => {
    const t: Record<string, number> = {}; chefs.forEach((c) => { t[c.id] = 0; }); t[NONE] = 0;
    rows.forEach((r) => { const v = m[key(r)]; if (v && t[v] !== undefined) t[v] += Number(r.net); });
    return t;
  };
  const now = totals(cur), was = totals(saved);
  const mx = Math.max(1, ...chefs.map((c) => now[c.id]));

  function setCat(cat: string, v: string) { setCur((p) => { const n = { ...p }; rows.filter((r) => r.category === cat).forEach((r) => { n[key(r)] = v; }); return n; }); setOpen((s) => new Set(s).add(cat)); }
  function setOne(r: Row, v: string) { setCur((p) => ({ ...p, [key(r)]: v })); setOpen((s) => new Set(s).add(r.category)); }
  const toggle = (c: string) => setOpen((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n; });

  async function save() {
    setBusy(true);
    const payload = changed.filter((r) => cur[key(r)] != null).map((r) => ({ category: r.category, item: r.item, profile_id: cur[key(r)] === NONE || cur[key(r)] === MIX ? null : cur[key(r)], mixed: cur[key(r)] === MIX }));
    const { error } = await supabase.rpc('credit_save', { p_rows: payload });
    setBusy(false);
    if (error) { toast(errText(error)); return; }
    toast(unset.length ? `Saved. ${unset.length} dish${unset.length > 1 ? 'es are' : ' is'} still not set.` : 'Saved. Chef graphs now follow this.');
    void load();
  }

  if (profile?.role !== 'owner') return <div className="pp"><p className="muted">Only the owner can open this page.</p></div>;
  if (!loaded) return <div className="pp"><p className="muted">Loading…</p></div>;

  const ql = q.trim().toLowerCase();
  const sel = (v: string | null, onChange: (v: string) => void, mixed = false) => (
    <select className="pp-in sc-pick" value={mixed ? '__m' : v ?? ''} onChange={(e) => onChange(e.target.value)} onClick={(e) => e.stopPropagation()}>
      {mixed && <option value="__m" disabled>Mixed</option>}{v == null && !mixed && <option value="" disabled>Not set</option>}
      {chefs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value={MIX}>Mixed (split by parts)</option><option value={NONE}>No one</option>
    </select>
  );

  return (
    <div className="pp">
      <div className="pagehead">
        <div><p className="label">Team</p><h1>Sales credit</h1></div>
        <div className="tabs"><button className={view === 'dish' ? 'on' : ''} onClick={() => setView('dish')}>By dish</button><button className={view === 'chef' ? 'on' : ''} onClick={() => setView('chef')}>By chef</button></div>
      </div>
      <div className="pp-note" style={{ background: 'var(--info-bg, #E8EFFA)', color: '#17407A' }}><span>This only changes the <b>sales graph on each chef's own screen</b>. Department sales, reports and the POS grouping are not affected.</span></div>
      {unset.length > 0 && <div className="pp-note" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}><span><b>{unset.length} dish{unset.length > 1 ? 'es are' : ' is'} not credited to anyone yet:</b> {unset.slice(0, 6).map((r) => r.item).join(', ')}{unset.length > 6 ? ` and ${unset.length - 6} more` : ''}.</span>
        <button className="pp-btn" onClick={() => { setQ(''); setView('dish'); setOpen(new Set(unset.map((r) => r.category))); }}>Show them</button></div>}
      <div className="sc-grid">
        <div>
          {view === 'dish' && <>
            <div className="pp-row" style={{ marginBottom: 8 }}>
              <input className="pp-search" placeholder="Search a dish" value={q} onChange={(e) => setQ(e.target.value)} />
              <button className="pp-btn" onClick={() => setOpen(open.size < cats.length ? new Set(cats) : new Set())}>{open.size < cats.length ? 'Open all' : 'Close all'}</button>
              <span className="pp-sp" />
              {changed.length > 0 && <button className="pp-btn" onClick={() => setCur(saved)}>Undo changes</button>}
            </div>
            <div className="pp-card">
              {cats.map((c) => {
                const list = rows.filter((r) => r.category === c && (!ql || r.item.toLowerCase().includes(ql) || c.toLowerCase().includes(ql)));
                if (!list.length) return null;
                const vals = [...new Set(list.map((r) => cur[key(r)]))]; const mixed = vals.length > 1; const isOpen = open.has(c) || !!ql;
                const tot = list.reduce((a, r) => a + Number(r.net), 0); const nu = list.filter((r) => cur[key(r)] == null).length;
                return (
                  <div key={c} className="sc-cat">
                    <div className="sc-ch" onClick={() => toggle(c)}>
                      <span className="sc-arr" style={{ transform: isOpen ? 'rotate(90deg)' : undefined }}>&#9656;</span>
                      <span><b>{c}</b> <span className="muted small">{list.length} dish{list.length > 1 ? 'es' : ''}</span> {nu > 0 && <span className="pp-chip a">{nu} not set</span>}</span>
                      <span className="muted small sc-tot">{tot ? rs(tot) : ''}</span>
                      {sel(mixed ? null : vals[0] ?? null, (v) => setCat(c, v), mixed)}
                    </div>
                    {isOpen && list.map((r) => {
                      const v = cur[key(r)];
                      return (
                        <div key={key(r)} className={'sc-it' + (v !== saved[key(r)] ? ' chg' : '')}>
                          <span>{r.item} {v == null && <span className="pp-chip a">New</span>}</span>
                          <span className="muted small sc-net">{Number(r.net) ? rs(Number(r.net)) : ''}</span>
                          {sel(v, (x) => setOne(r, x))}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </>}
          {view === 'chef' && <div className="pp-card">
            {[...chefs.map((c) => ({ id: c.id, name: c.name, sub: c.sub })), { id: NONE, name: 'No one', sub: 'Not on any chef graph' }].map((c) => {
              const list = rows.filter((r) => cur[key(r)] === c.id).sort((a, b) => Number(b.net) - Number(a.net));
              const isOpen = open.has('chef:' + c.id);
              return (
                <div key={c.id} className="sc-cat">
                  <div className="sc-ch" style={{ gridTemplateColumns: '20px 1fr auto' }} onClick={() => toggle('chef:' + c.id)}>
                    <span className="sc-arr" style={{ transform: isOpen ? 'rotate(90deg)' : undefined }}>&#9656;</span>
                    <span><b>{c.name}</b> <span className="muted small">{c.sub}</span></span>
                    <span className="muted small">{list.length} dishes, {rs(now[c.id] ?? 0)}</span>
                  </div>
                  {isOpen && (list.length ? list.map((r) => <div key={key(r)} className="sc-it" style={{ gridTemplateColumns: '1fr 90px' }}><span>{r.item} <span className="muted small">{r.category}</span></span><span className="muted small sc-net">{rs(Number(r.net))}</span></div>) : <div style={{ padding: '8px 14px' }} className="muted small">Nothing credited.</div>)}
                </div>
              );
            })}
          </div>}
        </div>
        <div className="pp-card">
          <h2 style={{ fontSize: 12, margin: 0, padding: '10px 14px', borderBottom: '1px solid var(--line)' }}>What each chef's graph will show</h2>
          <div style={{ padding: '6px 14px 12px' }}>
            {chefs.map((c) => { const d = now[c.id] - was[c.id]; return (
              <div key={c.id} className="sc-pr"><span><b>{c.name}</b><br /><span className="muted" style={{ fontSize: 11 }}>{c.sub}</span></span>
                <div className="sc-pb"><i style={{ width: (now[c.id] / mx) * 100 + '%' }} /></div>
                <span className="sc-v">{rs(now[c.id])}{d !== 0 && <><br /><span style={{ fontSize: 11, color: d > 0 ? 'var(--brand)' : 'var(--bad, #B02A1E)' }}>{d > 0 ? '+' : '-'}{rs(Math.abs(d))}</span></>}</span></div>
            ); })}
            <div className="sc-pr" style={{ borderTop: '1px solid var(--line)', paddingTop: 8, marginTop: 10 }}><span className="muted">No one</span><span /><span className="sc-v muted">{rs(now[NONE] ?? 0)}</span></div>
          </div>
          <p className="small muted" style={{ margin: 0, padding: '8px 14px', borderTop: '1px solid var(--line)' }}>Net sales of the last 30 days. Credit goes to the person, and cover does not move it. Mixed dishes (such as combos) are split by their parts: gravies to the Indian chef, parotta and dosa to the South Indian chef, roti, naan and tandoori to the Tandoor chef. They are not in these totals.</p>
        </div>
      </div>
      <div className="pp-bar">
        <span className="small muted">{changed.length ? `${changed.length} change${changed.length > 1 ? 's' : ''} not saved` : 'No changes yet'}</span>
        <button className="btn secondary" disabled={!changed.length} onClick={() => setCur(saved)}>Cancel</button>
        <button className="btn primary" disabled={!changed.length || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </div>
  );
}
