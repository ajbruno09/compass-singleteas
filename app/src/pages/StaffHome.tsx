import { EveningCard } from './Evening';
import type { SnackHome } from './Snacks';
import type { HbHome } from './HotBrew';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { clock12, dayLabel, timeOf, windowState, type Reminders } from '../lib/ist';
import { type IndentRec } from '../lib/types';
import { useLang } from '../lib/i18n';
import { Icon } from '../components/Icon';
import { StatusStrip } from '../components/StatusStrip';
import { AvatarButton } from '../components/AvatarButton';
import { NoticeStack } from '../components/NoticeStack';
import { getCounter } from '../components/StaffNav';
import { MyCounter } from '../components/MyCounter';
import '../counter-buttons.css';

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
interface Week { weekly_off: number | null; shift_start: string | null; shift_end: string | null }

// First screen for every staff member. Order follows the approved mock:
// message board, to do, my week, then My Compass opened up (sales, placeholders, cost to the cafe, record).
export function StaffHome() {
  const { profile, myLocations, party, signOut } = useSession();
  const nav = useNavigate();
  const { t, local, toggle, canSwitch } = useLang();
  const ids = myLocations.map((l) => l.id);
  const [loc, setLoc] = useState(getCounter(ids));
  const [gasDuty, setGasDuty] = useState(false);
  const [coalDuty, setCoalDuty] = useState(false);
  const [snack, setSnack] = useState<SnackHome[]>([]);
  const [hb, setHb] = useState<HbHome[]>([]);
  const loadHb = () => { void supabase.rpc('hb_home').then(({ data }) => setHb(Array.isArray(data) ? (data as HbHome[]) : [])); };
  useEffect(() => { if (profile) loadHb(); }, [profile]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!profile) return; void supabase.rpc('snack_home').then(({ data }) => setSnack(Array.isArray(data) ? (data as SnackHome[]) : [])); }, [profile]);
  const loc0 = getCounter(myLocations.map((l) => l.id));
  const hbH = hb.find((x) => x.loc === loc0) ?? (snack.some((x) => x.loc === loc0) ? undefined : hb[0]);
  const snH = hbH ? undefined : snack.find((x) => x.loc === loc0) ?? snack[0];
  const [posDuty, setPosDuty] = useState(false);
  const [openDuty, setOpenDuty] = useState(false);
  const [floatWait, setFloatWait] = useState(false);
  useEffect(() => { if (!profile) return; void supabase.rpc('my_duties').then(({ data }) => { const m = (Array.isArray(data) ? data : []) as string[]; const on = m.includes('opening_staff'); setOpenDuty(on); if (on) void supabase.rpc('petty_mine').then((r) => setFloatWait((r.data as { today?: { status?: string } | null } | null)?.today?.status === 'waiting')); }); }, [profile]);
  useEffect(() => { if (!profile) return; void supabase.rpc('my_duties').then(({ data }) => { const m = (Array.isArray(data) ? data : []) as string[]; setPosDuty(m.includes('pos_closing')); }); }, [profile]);
  useEffect(() => { if (!profile) return; void supabase.rpc('my_duties').then(({ data }) => { const m = (Array.isArray(data) ? data : []) as string[]; setGasDuty(m.includes('gas_weigh')); setCoalDuty(m.includes('charcoal_count')); }); }, [profile]);
  const [status, setStatus] = useState<Record<number, IndentRec>>({});
  const [date, setDate] = useState('');
  const [rem, setRem] = useState<Reminders>({});
  const [waiting, setWaiting] = useState<Record<number, number>>({});
  const [daily, setDaily] = useState<Record<number, string>>({});
  const [weekly, setWeekly] = useState<Record<number, string>>({});
  const [week, setWeek] = useState<Week | null>(null);
  const [rec, setRec] = useState({ on_time: 0, late: 0, missed: 0, sos_count: 0 });

  useEffect(() => { setLoc(getCounter(ids)); const h = () => setLoc(getCounter(ids)); window.addEventListener('compass:counter', h); return () => window.removeEventListener('compass:counter', h); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ids.join(',')]);

  useEffect(() => {
    (async () => {
      if (!profile) return;
      const [w, sc] = await Promise.all([
        supabase.from('staff_schedule').select('weekly_off, shift_start, shift_end').eq('profile_id', profile.id).maybeSingle(),
        supabase.rpc('counter_scorecard', { p_days: 30 })
      ]);
      setWeek((w.data as Week) ?? null);
      const mine = new Set(ids);
      const rows = ((sc.data as { location_id: number; on_time: number; late: number; missed: number; sos_count: number }[]) ?? []).filter((x) => mine.has(x.location_id));
      setRec(rows.reduce((a, x) => ({ on_time: a.on_time + x.on_time, late: a.late + x.late, missed: a.missed + x.missed, sos_count: a.sos_count + x.sos_count }), { on_time: 0, late: 0, missed: 0, sos_count: 0 }));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id, ids.join(',')]);

  useEffect(() => {
    (async () => {
      const [{ data: d }, { data: w }] = await Promise.all([supabase.rpc('indent_for_date'), supabase.rpc('indent_window')]);
      setDate(String(d)); setRem((w as Reminders) ?? {});
      const { data } = await supabase.from('indents').select('id, location_id, for_date, status, submitted_at, nothing_needed').eq('for_date', String(d));
      setStatus(Object.fromEntries(((data as IndentRec[]) ?? []).map((r) => [r.location_id, r])));
    })();
  }, []);

  useEffect(() => {
    (async () => {
      const bd = String((await supabase.rpc('business_date', { p_at: new Date().toISOString() })).data);
      const w: Record<number, number> = {}; const dd: Record<number, string> = {}; const ww: Record<number, string> = {};
      for (const l of myLocations) {
        const p = await supabase.rpc('pending_issues', { p_location_id: l.id });
        w[l.id] = ((p.data as unknown[]) ?? []).length;
        const k = await supabase.from('stock_counts').select('status').eq('location_id', l.id).eq('business_date', bd).eq('frequency', 'daily').maybeSingle();
        if (k.data) dd[l.id] = (k.data as { status: string }).status;
        const k2 = await supabase.from('stock_counts').select('status').eq('location_id', l.id).eq('frequency', 'weekly').eq('business_date', bd).limit(1);
        const r2 = ((k2.data as { status: string }[]) ?? [])[0];
        if (r2) { ww[l.id] = r2.status; if (r2.status === 'submitted') dd[l.id] = 'submitted'; }
      }
      setWaiting(w); setDaily(dd); setWeekly(ww);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(',')]);

  const win = windowState(rem);
  const sentText = (r?: IndentRec) => !r || r.status === 'draft' ? null : r.nothing_needed ? t('Nothing needed') : t('Sent {time}', { time: timeOf(r.submitted_at) });
  const hour = Number(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const first = profile?.full_name?.split(' ')[0] ?? '';
  const cur = myLocations.find((l) => l.id === loc);
  const sun = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })).getDay() === 0;

  return (
    <div className="phone">
      <div className="phone-head">
        <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
          <AvatarButton size={40} />
          <div><p style={{ font: '800 18px/20px var(--font-display)' }}>{greet}, {first}</p>
            <p className="small muted">{myLocations.length === 1 ? myLocations[0].name + ' · ' : ''}{date ? t('Indent for {day}', { day: dayLabel(date) }) : ''}</p></div>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
          {canSwitch && <div className="langsw" role="group" aria-label="Language"><button aria-pressed={local} onClick={() => { if (!local) toggle(); }}>हिंदी</button><button aria-pressed={!local} onClick={() => { if (local) toggle(); }}>English</button></div>}
          <button className="btn quiet" onClick={signOut} aria-label={t('Sign out')}><Icon name="out" /></button>
        </div>
      </div>

      {party?.open && (
        <button className="countercard" onClick={() => nav(`/indent?loc=${party.loc.id}`)} style={{ borderColor: '#F3B48E', background: '#FFF1E8' }}>
          <Icon name="box" size={30} stroke={1.6} /><span style={{ flex: 1, textAlign: 'left' }}><span className="name" style={{ display: 'block' }}>Party order: {party.label}</span><span className="small muted">Order what the party needs. Any number of items{party.until ? ', until ' + new Date(party.until).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : ''}.</span></span><span className="chip due">Open</span>
        </button>
      )}

      {!profile?.photo && <button className="banner warn" style={{ textAlign: 'left', width: '100%' }} onClick={() => nav('/profile')}>Please add your photo. Tap here.</button>}
      <StatusStrip />
      {hbH && (() => { const done = hbH.closed && !(hbH.carry.length > 0 && !hbH.checked); return (
        <button className={'bigbtn' + (done ? ' done' : '')} onClick={() => nav(`/hotbrew-menu?loc=${hbH.loc}`)}>
          <Icon name="box" size={30} stroke={1.6} /><span style={{ flex: 1 }}><span className="t">Hot Brew leftovers</span><span className="s">Milk, coffee decoction, tea and ginger left at closing</span></span>
          <span className={'dot' + (done ? ' calm' : '')}>{done ? 'Done ✓' : hbH.closed ? 'Check' : 'Tonight'}</span>
        </button>); })()}
      {snH && (() => { const done = snH.closed && snH.open_gaps === 0; return (
        <button className={'bigbtn' + (done ? ' done' : '')} onClick={() => nav(`/snacks-home?loc=${snH.loc}`)}>
          <Icon name="box" size={30} stroke={1.6} /><span style={{ flex: 1 }}><span className="t">Snacks</span><span className="s">Snacks received, closing count and yesterday's answers</span></span>
          <span className={'dot' + (done ? ' calm' : '')}>{done ? 'Done ✓' : snH.open_gaps > 0 ? `${snH.open_gaps} to answer` : 'Tonight'}</span>
        </button>); })()}

      {floatWait && (
        <button className="countercard" onClick={() => nav('/petty-received')} style={{ borderColor: '#1B6B4F', background: '#E8F3EE' }}>
          <Icon name="coin" size={30} stroke={1.6} /><span style={{ flex: 1, textAlign: 'left' }}><span className="name" style={{ display: 'block' }}>Petty cash waiting: tap to accept</span><span className="small muted">Count the Rs 2,000 Devid gave you, then accept it</span></span>
        </button>
      )}

      <div className="hsec">Message board</div>
      <NoticeStack />

      {myLocations.filter((l) => l.kind === 'department' && !l.personal).map((l) => <EveningCard key={l.id} loc={l.id} name={myLocations.length > 1 ? l.name : undefined} />)}

      {hb.filter((x) => x.carry.length > 0 && !x.checked).map((x) => (
        <div key={x.loc} className="card stack" style={{ gap: 8, borderColor: '#1B6B4F', background: '#E8F3EE' }}>
          <b>Left from last night{hb.length > 1 ? ` · ${x.name}` : ''}</b>
          <p className="small muted" style={{ margin: 0 }}>Use these first today. Check they are still good.</p>
          {x.carry.map((c) => <div key={c.id} className="row" style={{ justifyContent: 'space-between' }}><span>{c.name}</span><b>{c.unit === 'g' ? Math.round(c.qty) : Math.round(c.qty * 10) / 10} {c.unit}</b></div>)}
          <button className="btn primary" onClick={() => { void supabase.rpc('hb_check_carry', { p_loc: x.loc, p_spoiled: {} }).then(() => loadHb()); }}>They are fine, I will use them</button>
          <button className="btn secondary" onClick={() => nav(`/hotbrew-spoiled?loc=${x.loc}`)}>Some of it is spoiled</button>
        </div>))}

      <div className="hsec">To do</div>
      {myLocations.length === 0 && <p className="banner warn">No counter has been given to you yet. Please tell Admin, so they can set it up.</p>}
      {myLocations.length > 0 && (() => {
        const notSent = myLocations.filter((l) => !sentText(status[l.id]));
        const dailyLeft = myLocations.filter((l) => daily[l.id] !== 'submitted');
        const weeklyLeft = sun ? myLocations.filter((l) => weekly[l.id] !== 'submitted') : [];
        const toConfirm = myLocations.reduce((a, l) => a + (waiting[l.id] || 0), 0);
        const many = myLocations.length > 1;
        const names = (xs: typeof myLocations) => xs.map((l) => l.name).join(', ');
        const rows: { k: string; e: string; label: string; chip: string; cls: string; sub?: string; go: () => void }[] = [];
        if (notSent.length) rows.push({ k: 'ind', e: 'note', label: 'Send indent', cls: win === 'late' ? 'late' : 'due', go: () => nav(`/indent?loc=${notSent[0].id}`),
          chip: many ? `${notSent.length} left` : win === 'early' ? `From ${clock12(rem.indent_open ?? '21:00')}` : win === 'late' ? 'Late, send now' : `Due ${clock12(rem.indent_due ?? '23:00')}`, sub: many ? names(notSent) : undefined });
        if (dailyLeft.length) rows.push({ k: 'dc', e: 'calbars', label: 'Do daily closing', cls: 'late', go: () => nav('/closing'),
          chip: many ? `${dailyLeft.length} left` : daily[dailyLeft[0].id] ? 'Started' : 'Due tonight', sub: many ? names(dailyLeft) : undefined });
        if (weeklyLeft.length) rows.push({ k: 'wc', e: 'cal', label: 'Do weekly closing', cls: 'late', go: () => nav('/closing'),
          chip: many ? `${weeklyLeft.length} left` : 'Due today', sub: many ? names(weeklyLeft) : undefined });
        if (toConfirm > 0) rows.push({ k: 'rc', e: 'inbox', label: 'Confirm items from the store', cls: 'late', go: () => nav(`/received?loc=${myLocations.find((l) => (waiting[l.id] || 0) > 0)?.id ?? loc}`), chip: `${toConfirm} to confirm` });
        if (posDuty) rows.push({ k: 'pos', e: 'moon', label: 'POS Daily Closing', cls: 'due', go: () => nav('/closing-wizard'), chip: 'On the POS computer', sub: 'Cash and sales check for the day' });
        if (openDuty) rows.push({ k: 'pet', e: 'coin', label: 'Petty cash received', cls: floatWait ? 'late' : 'due', go: () => nav('/petty-received'), chip: floatWait ? 'Waiting for you' : 'Morning float', sub: 'Count the cash Devid issues and accept it' });
        if (gasDuty) rows.push({ k: 'gas', e: 'box', label: 'Weigh LPG', cls: 'due', go: () => nav('/gas-weigh'), chip: new Date().getHours() >= 3 && new Date().getHours() < 15 ? 'Morning' : 'Tonight', sub: 'Each cylinder, with a photo of the scale' });
        if (coalDuty) rows.push({ k: 'coal', e: 'box', label: 'Count the charcoal', cls: 'due', go: () => nav('/charcoal-count'), chip: 'Tonight', sub: 'Bags left in the ground floor store' });
        if (hb.length) rows.push({ k: 'hb', e: 'box', label: 'Hot Brew leftovers', cls: hb.every((x) => x.closed) ? 'done' : 'due', go: () => nav(`/hotbrew-closing?loc=${(hb.find((x) => !x.closed) ?? hb[0]).loc}`), chip: hb.every((x) => x.closed) ? 'Sent' : 'Tonight', sub: 'Milk, coffee decoction, tea and ginger left at closing' });
        if (snack.length) {
          const gaps = snack[0].open_gaps;
          const sub = snack.length > 1 ? snack.map((x) => x.name).join(', ') : undefined;
          if (gaps > 0) rows.unshift({ k: 'sg', e: 'box', label: "Yesterday's snacks did not match", cls: 'late', go: () => nav(`/snacks-gaps?loc=${snack[0].loc}`), chip: `${gaps} to answer`, sub: 'Tell us what happened to them' });
          rows.push({ k: 'sr', e: 'box', label: 'Snacks received from kitchen', cls: 'due', go: () => nav(`/snacks-received?loc=${snack[0].loc}`), chip: snack[0].received ? `${snack[0].received} entries today` : 'Add when they come', sub });
          if (snack.some((x) => !x.closed)) rows.push({ k: 'sc', e: 'box', label: 'Snacks closing count', cls: 'due', go: () => nav(`/snacks-closing?loc=${(snack.find((x) => !x.closed) ?? snack[0]).loc}`), chip: 'Tonight', sub: 'What is left on the counter' });
        }
        if (!rows.length) return <div className="card"><span className="lbl"><Icon name="check" size={20} /> Nothing to do right now. All done.</span></div>;
        return (
          <div className="card stack" style={{ gap: 12 }}>
            {rows.map((r) => (
              <button key={r.k} style={{ background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer', textAlign: 'left', display: 'grid', gap: 2 }} onClick={r.go}>
                <span className="row" style={{ justifyContent: 'space-between' }}><span className="lbl"><Icon name={r.e} size={20} /> {r.label}</span><span className={'chip ' + r.cls}>{r.chip}</span></span>
                {r.sub && <span className="small muted">{r.sub}</span>}
              </button>
            ))}
          </div>
        );
      })()}

      {(hbH || snH) && <button className="countercard" onClick={() => nav('/maintenance')} style={{ minHeight: 56 }}><Icon name="wrench" size={24} stroke={1.6} /><span style={{ flex: 1, textAlign: 'left' }}><span className="name" style={{ display: 'block', fontSize: 15 }}>Maintenance</span><span className="small muted">Report something that needs fixing</span></span></button>}

      {myLocations.length > 0 && (
        <button className="countercard" onClick={() => nav('/wastage-log')} style={{ minHeight: 64 }}>
          <Icon name="trash" size={26} stroke={1.6} /><span style={{ flex: 1, textAlign: 'left' }}><span className="name" style={{ display: 'block', fontSize: 16 }}>Log wastage</span><span className="small muted">Dropped, burnt or spoiled? Tell us in 20 seconds.</span></span>
        </button>
      )}

      <div className="hsec">My week</div>
      <WeekCard week={week} place={myLocations.length === 1 ? (cur?.name ?? '') : ''} />

      <MyCounter counters={myLocations.length > 3 ? 'your counters' : myLocations.map((l) => l.name).join(' and ')} />

      {myLocations.length > 0 && (
        <div className="card">
          <b style={{ fontWeight: 500 }}>Your record, last 30 days</b>
          <div className="row" style={{ gap: 16, marginTop: 6, flexWrap: 'wrap' }}>
            <span><b className="num">{rec.on_time}</b> <span className="muted small">indents on time</span></span>
            <span><b className="num" style={{ color: rec.late ? 'var(--bad)' : undefined }}>{rec.late}</b> <span className="muted small">late</span></span>
            <span><b className="num" style={{ color: rec.missed ? 'var(--bad)' : undefined }}>{rec.missed}</b> <span className="muted small">missed</span></span>
            <span><b className="num">{rec.sos_count}</b> <span className="muted small">SOS used</span></span>
          </div>
        </div>
      )}
      <div style={{ height: 120 }} aria-hidden />
    </div>
  );
}

function WeekCard({ week, place }: { week: Week | null; place: string }) {
  const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const dow = (today.getDay() + 6) % 7;
  const days = DAY_NAMES.map((d, i) => { const dt = new Date(today); dt.setDate(today.getDate() - dow + i); return { d, n: dt.getDate(), i }; });
  const hm = (x: string | null) => (x ? clock12(x) : '');
  return (
    <div className="card">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>{week?.shift_start && week?.shift_end ? `${hm(week.shift_start)} to ${hm(week.shift_end)}` : 'Shift not set yet'}</b>
        {place && <span className="chip off">{place}</span>}
      </div>
      <p className="small muted" style={{ marginTop: 2 }}>{week?.weekly_off != null ? <>Weekly off: <b style={{ color: 'var(--ink)' }}>{FULL[week.weekly_off]}</b></> : 'Your weekly off has not been set yet.'}</p>
      <div className="weekstrip">
        {days.map((x) => (
          <div key={x.d} className={(x.i === week?.weekly_off ? 'off ' : '') + (x.i === dow ? 'today' : '')}>
            <span>{x.d}</span><b>{x.n}</b>{x.i === week?.weekly_off ? 'Off' : ''}
          </div>))}
      </div>
    </div>
  );
}
