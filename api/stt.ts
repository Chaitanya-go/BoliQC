// Vercel function for /api/stt. Set SARVAM_API_KEY in the Vercel project's environment variables
// (Settings → Environment Variables); it is read here on the server only.
import { handleStt } from '../server/stt';

declare const process: { env: Record<string, string | undefined> };

export function GET(request: Request) { return handleStt(request, { apiKey: process.env.SARVAM_API_KEY }); }
export function POST(request: Request) { return handleStt(request, { apiKey: process.env.SARVAM_API_KEY }); }
