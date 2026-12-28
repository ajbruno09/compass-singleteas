import { useState } from 'react';
import { errText } from '../lib/format';
import { useToast } from './Toast';
import { readScale, shrinkPhoto } from '../lib/gasPhoto';

type View = 'home' | 'recv' | 'empties' | 'issue' | 'back' | 'report' | 'done' | 'fuel';

// ---------- Sheet (popup from the bottom) ----------
export function Sheet({ children, onClose }: { children: React.ReactNode; onClose?: () => void }) {
  return <div className="mcsheetbg" onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}><div className="mcsheet">{children}</div></div>;
}

// ---------- Reading the scale: photo, "is this right?", typing allowed after the first unclear photo ----------
export function ScaleReader({ code, onRead, hint, max, bucket, noType }: { code: string; onRead: (r: { kg: number; path: string; typed: boolean }) => void; hint?: string; max?: number; bucket?: string; noType?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [fails, setFails] = useState(0);
  const [msg, setMsg] = useState('');
  const [ask, setAsk] = useState<{ kg: number; path: string; sure: boolean } | null>(null);
  const [lastPath, setLastPath] = useState('');
  const [typed, setTyped] = useState('');
  async function onFile(f: File | undefined) {
    if (!f) return;
    setBusy(true); setMsg('');
    try {
      const p = await readScale(code, await shrinkPhoto(f), max, bucket);
      setLastPath(p.path);
      if (p.kg == null) { setFails((n) => n + 1); setMsg('The photo is not clear enough to read. Switch on the flash if it is dark, hold the phone straight above the display, and keep it steady. Or type the weight below.'); }
      else setAsk({ kg: p.kg, path: p.path, sure: p.sure });
    } catch (e) { toast(errText(e)); }
    setBusy(false);
  }
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {hint && <p className="small muted" style={{ margin: 0 }}>{hint}</p>}
      <label className="gs-btn gs-p" style={{ cursor: 'pointer', opacity: busy ? 0.5 : 1 }}>
        {busy ? 'Reading the photo…' : fails ? 'Take the photo again' : 'Take photo of the scale'}
        <input type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {msg && <p className="small" style={{ margin: 0, color: 'var(--warn)' }}>{msg}</p>}
      {!noType && fails >= 1 && lastPath && (
        <div style={{ display: 'grid', gap: 6 }}>
          <p className="small muted" style={{ margin: 0 }}>You can type the weight you see on the scale. The Admin will see it was typed.</p>
          <input className="gs-in" inputMode="decimal" placeholder="Weight on the scale (kg)" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <button className="gs-btn" disabled={!(parseFloat(typed) > 0)} onClick={() => onRead({ kg: parseFloat(typed), path: lastPath, typed: true })}>Use the typed weight</button>
        </div>
      )}
      {ask && (
        <Sheet onClose={() => setAsk(null)}>
          <p className="label">Check the reading</p>
          <p style={{ margin: 0 }}>Is this the number on the scale?</p>
          <div style={{ font: '700 36px/40px var(--font)' }}>{ask.kg.toFixed(2)} kg</div>
          {!ask.sure && <p className="small" style={{ margin: 0, color: 'var(--warn)' }}>The photo was a little blurry. Look at every digit on the scale before you say yes.</p>}
          <button className="gs-btn gs-p" onClick={() => { const a = ask; setAsk(null); onRead({ kg: a.kg, path: a.path, typed: false }); }}>Yes, that is right</button>
          <button className="gs-btn" onClick={() => setAsk(null)}>No, take the photo again</button>
        </Sheet>
      )}
    </div>
  );
}

export const Back = ({ go }: { go: (v: View) => void }) => <button className="gs-link" style={{ justifySelf: 'start' }} onClick={() => go('home')}>‹ Back</button>;
export const Head = ({ t, s }: { t: string; s?: string }) => <div><h2 style={{ margin: 0, fontSize: 18 }}>{t}</h2>{s && <p className="small muted" style={{ margin: 0 }}>{s}</p>}</div>;
export const Note = ({ tone, children }: { tone: 'i' | 'w' | 'b' | 'g'; children: React.ReactNode }) => {
  const c = { i: ['var(--info-bg)', 'var(--info)'], w: ['var(--warn-bg)', 'var(--warn)'], b: ['var(--bad-bg)', 'var(--bad)'], g: ['var(--ok-bg)', 'var(--brand)'] }[tone];
  return <div className="small" style={{ background: c[0], color: c[1], borderRadius: 10, padding: '8px 10px' }}>{children}</div>;
};

