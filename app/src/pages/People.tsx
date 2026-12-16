import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { errText } from '../lib/format';
import { ROLE_LABEL, type Profile, type Role } from '../lib/types';
import { Sheet } from '../components/Sheet';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import type { Signup } from '../lib/types';
import '../people.css';

// Gravy is a stock shelf, not a counter people work at. Hidden here; existing assignments stay so the gravy closing count keeps working.
const GRAVY_SHELF = 13;
interface Person extends Profile { profile_locations: { location_id: number }[]; first_login_at?: string | null; last_seen_at?: string | null; invited_at?: string | null; team?: string | null; job_title?: string | null }
interface InviteTarget { name: string; phone: string; lang: string; pin: string; again?: boolean }

const dshort = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const tshort = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });

function presence(p: Person): { tone: 'on' | 'seen' | 'wait' | 'none'; label: string } {
  const seen = p.last_seen_at ? new Date(p.last_seen_at).getTime() : 0;
  if (seen && Date.now() - seen < 5 * 60 * 1000) return { tone: 'on', label: 'Active now' };
  if (p.first_login_at && p.last_seen_at) { const sameDay = new Date(p.last_seen_at).toDateString() === new Date().toDateString(); return { tone: 'seen', label: sameDay ? `Last seen ${tshort(p.last_seen_at)}` : `Last seen ${dshort(p.last_seen_at)}` }; }
  if (p.invited_at) return { tone: 'wait', label: `Invited ${dshort(p.invited_at)}` };
  return { tone: 'none', label: 'Not invited' };
}

function inviteText(t: InviteTarget): string {
  const first = t.name.trim().split(' ')[0];
  const link = window.location.origin;
  if (t.again && t.lang !== 'hi') return `Hi ${first}, here is your new PIN for Compass, the Single Teas app.\n\nOpen this link: ${link}\n\nSign in with your mobile number ${t.phone}. Your new PIN is ${t.pin}.`;
  if (t.lang === 'hi') {
    return `नमस्ते ${first}, Compass में आपका स्वागत है। यह Single Teas का ऐप है।\n\nइस लिंक को खोलें: ${link}\n\nअपने मोबाइल नंबर ${t.phone} से साइन इन करें${t.pin ? `। आपका PIN है ${t.pin}` : ' और अपना PIN डालें'}।\n\nटिप: ब्राउज़र के मेनू में Add to Home Screen दबाएँ, ताकि यह ऐप की तरह खुले।`;
  }
  return `Hi ${first}, welcome to Compass, the Single Teas app.\n\nOpen this link: ${link}\n\nSign in with your mobile number ${t.phone}${t.pin ? `. Your PIN is ${t.pin}` : ' and your PIN'}.\n\nTip: tap the browser menu and choose Add to Home Screen, so it opens like an app.`;
}
const STAFF_ROLES: Role[] = ['department', 'store', 'closing', 'closing_staff', 'accounts', 'manager'];

