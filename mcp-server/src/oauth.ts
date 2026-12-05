import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_PUBLIC_BASE_URL = process.env.MCP_PUBLIC_BASE_URL || 'https://api.volc.uk';
const ALLOWED_PUBLIC_HOSTS = new Set(['api.volc.uk', 'volc.uk']);
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || '';

function resolveBaseUrl(req?: http.IncomingMessage): string {
  const rawHost = req?.headers['x-forwarded-host'] || req?.headers.host;
  const host = (Array.isArray(rawHost) ? rawHost[0] : rawHost || '').split(',')[0].trim().split(':')[0];
  if (host && ALLOWED_PUBLIC_HOSTS.has(host)) {
    return `https://${host}`;
  }
  return DEFAULT_PUBLIC_BASE_URL;
}

interface RegisteredClient {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
}

interface PendingFlow {
  flowId: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  createdAt: number;
}

interface IssuedAuthCode {
  code: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  supabaseAccessToken: string;
  supabaseRefreshToken: string;
  expiresAt: number;
}

export interface TokenSession {
  mcpToken: string;
  supabaseAccessToken: string;
  supabaseRefreshToken: string;
  expiresAt: number;
}

const __oauthDir = path.dirname(fileURLToPath(import.meta.url));
const MCP_SERVER_ROOT = path.resolve(__oauthDir, '../..');
const OAUTH_STATE_PATH = path.join(MCP_SERVER_ROOT, '.oauth-state.json');

const clients = new Map<string, RegisteredClient>();
const pendingFlows = new Map<string, PendingFlow>();
const authCodes = new Map<string, IssuedAuthCode>();
const tokenSessions = new Map<string, TokenSession>();

