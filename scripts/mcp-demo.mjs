// Minimal third-party MCP client for Model Risk Gate's MCP server (the rovo:mcp module).
// No dependencies (Node 22+). It does what any MCP-compatible AI client does:
//   1. discovers the OAuth server from the MCP endpoint (RFC 9728 / RFC 8414),
//   2. registers itself (dynamic client registration) and runs OAuth 2.1 with PKCE,
//   3. speaks MCP over streamable HTTP: initialize, tools/list, tools/call.
//
// Before it can connect, a site admin must turn the tools on:
//   admin.atlassian.com > Apps > Sites > your site > Connected apps > Model Risk Gate > View app details > Tools > Enable tools
//
// Usage:
//   node scripts/mcp-demo.mjs login                      # prints a URL to open in a browser; waits for consent
//   node scripts/mcp-demo.mjs tools                      # lists the tools the server exposes
//   node scripts/mcp-demo.mjs call <tool> '<json args>'  # for example: call check-approval-readiness '{"model":"MRM-1"}'
// Tokens are kept in MCP_DEMO_STATE (default: ~/.model-risk-gate-mcp.json), never in the repo.
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const APP_ID = process.env.MCP_APP_ID || '426a883d-ab2a-4a14-ab2d-d629e6ee0fc1';
const ENDPOINT = process.env.MCP_ENDPOINT || `https://mcp.atlassian.com/forge/${APP_ID}`;
const STATE_FILE = process.env.MCP_DEMO_STATE || join(homedir(), '.model-risk-gate-mcp.json');
const PORT = Number(process.env.MCP_DEMO_PORT || 8976);
const REDIRECT = `http://localhost:${PORT}/callback`;

