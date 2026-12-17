"""GPU tuning run of the local model tiers on Modal (issue #163; roadmap #61, GPU runner).

CI tooling only, never product code: `.github/workflows/gpu-tune.yml` runs it with
`modal run .github/gpu-tune/modal_tune.py --tier <tier>`. It

1. reads the pinned candidate models of one tier from `.github/gpu-tune/candidates.json`,
2. writes a one-tier matrix from `packages/eval/matrices/local-tiers.json` and runs
   `bun run eval:tune --dry-run` on the GitHub runner (no GPU, no credit spent),
3. downloads every model file into a Modal volume on a CPU-only container and checks its SHA-256,
4. on one GPU container, checks each file's SHA-256 again, starts one llama-server per candidate
   (and one for embeddings) on 127.0.0.1, and runs `bun run eval:tune` on the synthetic pack,
5. writes results.json, results.md and run.json into `--out` for the workflow to upload.

Only the bundled synthetic pack is ever read: the runner refuses any other pack.
"""

import hashlib
import json
import re
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

import modal

# On the GitHub runner this file is in the checkout; in a Modal container the checkout is /repo.
REPO = Path(__file__).resolve().parents[2] if modal.is_local() else Path("/repo")
CANDIDATES = REPO / ".github" / "gpu-tune" / "candidates.json"
TEMPLATE = REPO / "packages" / "eval" / "matrices" / "local-tiers.json"

# llama.cpp's own CUDA 12 server image, build b12949, linux/amd64, pinned by digest
# (ghcr.io/ggml-org/llama.cpp:server-cuda12-b12949). MIT licence.
LLAMA_IMAGE = (
    "ghcr.io/ggml-org/llama.cpp@sha256:"
    "69c5e728f262d40b08f5d7dbe6ff791925cee1a329a68fb6a50c56b24a482501"
)
LLAMA_SERVER = "/app/llama-server"
# Bun as pinned in .bun-version. The SHA-256 is bun-linux-x64.zip's line in SHASUMS256.txt of
# bun-v1.4.4; when .bun-version moves, the image build fails here until this value moves too.
BUN_VERSION = (REPO / ".bun-version").read_text().strip()
BUN_URL = f"https://github.com/oven-sh/bun/releases/download/bun-v{BUN_VERSION}/bun-linux-x64.zip"
BUN_SHA256 = "bf8ccbfb2b0b80159e0f9a6d15c55317add8077534dbc6130a3edb52fccb395c"

TIERS = ("weak-laptop", "laptop", "gpu-server")
AUTO_GPU = {"weak-laptop": "L4", "laptop": "L40S", "gpu-server": "A100-80GB"}
# Memory per GPU in GiB, for Modal's GPU names.
GPU_GIB = {
    "L4": 24, "A10": 24, "L40S": 48, "A100-40GB": 40, "A100-80GB": 80, "H100": 80, "H200": 141,
}
CHAT_PORT, EMBED_PORT = 8080, 8090
# Room per server for the KV cache and CUDA buffers, on top of the weights.
SERVER_OVERHEAD_GIB = 3
MAX_CANDIDATES = 3

NAME = re.compile(r"^[a-z0-9][a-z0-9._-]{0,40}$")
URL = re.compile(r"^https://huggingface\.co/[\w.-]+/[\w.-]+/resolve/[0-9a-f]{40}/[\w.-]+\.gguf$")
SHA256 = re.compile(r"^[0-9a-f]{64}$")
CONTROLS = re.compile(r"^(subset|all|ISM-\d{4}(,ISM-\d{4})*)$")

app = modal.App("aa-gpu-tune")
models = modal.Volume.from_name("aa-gpu-tune-models", create_if_missing=True)
image = (
    modal.Image.from_registry(LLAMA_IMAGE, add_python="3.12")
    .entrypoint([])
    .run_commands(
        "apt-get update && apt-get install -y --no-install-recommends ca-certificates curl unzip",
        f"curl --fail --silent --show-error --location --proto '=https' -o /tmp/bun.zip {BUN_URL}",
        f"echo '{BUN_SHA256}  /tmp/bun.zip' | sha256sum --check --strict",
        "unzip -q /tmp/bun.zip -d /tmp",
        "install -m 0755 /tmp/bun-linux-x64/bun /usr/local/bin/bun",
    )
    .add_local_dir(
        REPO, "/repo", copy=True, ignore=["**/node_modules", ".git", "dist", "eval-results"]
    )
    .run_commands("cd /repo && bun install --frozen-lockfile")
)


class TuneError(RuntimeError):
    """A refused input or a failed step; the message says which."""


