import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { SosButton } from './Sos';
import { MessagesPill } from './MessagesPill';
import { GasFab } from './GasFab';
import { Icon } from './Icon';
import { useReceiveGate } from '../lib/gate';
import type { HbHome } from '../pages/HotBrew';
import type { SnackHome } from '../pages/Snacks';

const KEY = 'compass.counter';
export const getCounter = (ids: number[]) => { try { const v = Number(sessionStorage.getItem(KEY)); if (ids.includes(v)) return v; } catch { /* ignore */ } return ids[0] ?? 0; };
export const setCounter = (id: number) => { try { sessionStorage.setItem(KEY, String(id)); } catch { /* ignore */ } window.dispatchEvent(new Event('compass:counter')); };

// Staff shell: the bottom bar from the approved mock (Home, Indent, Closing, SOS) on every staff screen.
export function StaffShell() {
  const { myLocations, party } = useSession();
  const nav = useNavigate();
  const here = useLocation().pathname;
  const [due, setDue] = useState(0);
  const [hb, setHb] = useState<HbHome[]>([]);
  const [snk, setSnk] = useState<SnackHome[]>([]);
  const ids = myLocations.map((l) => l.id);
  const loc = getCounter(ids);
  const rg = useReceiveGate(party ? [...ids, party.loc.id] : ids);
  const rtarget = [...ids, ...(party ? [party.loc.id] : [])].find((id) => (rg.gates[id]?.pending ?? 0) > 0) ?? loc;
  useEffect(() => {
    (async () => {
      if (!ids.length) return;
      const bd = await supabase.rpc('business_date', { p_at: new Date().toISOString() });
      const { data } = await supabase.from('stock_counts').select('location_id').in('location_id', ids).eq('business_date', String(bd.data)).in('frequency', ['daily', 'weekly']).eq('status', 'submitted');
      const done = new Set(((data as { location_id: number }[]) ?? []).map((r) => r.location_id));
      setDue(ids.filter((i) => !done.has(i)).length);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(','), here]);
  useEffect(() => {
    if (!ids.length) return;
    void supabase.rpc('hb_home').then(({ data }) => setHb(Array.isArray(data) ? (data as HbHome[]) : []));
    void supabase.rpc('snack_home').then(({ data }) => setSnk(Array.isArray(data) ? (data as SnackHome[]) : []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(','), here]);
  const hbHere = hb.find((x) => x.loc === loc) ?? (snk.some((x) => x.loc === loc) ? undefined : hb[0]);
  const snHere = hbHere ? undefined : snk.find((x) => x.loc === loc) ?? snk[0];
  const special: [string, string, string, number, () => void] | null = hbHere
    ? ['sp', 'box', 'Leftovers', (hbHere.closed ? 0 : 1) + (hbHere.carry.length > 0 && !hbHere.checked ? 1 : 0), () => nav(`/hotbrew-menu?loc=${hbHere.loc}`)]
    : snHere ? ['sp', 'box', 'Snacks', snHere.open_gaps + (snHere.closed ? 0 : 1), () => nav(`/snacks-home?loc=${snHere.loc}`)] : null;
  const tab = here.startsWith('/hotbrew') || here.startsWith('/snacks') ? 'sp' : here === '/' ? 'home' : here.startsWith('/indent') ? 'indent' : here.startsWith('/received') ? 'receive' : here.startsWith('/count') || here.startsWith('/closing') ? 'closing' : here.startsWith('/maintenance') ? 'maint' : '';
  const items: [string, string, string, number, () => void][] = [
    ['home', 'home', 'Home', 0, () => nav('/')],
    ['indent', 'note', 'Indent', 0, () => nav(`/indent?loc=${loc}`)],
    ['receive', 'inbox', 'Receive', rg.pending, () => nav(`/received?loc=${rtarget}`)],
    ['closing', 'calbars', 'Closing', due, () => nav('/closing')],
    special ?? ['maint', 'wrench', 'Maintenance', 0, () => nav('/maintenance')],
    ['sos', 'siren2', 'SOS', 0, () => window.dispatchEvent(new Event('compass:sos'))]
  ];
  return (
    <div className="staffshell">
      <Outlet />
      {myLocations.length > 0 && <MessagesPill />}
      {myLocations.length > 0 && <GasFab />}
      {myLocations.length > 0 && <SosButton locations={myLocations} defaultId={loc} />}
      <nav className="staffnav" aria-label="Main">
        {items.map(([k, e, l, n, go]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={go} aria-current={tab === k ? 'page' : undefined}><span className="ico" aria-hidden><Icon name={e} size={24} stroke={1.7} /></span>{l}{n > 0 && <i>{n}</i>}</button>
        ))}
      </nav>
    </div>
  );
}
