// Cloudflare Worker for the TSG app.
//
// Serves the built app (dist/) and forwards /supabase/* to the Supabase project.
// Some internet providers (Myanmar, India) block *.supabase.co. With the app
// built with VITE_SUPABASE_PROXY=true, browsers only ever talk to this site, and
// Cloudflare reaches Supabase from outside the country.
//
//   /supabase/rest/v1/...      database
//   /supabase/auth/v1/...      sign-in
//   /supabase/storage/v1/...   files
//   /supabase/functions/v1/... edge functions (email delivery, admin users)
//   /supabase/realtime/v1/...  live updates (WebSocket)

const PREFIX = '/supabase';
const ALLOWED = /^\/(rest|auth|storage|functions|realtime|graphql)\/v1(\/|$)/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === PREFIX || url.pathname.startsWith(`${PREFIX}/`)) {
      return proxySupabase(request, env, url);
    }
    return env.ASSETS.fetch(request);
  },
};

async function proxySupabase(request, env, url) {
  if (!env.SUPABASE_URL) {
    return new Response('SUPABASE_URL is not set in wrangler.jsonc', { status: 500 });
  }
  const path = url.pathname.slice(PREFIX.length);
  if (!ALLOWED.test(path)) return new Response('Not found', { status: 404 });

  const upstream = new URL(env.SUPABASE_URL);
  const target = new URL(path + url.search, upstream.origin);

  const headers = new Headers(request.headers);
  headers.delete('host');
  // Lets Supabase see (and rate-limit) the real visitor, not Cloudflare.
  const visitor = request.headers.get('cf-connecting-ip');
  if (visitor) headers.set('x-forwarded-for', visitor);

  const init = { method: request.method, headers, redirect: 'manual' };
  if (request.method !== 'GET' && request.method !== 'HEAD') init.body = request.body;

  // A WebSocket upgrade (live updates) passes straight through.
  const response = await fetch(target, init);
  if (response.webSocket || response.status < 300 || response.status >= 400) return response;

  // Sign-in redirects that point back at Supabase must go through this site too.
  const location = response.headers.get('location');
  if (!location || !location.startsWith(upstream.origin)) return response;
  const rewritten = new Response(response.body, response);
  rewritten.headers.set('location', `${url.origin}${PREFIX}${location.slice(upstream.origin.length)}`);
  return rewritten;
}
