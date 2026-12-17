# Assessor Agent: implementation plan

2026-12-15 @Nabeel Wasif

## Summary

Build it in **TypeScript on Bun**, shipped as one signed executable. The team is far stronger in TypeScript, coding agents write it well, and the heavy compute runs in the model server, so a faster language buys little. Rust and Go win on binary size and supply chain, and the plan closes most of that gap with dependency rules and an isolated parsing worker.

The build follows the MVP in [IRAP assessor agent: product requirements](./PRD.md): deterministic housekeeping first (evidence register, annex normalisation, coverage, cross-references, RFI log, matrix lint), then the evaluation suite, then model-proposed outcomes, then packaging and a pilot. Coding agents do most of the typing; humans own the schemas, the guards and every review.

Time estimates in this doc are rough, for a team of two or three engineers using coding agents heavily. Treat them as a starting point for planning, not commitments.

## Language choice: TypeScript, with two safeguards

TypeScript ships first by a clear margin for this team. The question that decides it is not which language coding agents write best, since they write all three well. It is which language your engineers can review quickly and confidently, because in a security product every agent-written change still needs a human who understands it.

### Comparison

Ratings are my judgment for this product and this team, not benchmarks.

| Criterion | TypeScript | Go | Rust |
|---|---|---|---|
| Team skill | Strong; reviews are fast | Weak; learnable in weeks | Weak; slow to learn |
| Reviewing agent-written code | Fastest: the team spots bad code | Simple language, but unfamiliar idioms | Compiler catches a lot, but hard to judge design |
| Agent loop speed | Fast edits, quick tests | Fast compiles, simple code | Slower: borrow checker and compile times |
| Parsing PDF, Word, Excel | Good libraries for all three | Excel good; PDF and Word thinner | Excel good; PDF and Word thinner |
| Writing Word and Excel output | Mature libraries | Excel good; Word limited | Limited |
| LLM and agent libraries | Richest (OpenAI SDK, MCP SDK, agent frameworks) | Good enough | Good enough |
| Terminal UI | Ink (React model, familiar) | Bubble Tea, excellent | Ratatui, excellent |
| Single binary for air-gapped install | Yes via Bun, but large | Best: small static binary | Excellent |
| Dependency supply chain | Weakest: deep npm trees | Strongest: rich standard library | Good |
| Safety parsing hostile files | Memory-safe, but native add-ons are a risk | Memory-safe | Memory-safe, best control |
| Runtime speed | Ample; the model server is the bottleneck | More than needed | More than needed |
| Time to a pilot-ready MVP | Shortest | Longer, while the team learns | Longest |

All three only need to call an OpenAI-compatible HTTP API, so model serving does not favour any of them.

### Why not Go or Rust

Go is the strongest alternative: a small static binary, a strong standard library and a simple language agents write well. Its document-parsing libraries are thinner for PDF and Word, and the team would review unfamiliar code for every change. Rust gives the most control and safety but costs the most time, and its strengths matter mainly in the file parser, which can be isolated (below).

### Bun or Node

