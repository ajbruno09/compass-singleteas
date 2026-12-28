// Reads the number on a kitchen scale display, or the code and gross weight stamped on a cylinder, from a photo.
// The scale reading gives { kg, sure } as a best guess, or { kg: null } when no number can be seen. The staff member always confirms it on screen.
// Caller must be signed in. The Anthropic key is the function secret ANTHROPIC_KEY.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const MODEL = 'claude-sonnet-5-5';
const PROMPT = `This is a photo of a digital weighing scale display in a kitchen or store, often taken at night, with a gas cylinder or sacks on it. Read the number shown on the display and reply with ONLY one JSON object, no other text:
{"value": number|null, "unit": "kg"|"g"|"lb"|null, "sure": boolean}
value is the number exactly as shown on the display (keep the decimal point). Give your best reading even if the photo is a little blurred, dim or has some glare. unit is the unit shown on the display, if visible. sure is true only if every digit is sharp and you have no doubt about any digit; otherwise false. Set value to null only if there is no number on the display that you can see at all.`;

const STAMP = `This is a close photo of the top ring (collar) of an Indian LPG gas cylinder with stamped or painted markings. Find (1) the cylinder code painted on it, a letter followed by digits such as A30 or B25, and (2) the GROSS weight (labelled GROSS WT, about 38 kg for a full 19 kg cylinder). Reply with ONLY one JSON object, no other text:
{"code": string|null, "gross_kg": number|null, "clear": boolean}
clear is true only if every character is sharp and you are sure. If it is faded, scratched, blurred or you are unsure of any character, set the uncertain field to null and clear to false. Never guess.`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: u } = await admin.auth.getUser(token);
    if (!u?.user) return json({ error: 'Please sign in again.' }, 401);
    const body = await req.json();
    const b64 = typeof body.b64 === 'string' ? body.b64 : '';
    if (!b64 || b64.length > 3_000_000) return json({ error: 'No photo sent.' }, 400);
    const kind = body.kind === 'stamp' ? 'stamp' : 'scale';
    const apiKey = Deno.env.get('ANTHROPIC_KEY');
    if (!apiKey) return json({ kg: null, reason: 'not_set_up' });
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 100, system: 'You read scale displays and cylinder stamps. Reply with one JSON object only.',
        messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b64 } }, { type: 'text', text: kind === 'stamp' ? STAMP : PROMPT }] }] }),
    });
    const j = await r.json();
    if (!r.ok) { console.error('gas-read upstream', r.status, JSON.stringify(j).slice(0, 300)); return json({ kg: null, reason: 'service_error' }); }
    const text: string = (j.content ?? []).map((c: { text?: string }) => c.text ?? '').join('');
    const a = text.indexOf('{'), k = text.lastIndexOf('}');
    if (a < 0 || k < a) return json({ kg: null, reason: 'unreadable' });
    if (kind === 'stamp') {
      try {
        const so = JSON.parse(text.slice(a, k + 1)) as { code?: unknown; gross_kg?: unknown; clear?: unknown };
        const code = typeof so.code === 'string' ? so.code.replace(/[^A-Za-z0-9]/g, '').toUpperCase() : '';
        const g = Number(so.gross_kg);
        if (so.clear !== true || !code || !isFinite(g) || g < 19.5 || g > 45) return json({ code: null, gross_kg: null, reason: 'unclear' });
        return json({ code, gross_kg: Math.round(g * 10) / 10 });
      } catch { return json({ code: null, gross_kg: null, reason: 'unreadable' }); }
    }
    let o: { value?: unknown; unit?: unknown; sure?: unknown };
    try { o = JSON.parse(text.slice(a, k + 1)); } catch { return json({ kg: null, reason: 'unreadable' }); }
    let v = Number(o.value);
    if (o.value == null || !isFinite(v)) return json({ kg: null, reason: 'unclear' });
    if (o.unit === 'g') v = v / 1000; else if (o.unit === 'lb') v = v * 0.45359237;
    v = Math.round(v * 100) / 100;
    const cap = Number(body.max) > 0 ? Math.min(500, Number(body.max)) : 80;
    if (v <= 0 || v > cap) return json({ kg: null, reason: 'unclear' });
    return json({ kg: v, sure: o.sure === true });
  } catch {
    return json({ kg: null, reason: 'error' });
  }
});
