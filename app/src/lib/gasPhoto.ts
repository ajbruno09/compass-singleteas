import { supabase } from './supabase';

// Shrinks a scale photo to about 1600 px, so it uploads fast on a slow phone and is cheap to read.
export async function shrinkPhoto(file: File, max = 1600): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not open the photo.')); i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d'); if (!g) throw new Error('Could not process the photo.');
    g.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not process the photo.'))), 'image/jpeg', 0.9));
  } finally { URL.revokeObjectURL(url); }
}

const b64 = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = () => rej(new Error('Could not read the photo.')); r.readAsDataURL(b); });

// Stores the photo and asks the reading service for the number on the display. kg is null when it could not be read clearly.
export async function readScale(code: string, photo: Blob, max?: number, bucket = 'cylinder-photos'): Promise<{ path: string; kg: number | null; sure: boolean }> {
  const path = `${code}/${Date.now()}.jpg`;
  const up = await supabase.storage.from(bucket).upload(path, photo, { upsert: false, contentType: 'image/jpeg' });
  if (up.error) throw up.error;
  const { data: sess } = await supabase.auth.getSession();
  const { data } = await supabase.functions.invoke('gas-read', { body: { b64: await b64(photo), max }, headers: sess.session ? { Authorization: `Bearer ${sess.session.access_token}` } : undefined });
  const kg = data && typeof (data as { kg?: unknown }).kg === 'number' ? (data as { kg: number }).kg : null;
  return { path, kg, sure: kg != null && (data as { sure?: unknown }).sure === true };
}

// Stores a photo of the stamp on a cylinder and asks the reading service for the code and gross weight. Both are null when the stamp is not clear.
export async function readStamp(photo: Blob): Promise<{ path: string; code: string | null; gross: number | null }> {
  const path = `stamp/${Date.now()}.jpg`;
  const up = await supabase.storage.from('cylinder-photos').upload(path, photo, { upsert: false, contentType: 'image/jpeg' });
  if (up.error) throw up.error;
  const { data: sess } = await supabase.auth.getSession();
  const { data } = await supabase.functions.invoke('gas-read', { body: { b64: await b64(photo), kind: 'stamp' }, headers: sess.session ? { Authorization: `Bearer ${sess.session.access_token}` } : undefined });
  const d = (data ?? {}) as { code?: unknown; gross_kg?: unknown };
  const ok = typeof d.code === 'string' && d.code && typeof d.gross_kg === 'number';
  return { path, code: ok ? (d.code as string) : null, gross: ok ? (d.gross_kg as number) : null };
}
