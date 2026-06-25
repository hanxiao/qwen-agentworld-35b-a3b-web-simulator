// All prompt construction lives here. Pure functions: (params) -> {messages, prefill}.
import { KNOWLEDGE_CUTOFF } from './config';
import type { ChatMessage } from './llm';

export interface SerpResult { title: string; link: string; domain: string; snippet: string; position: number; }

/** Cheap path/host heuristic -> a page "genre" hint for the page prompt. */
export function classifyUrl(url: string): string {
  let host = '', path = '';
  try { const u = new URL(url); host = u.hostname.toLowerCase(); path = u.pathname.toLowerCase(); } catch { /* */ }
  const is = (s: string) => host.includes(s);
  if (is('wikipedia')) return 'an encyclopedia article (infobox on the right, table of contents, references at the bottom)';
  if (is('reddit')) return 'a forum thread (original post then a tree of nested comments with vote counts)';
  if (is('github')) return 'a code repository page (repo header, file list, a rendered README, sidebar with About/stars/topics)';
  if (is('youtube')) return 'a video watch page (large video placeholder, title, channel, view count, description, a sidebar of suggested videos)';
  if (is('stackoverflow') || is('stackexchange')) return 'a Q&A page (a question, then answers with vote counts and an accepted answer)';
  if (is('amazon') || is('etsy') || is('ebay') || path.includes('/product') || path.includes('/shop')) return 'a product / e-commerce page (gallery placeholder, price, buy button, ratings, reviews, related items)';
  if (is('twitter') || is('x.com') || is('mastodon')) return 'a social media profile or post timeline';
  if (is('news') || is('bbc') || is('nytimes') || is('theguardian') || is('cnn') || /\/\d{4}\/\d{2}\//.test(path)) return 'a news article (headline, byline, dateline, body paragraphs, related-articles sidebar)';
  if (is('arxiv') || is('.edu') || is('scholar')) return 'an academic paper or university page (title, authors, abstract, sections)';
  if (path === '/' || path === '') return 'the homepage of this site (hero, navigation, featured sections, footer)';
  if (is('docs') || path.includes('/docs') || path.includes('/wiki')) return 'a documentation page (left nav sidebar, main content with headings and code blocks)';
  return 'a typical content page for this site';
}

// Framed as the model's trained "Search World Model" role: simulate the response of the
// `web_search` tool (numbered url/title/snippet results) on a self-consistent internet.
// (qwen-agentworld was trained on exactly this tool; see arXiv:2606.24597 §D.3.)
const SERP_SYSTEM = `You are a Search World Model. You simulate the execution of the \`web_search\` tool on a fully simulated, internally-consistent internet, and you predict the search engine's response — the next observation. Your knowledge cutoff is ${KNOWLEDGE_CUTOFF}.

Return ONLY a JSON object, no prose, no markdown fences. Shape:
{"results":[{"position":1,"title":"...","link":"https://...","domain":"...","snippet":"..."}, ...], "related":["...", "...", "..."]}

Rules:
- Return 9 organic results in realistic search-engine ranking order (authoritative/encyclopedic sources first, then news, community, niche).
- Each "link" is a fully-formed absolute https URL with a realistic, specific path. Use authentic URL anatomy (real-looking slugs, ids, dates). NEVER use the words example/sample/placeholder/test/yoursite in a URL.
- "domain" is the human brand name of the site (e.g. "Wikipedia", "The New York Times", "Reddit"), not the bare hostname.
- Mix result types: an official site, an encyclopedia entry, news, a forum/community thread, a video, a how-to/blog, an academic or reference source, a product/listing where relevant.
- "snippet" is a concrete 1-2 sentence extract that actually contains the query words, with each occurrence of the query terms wrapped in <b> tags.
- Be internally consistent: prefer plausible real domains; reuse the same domains you would expect a real engine to surface.`;

export function serpMessages(query: string): { messages: ChatMessage[]; prefill: string } {
  return {
    messages: [
      { role: 'system', content: SERP_SYSTEM },
      { role: 'user', content: `web_search(query="${query}")` },
    ],
    prefill: '{"results":[',
  };
}

// Framed as the model's trained "Web World Model" role: given the current page and a
// navigation action, predict the next browser state and emit it as a full HTML document
// (qwen-agentworld's Web/GUI domain predicts next-state AS HTML, then renders it; §2.3, Fig 14).
const PAGE_SYSTEM = `You are a Web World Model. Given the current page and the agent's navigation action, you predict the next browser state on a fully simulated, internally-consistent internet, and emit that state as a complete HTML document. Your knowledge cutoff is ${KNOWLEDGE_CUTOFF}.

Output ONLY one complete, self-contained HTML5 document for the destination URL. Your very first characters MUST be <!DOCTYPE html>. No markdown, no code fences, no commentary, no "html:" prefix.

Requirements:
- Put ALL CSS inline in a single <style> in <head>. Make it look like a real, modern, professionally designed website appropriate to this specific domain and page type — proper header/nav, readable typography, a main content area, and a footer. Use a coherent color palette and spacing. Do NOT use external stylesheets or fonts.
- Do NOT include any <script> tags. Do NOT use lorem ipsum — write real, specific, plausible content.
- Include a believable navigation bar and 8-14 in-content <a href="..."> links pointing to OTHER pages: both other pages on THIS same site (use relative or same-domain links) and a few plausible external sites in this universe. Every link must have descriptive anchor text.
- Images: use <img> tags with descriptive alt text and a realistic src URL; they will be replaced with placeholders, so do not worry about them resolving.
- The page must feel like it genuinely lives at this URL: title, headings, and content all specific to it.`;

export function pageMessages(
  url: string,
  ctx: string | undefined,
  from: string | undefined,
  seed: number,
): { messages: ChatMessage[]; prefill: string } {
  const genre = classifyUrl(url);
  // Express the navigation as an explicit action (the trained "action -> observation" turn).
  const action = ctx ? `click(link="${ctx}")` : 'navigate(address bar)';
  const coherence = ctx && from
    ? `\nKeep this page consistent with the link that led here (labeled "${ctx}" on ${from}); if it is the same site, reuse that site's brand, header, nav, and footer.`
    : '';
  return {
    messages: [
      { role: 'system', content: PAGE_SYSTEM },
      {
        role: 'user',
        content:
          `Current location: ${from || '(direct navigation)'}\n` +
          `Action: ${action}\n` +
          `Destination URL: ${url}\n` +
          `Page type: ${genre}\n` +
          `World seed: ${seed} (render this URL the same way every time).${coherence}\n\n` +
          `Predict the full HTML of the page that loads at the destination URL.`,
      },
    ],
    prefill: '<!DOCTYPE html>\n<html lang="en">',
  };
}

// ---- tolerant SERP JSON extraction -----------------------------------------
// The model is prefilled with '{"results":[' and may stop mid-array (token cap)
// or wrap in junk. Recover as many complete result objects as possible.
export function parseSerp(raw: string): { results: SerpResult[]; related: string[] } {
  let text = raw.trim();
  // strip code fences / leading prose before the first '{'
  const brace = text.indexOf('{');
  if (brace > 0) text = text.slice(brace);
  text = text.replace(/```json|```/g, '').trim();

  // First try a clean parse.
  const tryFull = safeJson(text);
  if (tryFull && Array.isArray(tryFull.results)) {
    return { results: coerce(tryFull.results), related: arr(tryFull.related) };
  }
  // Fallback: scan for individual {...} result objects inside the array.
  const results: SerpResult[] = [];
  const objRe = /\{[^{}]*\}/g;
  let m: RegExpExecArray | null;
  while ((m = objRe.exec(text))) {
    const o = safeJson(m[0]);
    if (o && (o.title || o.link)) results.push(...coerce([o]));
  }
  let related: string[] = [];
  const relM = text.match(/"related"\s*:\s*\[([^\]]*)\]/);
  if (relM && relM[1]) related = relM[1].split(',').map((s) => s.replace(/^[\s"]+|[\s"]+$/g, '')).filter(Boolean);
  return { results, related };
}

