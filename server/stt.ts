// /api/stt: the browser sends one spoken line (WAV); this adds the Sarvam key and returns the text.
// The key stays on the server (Vite dev server locally, a Vercel function when deployed): it is never
// sent to the browser and never has a VITE_ prefix.
// Plain Web Request/Response, so the same code runs in Vite's dev middleware and on Vercel.

const SARVAM_URL = 'https://api.sarvam.ai/speech-to-text';
/** Words the shop floor uses: Sarvam leans towards these when the audio is unclear. */
export const BASE_KEYTERMS = [
  'machine', 'lot', 'batch', 'part', 'bore', 'OD', 'length', 'depth', 'width', 'point',
  'pass', 'fail', 'rework', 'reject', 'scratch', 'burr', 'dent', 'kharoch',
  'haan', 'nahi', 'ruko', 'undo', 'peeche karo',
];
/** A line is at most ~15 s of 16 kHz WAV (~0.5 MB); refuse anything far larger. */
const MAX_BYTES = 2_000_000;
const MAX_KEYTERMS = 40;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export interface SttOptions {
  apiKey?: string;
  /** For tests. */
  fetchImpl?: typeof fetch;
}

export async function handleStt(request: Request, opts: SttOptions): Promise<Response> {
  const key = opts.apiKey?.trim();
  // GET: does this server have a Sarvam key? (the app picks its engine from this)
  if (request.method === 'GET') return json({ ready: !!key, engine: 'sarvam' });
  if (request.method !== 'POST') return json({ error: 'method' }, 405);
  if (!key) return json({ error: 'no-key', message: 'SARVAM_API_KEY is not set on the server' }, 503);

  let form: FormData;
  try { form = await request.formData(); } catch { return json({ error: 'bad-request', message: 'Expected multipart form data' }, 400); }
  const file = form.get('file');
  if (!(file instanceof Blob) || file.size === 0) return json({ error: 'bad-request', message: 'No audio' }, 400);
  if (file.size > MAX_BYTES) return json({ error: 'too-large', message: 'Audio clip too long' }, 413);

  // the app adds the factory's own dimension words to the base list
  let extra: string[] = [];
  try { const k = JSON.parse(String(form.get('keyterms') ?? '[]')); if (Array.isArray(k)) extra = k.filter((x) => typeof x === 'string' && x.length <= 40); } catch { /* ignore */ }
  const keyterms = [...new Set([...BASE_KEYTERMS, ...extra])].slice(0, MAX_KEYTERMS);

  const out = new FormData();
  out.append('file', file, 'line.wav');
  out.append('model', 'saaras:v4');
  out.append('mode', 'translit'); // Hindi in Latin letters ("bayalis point zero teen"), what the parser reads
  out.append('language_code', 'unknown'); // auto: Hindi, English and mixed in one line
  out.append('keyterms', JSON.stringify(keyterms));

  const t0 = Date.now();
  let res: Response;
  try {
    res = await (opts.fetchImpl ?? fetch)(SARVAM_URL, { method: 'POST', headers: { 'api-subscription-key': key }, body: out });
  } catch {
    return json({ error: 'unreachable', message: 'Sarvam could not be reached' }, 502);
  }
  const body = (await res.json().catch(() => ({}))) as { transcript?: string; error?: { message?: string } };
  if (!res.ok) {
    // never pass the key or Sarvam's raw response back; a short reason is enough
    return json({ error: res.status === 429 ? 'rate-limited' : 'sarvam', message: body?.error?.message?.slice(0, 200) ?? `Sarvam HTTP ${res.status}` }, res.status === 429 ? 429 : 502);
  }
  return json({ text: body.transcript ?? '', ms: Date.now() - t0 });
}