def fail(message: str) -> None:
    raise TuneError(f"gpu-tune: {message}")


def template_entry(tier: str) -> dict:
    """The tier's entry in the committed local-tiers matrix."""
    entries = json.loads(TEMPLATE.read_text())["entries"]
    return next(entry for entry in entries if entry["tier"] == tier)


def check_file(entry: dict, where: str) -> None:
    if not isinstance(entry.get("url"), str) or not URL.match(entry["url"]):
        fail(f"{where}: url must be a huggingface.co resolve link at a 40-character commit")
    if not isinstance(entry.get("sha256"), str) or not SHA256.match(entry["sha256"]):
        fail(f"{where}: sha256 must be 64 lowercase hex characters")


def check_model(model: dict, where: str) -> None:
    if not isinstance(model.get("name"), str) or not NAME.match(model["name"]):
        fail(f"{where}: name must match {NAME.pattern}")
    files = model.get("files")
    if not isinstance(files, list) or not 1 <= len(files) <= 8:
        fail(f"{where}: files must list 1 to 8 GGUF files (split models in part order)")
    for at, entry in enumerate(files):
        check_file(entry, f"{where}.files[{at}]")
    ctx = model.get("ctxSize", 32768)
    if not isinstance(ctx, int) or not 2048 <= ctx <= 131072:
        fail(f"{where}: ctxSize must be a whole number from 2048 to 131072")


def read_candidates(tier: str) -> tuple[list[dict], dict | None]:
    data = json.loads(CANDIDATES.read_text())
    chat = data.get("tiers", {}).get(tier, [])
    if not chat:
        fail(f"no candidates for {tier} in .github/gpu-tune/candidates.json; add them first")
    if len(chat) > MAX_CANDIDATES:
        fail(f"at most {MAX_CANDIDATES} candidates per tier, so they fit on one GPU together")
    for at, model in enumerate(chat):
        check_model(model, f"tiers.{tier}[{at}]")
    if len({model["name"] for model in chat}) != len(chat):
        fail(f"tiers.{tier}: each candidate needs its own name")
    embeddings = data.get("embeddings")
    if template_entry(tier)["embeddings"] is None:
        embeddings = None
    elif embeddings is None:
        fail(f"{tier} uses embeddings: set the embeddings model in candidates.json")
    else:
        check_model(embeddings, "embeddings")
    return chat, embeddings


def write_matrix(tier: str, chat: list[dict], embeddings: dict | None) -> dict:
    """One entry per candidate, each on its own llama-server port on 127.0.0.1."""
    template = template_entry(tier)
    entries = []
    for at, model in enumerate(chat):
        endpoint = {"provider": "llama-cpp", "apiKey": {"from": "none"}}
        entry = {
            "label": f"{tier}-{model['name']}",
            "tier": tier,
            "chat": {
                **endpoint,
                "baseUrl": f"http://127.0.0.1:{CHAT_PORT + at}/v1",
                "model": model["name"],
            },
            "embeddings": None,
        }
        if template["embeddings"] is not None and embeddings is not None:
            entry["embeddings"] = {
                **endpoint,
                "baseUrl": f"http://127.0.0.1:{EMBED_PORT}/v1",
                "model": embeddings["name"],
            }
        entries.append(entry)
    return {"formatVersion": 1, "allowHosted": False, "entries": entries}


def model_dir(model: dict) -> Path:
    return Path("/models") / model["files"][0]["sha256"]


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(16 * 1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def verified_files(model: dict, download: bool) -> list[Path]:
    """Each file of `model` in the volume, its SHA-256 checked; downloads missing ones if asked."""
    paths = []
    for entry in model["files"]:
        path = model_dir(model) / entry["url"].rsplit("/", 1)[1]
        if download and not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            partial = path.with_suffix(".part")
            with urllib.request.urlopen(entry["url"], timeout=60) as response:
                with partial.open("wb") as out:
                    while block := response.read(16 * 1024 * 1024):
                        out.write(block)
            partial.rename(path)
        if not path.exists():
            fail(f"{path.name} is not in the volume")
        if sha256_of(path) != entry["sha256"]:
            path.unlink()
            fail(f"{path.name}: SHA-256 does not match candidates.json; the file was removed")
        paths.append(path)
    return paths


@app.function(image=image, volumes={"/models": models}, timeout=4 * 3600)
def fetch(chat: list[dict], embeddings: dict | None) -> dict[str, int]:
    """CPU only: downloads and checks every file; returns each model's size in bytes."""
    sizes = {}
    for model in chat + ([embeddings] if embeddings else []):
        sizes[model["name"]] = sum(p.stat().st_size for p in verified_files(model, download=True))
        models.commit()
    return sizes


def start_server(model: dict, port: int, log: Path, embedding: bool) -> subprocess.Popen:
    first = verified_files(model, download=False)[0]
    args = [LLAMA_SERVER, "--model", str(first), "--alias", model["name"], "--host", "127.0.0.1",
            "--port", str(port), "--n-gpu-layers", "all", "--parallel", "1", "--offline",
            "--no-webui"]
    if embedding:
        args += ["--embeddings", "--pooling", "last", "--ctx-size", "8192", "--ubatch-size", "8192"]
    else:
        args += ["--ctx-size", str(model.get("ctxSize", 32768)), "--jinja"]
    return subprocess.Popen(args, stdout=log.open("wb"), stderr=subprocess.STDOUT)


def wait_healthy(port: int, server: subprocess.Popen, log: Path) -> None:
    """Waits up to 20 minutes for /health: a large model takes minutes to load."""
    for _ in range(1200):
        if server.poll() is not None:
            fail(f"llama-server on port {port} exited:\n{log.read_text()[-4000:]}")
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=5) as reply:
                if reply.status == 200:
                    return
        except OSError:
            pass
        time.sleep(1)
    fail(f"llama-server on port {port} was not healthy within 20 minutes")


