// Stand-in for Supabase Edge Functions during E2E, for requests made by the server (SSR loaders).
// Browser requests are still mocked per test with page.route. Listens where VITE_SUPABASE_URL points in run-e2e.mjs.
import http from 'node:http';
import { readFileSync } from 'node:fs';

const artists = JSON.parse(readFileSync(new URL('./public-artists.json', import.meta.url), 'utf8'));
const chatProfile = artists['nia-flores'];
artists['rooted-chat'] = {
  ...chatProfile, web_chat_available: true,
  profile: { ...chatProfile.profile, handle: 'rooted-chat', display_name: 'Rooted Beauty' },
  services: [{ ...chatProfile.services[0], name: 'Silk Press' }],
};
const guides = JSON.parse(readFileSync(new URL('./guides.json', import.meta.url), 'utf8'));
const port = Number(process.env.MOCK_EDGE_PORT || 54321);
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const send = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', ...cors }); res.end(JSON.stringify(body)); };
const summary = (post) => Object.fromEntries(Object.entries(post).filter(([key]) => !['body', 'updated_at', 'seo'].includes(key)));
const isVisible = (post) => Boolean(post.published_at);

// Mirrors guides-public for the SSR loaders: published posts only, newest first, opaque "mock-N" cursors.
function guidesResponse(body) {
  if (body.action === 'list') {
    const category = typeof body.category === 'string' && body.category ? body.category : null;
    const visible = guides.posts.filter((post) => isVisible(post) && (!category || post.category === category));
    const offset = typeof body.cursor === 'string' && body.cursor.startsWith('mock-') ? Number(body.cursor.slice(5)) : 0;
    const limit = Math.min(50, Math.max(1, Number(body.limit) || 24));
    const categories = [...new Set(guides.posts.filter(isVisible).map((post) => post.category).filter(Boolean))].sort();
    return { status: 200, data: { posts: visible.slice(offset, offset + limit).map(summary), categories, next_cursor: offset + limit < visible.length ? `mock-${offset + limit}` : null } };
  }
  if (body.action === 'get') {
    const post = guides.posts.find((item) => item.slug === body.slug && isVisible(item));
    if (!post) return { status: 404, data: null, error: { code: 'NOT_FOUND' } };
    const related = guides.posts.filter((item) => item.slug !== post.slug && isVisible(item) && item.category && item.category === post.category).slice(0, 3).map(summary);
    return { status: 200, data: { post, related } };
  }
  return { status: 400, data: null, error: { code: 'INVALID_ACTION' } };
}

http.createServer((req, res) => {
  if (req.url === '/health') return send(res, 200, { ok: true });
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    if (req.method === 'POST' && req.url === '/functions/v1/public-artist') {
      const handle = (() => { try { return JSON.parse(raw).handle; } catch { return ''; } })();
      const artist = artists[handle];
      return artist ? send(res, 200, { data: artist, error: null, request_id: 'e2e-mock-edge' }) : send(res, 404, { data: { code: 'NOT_FOUND' }, error: null, request_id: 'e2e-mock-edge' });
    }
    if (req.method === 'POST' && req.url === '/functions/v1/guides-public') {
      const body = (() => { try { return JSON.parse(raw); } catch { return {}; } })();
      const result = guidesResponse(body);
      return send(res, result.status, { data: result.data, error: result.error ?? null, request_id: 'e2e-mock-edge' });
    }
    // Anything else behaves like no server at all, as before this stand-in existed.
    req.socket.destroy();
  });
}).listen(port, '127.0.0.1', () => console.log(`mock edge on ${port}`));
