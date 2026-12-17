# 0002: Hosted model providers as an opt-in trial mode

- **Status:** accepted (product owner request, 15 December 2026)
- **Decided by:** Nabeel (product owner)
- **Spec change:** docs/BUILD-SPEC.md, Amendment A1

## Context

The build spec makes the product local-first (P1): the only network peer is a model server the assessor runs. The product owner asked that people can also try the product with a model subscription or API key they already have, such as OpenAI, Claude, Gemini or OpenRouter.

## Options

1. Keep local-only. Safest, but raises the bar to try the product (a 20B+ model needs a 32 GB machine).
2. Add each provider's own SDK. Adds four or more dependencies and four code paths, against the DRY rule and the approved-dependency list.
3. Use the approved `openai` client with each provider's OpenAI-compatible endpoint. One code path, no new dependency.
4. Sign in with consumer subscriptions (ChatGPT, Antigravity). No public API for third-party apps; reusing their tokens would likely breach the terms.

## Decision

Option 3, opt-in, limited to non-classified engagements and synthetic data.

Provider registry (one table in `packages/llm`, the single source of truth):

| Provider id | Base URL | Key variable (default) | Embeddings |
|---|---|---|---|
| `local` | assessor's server, e.g. `http://127.0.0.1:8080/v1` | none | yes (same server) |
| `openai` | `https://api.openai.com/v1` | `OPENAI_API_KEY` | yes |
| `anthropic` | `https://api.anthropic.com/v1/` (OpenAI SDK compatibility) | `ANTHROPIC_API_KEY` | no; use a local or other embeddings provider |
| `gemini` | `https://generativelanguage.googleapis.com/v1beta/openai/` | `GEMINI_API_KEY` | yes |
| `openrouter` | `https://openrouter.ai/api/v1` | `OPENROUTER_API_KEY` | no |
| `openai-compatible` | user-supplied https base URL | user-named variable | if the server offers it |

The registry is `PROVIDER_REGISTRY` in `packages/llm/src/provider-registry.ts` (A1-T2). The `local` row above is the three local server ids `llama-cpp`, `ollama` and `vllm` (default base URLs on 127.0.0.1 ports 8080, 11434 and 8000), which take the same request shape. Each row also records the request differences of the provider's OpenAI-compatible endpoint (review N10 on #107): the length cap field (`max_completion_tokens` for `openai`, `max_tokens` elsewhere), whether `seed` is sent (local servers and `openai` only), and whether `json_schema` structured output is sent (local servers, `openai` and `gemini`; the others fall back as A1-T3 describes). Hosted base URLs are pinned: a fixed provider id is refused at any other base URL. Every provider takes the key as `Authorization: Bearer`.

Chat and embeddings providers are configured separately, so a hosted chat model can pair with local embeddings.

## Guardrails

- Hosted is decided by the endpoint host (anything not loopback, private or link-local), not by the provider id.
- Off by default; `--allow-hosted` required; warning printed; choice audited.
- Refused for OS, P, S and TS engagements (exit 2), checked at setup and again before every model call. The synthetic evaluation pack runs as an NC engagement.
- Keys only in the OS keychain via `packages/crypto`, or an environment variable named at run time; never in config, logs, audit payloads or output. The logger's allow-list never includes key material.
- Endpoint allow-list unchanged in mechanism: exactly the provider's host, redirects refused. Hosted providers need https; `local` may use http only on loopback or a private interface, as the spec already allows.
- Structured output: providers that lack `json_schema` response format fall back to a JSON-only prompt validated by the same zod schema, with the same one-repair-turn rule.

## Consequences

- Statements that the product never calls a hosted model are amended with a pointer to Amendment A1: PRD summary, PRD non-goals, PRD SR-1, Implementation plan (Repository and workflow), BUILD-SPEC Never #2 and `AGENTS.md`.
- The provider id and the name of the key's environment variable join the plaintext-on-disk list; the key never does.
- `aa model set | list | test` joins the CLI contract.
- P1's egress test gains one case: with a hosted provider configured on an NC engagement, traffic goes only to that provider's host.
- The evaluation suite records the provider and model id like any other model, so hosted and local models can be compared on the synthetic pack.
