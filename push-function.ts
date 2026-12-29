// Homevy Control: sends phone / computer notifications for Tasks.
// Paste this whole file into Supabase → Edge Functions → Deploy a new function → Via Editor,
// name the function  pc-push  and click Deploy. It needs no keys from you:
// Supabase gives it access to your project, and it makes its own notification keys the first time.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const out = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    // Who is calling? Only signed-in people of this app.
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u, error: ue } = await admin.auth.getUser(jwt);
    if (ue || !u?.user?.email) return out({ error: 'not signed in' }, 401);
    const me = u.user.email.toLowerCase();

    // The notification keys: made once, kept in a table only this function can read.
    let { data: k } = await admin.from('pc_push_keys').select('pub, priv').eq('id', 1).maybeSingle();
    if (!k) {
      const v = webpush.generateVAPIDKeys();
      await admin.from('pc_push_keys').upsert({ id: 1, pub: v.publicKey, priv: v.privateKey });
      ({ data: k } = await admin.from('pc_push_keys').select('pub, priv').eq('id', 1).maybeSingle());
    }
    if (!k) return out({ error: 'keys table missing: run setup-push.sql' }, 500);

    const q = await req.json().catch(() => ({}));
    if (q.action === 'key') return out({ key: k.pub });
    if (q.action !== 'send') return out({ error: 'unknown action' }, 400);

    // The caller must be the owner of the data or invited to it; people notified must be too.
    const owner = String(q.owner || '');
    if (!/^[0-9a-f-]{36}$/i.test(owner)) return out({ error: 'unknown owner' }, 400);
    const { data: ow } = await admin.auth.admin.getUserById(owner);
    const ownerEmail = (ow?.user?.email || '').toLowerCase();
    if (!ownerEmail) return out({ error: 'unknown owner' }, 400);
    const { data: mem } = await admin.from('pc_members').select('email').eq('owner', owner);
    const team = new Set([ownerEmail, ...(mem || []).map((m: { email: string }) => m.email.toLowerCase())]);
    if (!team.has(me)) return out({ error: 'not allowed' }, 403);
    const to = [...new Set((q.to || []).map((e: string) => String(e).toLowerCase()))].filter(e => team.has(e as string) && (e !== me || q.self)) as string[];
    if (!to.length) return out({ sent: 0 });

    webpush.setVapidDetails('mailto:' + ownerEmail, k.pub, k.priv);
    const { data: subs } = await admin.from('pc_push').select('endpoint, sub').eq('owner', owner).in('email', to);
    const msg = JSON.stringify({ title: String(q.title || 'Homevy Control').slice(0, 120), body: String(q.body || '').slice(0, 300), tag: String(q.tag || '').slice(0, 60), url: String(q.url || './').slice(0, 200) });
    let sent = 0;
    for (const s of subs || []) {
      try { await webpush.sendNotification(s.sub, msg, { TTL: 86400 }); sent++ }
      catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) await admin.from('pc_push').delete().eq('endpoint', s.endpoint) }
    }
    return out({ sent, devices: (subs || []).length });
  } catch (e) {
    return out({ error: String((e as Error).message || e) }, 500);
  }
});
