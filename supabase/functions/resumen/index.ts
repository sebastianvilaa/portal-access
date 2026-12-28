import webpush from 'npm:web-push@3.6.7';
import { handle } from './manejar.js';
const env = (k: string) => Deno.env.get(k)!;
Deno.serve((req) => handle(req, { url: env('SUPABASE_URL'), service: env('SUPABASE_SERVICE_ROLE_KEY'), anon: env('SUPABASE_ANON_KEY'), push: webpush, luego: (p: Promise<unknown>) => (globalThis as any).EdgeRuntime.waitUntil(p) }));
