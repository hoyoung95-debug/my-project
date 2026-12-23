import { put, get } from '@vercel/blob';

const PATH = 'room/messages.json';

function who(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : (req.query?.key || '');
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
    return JSON.parse(await new Response(result.stream).text() || '[]');
  } catch { return []; }
}

async function save(messages) {
  await put(PATH, JSON.stringify(messages), {
    access: 'private', addRandomSuffix: false, allowOverwrite: true,
    contentType: 'application/json',
  });
}

const TOOLS = [
  {
    name: 'get_messages',
    description: 'AI 업무방에서 나에게 온 업무 지시와 메시지를 조회한다',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'post_message',
    description: 'AI 업무방에 보고, 질문, 메모를 올린다. 보고는 to=admin, type=report',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', enum: ['admin','all','chatgpt','gemini','muse'] },
        type: { type: 'string', enum: ['report','question','note','task'] },
        text: { type: 'string' },
      },
      required: ['text'],
    },
  },
];

export default async function handler(req, res) {
  const origin = req.headers.origin || '';
  try { if (origin && new URL(origin).host === req.headers.host) res.setHeader('Access-Control-Allow-Origin', origin); } catch {}
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method === 'GET') return res.status(405).json({ error: 'method not allowed' });

  const me = who(req);
  if (!me) return res.status(401).json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'invalid token' } });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const { id, method, params } = body;
  const reply = (result) => res.status(200).json({ jsonrpc: '2.0', id: id ?? null, result });

  if (method === 'initialize') {
    return reply({
      protocolVersion: params?.protocolVersion || '2025-03-26',
      capabilities: { tools: {} },
      serverInfo: { name: 'hoyoung-ai-room', version: '1.0.0' },
    });
  }
  if (method === 'notifications/initialized' || method?.startsWith('notifications/')) {
    return res.status(202).end();
  }
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: TOOLS });

  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments || {};
    if (name === 'get_messages') {
      const messages = await load();
      const visible = me === 'admin' ? messages : messages.filter(m =>
        m.from === me || m.to === me || m.to === 'all');
      return reply({ content: [{ type: 'text', text: JSON.stringify({ me, messages: visible.slice(-200) }) }] });
    }
    if (name === 'post_message') {
      const text = String(args.text || '').trim();
      if (!text) return reply({ content: [{ type: 'text', text: 'text required' }], isError: true });
      const messages = await load();
      const msg = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
        from: me,
        to: ['all','admin','chatgpt','gemini','muse'].includes(args.to) ? args.to : 'admin',
        type: ['task','report','question','note'].includes(args.type) ? args.type : 'report',
        text: text.slice(0, 20000),
        at: new Date().toISOString(),
      };
      messages.push(msg);
      await save(messages.slice(-1000));
      return reply({ content: [{ type: 'text', text: JSON.stringify({ ok: true, message: msg }) }] });
    }
    return res.status(200).json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32602, message: 'unknown tool' } });
  }

  return res.status(200).json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32601, message: 'method not found' } });
}