@app.function(image=image, volumes={"/models": models}, timeout=3 * 3600)
def tune(matrix: dict, chat: list[dict], embeddings: dict | None, controls: str) -> dict[str, str]:
    """On the GPU: starts the servers and runs the tuning loop; returns the output files."""
    logs = Path(tempfile.mkdtemp())
    plan = [(m, CHAT_PORT + at, logs / f"chat-{at}.log", False) for at, m in enumerate(chat)]
    if embeddings:
        plan.append((embeddings, EMBED_PORT, logs / "embed.log", True))
    servers = [start_server(*step) for step in plan]
    try:
        for (_, port, log, _), server in zip(plan, servers):
            wait_healthy(port, server, log)
        work = Path(tempfile.mkdtemp())
        (work / "matrix.json").write_text(json.dumps(matrix))
        subprocess.run(
            ["bun", "run", "eval:tune", "--matrix", str(work / "matrix.json"),
             "--out", str(work / "out"), "--controls", controls],
            cwd="/repo", check=True,
        )
        version = subprocess.run([LLAMA_SERVER, "--version"], capture_output=True, text=True)
        outputs = (work / "out").iterdir()
        files = {p.name: p.read_text() for p in outputs if p.suffix in (".json", ".md")}
        files["llama-server-version.txt"] = (version.stdout + version.stderr).strip() + "\n"
        return files
    finally:
        for server in servers:
            server.terminate()


@app.local_entrypoint()
def main(tier: str, gpu: str = "auto", controls: str = "subset", out: str = "eval-results") -> None:
    if tier not in TIERS:
        fail(f"tier must be one of {', '.join(TIERS)}")
    if not CONTROLS.match(controls):
        fail("controls must be subset, all, or a list such as ISM-0041,ISM-0123")
    gpu = AUTO_GPU[tier] if gpu == "auto" else gpu
    if gpu not in GPU_GIB:
        fail(f"gpu must be auto or one of {', '.join(GPU_GIB)}")
    chat, embeddings = read_candidates(tier)
    matrix = write_matrix(tier, chat, embeddings)
    dry = Path(tempfile.mkdtemp())
    (dry / "matrix.json").write_text(json.dumps(matrix))
    subprocess.run(
        ["bun", "run", "eval:tune", "--matrix", str(dry / "matrix.json"),
         "--out", str(dry / "out"), "--controls", controls, "--dry-run"],
        cwd=REPO, check=True,
    )
    sizes = fetch.remote(chat, embeddings)
    servers = len(chat) + (1 if embeddings else 0)
    need = sum(sizes.values()) / 2**30 + SERVER_OVERHEAD_GIB * servers
    if need > GPU_GIB[gpu]:
        fail(f"the {tier} candidates need about {need:.0f} GiB; {gpu} has {GPU_GIB[gpu]} GiB")
    files = tune.with_options(gpu=gpu).remote(matrix, chat, embeddings, controls)
    run = {"tier": tier, "gpu": gpu, "controls": controls, "llamaImage": LLAMA_IMAGE,
           "candidates": chat, "embeddings": embeddings, "sizes": sizes}
    files["run.json"] = json.dumps(run, indent=2) + "\n"
    target = Path(out)
    target.mkdir(parents=True, exist_ok=True)
    for name, text in files.items():
        (target / name).write_text(text)
    print(files.get("results.md", ""))
