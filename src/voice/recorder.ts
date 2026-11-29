// Records raw mic audio alongside speech recognition, so every logged reading can carry a
// SHA-256 hash of the actual audio (tamper-evident proof it was measured live at the machine).

export class AudioClipRecorder {
  private stream: MediaStream | null = null;
  private mr: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private running = false;

  get active(): boolean { return this.running; }

  async start(): Promise<void> {
    if (this.running || typeof MediaRecorder === 'undefined') return;
    try {
      this.stream ??= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      return; // no mic: audit falls back to a text hash
    }
    this.running = true;
    this.begin();
  }

  private begin() {
    if (!this.stream) return;
    this.chunks = [];
    this.mr = new MediaRecorder(this.stream);
    this.mr.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.mr.start();
  }

  /** Close the current clip and start a new one. Resolves to the clip since the last cut. */
  cut(): Promise<Blob | null> {
    const mr = this.mr;
    if (!mr || mr.state === 'inactive') return Promise.resolve(null);
    return new Promise((resolve) => {
      mr.onstop = () => {
        const blob = this.chunks.length ? new Blob(this.chunks, { type: mr.mimeType || 'audio/webm' }) : null;
        if (this.running) this.begin();
        resolve(blob);
      };
      mr.stop();
    });
  }

  stop() {
    this.running = false;
    if (this.mr && this.mr.state !== 'inactive') this.mr.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.mr = null;
  }
}

export async function sha256Hex(data: Blob | string): Promise<string> {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(await data.arrayBuffer());
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // insecure context fallback (not SHA-256): FNV-1a, clearly labelled by the caller
  let h = 0x811c9dc5;
  for (const b of buf) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
  return `fnv-${h.toString(16)}`;
}
