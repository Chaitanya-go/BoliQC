import { describe, expect, it } from 'vitest';
import { transcribe } from './sarvam';

const wav = new Blob([new Uint8Array(100)], { type: 'audio/wav' });
const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('Sarvam engine: one clip to text', () => {
  it('returns the text', async () => {
    expect(await transcribe(wav, { fetchImpl: reply(200, { text: ' bore bayalis point zero teen ' }) })).toEqual({ ok: true, text: 'bore bayalis point zero teen' });
  });
  it('no key / server down / offline: unavailable, so the pill switches to Chrome', async () => {
    expect(await transcribe(wav, { fetchImpl: reply(503, { error: 'no-key', message: 'SARVAM_API_KEY is not set on the server' }) })).toMatchObject({ ok: false, unavailable: true });
    expect(await transcribe(wav, { fetchImpl: (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch })).toMatchObject({ ok: false, unavailable: true });
  });
  it('rate limit: say the line again, but stay on Sarvam', async () => {
    expect(await transcribe(wav, { fetchImpl: reply(429, { error: 'rate-limited' }) })).toMatchObject({ ok: false, unavailable: false });
  });
});
