# 0008: Phase 10 follow-ups: guards, rules, search and memory

- **Status:** proposed in the Phase 10 pull request. Accepted when the product owner merges it.
- **Proposed by:** Phase 10 (epic #169: issues #127, #133, #134, #140, #141, #146, #156)

## Context

The reviews of the Phase 3 and Phase 5 pull requests left non-blocking notes (#127, #133, #134, #140, #141, #146, #156). Most are fixed in code with tests. This record lists the choices made where an issue offered options, and the items left for later on purpose, so the next reader does not reopen them.

## Decisions

### Guards (#140)

- **`storeEvidence` needs the register's kinds.** The argument is required, so the agent loop cannot leave FR-23 off by forgetting it. A kind the register does not know stays uncapped: a default cap would mark down evidence the register simply failed to classify, and the register now infers more kinds (see #134 below).
- **The cap is the least capped supporting citation's**, as FR-23 reads: citing an uncapped chunk next to a policy lifts the cap. Kept until the owner says otherwise.
- **`MIN_QUOTE_CHARS` stays at 10 characters.** Short ISM ids and figures make a words-based minimum refuse real quotes.
- **The injection screen** carries flagged text across sentences, hard-wrapped lines and the chunk overlap, and matches after NFKC with format characters stripped; `findQuote` prefers an unflagged occurrence and refuses a span that splits a surrogate pair.

### Rules (#134, #141)

- **A rule that throws** is recorded as `failed` in the engine record and the run goes on; a rule that returns an error still fails the task, as before.
- **Which duplicate is the original:** the earlier ingest day, then the shorter path, then code-unit order. Copies of one file share their metadata, so only ingest time or path tells them apart, and the ingest time within one run only reflects the order the folder was walked, so the day is used, not the time.
- **Document kind:** a title's last word first, then the file type (an image is a `scan`, a mail is `email`, a zip an `archive`, an xlsx a `spreadsheet`, a `.log` file a `log`). This gives FR-23 a `scan` kind for screenshots.
- **Markdown escapes `&` with a backslash**, not `&amp;`: in CommonMark both keep the text literal, and the backslash matches the other escapes.
- **Rule results are not persisted.** P3-T5 combines outputs in memory; a `RuleResult` table can come when a command needs to read results without running the rules.
- **Protective marking** in the register is the classification given at ingest (FR-12). Reading header and footer markings, and a finding on a mismatch, are left for later.
- **The golden engine-record test** keeps every rule tied to its labelled count: that is the intended bar, and a card that leaves labels for later adjusts it.
- **Sheet rows keep their leading empty cells** (up to 64 before the first value; a row further right starts at its first cell, so a sparse row cannot grow without bound), and a tabular file's table runs to the end of the sheet.
- **Secrets are masked in the Markdown and XLSX views.** The JSON output stays unmasked, because it is the machine-readable record inside the encrypted engagement.
- **Short ids are still padded** (`ISM-150` reads as `ISM-0150`) until an assessor says otherwise.
- **Left for later:** FR-41 certificate headers beyond the exact names, FR-44 references by title, FR-45's chase list and numbering (kept as they are until the owner decides), labelled fieldwork in the pack, FR-43 until an ISM release is bundled (#21), FR-48's `aa lint` and the `aa seal` refusal (P6-T3), and the cross-engagement house-style profile (after v0.1.0).

### Keyword search (#127)

- **Phrase candidates are read to the end** of the bm25 ranking, a page at a time, so a phrase hit below the first 1,000 candidates is found.
- **Two processes on one engagement** cannot sync at once: the engagement's single-instance lock (decision 0006, #103) already refuses the second process, so no `INSERT OR IGNORE` is needed.
- **FTS5 keeps `detail=full`.** With `detail=column`, bm25 gave a score of 0 for every row in a probe on Bun 1.4's SQLite, so ranking would be lost; the stored positions say nothing beyond the sorted bag of blinded tokens.
- **An indexing failure after a good ingest** is a warning on the ingest report; the next `aa search` indexes the new chunks.

### Hybrid search (#133)

- **Ingest does not embed.** The keyword index is built at ingest and the vectors at the next `aa search` or `aa index rebuild`, so ingest needs no model and an unreachable model never fails it. BUILD-SPEC is amended.
- **The file filter applies to both legs before fusion.**
- **Setup errors fall back to keyword only** with the reason `model_setup_failed`: no API key stored or in the named variable, or no OS keychain. Every other error, a security refusal above all, still fails the command.
- **A partial sync or rebuild says so:** the search reports the chunks embedded before the failure, and a rebuild that fails after emptying the index says the index is partial, with the count. The next search embeds the rest, so no shadow shards and swap are needed.
- **Deleted chunks' vectors** stay in their shards, skipped at search time, until `aa index rebuild`. BUILD-SPEC notes it; compaction can come if an engagement deletes much evidence.

### Engagement memory (#146)

- **Scale:** at the 10,000-item cap a memory search took about 4.8 s keyword and 6 s hybrid on a 4-core host, nearly all of it decrypting the items (about 0.46 ms each). A timed test holds it within 15 s and 20 s. It is slow for the agent's per-control retrieval at the cap; a cache of decrypted items for the life of a command is the likely fix when a real engagement gets near the cap.
- **`all`/`any` apply to keyword matches**; the help and report say a hybrid search also ranks items by meaning.
- **Decisions reach memory** when the review screen (P5-T5) calls `rememberDecision`, with a test there.

### Answers (#156)

- **Answer scoring** (citation precision and recall over shown answers, and the withheld rate) is in `@aa/eval`. A run of the `ask@1` prompt against a model needs a model server, so it is attached when the evaluation is next run with one.
- **FR-24 contradiction detection** stays partial in v0.1.0: `aa gaps` shows the cited proposals next to each gap. A dedicated contradiction step (comparing claims across cited spans) comes after it.

## Consequences

- `KeywordOnlyReason` gains `model_setup_failed`, in the search and memory reports and their audit payloads.
- The PR is larger than the ~400-line guide, as the earlier phase PRs were; each issue is its own commit.
