# 🌐 qwen-agentworld-35b-a3b-web-simulator

**An entire internet — search results, web pages, and every link behind them — hallucinated on the fly by a local Language World Model.**

Type a query → get a Google-style results page. Click a result → the model writes the whole web page. Click any link on that page → it writes the next one. Forever. Nothing is ever fetched from the real web; the entire internet is generated, link by link, by one local model — and persists as you browse.

![home](docs/01-home.png)

Powered by **[Qwen-AgentWorld-35B-A3B](https://arxiv.org/abs/2606.24597)** — not a chat model, but a *Language World Model* trained to predict `(state, action) → next observation` across 7 domains, two of which are **Web** and **Search**. This app drives it exactly where it lives: search via its `web_search` behavior, pages via its `Web` world-model behavior (predict the next browser state *as HTML*, then render it).

It's the sequel to [`jina-ai/node-serp`](https://github.com/jina-ai/node-serp) ("LLM-as-SERP", which hallucinated just the results page with Gemini). This hallucinates the whole web behind it. **LLM-as-SERP → LLM-as-Internet.**

## See it

| A search (Google-style, 100% fake) | A page it wrote (fake Wikipedia) |
| :--: | :--: |
| ![serp](docs/02-serp.png) | ![page](docs/03-page.png) |

Every result routes through `/view`; every link inside every generated page recurses into a new generation — an infinite, self-consistent web.

## Run

Needs **Node 20+** and an OpenAI-compatible endpoint serving the model. Easiest path: **[LM Studio](https://lmstudio.ai)** → load `qwen-agentworld-35b-a3b` → turn on the local server.

```bash
npm install
npm run dev          # → http://localhost:3000
```

Search for anything, then start clicking.

## Use any endpoint

Not running the model locally? Open **⚙ Settings** and point the app at any OpenAI-compatible API — your own server, Ollama, OpenRouter, OpenAI — no restart needed.

![settings](docs/04-settings.png)

## How it works

- **One model, three jobs.** `/search` simulates the `web_search` tool (structured JSON results); `/view` asks the world model to predict the destination page as a complete HTML document; [`rewrite.ts`](src/rewrite.ts) rewrites every `<a href>` to `/view?url=…` (carrying the anchor text as context) so any click recurses. Scripts are stripped, images become placeholders, pages render in a sandboxed iframe.
- **The cache is the world.** Pages persist in SQLite (built-in `node:sqlite`) — a URL, once visited, stays byte-identical across revisits and restarts. Browsing *accretes* a consistent universe.
- **Thinking.** The model's chain-of-thought *is* its simulation mechanism — but at ~30 tok/s locally it crowds out the page's token budget, so we suppress it by default (an assistant-prefill kill-switch) and stream fast. `THINKING=on` is an honest, inspectable opt-in; see [`.env.example`](.env.example).

~700 lines of TypeScript, two dependencies (`fastify`, `node-html-parser`). No build step.

## Links

- 📄 Paper — **Qwen-AgentWorld: Language World Models for General Agents** · [arXiv:2606.24597](https://arxiv.org/abs/2606.24597)
- 🧠 Model — `qwen-agentworld-35b-a3b` (search *"agentworld"* in LM Studio)
- 🔌 Local runtime — [LM Studio](https://lmstudio.ai)
- 🌱 Predecessor — [`jina-ai/node-serp`](https://github.com/jina-ai/node-serp)

## License

MIT