async function callAdmin(body: Record<string, unknown>) {
  async function once() {
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    return supabase.functions.invoke('staff-admin', { body, headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  }
  let { data, error } = await once();
  const status = (error as { context?: Response } | null)?.context?.status;
  if (error && (status === 401 || status === 403)) {
    // The saved sign in may just be old. Refresh it quietly and try once more.
    const r = await supabase.auth.refreshSession();
    if (!r.error && r.data.session) ({ data, error } = await once());
  }
  if (error) {
    let msg = error.message;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') { try { const j = await ctx.json(); if (j?.error) msg = j.error; } catch { /* keep message */ } }
    if (ctx?.status === 401) msg = 'Your sign in has expired. Please tap Sign out, sign in again with your PIN, and try once more.';
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

type TeamKey = 'boh' | 'foh' | 'manager' | 'store' | 'accounts' | 'pos';
const TEAMS: Record<TeamKey, { n: string; jobs: string[]; codes: string[] }> = {
  boh: { n: 'BoH', jobs: ['Chef', 'KST'], codes: ['indian', 'south_indian', 'tandoor', 'continental', 'snacks', 'snacks_production', 'staff_food', 'snacks_frozen', 'kitchen_general', 'chinese'] },
  foh: { n: 'FoH', jobs: ['Captain', 'Steward', 'Stewardess', 'KST', 'Juice Barista', 'Tea Barista'], codes: ['hot_brew', 'cold_bev', 'pickup', 'foh_general'] },
  manager: { n: 'Management', jobs: ['General Manager', 'Floor Manager', 'Manager'], codes: [] },
  store: { n: 'Stores', jobs: ['Store Manager', 'Store Keeper'], codes: [] },
  accounts: { n: 'Accounts', jobs: ['Accounts Manager', 'Accounts Executive'], codes: [] },
  pos: { n: 'Closing only', jobs: [], codes: [] }
};
const PROD_KINDS = [{ k: 'gravy', n: 'Gravies' }, { k: 'snack', n: 'Snacks' }, { k: 'continental', n: 'Continental' }];
const SHARED_CODES = ['party_order', 'general_supplies', 'gas_bank', 'home'];
const RESP = [
  { duty: 'indents', n: 'Indents', d: 'Orders what the counter needs from the store', sees: 'Indents' },
  { duty: 'closing_stock', n: 'Closing stock', d: 'Counts what is left at the end of the day', sees: 'Closing stock count' },
  { duty: 'opening_staff', n: 'POS opening', d: 'Takes the morning petty cash float', sees: 'Petty cash received' },
  { duty: 'pos_closing', n: 'POS closing', d: 'Counts the cash and closes the day', sees: 'Daily closing on the POS computer' },
  { duty: 'gas_weigh', n: 'LPG', d: 'Weighs and changes the gas cylinders', sees: 'Gas cylinder weighing' }
];
const TEAM_SEES: Record<TeamKey, string[]> = {
  boh: ['Their own station'], foh: ['Their own counter or area'],
  manager: ['Everything for the day to day', 'People, Notices, Rules', 'POS Daily Closing, Petty cash'],
  store: ['Store, receiving and stock', 'Buying and vendors', 'Petty cash'],
  accounts: ['Bills and payments', 'Reports'], pos: ['POS Daily Closing']
};
function teamOf(p: { role: Role; team?: string | null }): TeamKey | null {
  if (p.role === 'owner' || p.role === 'manager') return 'manager';
  if (p.role === 'store') return 'store';
  if (p.role === 'department') return p.team === 'boh' || p.team === 'foh' ? p.team : null;
  if (p.role === 'accounts') return 'accounts';
  return 'pos';
}
interface CoverRow { id: string; away: string; cover: string; duty: string; from: string; to: string; note: string | null; away_name: string; cover_name: string }
interface CoverGroup { key: string; away: string; cover: string; away_name: string; cover_name: string; from: string; to: string; duties: string[]; ids: string[] }
interface ActRow { at: string; id: string; name: string; what: string }
const bizToday = () => new Date(Date.now() + 2.5 * 3600e3).toISOString().slice(0, 10); // IST date, day turns over at 3 AM
const dayLabel = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const ago = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
function groupCovers(rows: CoverRow[]): CoverGroup[] {
  const m = new Map<string, CoverGroup>();
  for (const r of rows) {
    const k = `${r.away}|${r.cover}|${r.from}|${r.to}`;
    const g = m.get(k) ?? { key: k, away: r.away, cover: r.cover, away_name: r.away_name, cover_name: r.cover_name, from: r.from, to: r.to, duties: [], ids: [] };
    g.duties.push(r.duty); g.ids.push(r.id); m.set(k, g);
  }
  return [...m.values()];
}
const jobNames = (ds: string[]) => RESP.filter((r) => ds.includes(r.duty)).map((r) => r.n).join(', ');
const daysSince = (iso: string | null | undefined) => (iso ? (Date.now() - new Date(iso).getTime()) / 86400000 : 999);

export function People() {
  const { profile, locations } = useSession();
  const toast = useToast();
  const [rows, setRows] = useState<Person[]>([]);
  const [duties, setDuties] = useState<Record<string, string[]>>({});
  const [makesMap, setMakesMap] = useState<Record<string, string[]>>({});
  const [editing, setEditing] = useState<Person | 'new' | null>(null);
  const [myPin, setMyPin] = useState(false);
  const [invite, setInvite] = useState<InviteTarget | null>(null);
  const [flt, setFlt] = useState<'all' | 'online' | 'invited' | 'new' | 'away'>('all');
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'list' | 'who' | 'act'>('list');
  const [covers, setCovers] = useState<CoverRow[]>([]);
  const [acts, setActs] = useState<ActRow[]>([]);
  const isOwner = profile?.role === 'owner';

  async function load() {
    const { data } = await supabase.from('profiles').select('*, profile_locations(location_id)').order('role').order('full_name');
    setRows((data as Person[]) ?? []);
    const d = await supabase.from('duty_people').select('duty, profile_id');
    const m: Record<string, string[]> = {};
    for (const r of (d.data as { duty: string; profile_id: string }[]) ?? []) (m[r.profile_id] ??= []).push(r.duty);
    setDuties(m);
    const pa = await supabase.from('prod_access').select('profile_id, kind');
    const mk: Record<string, string[]> = {};
    for (const r of (pa.data as { profile_id: string; kind: string }[]) ?? []) (mk[r.profile_id] ??= []).push(r.kind);
    setMakesMap(mk);
    const c = await supabase.rpc('cover_list');
    setCovers(Array.isArray(c.data) ? (c.data as CoverRow[]) : []);
    const a = await supabase.rpc('people_activity', { p_limit: 60 });
    setActs(Array.isArray(a.data) ? (a.data as ActRow[]) : []);
  }
  useEffect(() => { load(); }, []);
  const locName = (id: number) => locations.find((l) => l.id === id)?.name ?? '';

  // A fresh code every time, so nobody has to think of one. It goes straight into the WhatsApp message.
  async function inviteWithNewPin(p: Person, again = false) {
    if (!p.phone) return;
    const pin = newCode();
    try { await callAdmin({ action: 'reset_pin', user_id: p.id, pin }); }
    catch (e) { toast(errText(e)); return; }
    setInvite({ name: p.full_name, phone: p.phone, lang: p.extra_language ?? '', pin, again });
  }

  const active = rows.filter((r) => r.active);
  const cnt = {
    all: rows.length,
    online: active.filter((r) => presence(r).tone === 'on').length,
    invited: active.filter((r) => presence(r).tone === 'wait').length,
    new: active.filter((r) => presence(r).tone === 'none' && r.role !== 'owner').length,
    away: active.filter((r) => r.first_login_at && daysSince(r.last_seen_at) >= 2).length
  };
  const keep = (p: Person) => {
    if (q && !p.full_name.toLowerCase().includes(q.toLowerCase())) return false;
    const t = presence(p).tone;
    if (flt === 'online') return p.active && t === 'on';
    if (flt === 'invited') return p.active && t === 'wait';
    if (flt === 'new') return p.active && t === 'none' && p.role !== 'owner';
    if (flt === 'away') return p.active && !!p.first_login_at && daysSince(p.last_seen_at) >= 2;
    return true;
  };
  const groups: TeamKey[] = ['manager', 'store', 'boh', 'foh', 'accounts', 'pos'];
  const today = bizToday();
  const covGroups = groupCovers(covers);
  async function endCover(ids: string[]) { const r = await supabase.rpc('cover_end', { p_ids: ids }); if (r.error) toast(errText(r.error)); else { toast('Cover ended. The jobs are back with the usual person.'); void load(); } }
  const nextNew = active.find((r) => presence(r).tone === 'none' && r.role !== 'owner' && r.phone);

  if (editing && isOwner) {
    return <>
      <PersonPage person={editing === 'new' ? null : editing} covers={groupCovers(covers)} people={rows} onChanged={() => void load()} onClose={() => setEditing(null)}
        onSaved={(t) => { setEditing(null); void load(); if (t) setInvite(t); }}
        onInvite={(p, again) => void inviteWithNewPin(p, again)} />
      {invite && <InviteSheet target={invite} onClose={() => setInvite(null)} onSent={() => { setInvite(null); void load(); }} />}
    </>;
  }

  return (
    <div className="pp">
      <div className="pagehead">
        <div><p className="label">Team</p><h1>People</h1></div>
        <div className="pp-row">
          <input className="pp-search" placeholder="Search name" value={q} onChange={(e) => setQ(e.target.value)} />
          {isOwner && <Link className="btn secondary" to="/sales-credit">Sales credit</Link>}
          {isOwner && <button className="btn primary" onClick={() => setEditing('new')}><Icon name="plus" />Add person</button>}
        </div>
      </div>
      {isOwner && <SignupApprovals onChanged={load} />}
      <div className="pp-strip">
        <div className="tabs"><button className={tab === 'list' ? 'on' : ''} onClick={() => setTab('list')}>Everyone</button><button className={tab === 'who' ? 'on' : ''} onClick={() => setTab('who')}>Who does what</button>{isOwner && <button className={tab === 'act' ? 'on' : ''} onClick={() => setTab('act')}>Activity</button>}</div>
        <span className="pp-sp" />
        {tab === 'list' && ([['all', 'All', cnt.all], ['online', 'Online', cnt.online], ['invited', 'Invited', cnt.invited], ['new', 'Not invited', cnt.new], ['away', 'Away 2+ days', cnt.away]] as const).map(([k, l, n]) =>
          <button key={k} className={'pp-pill' + (flt === k ? ' on' : '')} onClick={() => setFlt(k)}>{l} <b>{n}</b></button>)}
      </div>
      {tab === 'list' && groupCovers(covers).filter((g) => g.from <= today && g.to >= today).map((g) => (
        <div key={g.key} className="pp-note" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}><span><b>{g.cover_name}</b> is doing {jobNames(g.duties)} for <b>{g.away_name}</b> until {dayLabel(g.to)}.</span>{isOwner && <button className="pp-btn" onClick={() => void endCover(g.ids)}>End early</button>}</div>
      ))}
      {tab === 'list' && isOwner && cnt.new > 0 && nextNew && (
        <div className="pp-note"><span>{cnt.new} {cnt.new > 1 ? 'people have' : 'person has'} not been invited yet.</span><button className="pp-btn p" onClick={() => void inviteWithNewPin(nextNew)}>Invite {nextNew.full_name.split(' ')[0]} on WhatsApp</button></div>
      )}
      {tab === 'who' && (
        <div className="pp-card" style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr><th>Job</th><th>Doing it today</th><th>Usual person</th></tr></thead>
            <tbody>{RESP.map((r) => {
              const usual = rows.filter((p) => p.active && (duties[p.id] ?? []).includes(r.duty));
              const doing = usual.map((p) => { const c = covGroups.find((g) => g.away === p.id && g.duties.includes(r.duty) && g.from <= today && g.to >= today); return c ? { name: c.cover_name, cover: true } : { name: p.full_name, cover: false }; });
              return <tr key={r.duty}><td><b>{r.n}</b><div className="small muted">{r.d}</div></td><td>{doing.length ? doing.map((x, i) => <span key={i} className={'pp-chip ' + (x.cover ? 'b' : 'g')}>{x.name}{x.cover ? ' (cover)' : ''}</span>) : <span className="pp-chip r">Nobody yet</span>}</td><td className="muted">{usual.map((p) => p.full_name).join(', ') || '-'}</td></tr>;
            })}</tbody>
          </table>
        </div>
      )}
      {tab === 'who' && <p className="small muted" style={{ marginTop: 8 }}>If POS closing is late, the alert goes to whoever does it today.</p>}
      {tab === 'act' && (
        <>
          <div className="pp-strip"><span className="small muted">Online now:</span>{rows.filter((r) => r.active && presence(r).tone === 'on').map((r) => <span key={r.id} className="pp-chip g"><span className="pp-dot on" />{r.full_name}</span>)}{!cnt.online && <span className="small muted">nobody</span>}</div>
          <div className="pp-card">{acts.length === 0 ? <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-3)' }}>Nothing yet. It fills as people close the day, accept cash and more.</div> : acts.map((a, i) => (
            <div key={i} className="pp-rw" style={{ gridTemplateColumns: '28px 1fr auto', cursor: 'default' }}><span className="avatar" style={{ width: 24, height: 24, fontSize: 11 }}>{a.name[0]}</span><span><b>{a.name}</b> <span style={{ color: 'var(--ink-3)' }}>{a.what}</span></span><span className="small muted">{ago(a.at)}</span></div>
          ))}</div>
        </>
      )}
      {tab === 'list' && <div className="pp-card">
        {groups.map((g) => {
          const ps = rows.filter((r) => (teamOf(r) ?? 'pos') === g && keep(r));
          if (!ps.length) return null;
          return (
            <div key={g}>
              <div className="pp-tg"><span>{TEAMS[g].n}</span><span>{ps.length}</span></div>
              {ps.map((p) => {
                const st = presence(p);
                const mine = duties[p.id] ?? [];
                const places = p.profile_locations.filter((l) => l.location_id !== GRAVY_SHELF).map((l) => locName(l.location_id)).join(', ') || (p.role === 'closing_staff' ? 'POS' : '');
                const edit = isOwner && p.role !== 'owner';
                return (
                  <div key={p.id} className="pp-rw" onClick={() => edit && setEditing(p)} style={edit ? undefined : { cursor: 'default' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}><Face p={p} size={30} /><span style={{ minWidth: 0 }}><span className="pp-nm">{p.full_name}</span><span className="pp-jb">{p.job_title || ROLE_LABEL[p.role]}</span></span></div>
                    <div className="pp-pl">{places}</div>
                    <div className="pp-rs">{PROD_KINDS.filter((x) => (makesMap[p.id] ?? []).includes(x.k)).map((x) => <span key={x.k} className="pp-chip b">Makes {x.n}</span>)}{RESP.filter((r) => mine.includes(r.duty)).map((r) => <span key={r.duty} className="pp-chip g">{r.n}</span>)}
                      {covGroups.filter((c) => c.away === p.id).map((c) => <span key={c.key} className={'pp-chip ' + (c.from <= today ? 'a' : '')}>{c.from <= today ? `Away, ${c.cover_name} covering` : `Cover from ${dayLabel(c.from)}`}</span>)}
                      {covGroups.filter((c) => c.cover === p.id && c.from <= today).map((c) => <span key={c.key} className="pp-chip b">Covering {c.away_name}</span>)}</div>
                    <div className="pp-stt">{!p.active ? <span className="pp-chip r">Switched off</span> : st.tone === 'on' ? <><span className="pp-dot on" />Online now</> : st.tone === 'seen' ? <><span className="pp-dot" /><span style={{ color: 'var(--ink-3)' }}>{st.label}</span></> : st.tone === 'wait' ? <span className="pp-chip a">{st.label}</span> : <span className="pp-chip">Not invited yet</span>}</div>
                    <div className="pp-ac">{edit && p.active && !p.first_login_at && p.phone && <button className={'pp-btn' + (st.tone === 'none' ? ' p' : '')} onClick={(e) => { e.stopPropagation(); void inviteWithNewPin(p); }}>{st.tone === 'wait' ? 'Resend' : 'Invite'}</button>}</div>
                  </div>
                );
              })}
            </div>
          );
        })}
        {!rows.some(keep) && <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-3)' }}>No one matches.</div>}
      </div>}
      {tab === 'list' && isOwner && <p className="small muted" style={{ marginTop: 10 }}>Click a person to change their team, job, where they work or what they look after. <button className="btn quiet" onClick={() => setMyPin(true)}>Change my PIN</button></p>}
      {invite && <InviteSheet target={invite} onClose={() => setInvite(null)} onSent={() => { setInvite(null); void load(); }} />}
      {myPin && <MyPin onClose={() => setMyPin(false)} />}
    </div>
  );
}

function Face({ p, size }: { p: { full_name: string; photo?: string | null }; size: number }) {
  return p.photo
    ? <img src={p.photo} alt="" width={size} height={size} loading="lazy" style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', flex: 'none', display: 'block' }} />
    : <span className="avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}>{(p.full_name || '?')[0]}</span>;
}

function PersonPage({ person, covers, people, onChanged, onClose, onSaved, onInvite }: { person: Person | null; covers: CoverGroup[]; people: Person[]; onChanged: () => void; onClose: () => void; onSaved: (t?: InviteTarget) => void; onInvite: (p: Person, again: boolean) => void }) {
  const { locations } = useSession();
  const toast = useToast();
  const [name, setName] = useState(person?.full_name ?? '');
  const [phone, setPhone] = useState(person?.phone ?? '');
  const [team, setTeam] = useState<TeamKey | null>(person ? teamOf(person) : null);
  const [job, setJob] = useState(person?.job_title ?? '');
  const [lang, setLang] = useState(person?.extra_language ?? '');
  const [locs, setLocs] = useState<number[]>(person?.profile_locations.map((l) => l.location_id) ?? []);
  const [active, setActive] = useState(person?.active ?? true);
  const [resp, setResp] = useState<string[]>([]);
  const [saved, setSaved] = useState<string[]>([]);
  const [coverOpen, setCoverOpen] = useState(false);
  const [makes, setMakes] = useState<string[]>([]);
  const [madeBefore, setMadeBefore] = useState<string[]>([]);
  const [recent, setRecent] = useState<ActRow[]>([]);
  const [food, setFood] = useState('');
  const [stay, setStay] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (!person) return; void supabase.from('duty_people').select('duty').eq('profile_id', person.id).then(({ data }) => { const d = ((data as { duty: string }[]) ?? []).map((x) => x.duty); setResp(d); setSaved(d); }); }, [person]);
  useEffect(() => { if (!person) return; void supabase.from('prod_access').select('kind').eq('profile_id', person.id).then(({ data }) => { const k = ((data as { kind: string }[]) ?? []).map((x) => x.kind); setMakes(k); setMadeBefore(k); }); }, [person?.id]);
  useEffect(() => { if (!person) return; void supabase.rpc('people_activity', { p_profile: person.id, p_limit: 6 }).then(({ data }) => setRecent(Array.isArray(data) ? (data as ActRow[]) : [])); }, [person]);
  useEffect(() => { if (!person) return; void supabase.from('staff_package').select('food_monthly, stay_monthly').eq('profile_id', person.id).maybeSingle().then(({ data }) => { const d = data as { food_monthly: number; stay_monthly: number } | null; if (d) { setFood(d.food_monthly ? String(d.food_monthly) : ''); setStay(d.stay_monthly ? String(d.stay_monthly) : ''); } }); }, [person]);

  const T = team ? TEAMS[team] : null;
  const role: Role = team === 'manager' ? 'manager' : team === 'store' ? 'store' : team === 'accounts' ? 'accounts' : team === 'pos' ? (person?.role === 'closing' ? 'closing' : 'closing_staff') : 'department';
  const hasPlaces = team === 'boh' || team === 'foh';
  const places = hasPlaces ? locations.filter((l) => l.code !== 'gravy' && (T!.codes.includes(l.code) || SHARED_CODES.includes(l.code) || locs.includes(l.id))) : [];
  const nm = name.trim() || 'This person';
  const tg = (d: string) => setResp((r) => (r.includes(d) ? r.filter((x) => x !== d) : [...r, d]));
  const sees = [...new Set([...(team ? TEAM_SEES[team] : []), ...RESP.filter((r) => resp.includes(r.duty)).map((r) => r.sees)])];
  const st = person ? presence(person) : null;

  function pickTeam(k: TeamKey) {
    setTeam(k);
    const jobs = TEAMS[k].jobs;
    if (!jobs.includes(job)) setJob(jobs.length === 1 ? jobs[0] : '');
  }

  async function saveDuties(id: string) {
    for (const r of RESP) {
      if (resp.includes(r.duty)) { const d = await supabase.from('duty_people').upsert({ duty: r.duty, profile_id: id }); if (d.error) throw d.error; }
      else { const d = await supabase.from('duty_people').delete().eq('duty', r.duty).eq('profile_id', id); if (d.error) throw d.error; }
    }
  }

  async function saveMakes(id: string) {
    for (const k of PROD_KINDS.map((x) => x.k)) {
      const was = madeBefore.includes(k), now = makes.includes(k);
      if (was !== now) { const r = await supabase.rpc('prod_set_access', { p_profile: id, p_kind: k, p_on: now }); if (r.error) throw r.error; }
    }
  }
  async function save(invite: boolean) {
    setError('');
    if (!name.trim()) return setError('Please type the name.');
    if (!person && !/^[6-9][0-9]{9}$/.test(phone)) return setError('Please type a 10 digit mobile number.');
    if (!team) return setError('Please pick a team.');
    if (team !== 'pos' && !job) return setError('Please pick the job.');
    if (hasPlaces && locs.length === 0) return setError(`Please pick where ${name.trim()} works.`);
    setBusy(true);
    try {
      const tm = team === 'boh' || team === 'foh' ? team : null;
      const jt = job || null;
      if (!person) {
        const pin = newCode();
        const res = await callAdmin({ action: 'create', phone, pin, full_name: name.trim(), role, extra_language: lang || null, location_ids: hasPlaces ? locs : [] });
        const up = await supabase.from('profiles').update({ team: tm, job_title: jt }).eq('id', res.id);
        if (up.error) throw up.error;
        await saveDuties(res.id);
        await saveMakes(res.id);
        toast(`${name.trim()} added`);
        onSaved(invite ? { name: name.trim(), phone, lang, pin } : undefined);
        return;
      }
      const up = await supabase.from('profiles').update({ full_name: name.trim(), role, extra_language: lang || null, active, team: tm, job_title: jt }).eq('id', person.id);
      if (up.error) throw up.error;
      const pk = await supabase.rpc('save_package', { p_user: person.id, p_food: Number(food) || 0, p_stay: Number(stay) || 0 }); if (pk.error) throw pk.error;
      if (hasPlaces) {
        const del = await supabase.from('profile_locations').delete().eq('profile_id', person.id); if (del.error) throw del.error;
        if (locs.length) { const ins = await supabase.from('profile_locations').insert(locs.map((l) => ({ profile_id: person.id, location_id: l }))); if (ins.error) throw ins.error; }
      }
      await saveDuties(person.id);
      await saveMakes(person.id);
      toast('Saved');
      onSaved();
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }

  async function remove() {
    if (!person) return;
    setBusy(true); setError('');
    try {
      const { data, error } = await supabase.rpc('delete_person', { p_user: person.id });
      if (error) throw error;
      if (data === 'has_work') { setSure(false); setError(`${person.full_name || 'This person'} has work recorded in Compass (indents, counts or receipts), so they cannot be deleted. Press Switch off and save instead.`); return; }
      toast('Person deleted'); onSaved();
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }

  return (
    <div className="pp">
      <div className="pagehead">
        <div><p className="label"><button className="btn quiet" style={{ minHeight: 0, padding: 0 }} onClick={onClose}>&larr; People</button></p><div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>{person && <Face p={person} size={52} />}<h1>{person ? person.full_name : 'Add a person'}</h1></div></div>
        {person && saved.length > 0 && <button className="btn" style={{ background: 'var(--warn-bg)', color: 'var(--warn)', borderColor: 'var(--warn-line)' }} onClick={() => setCoverOpen(true)}>Cover while away</button>}
      </div>
      {person && covers.filter((c) => c.away === person.id).map((c) => <div key={c.key} className="pp-note" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}><span>{c.cover_name} covers {jobNames(c.duties)} from {dayLabel(c.from)} to {dayLabel(c.to)}.</span><button className="pp-btn" onClick={async () => { const r = await supabase.rpc('cover_end', { p_ids: c.ids }); if (r.error) toast(errText(r.error)); else { toast('Cover cancelled.'); onChanged(); } }}>Cancel cover</button></div>)}
      <div className="pp-grid">
        <div className="pp-card">
          <div className="pp-fr"><div className="k">Who</div><div>
            <div className="pp-two">
              <input className="pp-in" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
              <input className="pp-in" placeholder="Mobile number, 10 digits" inputMode="numeric" maxLength={10} disabled={!!person} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} />
            </div>
            {!person && <div className="pp-hint">The PIN is made for you. It goes in the WhatsApp message.</div>}
          </div></div>
          <div className="pp-fr"><div className="k">Team</div><div>
            <div className="tabs">{(['manager', 'store', 'boh', 'foh', 'accounts', 'pos'] as TeamKey[]).map((k) => <button key={k} className={team === k ? 'on' : ''} onClick={() => pickTeam(k)}>{TEAMS[k].n}</button>)}</div>
          </div></div>
          {T && T.jobs.length > 0 && <div className="pp-fr"><div className="k">Job</div><div>
            <div className="pp-chips">{T.jobs.map((j) => <button key={j} className={'pp-pick' + (job === j ? ' on' : '')} onClick={() => setJob(j)}>{j}</button>)}</div>
            <input className="pp-in" style={{ marginTop: 8, maxWidth: 260 }} placeholder="Or type another job title" value={T.jobs.includes(job) ? '' : job} onChange={(e) => setJob(e.target.value)} />
            <div className="pp-hint">A label only. Team and the switches below decide what they can open.</div>
          </div></div>}
          {hasPlaces && <div className="pp-fr"><div className="k">Works at</div><div className="pp-chips">{places.map((l) => <button key={l.id} className={'pp-pick' + (locs.includes(l.id) ? ' on' : '')} onClick={() => setLocs((p) => (p.includes(l.id) ? p.filter((x) => x !== l.id) : [...p, l.id]))}>{l.name}</button>)}</div></div>}
          {team === 'boh' && <div className="pp-fr"><div className="k">Makes in Production</div><div className="pp-chips">{PROD_KINDS.map((x) => <button key={x.k} className={'pp-pick' + (makes.includes(x.k) ? ' on' : '')} aria-pressed={makes.includes(x.k)} onClick={() => setMakes((p) => (p.includes(x.k) ? p.filter((y) => y !== x.k) : [...p, x.k]))}>{x.n}</button>)}</div></div>}
          {team && <div className="pp-fr"><div className="k">Also looks after</div><div className="pp-rs2">
            {RESP.map((r) => <button key={r.duty} className={'pp-rc' + (resp.includes(r.duty) ? ' on' : '')} onClick={() => tg(r.duty)}><span className="pp-sw" /><span><b>{r.n}</b><span className="d">{r.d}</span></span></button>)}
          </div></div>}
          {!team && <div className="pp-fr"><div className="k" /><div style={{ color: 'var(--ink-3)' }}>Pick a team to continue.</div></div>}
          <div className="pp-fr"><div className="k">Screen language</div><div><select className="pp-in" style={{ maxWidth: 240 }} value={lang} onChange={(e) => setLang(e.target.value)}><option value="">English</option><option value="hi">हिंदी (Hindi)</option></select><div className="pp-hint">The store always sees English, whatever language they use.</div></div></div>
          {person && <div className="pp-fr"><div className="k">Monthly cost</div><div>
            <div className="pp-two"><input className="pp-in" inputMode="decimal" placeholder="Food" value={food} onChange={(e) => setFood(e.target.value.replace(/[^0-9.]/g, ''))} /><input className="pp-in" inputMode="decimal" placeholder="Stay" value={stay} onChange={(e) => setStay(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
            <div className="pp-hint">Shown only to this person. Salary is not stored in Compass.</div>
          </div></div>}
        </div>
        <div className="pp-side">
          {person && st && (
            <div className="pp-card pp-pv"><h2>Sign in</h2>
              <div className="pp-kv"><span>Status</span><span>{!active ? 'Switched off' : st.tone === 'on' ? 'Online now' : st.label}</span><span>Joined</span><span>{person.first_login_at ? dshort(person.first_login_at) : 'Not yet'}</span><span>Mobile</span><span>{person.phone ?? '-'}</span></div>
              <div className="pp-row">
                <button className="pp-btn p" disabled={!person.phone} onClick={() => onInvite(person, !!person.first_login_at)}>{person.first_login_at ? 'Send new PIN on WhatsApp' : 'Invite on WhatsApp'}</button>
                <button className="pp-btn" onClick={() => setActive((a) => !a)}>{active ? 'Switch off' : 'Switch on'}</button>
                {person.photo && <button className="pp-btn" onClick={async () => { await supabase.rpc('clear_photo', { p_user: person.id }); toast('Photo cleared. They will take a new one.'); }}>Clear photo</button>}
              </div>
              {active !== person.active && <div className="pp-hint">Press Save to apply.</div>}
            </div>
          )}
          {person && <div className="pp-card pp-pv"><h2>Recent activity</h2>{recent.length ? recent.map((a, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '3px 0', borderBottom: '1px dashed var(--line)' }}><span>{a.what}</span><span className="small muted" style={{ whiteSpace: 'nowrap' }}>{ago(a.at)}</span></div>) : <div className="pp-hint" style={{ margin: 0 }}>Nothing yet. It fills as they close the day, accept cash and more.</div>}</div>}
          <div className="pp-card pp-pv"><h2>What {nm} will see</h2>
            <div className="pp-hint" style={{ marginTop: 0, marginBottom: 5 }}>{T ? `${T.n}${job ? ', ' + job : ''}${hasPlaces && locs.length ? ', ' + locs.map((id) => locations.find((l) => l.id === id)?.name).filter(Boolean).join(', ') : ''}` : 'Pick a team'}</div>
            <ul>{sees.map((x) => <li key={x}>{x}</li>)}{!sees.length && <li style={{ color: 'var(--ink-3)' }}>Nothing yet</li>}</ul>
            {resp.includes('pos_closing') && <div className="pp-sum">The 2 AM late closing alert will name this person.</div>}
            {resp.includes('opening_staff') && <div className="pp-sum">Devid gives the morning petty cash float to this person.</div>}
          </div>
          {person && (
            <div className="pp-card pp-pv">
              {!sure
                ? <button className="pp-btn" style={{ color: 'var(--bad)' }} onClick={() => setSure(true)}>Delete this person</button>
                : <><p style={{ margin: '0 0 8px' }}><b>Delete {person.full_name || 'this person'} for good?</b> Their login and photo are removed. This cannot be undone.</p>
                    <div className="pp-row"><button className="pp-btn" onClick={() => setSure(false)}>No, keep</button><button className="pp-btn p" style={{ background: 'var(--bad)', borderColor: 'var(--bad)' }} disabled={busy} onClick={() => void remove()}>{busy ? 'Deleting…' : 'Yes, delete'}</button></div></>}
              <div className="pp-hint">Only people with no work recorded can be deleted. For everyone else, use Switch off.</div>
            </div>
          )}
        </div>
      </div>
      <div className="pp-bar">
        <span className="pp-err" role="alert">{error}</span>
        <button className="btn" onClick={onClose}>Cancel</button>
        {person ? <button className="btn primary" disabled={busy} onClick={() => void save(false)}>{busy ? 'Saving…' : 'Save'}</button>
          : <><button className="btn" disabled={busy} onClick={() => void save(false)}>Save, invite later</button><button className="btn primary" disabled={busy} onClick={() => void save(true)}>{busy ? 'Saving…' : 'Save and invite on WhatsApp'}</button></>}
      </div>
      {coverOpen && person && <CoverSheet away={person} duties={saved} people={people} onClose={() => setCoverOpen(false)} onDone={() => { setCoverOpen(false); onChanged(); }} />}
    </div>
  );
}

