import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { errText } from '../lib/format';
import { useToast } from './Toast';
import { Sheet } from './Sheet';

export const CLOSE_REASONS = ['Fixed', 'Will fix later', 'Not an issue', 'Other'];

// Closing an alert always asks why. The reason, who closed it and when are kept in the Closed alerts log.
export function CloseAlertSheet({ id, title, onClose, onDone }: { id: string; title: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('close_alert', { p_id: id, p_reason: reason, p_note: note });
      if (error) throw error;
      toast('Closed and recorded in the log'); onDone();
    } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  }
  return (
    <Sheet title="Close this alert" onClose={onClose} footer={<button className="btn primary floor" disabled={busy || !reason || (reason === 'Other' && note.trim().length < 3)} onClick={() => void go()}>{busy ? 'Closing…' : 'Close and record'}</button>}>
      <p className="small muted">{title}</p>
      <p className="muted">Why are you closing it?</p>
      <div className="stack">{CLOSE_REASONS.map((r) => <button key={r} className="btn secondary floor" aria-pressed={reason === r} onClick={() => setReason(r)}>{r}</button>)}</div>
      <label className="field"><span>{reason === 'Other' ? 'Add a short note' : 'Anything to add (optional)'}</span><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
      <p className="small muted">It leaves the list. The reason, your name and the time are kept in the Closed alerts log.</p>
    </Sheet>
  );
}
