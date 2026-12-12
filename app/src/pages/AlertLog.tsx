import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { errText } from '../lib/format';
import { useToast } from '../components/Toast';
import { CLOSE_REASONS } from '../components/CloseAlertSheet';

interface Row { id: string; title: string; body: string; source: string; location: string | null; created_at: string; done_at: string; closed_by: string | null; close_reason: string; close_note: string }
const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const when = (t: string) => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });

// Every alert that was closed: when, who, why. Pull it by dates, reason or a word.
export function AlertLog() {
  const toast = useToast();
  const [from, setFrom] = useState(ymd(new Date(Date.now() - 30 * 86400000)));
  const [to, setTo] = useState(ymd(new Date()));
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [why, setWhy] = useState('all');
  const [q, setQ] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('closed_alerts_log', { p_from: from, p_to: to });
    if (error) toast(errText(error));
    setRows((data as Row[]) ?? []); setLoading(false);
  }, [from, to, toast]);
  useEffect(() => { void load(); }, [load]);
  const shown = useMemo(() => rows.filter((r) => (why === 'all' || r.close_reason === why) && (!q.trim() || (r.title + ' ' + r.close_note + ' ' + (r.closed_by ?? '')).toLowerCase().includes(q.trim().toLowerCase()))), [rows, why, q]);
  const reasons = ['all', ...CLOSE_REASONS, 'Cleared in bulk', 'Done'];
  return (
    <div className="page">
      <h1>Closed alerts log</h1>
      <p className="muted">Everything that was closed from Needs attention, with the reason, who closed it and when.</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', margin: '12px 0' }}>
        <label className="field" style={{ margin: 0 }}><span>From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field" style={{ margin: 0 }}><span>To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="field" style={{ margin: 0 }}><span>Reason</span><select value={why} onChange={(e) => setWhy(e.target.value)}>{reasons.map((r) => <option key={r} value={r}>{r === 'all' ? 'All reasons' : r}</option>)}</select></label>
        <label className="field" style={{ margin: 0, flex: 1, minWidth: 160 }}><span>Search</span><input value={q} placeholder="Counter, item or name" onChange={(e) => setQ(e.target.value)} /></label>
      </div>
      {loading ? <p className="muted">Loading…</p> : !shown.length ? <p className="muted">Nothing closed in this period.</p> : (
        <>
          <p className="small muted">{shown.length} closed{rows.length >= 1000 ? ' (showing the latest 1,000, narrow the dates to see more)' : ''}</p>
          <div className="tablewrap"><table>
            <thead><tr><th>Closed</th><th>Alert</th><th>Reason</th><th>By</th></tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.id}>
                <td className="small">{when(r.done_at)}</td>
                <td><b>{r.title}</b><div className="small muted">Raised {when(r.created_at)}</div></td>
                <td>{r.close_reason}{r.close_note ? <div className="small muted">{r.close_note}</div> : null}</td>
                <td>{r.closed_by ?? ''}</td>
              </tr>))}</tbody>
          </table></div>
        </>
      )}
    </div>
  );
}