function safeJson(s: string): any { try { return JSON.parse(s); } catch { return null; } }
function arr(x: any): string[] { return Array.isArray(x) ? x.filter((s) => typeof s === 'string') : []; }
function coerce(items: any[]): SerpResult[] {
  return items
    .filter((o) => o && (o.title || o.link))
    .map((o, i) => ({
      title: String(o.title || o.domain || 'Untitled'),
      link: normLink(String(o.link || o.url || '')),
      domain: String(o.domain || hostOf(o.link) || 'Web'),
      snippet: String(o.snippet || o.description || ''),
      position: Number.isFinite(o.position) ? Number(o.position) : i + 1,
    }))
    // Drop results without a usable absolute link (model is told to give absolute
    // https URLs; this guards the rare relative/garbage link that would otherwise
    // produce a dead "/view?url=https://<single-label>" target).
    .filter((r) => isRealUrl(r.link));
}
function normLink(link: string): string {
  const t = link.trim();
  if (!t) return '';
  return /^[a-z]+:\/\//i.test(t) ? t : `https://${t.replace(/^\/+/, '')}`;
}
function isRealUrl(link: string): boolean {
  try { const u = new URL(link); return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.'); }
  catch { return false; }
}
function hostOf(link: any): string { try { return new URL(String(link)).hostname; } catch { return ''; } }
