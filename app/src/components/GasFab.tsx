import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';

// Floats above SOS for the people who weigh the LPG at closing. Pulses until tonight's weighing is done.
export function GasFab() {
  const { profile } = useSession();
  const nav = useNavigate();
  const here = useLocation().pathname;
  const [rows, setRows] = useState<{ weighed_today: boolean }[]>([]);
  const [hour, setHour] = useState(() => new Date().getHours());
  const load = useCallback(async () => {
    if (!profile) return;
    const [a, b] = await Promise.all([supabase.rpc('gas_to_weigh'), supabase.rpc('gas_dashboard')]);
    const h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date())) % 24;
    const morning = h >= 3 && h < 15;
    const st: Record<string, { morning_done: boolean; night_done: boolean }> = {};
    for (const c of ((b.data as { in_use?: { code: string; morning_done: boolean; night_done: boolean }[] } | null)?.in_use ?? [])) st[c.code] = c;
    setRows(((a.data as { code: string }[]) ?? []).map((r) => ({ weighed_today: !!(morning ? st[r.code]?.morning_done : st[r.code]?.night_done) })));
    setHour(h);
  }, [profile]);
  useEffect(() => { void load(); const t = window.setInterval(() => { void load(); }, 60000); return () => window.clearInterval(t); }, [load, here]);
  if (here !== '/' && !here.startsWith('/indent')) return null;
  if (rows.length === 0) return null;
  const todo = rows.some((r) => !r.weighed_today);
  // Closing time (3 pm to 4 am) it pulses. Earlier in the day it stays calm, so an empty cylinder can still be reported.
  const early = hour < 15 && hour >= 4;
  if (!todo) return <div className="gasfab done" aria-live="polite">LPG weighed ✓</div>;
  return <button className={early ? 'gasfab calm' : 'gasfab'} onClick={() => nav('/gas-weigh')} aria-label="Weigh the LPG cylinders now">⚖ Weigh LPG</button>;
}
