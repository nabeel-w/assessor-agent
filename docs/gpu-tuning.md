# Tuning the local tiers on a GPU (Modal)

The local tiers' default models (`TIER_DEFAULTS`, `aa model defaults`) stay `provisional` until a
real run on GPU hardware is recorded (issue #163). CI has no GPU, so the workflow
**GPU tuning (Modal)** (`.github/workflows/gpu-tune.yml`) rents one per run from
[Modal](https://modal.com) on its free Starter credit ($30 a month, which stops work when it runs
out rather than charging a card). It is never started by a pull request or on a schedule.

## What it does

1. Reads the candidate models of one tier from `.github/gpu-tune/candidates.json`.
2. Writes a matrix with one entry per candidate, from the tier's entry in
   `packages/eval/matrices/local-tiers.json`, and runs `bun run eval:tune --dry-run` on the
   GitHub runner, so a bad matrix costs no GPU time.
3. Downloads the model files into a Modal volume (`aa-gpu-tune-models`) on a CPU-only container
   and checks each one's SHA-256. Files stay in the volume for later runs and are checked again
   every run.
4. Checks that the candidates fit on the chosen GPU together, then on one GPU container starts a
   llama.cpp `llama-server` per candidate (ports 8080 up) and one for embeddings (port 8090), all
   on 127.0.0.1, and runs `bun run eval:tune` on the bundled synthetic pack.
5. Uploads `results.json`, `results.md`, `run.json` (tier, GPU, the models and checksums, the
   llama.cpp image) and `llama-server-version.txt` as the artifact `gpu-tune-<tier>-<run id>`.

The server is llama.cpp's own CUDA 12 image, build b12949, pinned by digest in
`.github/gpu-tune/modal_tune.py`; Bun is the version in `.bun-version`, checked against its
SHA-256. Every tier, `gpu-server` included, runs on `llama-server` here; vLLM is not used.

## One-time setup

- A Modal account, and a token (Modal settings, API tokens) stored as `MODAL_TOKEN_ID` and
  `MODAL_TOKEN_SECRET` in the repository's `runner` environment.

## Choosing the candidates

Add up to three candidates per tier to `.github/gpu-tune/candidates.json` in a pull request, so the
models are reviewed and pinned in git:

```json
{
  "formatVersion": 1,
  "embeddings": {
    "name": "qwen3-embedding-0.6b",
    "files": [
      {
        "url": "https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF/resolve/<commit>/Qwen3-Embedding-0.6B-Q8_0.gguf",
        "sha256": "<64 hex characters>"
      }
    ]
  },
  "tiers": {
    "weak-laptop": [],
    "laptop": [
      {
        "name": "my-30b-q4",
        "ctxSize": 32768,
        "files": [{ "url": "https://huggingface.co/<org>/<repo>/resolve/<commit>/<file>.gguf", "sha256": "<...>" }]
      }
    ],
    "gpu-server": []
  }
}
```

- `name` is what `aa` records as the model (lowercase letters, digits, `.`, `_`, `-`).
- `url` must be a Hugging Face `resolve` link at a full 40-character commit, so the file can't
  change under it. On the model's page, open **Files and versions**, pick the file, copy its link
  and replace `main` with the commit id shown in the file's history.
- `sha256` is the file's SHA-256 that Hugging Face shows on the file's page (Git LFS details).
- A model split into parts (`-00001-of-00003.gguf` and so on) lists every part, in order.
- `ctxSize` is optional (default 32768).
- `embeddings` is needed for `laptop` and `gpu-server`, whose matrix entries search with
  embeddings; `weak-laptop` runs keyword search alone. Use `qwen3-embedding-0.6b` as the name, as
  `local-tiers.json` and the search index expect.

### Suggested first candidates (not yet in `candidates.json`)

One per tier, all Apache-2.0, chosen to fit the tier's memory and the default GPU. They go into
`candidates.json` only once their commit and SHA-256 have been read off Hugging Face, and their
defaults stay `provisional` until a recorded run justifies them.

| Tier | Repository | File | Size | Default GPU |
|---|---|---|---|---|
| weak-laptop | `Qwen/Qwen3-4B-GGUF` | `Qwen3-4B-Q4_K_M.gguf` | 2.5 GB | L4 |
| laptop | `ggml-org/gpt-oss-20b-GGUF` | `gpt-oss-20b-MXFP4.gguf` | 12.1 GB | L40S (an L4 also fits) |
| gpu-server | `ggml-org/gpt-oss-120b-GGUF` | `gpt-oss-120b-MXFP4.gguf` | 63.4 GB | A100-80GB |
| embeddings | `Qwen/Qwen3-Embedding-0.6B-GGUF` | `Qwen3-Embedding-0.6B-Q8_0.gguf` | about 0.6 GB | with the tier |

The gpu-server pick with the embedding server comes to about 70 GiB with the per-server room
below, inside an A100-80GB. Very large models, such as GLM-5.4 at about 750B parameters, fit no
local tier; a hosted model is evaluated like Gemini instead.

All of a tier's candidates are loaded on the GPU at once, so their files plus about 3 GiB each must
fit in the GPU's memory; the run stops before the GPU starts if they don't.

## Running it

Actions → **GPU tuning (Modal)** → Run workflow, on `main` (GitHub starts a manual workflow only
from the default branch), with:

| Input | Values |
|---|---|
| `tier` | `laptop`, `gpu-server` or `weak-laptop` |
| `gpu` | `auto` picks L4 (24 GB) for weak-laptop, L40S (48 GB) for laptop and A100-80GB for gpu-server; or name one |
| `controls` | `subset` (5 controls) for a first check, `all` (21) for the run to record |

Modal's per-second prices (checked 17 December 2026) come to about $0.74 an hour for an L4, $1.99
for an L40S, $2.69 for an A100-80GB and $4.29 for an H100, so the $30 credit is roughly 11 hours a
month on an A100-80GB. The first run of a model also spends CPU time downloading it.

## Recording the results

Download the artifact, then follow #163 and "How the defaults are picked" in `docs/model-setup.md`:
the tier's cells and pick go into `packages/eval/tuning/` and `TIER_DEFAULTS`, with the run attached
to the pull request.
