import { describe, expect, it, vi } from 'vitest';
import { handleStt, BASE_KEYTERMS } from './stt';

const post = (form: FormData) => new Request('http://x/api/stt', { method: 'POST', body: form });
const wavForm = (extra?: Record<string, string>) => {
  const f = new FormData();
  f.append('file', new Blob([new Uint8Array(1000)], { type: 'audio/wav' }), 'line.wav');
  for (const [k, v] of Object.entries(extra ?? {})) f.append(k, v);
  return f;
};

describe('/api/stt (server side of the Sarvam engine)', () => {
  it('GET says whether this server has a key, without revealing it', async () => {
    const yes = await (await handleStt(new Request('http://x/api/stt'), { apiKey: 'secret-key' })).json();
    const no = await (await handleStt(new Request('http://x/api/stt'), {})).json();
    expect(yes).toEqual({ ready: true, engine: 'sarvam' });
    expect(no).toEqual({ ready: false, engine: 'sarvam' });
    expect(JSON.stringify(yes)).not.toContain('secret');
  });

  it('no key: 503, so the app switches to Chrome', async () => {
    const res = await handleStt(post(wavForm()), {});
    expect(res.status).toBe(503);
  });

  it('sends the clip to Sarvam with the key in the header, translit mode and the shop keyterms', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = init!.body as FormData;
      expect((init!.headers as Record<string, string>)['api-subscription-key']).toBe('k');
      expect(body.get('model')).toBe('saaras:v4');
      expect(body.get('mode')).toBe('translit');
      const terms = JSON.parse(String(body.get('keyterms')));
      expect(terms).toEqual(expect.arrayContaining([...BASE_KEYTERMS.slice(0, 3), 'chabi']));
      expect(terms.length).toBeLessThanOrEqual(40);
      return new Response(JSON.stringify({ transcript: 'machine teen lot chaar sau nau' }), { status: 200 });
    });
    const res = await handleStt(post(wavForm({ keyterms: JSON.stringify(['chabi']) })), { apiKey: 'k', fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(res.status).toBe(200);
    expect((await res.json()).text).toBe('machine teen lot chaar sau nau');
  });

  it('Sarvam errors come back short, with no key or raw response', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ error: { message: 'Invalid API key k-123' } }), { status: 403 })) as unknown as typeof fetch;
    const res = await handleStt(post(wavForm()), { apiKey: 'k-123', fetchImpl });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain('"transcript"');
  });

  it('a missing or huge clip is refused before calling Sarvam', async () => {
    const fetchImpl = vi.fn();
    expect((await handleStt(post(new FormData()), { apiKey: 'k', fetchImpl: fetchImpl as unknown as typeof fetch })).status).toBe(400);
    const big = new FormData();
    big.append('file', new Blob([new Uint8Array(2_100_000)]), 'line.wav');
    expect((await handleStt(post(big), { apiKey: 'k', fetchImpl: fetchImpl as unknown as typeof fetch })).status).toBe(413);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
