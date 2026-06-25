# LLM-as-Internet 🌐

A fully **simulated, browseable internet** generated on the fly by a local LLM.

You type a query, get a Google-style search results page — then click any result and the
**entire webpage is hallucinated** by the model. Every link *inside* that page, when clicked,
triggers a fresh simulation of *its* target. Browse forever; the whole web is generated,
link by link, by one local model. The pages you visit persist, so the universe accretes
into a consistent world you can revisit.

This is the spiritual sequel to [`jina-ai/node-serp`](https://github.com/jina-ai/node-serp)
("LLM-as-SERP", which generated just the results page with Gemini). Here the SERP, every
page, and every outbound link are all generated locally — **LLM-as-SERP → LLM-as-Internet.**

### Why this model, specifically

`qwen-agentworld-35b-a3b-oq4-mlx` is not a chat model — it's a **Language World Model**
([Qwen-AgentWorld, arXiv:2606.24597](https://arxiv.org/abs/2606.24597)) trained to predict
environment dynamics `(state, action) → next observation` across 7 domains, two of which are
**Web** and **Search**. So this app uses it close to its training distribution:

- `/search` is framed as its trained **`web_search`** tool (the model learned to emit ranked,
  realistically-ordered results with plausible URLs).
- `/view` is framed as its trained **Web World Model** behavior: given the current page and a
  navigation **action**, predict the next browser state **as an HTML document** — which is
  literally how the paper renders its Web/GUI predictions.

The model's chain-of-thought is its simulation mechanism (self-correction, consistency and
anti-hallucination checks). See **Thinking mode** below for the fidelity/latency trade-off.

```
  search query ──▶ /search ──▶ [LLM] Google-style SERP
                                   │ click a result
                                   ▼
                              /view?url=… ──▶ [LLM] full webpage (styled HTML)
                                   │ click ANY link on the page
                                   ▼
                              /view?url=… ──▶ [LLM] the next page …  ∞
```

## Requirements

- **Node 20+** (built with Node 26; uses the built-in `node:sqlite`).
- **[LM Studio](https://lmstudio.ai)** running with the OpenAI-compatible server on, and the
  model **`qwen-agentworld-35b-a3b-oq4-mlx`** loaded. Default endpoint: `http://127.0.0.1:1234/v1`.

## Run

```bash
npm install
npm run dev          # tsx watch; http://localhost:3000
```

Open http://localhost:3000, search for anything, and start clicking.

Configuration is optional — copy `.env.example` to `.env` to point at a different
endpoint/model/port, or to bump `WORLD_EPOCH` (which re-generates the whole internet).

### Thinking mode (fidelity vs. speed)

```bash
THINKING=on npm run dev    # higher-fidelity, slower
```

By default (`THINKING=off`) we suppress the model's reasoning with an assistant-prefill so
pages stream fast. But the paper shows the chain-of-thought *is* how the world model achieves
factuality and cross-page consistency — SFT exists precisely to put it in "thinking" mode.
With `THINKING=on`, **page generation** lets the model reason first (you'll see it drive the
loading ticker) then emit the page, and we keep only the final HTML. It roughly **doubles
first-visit latency** on local hardware; cached revisits are instant either way. Use it when
coherence matters more than speed. (Search results always use the fast structured path — the
JSON needs the prefill anchor to parse reliably and benefits little from reasoning.)

## How it works

- **`src/llm.ts`** — the only thing that talks to the model. The model
  (`qwen-agentworld-35b-a3b-oq4-mlx`) is a reasoning model that *ignores* `reasoning_effort`
  and otherwise burns its whole token budget thinking, returning empty `content`. The verified
  fix is an **assistant prefill**: we append a trailing `{role:"assistant", content:"<!DOCTYPE html>…"}`
  message, and the model *continues* it — 0 reasoning tokens, immediate output. All calls are
  serialized through one mutex (the local model is single-flight) and chain-of-thought
  (`reasoning_content`) is kept on a separate channel, used only to drive the loading ticker.
- **`src/prompts.ts`** — the SERP prompt (returns structured JSON) and the page prompt (returns a
  complete styled HTML document for one URL, primed with the arriving link's anchor text for
  coherence). Includes a tolerant SERP-JSON recoverer.
- **`src/rewrite.ts`** — rewrites every `<a href>` in a generated page to route back through
  `/view?url=…`, carrying the anchor text as context. This is what makes the web infinite and
  self-referential. Scripts are stripped, images become inline placeholders, forms are neutered.
- **`src/cache.ts`** — a `node:sqlite` world store. The cache *is* the internet: a URL, once
  generated, is frozen and survives restarts.
- **`src/server.ts`** — Fastify routes + Server-Sent-Events streaming. Cache hits render
  instantly; misses stream the model's output (you watch the page's source being written) and
  then render it in a sandboxed iframe.
- **`public/`** — the browser chrome (address bar / nav), the omnibox, and the SSE client.

## Notes & non-goals

- Generation is ~20–60s per uncached page on the local model; the loading UI turns the wait into
  a believable "browser loading" experience, and revisits are instant.
- No real web is ever fetched. Broken-looking facts are, as the original FAQ put it, *hallucinations*.
- v1 deliberately skips: image generation, knowledge panels/ads, speculative prefetch, and a
  cross-reference backlink graph. The `from`+anchor-text threading already keeps multi-page sites coherent.