Use **Bun** for the first release. It runs TypeScript directly, has a built-in test runner and SQLite (`bun:sqlite`), and `bun build --compile` produces one executable for Linux, macOS and Windows, with embedded assets and SQLite working inside the compiled binary ([Bun docs](https://bun.com/docs/compiler/executables)). Node's own single-executable feature is still marked "Active development" ([Node.js docs](https://nodejs.org/download/nightly/v28.0.0-nightly20261106ec4d4c2950/docs/api/single-executable-applications.html)). Keep code to standard Web and Node APIs behind thin interfaces so a switch to Node stays cheap if a Bun compatibility problem appears.

### The two safeguards

1. **Dependency discipline.** A short approved-dependency list, exact versions and a committed lockfile, no install scripts, a vendored offline package cache for builds, an SBOM and CBOM for each release, and a review rule that no new dependency lands without a named human approving it. Coding agents tend to add packages freely, so this rule must be written into the repo's agent instructions.
2. **Isolated parsing.** Hostile files are parsed in a separate worker process with no network, a read-only view of one file, tight memory and time limits, and a narrow JSON output. If that worker ever becomes the weak point, it alone can be rewritten in Rust or Go without touching the rest.

### When to revisit

- An appliance build needs a much smaller footprint: consider a Go rewrite of the CLI shell.
- A security review finds the parsing worker is the main attack surface: move it to Rust.
- Bun blocks a needed library or platform: switch the runtime to Node.

## Architecture and repo layout

One monorepo, one package per responsibility, with the guards and the rules kept apart from the model code so they can be tested without a model. The deployment picture is in the PRD's architecture diagram; this is how the code is cut.

| Package | Owns | Depends on |
|---|---|---|
| `apps/cli` | Commands (`init`, `ingest`, `map`, `gaps`, `review`, `ask`, `lint`, `export`, `audit`, `seal`, `doctor`) and the review screen | everything below |
| `packages/core` | Domain types and schemas: Engagement, Control, EvidenceFile, Span, Proposal, Decision, Rfi, AuditEntry | none |
| `packages/controls` | ISM OSCAL loader, baseline profiles, applicability, release-to-release diff | core |
| `packages/store` | SQLite and PostgreSQL repositories, migrations, per-engagement keys and encryption | core |
| `packages/audit` | Hash-chained log, signing, `verify`, audit pack | core, store |
| `packages/parse-worker` | Isolated parsers for PDF, Word, Excel, CSV, JSON, XML and images (OCR); JSON out with page, cell and line positions | core only |
| `packages/ingest` | Hashing, metadata, dedupe, chunking, launching parse workers | parse-worker, store |
| `packages/search` | Keyword (SQLite FTS5 or PostgreSQL full text), embeddings, reranking | store, llm |
| `packages/rules` | Deterministic tasks: evidence register, document set, annex normalisation, coverage, currency, cross-reference resolution, matrix lint | controls, store |
| `packages/llm` | OpenAI-compatible client, model manifest and hash checks, rate and resource limits | core |
| `packages/agent` | Planner, workers, verifier, tool definitions, versioned prompts | llm, search, controls |
| `packages/guards` | Citation validator, evidence-quality caps, outcome rules, redaction | core, store |
| `packages/export` | XLSX and CSV matrix, Word report sections, documents-reviewed appendix, later OSCAL | store, guards |
| `packages/eval` | Synthetic evidence pack, labels, runner, metrics, report | agent, rules, guards |
| `tools/release` | Build, sign, SBOM and CBOM, offline bundle | none at runtime |

Three boundaries matter most:

- **`parse-worker`**** imports nothing but ****`core`****.** It runs as a separate process and never touches the store, the network or the model.
- **`guards`**** sits between ****`agent`**** and ****`store`****.** The agent cannot write a proposal except through the guards.
- **`rules`**** never calls the model.** Anything that can be checked deterministically lives here and runs first.

## Tech stack

Pick well-known, actively maintained libraries and keep the list short. Each entry still needs the dependency review in the language section before it is added.

| Need | Choice | Why |
|---|---|---|
| Runtime and build | Bun, `bun build --compile` | TypeScript without a build step, one executable, built-in tests and SQLite |
| CLI and review screen | commander, Ink | Familiar to a TypeScript and React team |
| Schemas and validation | zod | One source for types, tool-call arguments and file formats |
| Local store | `bun:sqlite` with FTS5, on an encrypted volume; evidence and log blobs AES-256-GCM encrypted per engagement | No native add-on to ship; confirm FTS5 is enabled in Bun's SQLite |
| Team server store | PostgreSQL with pgvector | Team already knows PostgreSQL |
| Vector search, single user | Embeddings stored in SQLite, brute-force cosine at first | No native extension needed; fast enough for one engagement's evidence |
| Model client | Official `openai` package pointed at the local base URL | Works with vLLM, Ollama and llama.cpp servers |
| Agent loop | A small custom loop (planner, worker, verifier) | The harness is narrow; a framework adds dependencies and hides the control flow auditors may ask about |
| PDF text | pdfjs-dist | Mozilla's parser, keeps page positions |
| Word input | mammoth | Clean text from DOCX |
| Excel input and output | exceljs | Reads client annexes and writes the matrix |
| Word output | docx | Fills report sections |
| OCR | tesseract.js (WebAssembly) with bundled language data | Runs inside the parse worker with no native binary |
| Crypto and signing | Built-in WebCrypto and node:crypto (AES-GCM, SHA-256, Ed25519) | No third-party crypto |
| Release signing | Sigstore cosign with a firm-held key, verifiable offline | Works without internet at the customer site |
| SBOM | Syft producing CycloneDX | Covers the compiled artefact, not just the lockfile |
| Model serving | vLLM on servers, Ollama on workstations | Both expose OpenAI-compatible APIs |

If the team prefers LangGraph from its other work, it can be used for the planner later, but the MVP should not depend on it.

## Milestones: from foundations to pilot

The order puts the repetitive work (the deterministic rules) ahead of the model-driven work, so a useful tool exists early even if local models disappoint. Week counts are estimates for two or three engineers working with coding agents, not commitments.

| Milestone | What gets built | Done when | Estimate |
|---|---|---|---|
| M0 Foundations | Monorepo, Bun workspace, CI, core schemas, `AGENTS.md`, approved dependencies, no-network lint | A coding agent can open a pull request that passes CI without help | Week 1 |
| M1 Controls | ISM OSCAL loader, baselines, applicability by classification, engagement pinning to an ISM version, `aa init` | An engagement resolves the right controls for NC, OS and P | Weeks 1 to 2 |
| M2 Evidence | Parse worker (PDF, DOCX, XLSX, images with OCR), `aa ingest`, hashing, search index | A 500-file evidence folder ingests with page and line positions | Weeks 2 to 4 |
| M3 Repetitive work | Rules for FR-40 to FR-50: evidence register, annex normalisation, coverage, document currency, cross-references, RFI log, consistency lint | Rules output matches the assessor adviser's labels on the synthetic pack | Weeks 4 to 6 |
| M4 Evaluation | Synthetic organisation and evidence pack, labelled outcomes, metrics harness, model runs per hardware tier | The suite runs nightly and reports per model | Weeks 5 to 7 |
| M5 Agent | Model client, propose-verify loop, guards, `aa map`, `aa gaps`, `aa ask`, review screen | Proposals pass guards and the evaluation bar on the chosen model | Weeks 7 to 10 |
| M6 Pilot-ready | Exports (controls matrix, report drafts), `aa seal`, `aa audit`, hardening, signed offline bundle, install guide | A pilot assessor installs it offline and runs a full engagement | Weeks 10 to 12 |

M3 is the first point where assessors get real value, so it is the natural moment for an early demo to a friendly assessor firm.

## Working with coding agents

Coding agents make this build fast, but only if the repo tells them the rules and the tests catch what they get wrong. Humans write the parts that define safety; agents fill in the rest.

**What humans own, written by hand and reviewed by two people**

- The domain schemas in `core`, the guard rules in `guards`, the audit chain in `audit`, and the parse worker's sandbox setup.
- The list of agent tools and their permissions.
- The prompts, which are versioned files with a changelog, because a prompt change can change outcomes.
- The approved-dependency list.

**What agents can do freely**

- Parsers, rules, exporters, CLI commands, the review screen and tests, inside the boundaries above.
- Generating synthetic evidence for the evaluation pack, which a human assessor then checks.

**Repo instructions for agents** (an `AGENTS.md` or `CLAUDE.md` at the root):

1. Never add a dependency; propose it in the pull request description instead.
2. Never add network calls. A lint rule and a test fail the build on `fetch`, sockets or HTTP clients outside `packages/llm`.
3. `parse-worker` may import only `core`.
4. Every new rule or guard comes with golden test files that show a pass and a fail.
5. Run `bun test` and the evaluation smoke test before opening a pull request.
6. Never use real client evidence. Only the synthetic pack exists in the repo.

**Review rules**

- Every pull request is reviewed by a human who could have written it. This is the main reason for choosing TypeScript.
- Changes to `guards`, `audit`, `parse-worker`, `llm` or the prompts need a second reviewer and a full evaluation run.
- Keep pull requests small; agents are good at splitting work if asked.

The coding agents you use to build the product can be cloud tools, because the repo holds no client data. The product itself must never call a cloud model. (Amended by [BUILD-SPEC Amendment A1](BUILD-SPEC.md#amendment-a1-15-december-2026-code-style-and-hosted-model-providers): an opt-in hosted provider is allowed for non-classified engagements only.)

## Testing, evaluation and release pipeline

Three layers of tests, and the evaluation suite as a release gate.

| Layer | What it covers | When it runs |
|---|---|---|
| Unit and golden-file tests | Parsers, rules, guards, audit chain, exporters; each with known inputs and expected outputs | Every commit |
| Contract tests against a model | Tool-call formats and the propose-verify loop, using a small local model in CI | Every pull request |
| Evaluation suite | The synthetic organisation's full evidence pack against assessor-labelled outcomes, with the PRD's metrics | Nightly, and before every release, on the target hardware tier |
| Security tests | Egress blocked, hostile files (malformed PDFs, zip bombs, huge spreadsheets) handled by the worker's limits, planted prompt-injection text with no effect | Every pull request for the fast set; full set before release |

Release steps, run in a clean build environment from the vendored package cache:

1. Build executables for Linux x64 and arm64, macOS arm64 and Windows x64 with `bun build --compile`.
2. Generate the SBOM and CBOM from the built artefacts.
3. Run the full test set and the evaluation suite; attach results to the model cards.
4. Sign the executables, the bundled ISM OSCAL catalogue, the model manifests and the bundle itself.
5. Package the offline bundle: executables, catalogue, manifests, OCR language data, the evaluation pack, signatures and an install guide.
6. On the customer's side, `aa doctor` verifies every signature and hash offline before first use.

## Team, risks and the first two weeks

**Team (two or three engineers, plus an assessor adviser)**

- **Engineer 1, platform:** core schemas, store, audit, release pipeline, security tests.
- **Engineer 2, evidence and rules:** parse worker, ingest, search, the deterministic rules, exporters.
- **Engineer 3 or shared, agent:** model client, agent loop, guards, evaluation suite.
- **Assessor adviser, part time:** an endorsed or experienced IRAP assessor who labels the evaluation pack, reviews the rule set and the house-style wording, and joins the pilot. Without this person the product will drift from how assessments really work.

**Build risks**

| Risk | Mitigation |
|---|---|
| Agents add dependencies or network calls | Repo rules, lint and build checks, human review |
| Bun compatibility gaps | Standard APIs behind thin interfaces; Node fallback tested monthly |
| Hostile files crash or exploit parsers | Separate worker process with limits; fuzz tests; option to move the worker to Rust |
| Local models miss the accuracy bar | Rules do the repetitive work without models; evaluation picks the model; outcome proposals can ship later than the rules |
| Synthetic evidence is too clean | Assessor adviser writes messy, realistic documents with seeded faults |

**First two weeks**

- Create the monorepo, Bun workspace, CI, and the `AGENTS.md` rules
- Write the approved-dependency list and the no-network lint rule
- Define the core schemas: Engagement, Control, EvidenceFile, Span, Proposal, Decision, Rfi, AuditEntry
- Load ISM OSCAL catalogue and baseline profiles offline; resolve applicability for NC, OS and P
- Build the hash-chained audit log with `verify`
- Stand up the parse worker for PDF and DOCX with page and line positions
- Run `aa init` and `aa ingest` end to end on a first synthetic evidence folder
- Book two assessor interviews to check the task catalogue in the PRD
