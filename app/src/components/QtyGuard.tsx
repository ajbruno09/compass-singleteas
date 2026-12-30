import { useCallback, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { qty as fmtQty, round3 } from '../lib/format';
import { Sheet } from './Sheet';

// "Does this number look right?" A typed amount far above what is usual for the item
// (100 kg of celery instead of 100 g) is shown back to the staff member before it is saved.
// They answer Yes, change it to grams / millilitres in one tap, or go back and retype.
// There is no manager override: staff decide, and the store front catches the rest.

type U = { nm: string; u: string; mi: number | null; ni: number; mb: number | null; nb: number; stock: number };
let cache: { at: number; d: Record<string, U> } | null = null;
async function loadUsual(): Promise<Record<string, U>> {
  if (cache && Date.now() - cache.at < 5 * 60 * 1000) return cache.d;
  const { data, error } = await supabase.rpc('qty_usual');
  if (error || !data) return cache?.d ?? {};
  cache = { at: Date.now(), d: data as Record<string, U> };
  return cache.d;
}

// mode: 'issue' = counters and wastage (compared with what is usually issued, and with store stock when issuing)
//       'buy'   = goods received (compared with what usually arrives)
//       'count' = a stock count (stock on hand is allowed to be larger than a day's use)
export type QtyCheck = { kind: 'qty'; id: number; qty: number; mode: 'issue' | 'buy' | 'count'; baseTyped?: boolean; name?: string };
export type RateCheck = { kind: 'rate'; id: number; rate: number; prev: number; per: string; name?: string };
type Flag = { key: string; name: string; said: string; note: string; yes: string; alt?: { label: string; value: number } };

const rs = (n: number) => '₹' + (n >= 10 ? Math.round(n * 100) / 100 : Math.round(n * 10000) / 10000);

function flagQty(c: QtyCheck, u: U | undefined): Flag | null {
  if (!u || !(c.qty > 0)) return null;
  const unit = u.u;
  const mUse = u.ni >= 3 ? u.mi : null;
  const mBuy = u.nb >= 3 ? u.mb : null;
  const ref = c.mode === 'buy' ? (mBuy ?? mUse) : (mUse ?? mBuy);
  if (ref == null || !(ref > 0)) return null;
  let limit = ref * 10;
  if (c.mode === 'count') limit = Math.max(limit, (u.stock > 0 ? u.stock : 0) * 10, (mBuy ?? 0) * 10);
  let high = c.qty > limit;
  let why = '';
  if (c.mode === 'issue' && !high && u.stock >= 0 && c.qty > u.stock && c.qty > ref * 3 && u.ni >= 3) { high = true; why = `The store only has ${fmtQty(u.stock, unit)}.`; }
  if (!high) return null;
  const flag: Flag = { key: `q:${c.id}`, name: c.name ?? u.nm, said: fmtQty(c.qty, unit), note: why || `Usually about ${fmtQty(ref, unit)}.`, yes: `Yes, ${fmtQty(c.qty, unit)}` };
  if (!why && c.baseTyped !== false && (unit === 'kg' || unit === 'L')) {
    const alt = round3(c.qty / 1000);
    if (alt > 0 && alt <= limit) flag.alt = { label: `Change to ${c.qty} ${unit === 'kg' ? 'g' : 'ml'}`, value: alt };
  }
  return flag;
}

function flagRate(c: RateCheck): Flag | null {
  if (!(c.rate > 0) || !(c.prev > 0)) return null;
  const ratio = c.rate / c.prev;
  if (ratio < 10 && ratio > 0.1) return null;
  const flag: Flag = { key: `r:${c.id}`, name: c.name ?? '', said: `${rs(c.rate)} per ${c.per}`, note: `Last time it was ${rs(c.prev)} per ${c.per}.`, yes: `Yes, ${rs(c.rate)}` };
  if (ratio >= 300 && ratio <= 3000) flag.alt = { label: `Change to ${rs(c.rate / 1000)} per ${c.per}`, value: Math.round((c.rate / 1000) * 10000) / 10000 };
  else if (ratio <= 1 / 300 && ratio >= 1 / 3000) flag.alt = { label: `Change to ${rs(c.rate * 1000)} per ${c.per}`, value: Math.round(c.rate * 1000 * 100) / 100 };
  return flag;
}

// null = the person chose "Let me retype". Otherwise a map of the values they changed, keyed 'q:<item id>' or 'r:<item id>'.
export type GuardAnswer = Record<string, number> | null;

export function useQtyGuard(): { guard: (checks: (QtyCheck | RateCheck)[]) => Promise<GuardAnswer>; node: ReactNode } {
  const [ask, setAsk] = useState<{ flags: Flag[]; res: (a: GuardAnswer) => void } | null>(null);
  const [pick, setPick] = useState<Record<string, 'yes' | 'alt'>>({});

  const guard = useCallback(async (checks: (QtyCheck | RateCheck)[]): Promise<GuardAnswer> => {
    let usual: Record<string, U> = {};
    try { usual = await loadUsual(); } catch { /* if the check cannot load, never block the work */ }
    const flags = checks.map((c) => (c.kind === 'qty' ? flagQty(c, usual[String(c.id)]) : flagRate({ ...c, name: c.name ?? usual[String(c.id)]?.nm }))).filter((f): f is Flag => !!f);
    if (!flags.length) return {};
    setPick({});
    return new Promise<GuardAnswer>((res) => setAsk({ flags, res }));
  }, []);

  function finish(a: GuardAnswer) { const r = ask?.res; setAsk(null); r?.(a); }
  function done(flags: Flag[], p: Record<string, 'yes' | 'alt'>) {
    const out: Record<string, number> = {};
    flags.forEach((f) => { if (p[f.key] === 'alt' && f.alt) out[f.key] = f.alt.value; });
    finish(out);
  }
  function choose(f: Flag, c: 'yes' | 'alt') {
    if (!ask) return;
    const p = { ...pick, [f.key]: c };
    setPick(p);
    if (ask.flags.length === 1) done(ask.flags, p);
  }

  const node = ask ? (
    <Sheet title="Is this right?" onClose={() => finish(null)}
      footer={ask.flags.length > 1 ? <button className="btn primary" disabled={!ask.flags.every((f) => pick[f.key])} onClick={() => done(ask.flags, pick)}>Continue</button> : undefined}>
      <p className="small muted">This looks like a lot more than usual. Please check before saving.</p>
      {ask.flags.map((f) => (
        <div key={f.key} className="card" style={{ display: 'grid', gap: 8 }}>
          <div><b>{f.name}</b><div>You typed <b>{f.said}</b></div><div className="small muted">{f.note}</div></div>
          <button className={'btn ' + (pick[f.key] === 'yes' ? 'primary' : 'secondary')} onClick={() => choose(f, 'yes')}>{f.yes}</button>
          {f.alt && <button className={'btn ' + (pick[f.key] === 'alt' ? 'primary' : 'secondary')} onClick={() => choose(f, 'alt')}>{f.alt.label}</button>}
          <button className="btn quiet" onClick={() => finish(null)}>Let me retype</button>
        </div>
      ))}
    </Sheet>
  ) : null;

  return { guard, node };
}
