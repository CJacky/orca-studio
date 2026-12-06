// Edge entry: serves the static site and accepts the /link WebSocket upgrade,
// then routes it to the lobby
// Durable Object of the caller's Cloudflare data center (colo), so players
// standing next to each other land in the same matchmaking pool.
export { LinkCableArena } from './arena.js';

function isAllowedOrigin(origin, env) {
  if (!origin) return false;
  try {
    const { protocol, hostname } = new URL(origin);
    if (protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1')) return true;
  } catch {
    return false;
  }
  const allowed = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return allowed.includes(origin);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Everything except the link endpoint is the static site
    if (url.pathname !== '/link') return env.ASSETS.fetch(request);
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }
    if (!isAllowedOrigin(request.headers.get('Origin'), env)) {
      return new Response('Origin not allowed', { status: 403 });
    }

    const colo = request.cf?.colo || 'default';
    const id = env.ARENA.idFromName(`lobby:${colo}`);
    return env.ARENA.get(id).fetch(request);
  }
};
