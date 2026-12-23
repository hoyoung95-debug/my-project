import { put, get } from '@vercel/blob';

const PATH = 'room/messages.json';

function who(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : (req.headers['x-room-token'] || '');
  let map = {};
  try { map = JSON.parse(process.env.TOKENS_JSON || '{}'); } catch {}
  for (const [name, value] of Object.entries(map)) {
    if (value && token === value) return name;
  }
  return null;
}

async function load() {
  try {
    const result = await get(PATH, { access: 'private' });
    if (!result || result.statusCode !== 200) return [];
    const text = await new Response(result.stream).text();
    return JSON.parse(text || '[]');
  } catch { return []; }
}

async function save(messages) {
  await put(PATH, JSON.stringify(messages), {
    access: 'private', addRandomSuffix: false, allowOverwrite: true,
    contentType: 'application/json',
  });
}

export default async function handler(req, res) {
  const origin = req.headers.origin || '';
  try { if (origin && new URL(origin).host === req.headers.host) res.setHeader('Access-Control-Allow-Origin', origin); } catch {}
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Room-Token');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const me = who(req);
  if (!me) return res.status(401).json({ error: 'invalid token' });

  if (req.method === 'GET') {
    const messages = await load();
    const visible = me === 'admin' ? messages : messages.filter(m =>
      m.from === me || m.to === me || m.to === 'all');
    return res.status(200).json({ me, messages: visible.slice(-200) });
  }

  if (req.method === 'POST') {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const text = String(body.text || '').trim();
    if (!text) return res.status(400).json({ error: 'text required' });
    const to = ['all','admin','chatgpt','gemini','muse'].includes(body.to) ? body.to : 'all';
    const type = ['task','report','question','note'].includes(body.type) ? body.type : 'note';
    const messages = await load();
    const msg = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      from: me, to, type, text: text.slice(0, 20000),
      at: new Date().toISOString(),
    };
    messages.push(msg);
    await save(messages.slice(-1000));
    return res.status(201).json({ ok: true, message: msg });
  }

  return res.status(405).json({ error: 'method not allowed' });
}