function CoverSheet({ away, duties, people, onClose, onDone }: { away: Person; duties: string[]; people: Person[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const today = bizToday();
  const plus = (n: number) => { const d = new Date(today + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const [jobs, setJobs] = useState<string[]>(duties);
  const [by, setBy] = useState('');
  const [from, setFrom] = useState(plus(1));
  const [to, setTo] = useState(plus(3));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const others = people.filter((p) => p.id !== away.id && p.active && p.role !== 'owner');
  const who = others.find((p) => p.id === by);
  const bad = to < from || from < today;
  const ok = !!who && jobs.length > 0 && !bad;
  async function start() {
    setBusy(true); setError('');
    const r = await supabase.rpc('cover_start', { p_away: away.id, p_cover: by, p_duties: jobs, p_from: from, p_to: to, p_note: note || null });
    setBusy(false);
    if (r.error) return setError(errText(r.error));
    toast(`Done. ${who?.full_name ?? 'They'} will see a notice.`);
    onDone();
  }
  return (
    <Sheet title={`${away.full_name} is away`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!ok || busy} onClick={() => void start()}>{busy ? 'Saving…' : 'Start cover'}</button></>}>
      <p className="small muted" style={{ margin: 0 }}>Give the jobs to someone for a few days. They go back by themselves.</p>
      <div><b>Which jobs</b>{RESP.filter((r) => duties.includes(r.duty)).map((r) => <button key={r.duty} className={'pp-rc' + (jobs.includes(r.duty) ? ' on' : '')} onClick={() => setJobs((j) => (j.includes(r.duty) ? j.filter((x) => x !== r.duty) : [...j, r.duty]))}><span className="pp-sw" /><span><b>{r.n}</b></span></button>)}</div>
      <label className="field"><span>Who will do them</span><select value={by} onChange={(e) => setBy(e.target.value)}><option value="">Choose a person</option>{others.map((o) => <option key={o.id} value={o.id}>{o.full_name}, {o.job_title || ROLE_LABEL[o.role]}</option>)}</select></label>
      <div className="pp-two"><label className="field"><span>First day</span><input type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} /></label><label className="field"><span>Last day</span><input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></label></div>
      <label className="field"><span>Note (optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Float tray is in the left drawer" /></label>
      {ok && who ? <div className="pp-sum"><b>{who.full_name}</b> does {jobNames(jobs)} for {away.full_name} from <b>{dayLabel(from)}</b> to <b>{dayLabel(to)}</b>. It goes back on its own after that. {who.full_name} sees a notice in Compass.</div> : <div className="pp-sum" style={{ background: 'var(--sunken)', color: 'var(--ink-3)' }}>{bad ? 'Check the dates. The last day cannot be before the first day.' : 'Choose the jobs, a person and the dates.'}</div>}
      {error && <p className="banner bad" role="alert">{error}</p>}
    </Sheet>
  );
}

function newCode() {
  for (;;) {
    const c = String(Math.floor(100000 + Math.random() * 900000));
    if (!/^(\d)\1{5}$/.test(c) && c !== '123456' && c !== '654321' && !/(012345|123456|234567|345678|456789)/.test(c)) return c;
  }
}

function SignupApprovals({ onChanged }: { onChanged: () => void }) {
  const { locations } = useSession();
  const toast = useToast();
  const [rows, setRows] = useState<Signup[]>([]);
  const [open, setOpen] = useState<Signup | null>(null);
  const [given, setGiven] = useState<{ name: string; code: string } | null>(null);
  const load = async () => { const { data } = await supabase.from('pending_signups').select('*').eq('status', 'pending').order('created_at'); setRows((data as Signup[]) ?? []); };
  useEffect(() => { void load(); }, []);
  if (!rows.length && !given) return null;
  return (
    <>
      {rows.length > 0 && (
        <section className="card" style={{ display: 'grid', gap: 10 }}>
          <h2>Waiting for your approval</h2>
          {rows.map((r) => (
            <div key={r.id} className="row" style={{ justifyContent: 'space-between' }}>
              <div className="row" style={{ gap: 12 }}>{r.selfie && <img src={r.selfie} alt="" width={56} height={56} style={{ borderRadius: '50%', objectFit: 'cover' }} />}<div><b>{r.full_name}</b><div className="small muted num">{r.phone}</div></div></div>
              <button className="btn primary" onClick={() => setOpen(r)}>Review</button>
            </div>
          ))}
        </section>
      )}
      {given && <p className="banner ok" role="status">Give {given.name} this first code: <b className="num" style={{ fontSize: 20, letterSpacing: 3 }}>{given.code}</b>. It is shown only now. <button className="btn quiet" onClick={() => setGiven(null)}>Done</button></p>}
      {open && <ApproveForm r={open} locations={locations} onClose={() => setOpen(null)} onDone={(name, code) => { setOpen(null); if (code) setGiven({ name, code }); void load(); onChanged(); toast(code ? `${name} approved` : `${name} declined`); }} />}
    </>
  );
}

function ApproveForm({ r, locations, onClose, onDone }: { r: Signup; locations: { id: number; name: string; kind: string }[]; onClose: () => void; onDone: (name: string, code: string | null) => void }) {
  const [role, setRole] = useState<Role>('department');
  const [lang, setLang] = useState('');
  const [locs, setLocs] = useState<number[]>([]);
  const [code, setCode] = useState(newCode());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function approve() {
    setError('');
    if (role === 'department' && !locs.length) return setError('Choose where this person works.');
    setBusy(true);
    try {
      const res = await callAdmin({ action: 'create', phone: r.phone, pin: code, full_name: r.full_name, role, extra_language: lang || null, location_ids: locs });
      const { error } = await supabase.rpc('decide_signup', { p_id: r.id, p_ok: true, p_user: res.id });
      if (error) throw error;
      onDone(r.full_name, code);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function decline() { setBusy(true); const { error } = await supabase.rpc('decide_signup', { p_id: r.id, p_ok: false }); setBusy(false); if (error) setError(errText(error)); else onDone(r.full_name, null); }
  return (
    <Sheet title={r.full_name} onClose={onClose} footer={<><button className="btn secondary" disabled={busy} onClick={() => void decline()}>Decline</button><button className="btn primary" disabled={busy} onClick={() => void approve()}>{busy ? 'Working…' : 'Approve'}</button></>}>
      <div className="row" style={{ gap: 14 }}>{r.selfie && <img src={r.selfie} alt="" width={120} height={120} style={{ borderRadius: '50%', objectFit: 'cover' }} />}<div><b>{r.full_name}</b><div className="num">{r.phone}</div><p className="small muted">Check that the photo is the right person before approving.</p></div></div>
      <div className="form-grid">
        <label className="field"><span>Role</span><select value={role} onChange={(e) => setRole(e.target.value as Role)}>{STAFF_ROLES.map((x) => <option key={x} value={x}>{ROLE_LABEL[x]}</option>)}</select></label>
        <label className="field"><span>Screen language</span><select value={lang} onChange={(e) => setLang(e.target.value)}><option value="">English</option><option value="hi">हिंदी (Hindi)</option></select></label>
      </div>
      <fieldset className="card" style={{ display: 'grid', gap: 10 }}>
        <legend className="label">Works at</legend>
        {locations.filter((l) => (l as { code?: string }).code !== 'gravy').map((l) => <label key={l.id} className="row" style={{ gap: 10 }}><input type="checkbox" checked={locs.includes(l.id)} onChange={(e) => setLocs((p) => (e.target.checked ? [...p, l.id] : p.filter((x) => x !== l.id)))} />{l.name}</label>)}
      </fieldset>
      <div className="row" style={{ gap: 10 }}><span>First code: <b className="num" style={{ fontSize: 20, letterSpacing: 3 }}>{code}</b></span><button className="btn quiet" onClick={() => setCode(newCode())}>New code</button></div>
      {error && <p className="banner bad" role="alert">{error}</p>}
    </Sheet>
  );
}

function MyPin({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setError('');
    if (!/^[0-9]{6}$/.test(pin)) return setError('Your PIN must be 6 digits.');
    if (pin !== again) return setError('The two PINs do not match.');
    setBusy(true);
    const { error: e } = await supabase.auth.updateUser({ password: pin });
    setBusy(false);
    if (e) return setError(errText(e));
    toast('Your PIN is changed');
    onClose();
  }
  return (
    <Sheet title="Change my PIN" onClose={onClose}
      footer={<><button className="btn secondary" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save PIN'}</button></>}>
      <label className="field"><span>New PIN</span><input className="num" type="password" inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="6 digits" /></label>
      <label className="field"><span>Type it again</span><input className="num" type="password" inputMode="numeric" maxLength={6} value={again} onChange={(e) => setAgain(e.target.value.replace(/\D/g, ''))} placeholder="6 digits" /></label>
      {error && <p className="banner bad" role="alert">{error}</p>}
    </Sheet>
  );
}

function InviteSheet({ target, onClose, onSent }: { target: InviteTarget; onClose: () => void; onSent: () => void }) {
  const [pin, setPin] = useState(target.pin);
  const [lang, setLang] = useState(target.lang === 'hi' ? 'hi' : '');
  const msg = inviteText({ ...target, pin, lang });
  async function send() {
    const { data } = await supabase.from('profiles').select('id').eq('phone', target.phone).maybeSingle();
    if (data?.id) await supabase.rpc('mark_invited', { p_user: data.id });
    window.open(`https://wa.me/91${target.phone}?text=${encodeURIComponent(msg)}`, '_blank');
    onSent();
  }
  return (
    <Sheet title={`Invite ${target.name}`} onClose={onClose}
      footer={<><button className="btn secondary" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => void send()}>Open WhatsApp</button></>}>
      <label className="field"><span>PIN in the message</span>
        <input className="num" inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="6 digits" />
        <span className="small muted">This PIN was just made for them. Their old PIN no longer works.</span></label>
      <label className="field"><span>Message language</span><select value={lang} onChange={(e) => setLang(e.target.value)}><option value="">English</option><option value="hi">हिंदी (Hindi)</option></select></label>
      <pre className="card small" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{msg}</pre>
    </Sheet>
  );
}
