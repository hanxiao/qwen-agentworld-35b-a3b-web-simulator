// The browser chrome: the fake browser window (address bar, nav buttons) that
// wraps every view. Content pages live inside a sandboxed iframe so the model's
// CSS can never touch the chrome. SERPs and the home page are our own markup.
const esc = (s: string) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface Boot { mode: 'home' | 'serp' | 'page'; cached: boolean; q?: string; url?: string; from?: string; ctx?: string; }

function shell(opts: { title: string; address: string; content: string; boot: Boot }): string {
  const bootJson = JSON.stringify(opts.boot).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.title)}</title>
<link rel="stylesheet" href="/public/chrome.css">
</head>
<body>
<header id="chrome">
  <div class="nav">
    <button class="navbtn" id="back" title="Back">‹</button>
    <button class="navbtn" id="fwd" title="Forward">›</button>
    <button class="navbtn" id="reload" title="Reload">⟳</button>
    <button class="navbtn" id="home" title="Home">⌂</button>
  </div>
  <form id="omnibox" autocomplete="off">
    <span class="lock">🔒</span>
    <input id="address" name="q" value="${esc(opts.address)}" placeholder="Search the simulated web, or type any URL…" spellcheck="false">
  </form>
  <div class="brand">🌐 LLM&#8209;Internet</div>
</header>
<main id="viewport">
${opts.content}
</main>
<script>window.__BOOT=${bootJson};</script>
<script src="/public/app.js"></script>
</body>
</html>`;
}

export function renderHome(stats: { pages: number; serps: number }): string {
  const content = `<div class="home">
    <div class="wordmark"><span style="color:#4285f4">L</span><span style="color:#ea4335">L</span><span style="color:#fbbc05">M</span><span style="color:#4285f4">net</span></div>
    <p class="tagline">An entire internet, hallucinated on demand by a local model.</p>
    <form id="homebox" class="homebox" autocomplete="off">
      <span>🔍</span>
      <input id="homeinput" placeholder="Search the web that doesn't exist — or type a URL" spellcheck="false" autofocus>
    </form>
    <div class="examples">
      Try:
      <a href="/search?q=${encodeURIComponent('best mechanical keyboards 2024')}">best mechanical keyboards 2024</a> ·
      <a href="/search?q=${encodeURIComponent('how do black holes evaporate')}">how do black holes evaporate</a> ·
      <a href="/view?url=${encodeURIComponent('https://en.wikipedia.org/wiki/Deep_sea')}">en.wikipedia.org/wiki/Deep_sea</a>
    </div>
    <div class="worldstat">This universe currently holds <b>${stats.pages}</b> pages across <b>${stats.serps}</b> searches.</div>
  </div>`;
  return shell({ title: 'LLMnet — the simulated internet', address: '', content, boot: { mode: 'home', cached: true } });
}

export function renderSerp(opts: { query: string; cachedHtml?: string }): string {
  const inner = opts.cachedHtml ?? skeletonSerp();
  const content = `<div id="serp-root" class="serp-wrap">${inner}</div>${overlay()}`;
  return shell({
    title: `${opts.query} — LLMnet Search`,
    address: opts.query,
    content,
    boot: { mode: 'serp', cached: !!opts.cachedHtml, q: opts.query },
  });
}

export function renderPage(opts: { fakeUrl: string; from?: string; ctx?: string; cached: boolean }): string {
  const iframe = opts.cached
    ? `<iframe id="page-frame" sandbox="allow-same-origin allow-top-navigation-by-user-activation allow-popups allow-forms" src="/raw?url=${encodeURIComponent(opts.fakeUrl)}"></iframe>`
    : `<iframe id="page-frame" sandbox="allow-same-origin allow-top-navigation-by-user-activation allow-popups allow-forms"></iframe>`;
  const content = `${iframe}${overlay()}`;
  return shell({
    title: opts.fakeUrl,
    address: opts.fakeUrl,
    content,
    boot: { mode: 'page', cached: opts.cached, url: opts.fakeUrl, from: opts.from, ctx: opts.ctx },
  });
}

export function renderErrorBody(message: string, links: string[] = []): string {
  // A styled, in-universe error page that STILL contains working links so the
  // user can keep browsing instead of hitting a dead end.
  const linkHtml = links.map((l) => `<li><a href="/view?url=${encodeURIComponent(l)}" target="_top">${esc(l)}</a></li>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body{font-family:system-ui,sans-serif;background:#fff;color:#202124;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}
    .box{max-width:560px;padding:40px;text-align:center}
    h1{font-size:42px;margin:0}.sub{color:#5f6368;margin:12px 0 24px}
    code{background:#f1f3f4;padding:2px 6px;border-radius:4px}
    ul{text-align:left;display:inline-block}
  </style></head><body><div class="box">
    <h1>This page failed to materialize</h1>
    <p class="sub">${esc(message)}</p>
    ${links.length ? `<p>But these places exist:</p><ul>${linkHtml}</ul>` : ''}
  </div></body></html>`;
}

function overlay(): string {
  return `<div id="overlay" hidden>
    <div class="loadcard">
      <div class="spinner"></div>
      <div class="status" id="status">Connecting…</div>
      <div class="bar"><div class="bar-fill" id="bar"></div></div>
      <pre class="source" id="source"></pre>
      <div class="hint">The origin server is generating this page token by token.</div>
    </div>
  </div>`;
}

function skeletonSerp(): string {
  const row = `<div class="sk-result"><div class="sk-line sk-crumb"></div><div class="sk-line sk-title"></div><div class="sk-line"></div><div class="sk-line short"></div></div>`;
  return `<div class="sk-serp">${row.repeat(6)}</div>`;
}