function loadOAuthState() {
  try {
    if (!fs.existsSync(OAUTH_STATE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(OAUTH_STATE_PATH, 'utf-8')) as {
      clients?: Array<[string, RegisteredClient]>;
      tokenSessions?: Array<[string, TokenSession]>;
    };
    if (Array.isArray(raw.clients)) {
      for (const [k, v] of raw.clients) clients.set(k, v);
    }
    if (Array.isArray(raw.tokenSessions)) {
      const now = Date.now();
      for (const [k, v] of raw.tokenSessions) {
        if (v && (v.expiresAt > now || Boolean(v.supabaseRefreshToken))) {
          tokenSessions.set(k, v);
        }
      }
    }
  } catch {
    // Ignore corrupt or unreadable state file.
  }
}

function saveOAuthState() {
  try {
    const payload = {
      clients: Array.from(clients.entries()),
      tokenSessions: Array.from(tokenSessions.entries()),
    };
    fs.writeFileSync(OAUTH_STATE_PATH, JSON.stringify(payload), { mode: 0o600 });
  } catch {
    // Ignore write failure.
  }
}

loadOAuthState();

function sha256Base64Url(input: string): string {
  return crypto.createHash('sha256').update(input).digest('base64url');
}

function escapeHtml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function sendHtml(res: http.ServerResponse, status: number, html: string) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

const VOLC_LOGO_SVG = `<svg width="20" height="20" viewBox="0 0 100 100" fill="none" aria-hidden="true"><polygon points="10,84 41,16 44.5,31 24.5,74 75.5,74 55.5,31 59,16 90,84" fill="#f84f3e"/></svg>`;

function renderLoginPage(baseUrl: string, flow: PendingFlow, errorMsg?: string): string {
  const callbackUrl = `${baseUrl}/mcp/oauth/callback?flow_id=${encodeURIComponent(flow.flowId)}`;
  const appleUrl = SUPABASE_URL
    ? `${SUPABASE_URL}/auth/v1/authorize?provider=apple&redirect_to=${encodeURIComponent(callbackUrl)}`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" href="/icon.svg" type="image/svg+xml" />
  <title>Sign in to Volc</title>
  <style>
    :root {
      --bg: #000000; --surface: #0c0c0c; --border: #202020; --border-strong: #2e2e2e;
      --text: #ffffff; --muted: #888888; --volc: #f84f3e; --red: #ff453a;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg); color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, sans-serif;
      min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px;
    }
    .card {
      width: 100%; max-width: 380px; background: var(--surface); border: 1px solid var(--border);
      border-radius: 12px; padding: 24px; display: flex; flex-direction: column; gap: 16px;
    }
    h1 { font-size: 20px; font-weight: 600; letter-spacing: -0.02em; }
    p { font-size: 13px; color: var(--muted); line-height: 1.45; }
    .apple-btn {
      display: flex; align-items: center; justify-content: center; gap: 8px;
      width: 100%; padding: 11px 16px; border-radius: 8px; border: none;
      background: #ffffff; color: #000000; font-size: 14px; font-weight: 600;
      text-decoration: none; cursor: pointer; transition: opacity 0.15s ease;
    }
    .apple-btn:hover { opacity: 0.9; }
    .err {
      font-size: 12px; color: var(--red); background: rgba(255,69,58,0.1);
      border: 1px solid rgba(255,69,58,0.3); padding: 8px 10px; border-radius: 8px;
    }
  </style>
</head>
<body>
  <div class="card">
    <div>
      <h1 style="display:flex;align-items:center;gap:8px;">${VOLC_LOGO_SVG}<span>Connect Volc</span></h1>
      <p style="margin-top:6px;">Sign in with your Apple account to authorize access to your workouts and progress.</p>
    </div>
    ${errorMsg ? `<div class="err">${escapeHtml(errorMsg)}</div>` : ''}
    ${appleUrl ? `<a class="apple-btn" href="${escapeHtml(appleUrl)}">&#63743; Continue with Apple</a>` : '<div class="err">Apple Sign-In is not configured.</div>'}
  </div>
</body>
</html>`;
}

function renderConnectPage(baseUrl: string): string {
  const mcpUrl = `${baseUrl}/mcp`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>Connect Volc to Claude</title>
  <style>
    :root {
      --bg: #000000; --surface: #0c0c0c; --surface-hover: #191919;
      --border: #202020; --border-strong: #2e2e2e;
      --text: #ffffff; --muted: #888888; --dim: #555555;
      --volc: #f84f3e; --volc-light: #f86b5c; --green: #30d158;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg); color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, sans-serif;
      min-height: 100dvh; display: flex; justify-content: center; padding: 24px 16px 40px;
      -webkit-font-smoothing: antialiased;
    }
    .wrap { width: 100%; max-width: 440px; display: flex; flex-direction: column; gap: 14px; }
    .head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 4px 2px; }
    .brand { font-size: 20px; font-weight: 600; letter-spacing: -0.02em; display: flex; align-items: center; gap: 8px; }
    .pill {
      font-size: 11px; font-weight: 500; color: var(--volc-light);
      background: rgba(248, 79, 62, 0.1); border: 1px solid rgba(248, 79, 62, 0.35);
      border-radius: 999px; padding: 3px 10px; white-space: nowrap;
    }
    .card {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 10px; padding: 16px; display: flex; flex-direction: column; gap: 12px;
    }
    .title { font-size: 15px; font-weight: 600; letter-spacing: -0.01em; }
    .sub { font-size: 13px; color: var(--muted); line-height: 1.45; }
    .code-box {
      background: #000000; border: 1px solid var(--border-strong); border-radius: 8px;
      padding: 8px 10px 8px 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px; color: var(--text); word-break: break-all; line-height: 1.4;
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
    }
    .icon-copy {
      appearance: none; border: 1px solid var(--border); background: var(--surface);
      color: var(--muted); border-radius: 6px; width: 30px; height: 30px;
      display: inline-flex; align-items: center; justify-content: center;
      flex-shrink: 0; cursor: pointer; transition: color 0.15s ease, border-color 0.15s ease, transform 0.1s ease;
    }
    .icon-copy:hover { color: var(--text); border-color: var(--border-strong); }
    .icon-copy:active { transform: scale(0.95); }
    .icon-copy.copied { color: var(--text); border-color: var(--border-strong); }
    .actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    @media (max-width: 380px) { .actions { grid-template-columns: 1fr; } }
    .btn {
      appearance: none; border: none; border-radius: 8px; padding: 11px 14px;
      font-family: inherit; font-size: 13px; font-weight: 600; text-align: center;
      text-decoration: none; cursor: pointer; transition: opacity 0.15s ease, transform 0.1s ease, background-color 0.15s ease;
    }
    .btn:active { transform: scale(0.98); }
    .btn-primary { background: var(--volc); color: #ffffff; }
    .btn-primary:hover { background: var(--volc-light); }
    .btn-secondary { background: #000000; color: var(--text); border: 1px solid var(--border-strong); }
    .btn-secondary:hover { background: var(--surface-hover); }
    .btn-copied { border-color: var(--border-strong); color: #ffffff; }
    .steps { display: flex; flex-direction: column; gap: 8px; padding-top: 4px; border-top: 1px solid var(--border); }
    .step { display: flex; align-items: baseline; gap: 10px; font-size: 12px; color: var(--muted); }
    .step-num {
      font-variant-numeric: tabular-nums; font-size: 11px; font-weight: 600;
      color: var(--text); background: #161616; border: 1px solid var(--border-strong);
      border-radius: 999px; width: 20px; height: 20px; display: inline-flex;
      align-items: center; justify-content: center; flex-shrink: 0;
    }
  </style>
</head>
<body>
  <main class="wrap">
    <header class="head">
      <div class="brand">${VOLC_LOGO_SVG}<span>Volc</span></div>
    </header>

    <section class="card">
      <div class="title">Claude Web, iOS &amp; Desktop</div>
      <p class="sub">Add Volc as a custom connector to view your upcoming workouts and progress inline.</p>
      <div class="code-box" id="mcp-url">
        <span>${escapeHtml(mcpUrl)}</span>
        <button type="button" class="icon-copy" id="copy-icon" aria-label="Copy URL to clipboard" title="Copy URL">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
          </svg>
        </button>
      </div>
      <div class="actions">
        <button type="button" class="btn btn-primary" id="copy-url">Copy URL</button>
        <a class="btn btn-secondary" href="https://claude.ai/settings/connectors" target="_blank" rel="noopener">Open Connectors &rarr;</a>
      </div>
      <div class="steps">
        <div class="step"><span class="step-num">1</span><span>Tap <strong>Copy URL</strong> above.</span></div>
        <div class="step"><span class="step-num">2</span><span>Open <strong>Connectors &rarr; Add custom connector</strong> and paste the URL.</span></div>
        <div class="step"><span class="step-num">3</span><span>Tap <strong>Connect</strong> and sign in with Apple.</span></div>
      </div>
    </section>
  </main>

  <script>
    function wireCopy(btnId, text, defaultLabel) {
      const btn = document.getElementById(btnId);
      btn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(text);
          btn.textContent = '✓ Copied';
          btn.classList.add('btn-copied');
          setTimeout(() => {
            btn.textContent = defaultLabel;
            btn.classList.remove('btn-copied');
          }, 1800);
        } catch {
          window.prompt('Copy to clipboard:', text);
        }
      });
    }
    wireCopy('copy-url', ${JSON.stringify(mcpUrl)}, 'Copy URL');
    const iconBtn = document.getElementById('copy-icon');
    const iconDefault = iconBtn.innerHTML;
    iconBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(${JSON.stringify(mcpUrl)});
        iconBtn.classList.add('copied');
        iconBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
        setTimeout(() => {
          iconBtn.classList.remove('copied');
          iconBtn.innerHTML = iconDefault;
        }, 1800);
      } catch {
        window.prompt('Copy to clipboard:', ${JSON.stringify(mcpUrl)});
      }
    });
  </script>
</body>
</html>`;
}

function renderCallbackPage(baseUrl: string, flowId: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><link rel="icon" href="/icon.svg" type="image/svg+xml" /><title>Completing Sign In…</title></head>
<body style="background:#000;color:#fff;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;">
  <p id="status">Completing Volc authorization…</p>
  <script>
    (async () => {
      const hash = new URLSearchParams(window.location.hash.slice(1));
      const query = new URLSearchParams(window.location.search);
      const accessToken = hash.get('access_token') || query.get('access_token');
      const refreshToken = hash.get('refresh_token') || query.get('refresh_token') || '';
      const errorDesc = hash.get('error_description') || query.get('error_description') || query.get('error');
      const flowId = query.get('flow_id') || ${JSON.stringify(flowId)};

      if (errorDesc) {
        document.getElementById('status').textContent = 'Sign in failed: ' + errorDesc;
        return;
      }
      if (!accessToken) {
        document.getElementById('status').textContent = 'Missing access token from Supabase callback.';
        return;
      }

      const res = await fetch(${JSON.stringify(`${baseUrl}/mcp/oauth/complete`)}, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ flow_id: flowId, access_token: accessToken, refresh_token: refreshToken })
      });
      const data = await res.json();
      if (data.redirect_to) {
        window.location.replace(data.redirect_to);
      } else {
        document.getElementById('status').textContent = data.error || 'Authorization failed.';
      }
    })();
  </script>