const load = () => (existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : {});
const save = (s) => writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const json = async (res) => {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${res.status} ${res.url}: ${text.slice(0, 300)}`);
  }
};

async function discover() {
  // An unauthenticated request tells the client where the resource metadata lives.
  const probe = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: '{}' });
  const hint = /resource_metadata="([^"]+)"/.exec(probe.headers.get('www-authenticate') || '');
  if (!hint) throw new Error(`The MCP endpoint did not announce its OAuth metadata (HTTP ${probe.status}).`);
  const resource = await json(await fetch(hint[1]));
  const issuer = new URL(resource.authorization_servers[0]);
  const as = await json(await fetch(`${issuer.origin}/.well-known/oauth-authorization-server${issuer.pathname}`));
  return { resource, as };
}

async function login() {
  const { resource, as } = await discover();
  const state = load();
  if (!state.client) {
    state.client = await json(
      await fetch(as.registration_endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_name: 'Model Risk Gate demo client', redirect_uris: [REDIRECT], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }),
      })
    );
    if (!state.client.client_id) throw new Error(`Client registration failed: ${JSON.stringify(state.client).slice(0, 300)}`);
    save(state);
  }
  const verifier = b64url(randomBytes(32));
  const nonce = b64url(randomBytes(12));
  const url = new URL(as.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: state.client.client_id,
    redirect_uri: REDIRECT,
    code_challenge: b64url(createHash('sha256').update(verifier).digest()),
    code_challenge_method: 'S256',
    state: nonce,
    resource: resource.resource,
    ...(process.env.MCP_SCOPE ? { scope: process.env.MCP_SCOPE } : {}),
  }).toString();
  console.log(`Open this URL in a browser and approve access:\n${url}\n`);
  if (process.env.MCP_AUTH_URL_FILE) writeFileSync(process.env.MCP_AUTH_URL_FILE, String(url));

  const code = await new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const u = new URL(req.url, REDIRECT);
      if (u.pathname !== '/callback') return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': 'text/html' }).end('<h3>Model Risk Gate demo client is connected. You can close this tab.</h3>');
      server.close();
      if (u.searchParams.get('state') !== nonce) return reject(new Error('State mismatch.'));
      if (u.searchParams.get('error')) return reject(new Error(`${u.searchParams.get('error')}: ${u.searchParams.get('error_description')}`));
      resolve(u.searchParams.get('code'));
    }).listen(PORT);
    setTimeout(() => reject(new Error('Timed out waiting for the browser consent.')), Number(process.env.MCP_LOGIN_TIMEOUT_MS || 300000)).unref();
  });
  const token = await json(
    await fetch(as.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: state.client.client_id, code_verifier: verifier, resource: resource.resource }),
    })
  );
  if (!token.access_token) throw new Error(`Token exchange failed: ${JSON.stringify(token).slice(0, 300)}`);
  save({ ...state, token: { ...token, obtained_at: Date.now() }, token_endpoint: as.token_endpoint, resource: resource.resource });
  console.log('Connected. Token stored in', STATE_FILE);
}

async function accessToken() {
  const state = load();
  if (!state.token) throw new Error('Not connected yet. Run: node scripts/mcp-demo.mjs login');
  const age = (Date.now() - state.token.obtained_at) / 1000;
  if (state.token.refresh_token && state.token.expires_in && age > state.token.expires_in - 60) {
    const token = await json(
      await fetch(state.token_endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: state.token.refresh_token, client_id: state.client.client_id, resource: state.resource }),
      })
    );
    if (token.access_token) {
      state.token = { ...state.token, ...token, obtained_at: Date.now() };
      save(state);
    }
  }
  return state.token.access_token;
}

// One MCP session: initialize, then the requested call. Handles JSON and SSE responses.
async function mcp(calls) {
  const token = await accessToken();
  let session = null;
  let id = 0;
  const rpc = async (method, params, notify = false) => {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}`, ...(session ? { 'Mcp-Session-Id': session } : {}), 'MCP-Protocol-Version': '2025-06-18' },
      body: JSON.stringify({ jsonrpc: '2.0', ...(notify ? {} : { id: ++id }), method, ...(params ? { params } : {}) }),
    });
    session = res.headers.get('mcp-session-id') || session;
    const text = await res.text();
    if (notify) return null;
    if (!res.ok) throw new Error(`${method} -> HTTP ${res.status}: ${text.slice(0, 400)}`);
    const body = (res.headers.get('content-type') || '').includes('text/event-stream')
      ? text.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).filter(Boolean).pop()
      : text;
    const msg = JSON.parse(body);
    if (msg.error) throw new Error(`${method}: ${JSON.stringify(msg.error)}`);
    return msg.result;
  };
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'model-risk-gate-demo-client', version: '1.0.0' } });
  await rpc('notifications/initialized', undefined, true);
  const out = [];
  for (const [method, params] of calls) out.push(await rpc(method, params));
  return { server: init.serverInfo, results: out };
}

const [cmd, a, b] = process.argv.slice(2);
try {
  if (cmd === 'login') await login();
  else if (cmd === 'tools') {
    const { server, results } = await mcp([['tools/list', {}]]);
    console.log(`MCP server: ${server?.name} ${server?.version || ''} at ${ENDPOINT}`);
    for (const t of results[0].tools) console.log(`- ${t.name}: ${String(t.description || '').replace(/\s+/g, ' ').slice(0, 150)}`);
    if (process.env.MCP_RAW) console.log(JSON.stringify(results[0], null, 2));
  } else if (cmd === 'call') {
    const { results } = await mcp([['tools/call', { name: a, arguments: b ? JSON.parse(b) : {} }]]);
    const r = results[0];
    for (const c of r.content || []) {
      if (c.type !== 'text') continue;
      try {
        console.log(JSON.stringify(JSON.parse(c.text), null, 2));
      } catch {
        console.log(c.text);
      }
    }
    if (!r.content) console.log(JSON.stringify(r, null, 2));
  } else {
    console.log('Usage: node scripts/mcp-demo.mjs login | tools | call <tool> \'<json args>\'');
  }
} catch (e) {
  console.error(`Error: ${e.message}`);
  process.exit(1);
}