</body>
</html>`;
}

function mintAuthCodeRedirect(flow: PendingFlow, accessToken: string, refreshToken: string): string {
  const code = crypto.randomBytes(24).toString('base64url');
  authCodes.set(code, {
    code,
    clientId: flow.clientId,
    redirectUri: flow.redirectUri,
    codeChallenge: flow.codeChallenge,
    supabaseAccessToken: accessToken,
    supabaseRefreshToken: refreshToken,
    expiresAt: Date.now() + 5 * 60_000,
  });
  pendingFlows.delete(flow.flowId);

  const target = new URL(flow.redirectUri);
  target.searchParams.set('code', code);
  if (flow.state) {
    target.searchParams.set('state', flow.state);
  }
  return target.toString();
}

export function isOAuthEnabled(): boolean {
  return process.env.MCP_OAUTH_ENABLED === 'true' && Boolean(SUPABASE_URL && SUPABASE_KEY);
}

const inflightRefreshes = new Map<string, Promise<TokenSession | null>>();

async function refreshSupabaseSession(session: TokenSession): Promise<TokenSession | null> {
  if (!session.supabaseRefreshToken || !SUPABASE_URL || !SUPABASE_KEY) {
    return null;
  }
  const existing = inflightRefreshes.get(session.mcpToken);
  if (existing) return existing;

  const task = (async () => {
    try {
      const sbRes = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refresh_token: session.supabaseRefreshToken }),
      });
      if (!sbRes.ok) {
        tokenSessions.delete(session.mcpToken);
        saveOAuthState();
        return null;
      }
      const sbData = (await sbRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
      };
      if (!sbData.access_token) {
        return null;
      }
      session.supabaseAccessToken = sbData.access_token;
      session.supabaseRefreshToken = sbData.refresh_token || session.supabaseRefreshToken;
      session.expiresAt = Date.now() + (sbData.expires_in ? sbData.expires_in * 1000 : 3600_000);
      saveOAuthState();
      return session;
    } catch {
      return null;
    } finally {
      inflightRefreshes.delete(session.mcpToken);
    }
  })();

  inflightRefreshes.set(session.mcpToken, task);
  return task;
}

export async function getTokenSession(authHeader: string | undefined): Promise<TokenSession | null> {
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  const session = tokenSessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt - 60_000) {
    return await refreshSupabaseSession(session);
  }
  return session;
}

export function sendUnauthorized(res: http.ServerResponse, req?: http.IncomingMessage) {
  const baseUrl = resolveBaseUrl(req);
  res.setHeader(
    'WWW-Authenticate',
    `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`
  );
  sendJson(res, 401, { error: 'unauthorized' });
}

export async function handleOAuthRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  readBody: (r: http.IncomingMessage) => Promise<Buffer>
): Promise<boolean> {
  const baseUrl = resolveBaseUrl(req);
  const mcpResourceUrl = `${baseUrl}/mcp`;
  const urlObj = new URL(req.url || '/', baseUrl);
  const rawPath = urlObj.pathname.replace(/^\/volc\/mcp/, '/mcp');
  const p = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;

  if (p === '/icon.svg') {
    res.writeHead(200, {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=86400',
    });
    res.end(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none"><polygon points="10,84 41,16 44.5,31 24.5,74 75.5,74 55.5,31 59,16 90,84" fill="#f84f3e"/></svg>'
    );
    return true;
  }

  if (p === '/icon.png') {
    const pngPath = path.join(MCP_SERVER_ROOT, 'icon.png');
    if (fs.existsSync(pngPath)) {
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=86400',
      });
      res.end(fs.readFileSync(pngPath));
      return true;
    }
  }

  if (p === '/favicon.ico') {
    const icoPath = path.join(MCP_SERVER_ROOT, 'favicon.ico');
    if (fs.existsSync(icoPath)) {
      res.writeHead(200, {
        'Content-Type': 'image/x-icon',
        'Cache-Control': 'public, max-age=86400',
      });
      res.end(fs.readFileSync(icoPath));
      return true;
    }
  }

  if (p === '/mcp/connect' && req.method === 'GET') {
    res.writeHead(302, { Location: 'https://volc.uk/connect' });
    res.end();
    return true;
  }

  if (
    p === '/.well-known/oauth-protected-resource' ||
    p === '/.well-known/oauth-protected-resource/mcp' ||
    p === '/.well-known/oauth-protected-resource/volc/mcp'
  ) {
    sendJson(res, 200, {
      resource: mcpResourceUrl,
      authorization_servers: [baseUrl],
      bearer_methods_supported: ['header'],
    });
    return true;
  }

  if (
    p === '/.well-known/oauth-authorization-server' ||
    p === '/.well-known/oauth-authorization-server/mcp' ||
    p === '/.well-known/oauth-authorization-server/volc/mcp'
  ) {
    sendJson(res, 200, {
      issuer: baseUrl,
      authorization_endpoint: `${baseUrl}/mcp/oauth/authorize`,
      token_endpoint: `${baseUrl}/mcp/oauth/token`,
      registration_endpoint: `${baseUrl}/mcp/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
    });
    return true;
  }

  if (p === '/mcp/oauth/register' && req.method === 'POST') {
    const raw = (await readBody(req)).toString('utf-8');
    const body = raw ? (JSON.parse(raw) as { client_name?: string; redirect_uris?: string[] }) : {};
    const clientId = `volc_client_${crypto.randomBytes(12).toString('hex')}`;
    const client: RegisteredClient = {
      client_id: clientId,
      client_name: body.client_name || 'MCP Client',
      redirect_uris: Array.isArray(body.redirect_uris) ? body.redirect_uris : [],
    };
    clients.set(clientId, client);
    saveOAuthState();
    sendJson(res, 201, {
      client_id: client.client_id,
      client_name: client.client_name,
      redirect_uris: client.redirect_uris,
      token_endpoint_auth_method: 'none',
    });
    return true;
  }

  if (p === '/mcp/oauth/authorize' && req.method === 'GET') {
    const clientId = urlObj.searchParams.get('client_id') || '';
    const redirectUri = urlObj.searchParams.get('redirect_uri') || '';
    const state = urlObj.searchParams.get('state') || '';
    const codeChallenge = urlObj.searchParams.get('code_challenge') || '';
    const codeChallengeMethod = urlObj.searchParams.get('code_challenge_method') || 'S256';

    if (!redirectUri) {
      sendJson(res, 400, { error: 'invalid_request', error_description: 'Missing redirect_uri' });
      return true;
    }

    const flowId = crypto.randomBytes(16).toString('hex');
    const flow: PendingFlow = {
      flowId,
      clientId,
      redirectUri,
      state,
      codeChallenge,
      codeChallengeMethod,
      createdAt: Date.now(),
    };
    pendingFlows.set(flowId, flow);
    if (SUPABASE_URL) {
      const callbackUrl = `${baseUrl}/mcp/oauth/callback?flow_id=${encodeURIComponent(flow.flowId)}`;
      const appleUrl = `${SUPABASE_URL}/auth/v1/authorize?provider=apple&redirect_to=${encodeURIComponent(callbackUrl)}`;
      res.writeHead(302, { Location: appleUrl });
      res.end();
      return true;
    }
    sendHtml(res, 200, renderLoginPage(baseUrl, flow));
    return true;
  }

  if (p === '/mcp/oauth/callback' && req.method === 'GET') {
    const flowId = urlObj.searchParams.get('flow_id') || '';
    sendHtml(res, 200, renderCallbackPage(baseUrl, flowId));
    return true;
  }

  if (p === '/mcp/oauth/complete' && req.method === 'POST') {
    const raw = (await readBody(req)).toString('utf-8');
    const body = JSON.parse(raw) as { flow_id?: string; access_token?: string; refresh_token?: string };
    const flow = body.flow_id ? pendingFlows.get(body.flow_id) : undefined;
    if (!flow || !body.access_token) {
      sendJson(res, 400, { error: 'Invalid or expired authorization flow.' });
      return true;
    }
    const redirectTo = mintAuthCodeRedirect(flow, body.access_token, body.refresh_token || '');
    sendJson(res, 200, { redirect_to: redirectTo });
    return true;
  }

  if (p === '/mcp/oauth/token' && req.method === 'POST') {
    const raw = (await readBody(req)).toString('utf-8');
    const contentType = req.headers['content-type'] || '';
    const params = contentType.includes('application/json')
      ? new URLSearchParams(Object.entries(JSON.parse(raw) as Record<string, string>))
      : new URLSearchParams(raw);

    const grantType = params.get('grant_type');
    if (grantType === 'authorization_code') {
      const code = params.get('code') || '';
      const codeVerifier = params.get('code_verifier') || '';
      const issued = authCodes.get(code);

      if (!issued || Date.now() > issued.expiresAt) {
        sendJson(res, 400, { error: 'invalid_grant' });
        return true;
      }
      if (issued.codeChallenge && sha256Base64Url(codeVerifier) !== issued.codeChallenge) {
        sendJson(res, 400, { error: 'invalid_grant', error_description: 'PKCE verification failed' });
        return true;
      }

      authCodes.delete(code);
      const mcpToken = `volc_mcp_${crypto.randomBytes(24).toString('base64url')}`;
      tokenSessions.set(mcpToken, {
        mcpToken,
        supabaseAccessToken: issued.supabaseAccessToken,
        supabaseRefreshToken: issued.supabaseRefreshToken,
        expiresAt: Date.now() + 3600_000,
      });
      saveOAuthState();

      sendJson(res, 200, {
        access_token: mcpToken,
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: issued.supabaseRefreshToken || undefined,
      });
      return true;
    }

    if (grantType === 'refresh_token') {
      const refreshToken = params.get('refresh_token') || '';
      const sbRes = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      const sbData = (await sbRes.json()) as { access_token?: string; refresh_token?: string };
      if (!sbRes.ok || !sbData.access_token) {
        sendJson(res, 400, { error: 'invalid_grant' });
        return true;
      }
      const mcpToken = `volc_mcp_${crypto.randomBytes(24).toString('base64url')}`;
      tokenSessions.set(mcpToken, {
        mcpToken,
        supabaseAccessToken: sbData.access_token,
        supabaseRefreshToken: sbData.refresh_token || refreshToken,
        expiresAt: Date.now() + 3600_000,
      });
      saveOAuthState();
      sendJson(res, 200, {
        access_token: mcpToken,
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: sbData.refresh_token || refreshToken,
      });
      return true;
    }

    sendJson(res, 400, { error: 'unsupported_grant_type' });
    return true;
  }

  return false;
}
