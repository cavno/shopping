"""Headless calls to subscribed AI command-line tools. Standard library only, so the
host-side runner (deploy/ai-runner) can use it without the backend's dependencies."""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from pathlib import Path

CLI_NAMES = ("agy", "claude", "codex")
# Linux limits one argv string to 128 KiB; agy only takes the prompt as an argument.
_MAX_ARG = 120_000

# All verified feasible Antigravity CLI models (fallback when `agy models` cannot be queried live).
AGY_DEFAULT_MODELS: tuple[str, ...] = (
    "gemini-4-neon-xhigh",
    "gemini-4-neon-high",
    "gemini-4-neon-medium",
    "gemini-4-neon-low",
    "gemini-4-carbon-high",
    "gemini-4-carbon-medium",
    "gemini-4-carbon-low",
    "gemini-4-hydrogen-xhigh",
    "gemini-4-hydrogen-high",
    "gemini-4-hydrogen-medium",
    "gemini-4-hydrogen-low",
    "claude-opus-5-5-high",
    "claude-opus-5-5-medium",
    "claude-opus-5-5-low",
    "claude-sonnet-5-5-high",
    "claude-sonnet-5-5-medium",
    "claude-sonnet-5-5-low",
    "gemini-pro-orchestrator-neon",
    "gemini-pro-orchestrator",
)

_ANSI_RE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
_AGY_SLUG_RE = re.compile(r"^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$")
_AGY_MODELS_LOCK = threading.Lock()
_AGY_MODELS_CACHE: dict[str, tuple[float, list[str]]] = {}
_AGY_MODELS_TTL_OK = 300.0
_AGY_MODELS_TTL_FAIL = 60.0


class CLIError(RuntimeError):
    pass


NO_SHELL = "不要运行任何终端（shell）命令；查资料只用你内置的网页搜索和网页读取工具。"
JSON_RULE = "只输出一个 JSON 对象，不要输出任何其他文字，不要用代码块包裹。最终的 JSON 直接作为你的回复正文输出，不要写入文件。"

_local = threading.local()


def last_info() -> dict:
    """Diagnostics of the latest run_cli call in this thread (duration, exit code, stderr tail...)."""
    return dict(getattr(_local, "info", {}) or {})


def _set_info(**kw) -> None:
    _local.info = {**(getattr(_local, "info", {}) or {}), **kw}


AGY_SETTINGS = "~/.gemini/antigravity-cli/settings.json"
# Headless agy soft-denies anything that would ask for approval. Reading web pages is what
# research needs; nothing else is granted. Existing settings and rules are kept.
AGY_ALLOW = ("read_url(*)",)
# Commands agy may run headless to fetch pages (it soft-denies anything else). Narrow on purpose:
# web pages can carry injected instructions, and these only download.
AGY_DEFAULT_COMMANDS = ("curl", "wget")


def agy_rules(commands: tuple[str, ...] | list[str] = AGY_DEFAULT_COMMANDS) -> list[str]:
    cmds = [c.strip() for c in commands if c and c.strip() and all(ch.isalnum() or ch in "-_./" for ch in c.strip())]
    return list(AGY_ALLOW) + [f"command({c})" for c in cmds]


def ensure_agy_permissions(rules: list[str] | None = None) -> None:
    path = Path(os.path.expanduser(AGY_SETTINGS))
    try:
        conf = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        if not isinstance(conf, dict):
            return
        perms = conf.setdefault("permissions", {})
        allow = perms.setdefault("allow", [])
        missing = [r for r in (rules if rules is not None else agy_rules()) if r not in allow]
        if not missing:
            return
        allow.extend(missing)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(conf, ensure_ascii=False, indent=2), encoding="utf-8")
    except (OSError, ValueError):
        pass  # never block a call on this; the run log will show soft-denied tools


def _written_files(tmp: str, skip: set[str]) -> str:
    """Agents sometimes save the answer to a file instead of replying with it."""
    for f in sorted(Path(tmp).rglob("*"), key=lambda p: p.stat().st_mtime if p.exists() else 0, reverse=True):
        if f.is_file() and f.name not in skip and f.stat().st_size < 2_000_000:
            text = f.read_text(encoding="utf-8", errors="ignore")
            if "{" in text:
                return text
    return ""


def resolve(name: str, exe: str = "") -> str | None:
    """Full path of a CLI: the configured path if it is an executable named after the CLI, else PATH,
    else the default per-user install dir (~/.local/bin)."""
    if exe:
        exe = os.path.expanduser(exe)
        if os.path.basename(exe) == name and os.path.isfile(exe) and os.access(exe, os.X_OK):
            return exe
        return None
    found = shutil.which(name)
    if found:
        return found
    local = os.path.expanduser(f"~/.local/bin/{name}")
    return local if os.access(local, os.X_OK) else None


def clear_agy_models_cache() -> None:
    with _AGY_MODELS_LOCK:
        _AGY_MODELS_CACHE.clear()


def parse_agy_models_output(text: str) -> list[str]:
    """Parse `agy models` stdout into a deduplicated, order-preserving list of model slugs."""
    raw = _ANSI_RE.sub("", text or "").strip()
    if not raw:
        return []
    out: list[str] = []

    def _add(cand: object) -> None:
        if not isinstance(cand, str):
            return
        s = cand.strip().strip("`'\"").rstrip(",:")
        if _AGY_SLUG_RE.match(s) and s not in out:
            out.append(s)

    if raw[0] in "[{":
        try:
            data = json.loads(raw)
        except ValueError:
            data = None
        if isinstance(data, dict):
            data = data.get("models") or data.get("data") or data.get("items")
        if isinstance(data, list):
            for item in data:
                if isinstance(item, str):
                    _add(item)
                elif isinstance(item, dict):
                    for k in ("slug", "id", "model", "name"):
                        if isinstance(item.get(k), str):
                            _add(item[k])
                            break
            if out:
                return out

    for line in raw.splitlines():
        s = re.sub(r"^(?:[-*•]+|\d+[.)])\s+", "", line.strip()).strip()
        if not s:
            continue
        _add(s.split()[0])
    return out


def discover_agy_models(exe: str = "", *, force: bool = False, timeout: float = 8.0) -> list[str]:
    """Query `agy models` for the signed-in account's currently feasible models (cached)."""
    path = resolve("agy", exe)
    if not path:
        return []
    now = time.monotonic()
    if not force:
        with _AGY_MODELS_LOCK:
            hit = _AGY_MODELS_CACHE.get(path)
            if hit is not None and now < hit[0]:
                return list(hit[1])

    env = {k: v for k, v in os.environ.items() if k not in ("GEMINI_API_KEY", "GOOGLE_API_KEY")}
    env["NO_COLOR"] = "1"
    models: list[str] = []
    try:
        proc = subprocess.run(
            [path, "models"],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            timeout=timeout,
            check=False,
        )
        if proc.returncode == 0:
            models = parse_agy_models_output(proc.stdout or "")
    except (OSError, subprocess.SubprocessError):
        models = []

    ttl = _AGY_MODELS_TTL_OK if models else _AGY_MODELS_TTL_FAIL
    with _AGY_MODELS_LOCK:
        _AGY_MODELS_CACHE[path] = (time.monotonic() + ttl, list(models))
    return models


def run_cli(name: str, system: str, user: str, *, web: bool, model: str = "", timeout: float = 600.0,
            exe: str = "", agy_commands: list[str] | None = None, agy_skip_permissions: bool = False) -> str:
    """Run one headless CLI call and return the model's final text."""
    _local.info = {"cli": name, "web": web}
    path = resolve(name, exe)
    if not path:
        raise CLIError(f"找不到 {exe or name}")
    system = f"{system}\n\n{JSON_RULE}"
    with tempfile.TemporaryDirectory(prefix="pp-ai-") as tmp:
        env = {**os.environ, "NO_COLOR": "1"}
        if name == "claude":
            cmd = [path, "-p", "--output-format", "json", "--system-prompt", system,
                   "--max-turns", "60" if web else "3"]
            if web:
                cmd += ["--tools", "WebSearch,WebFetch", "--allowedTools", "WebSearch", "WebFetch"]
            else:
                cmd += ["--tools", ""]
            if model:
                cmd += ["--model", model]
            out = _run(cmd, user, tmp, env, timeout, check=False)
            try:
                env_json = json.loads(out)
            except ValueError:
                raise CLIError(out.strip()[-500:] or "claude 没有输出") from None
            if env_json.get("is_error"):
                # e.g. "Invalid API key · Please run /login": keep only the message, not the stats
                raise CLIError(str(env_json.get("result") or env_json.get("subtype") or "claude 调用出错")[:300])
            return str(env_json.get("result", ""))
        if name == "codex":
            last = Path(tmp) / "last.txt"
            cmd = [path] + (["--search"] if web else []) + [
                "exec", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only",
                "--color", "never", "-o", str(last)]
            if model:
                cmd += ["-m", model]
            cmd.append("-")
            _run(cmd, f"{system}\n\n---\n\n{user}", tmp, env, timeout)
            if not last.exists():
                raise CLIError("codex 没有输出结果")
            return last.read_text(encoding="utf-8")
        if name == "agy":
            rules = agy_rules(AGY_DEFAULT_COMMANDS if agy_commands is None else agy_commands)
            ensure_agy_permissions(rules)
            rules_note = f"；已放行（{AGY_SETTINGS}）：{'、'.join(rules)}"
            prompt = f"{system}\n{NO_SHELL}\n\n---\n\n{user}"
            if len(prompt.encode("utf-8")) > _MAX_ARG:
                # Too long for one argument: hand the agent a file to read instead.
                (Path(tmp) / "task.md").write_text(prompt, encoding="utf-8")
                prompt = f"阅读当前目录下的 task.md 并严格按其中要求完成任务。{JSON_RULE}"
            # stream-json shows each tool call, so a denied command can be named in the run log
            cmd = [path, "-p", prompt, "--output-format", "stream-json", "--sandbox"]
            if agy_skip_permissions:
                # explicit opt-in from the AI settings dialog: approves every tool, shell included
                cmd.append("--dangerously-skip-permissions")
            if model:
                cmd += ["--model", model]
            p = _run_full(cmd, None, tmp, env, timeout)
            err_low = (p.stderr or "").lower()
            if p.returncode != 0 and any(k in err_low for k in ("unknown option", "unknown flag", "unrecognized", "unexpected argument")):
                p = _run_full([a for a in cmd if a != "--sandbox"], None, tmp, env, timeout)
            text, status, turns, error, tools = parse_agy_output(p.stdout)
            if tools:
                _set_info(tools=tools[-6:])
            if error:
                _set_info(status=status, turns=turns)
                raise CLIError(f"agy 报错：{error[:400]}{_tools_note(tools)}{_tail(p.stderr)}")
            if not text.strip():
                text = _written_files(tmp, {"task.md"})
                if text:
                    _set_info(note="回复为空，结果取自 agy 写入的文件")
            _set_info(status=status, turns=turns, out_chars=len(text))
            if not text.strip():
                raise CLIError(f"agy 返回了空回复（状态 {status or '未知'}，{turns if turns is not None else '?'} 轮，退出码 {p.returncode}）{_tools_note(tools)}{rules_note}{_tail(p.stderr)}")
            return text
    raise CLIError(f"未知 CLI：{name}")


_TOOL_NAME_KEYS = ("tool", "tool_name", "toolName", "name", "function")
_TOOL_ARG_KEYS = ("command", "CommandLine", "commandLine", "cmd", "args", "arguments", "input", "parameters", "url", "Url", "query")


def _walk(o):
    if isinstance(o, dict):
        yield o
        for v in o.values():
            yield from _walk(v)
    elif isinstance(o, list):
        for v in o:
            yield from _walk(v)


def parse_agy_output(stdout: str) -> tuple[str, str, int | None, str, list[str]]:
    """Read agy's --output-format json (one envelope) or stream-json (one event per line).
    Returns (reply text, status, turns, error, tool calls seen as short strings)."""
    events = []
    for line in (stdout or "").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            events.append(json.loads(line))
        except ValueError:
            continue
    if not events:
        try:
            events = [json.loads(stdout)]
        except ValueError:
            return (stdout or ""), "", None, "", []
    text, status, turns, error, chunks, tools = "", "", None, "", [], []
    for ev in events:
        if not isinstance(ev, dict):
            continue
        status = str(ev.get("status") or status)
        turns = ev.get("num_turns", turns)
        err = ev.get("error")
        if err:
            error = str(err.get("message") if isinstance(err, dict) else err)
        if isinstance(ev.get("structured_output"), dict):
            text = json.dumps(ev["structured_output"], ensure_ascii=False)
        for k in ("response", "result"):
            if isinstance(ev.get(k), str) and ev[k].strip():
                text = ev[k]
        etype = str(ev.get("type") or ev.get("event") or "").lower()
        if any(t in etype for t in ("message", "assistant", "text", "delta", "content")):
            for k in ("text", "delta", "content"):
                if isinstance(ev.get(k), str):
                    chunks.append(ev[k])
        for d in _walk(ev):
            name = next((d[k] for k in _TOOL_NAME_KEYS if isinstance(d.get(k), str)), None)
            arg = next((d[k] for k in _TOOL_ARG_KEYS if k in d and d[k] not in (None, "", {})), None)
            if name and arg is not None:
                arg_s = arg if isinstance(arg, str) else json.dumps(arg, ensure_ascii=False)
                tools.append(f"{name}: {arg_s[:160]}")
    if not text.strip() and chunks:
        text = "".join(chunks)
    return text, status, turns, error, list(dict.fromkeys(tools))


def _tools_note(tools: list[str]) -> str:
    return f"；agy 尝试的工具调用：{' | '.join(tools[-4:])}" if tools else ""


def _tail(stderr: str | None, n: int = 400) -> str:
    t = (stderr or "").strip()
    return f"；stderr：{t[-n:]}" if t else ""


def _run_full(cmd: list[str], stdin: str | None, cwd: str, env: dict, timeout: float) -> subprocess.CompletedProcess:
    kwargs: dict = dict(cwd=cwd, env=env, capture_output=True, text=True, encoding="utf-8", timeout=timeout)
    if stdin is None:
        kwargs["stdin"] = subprocess.DEVNULL
    else:
        kwargs["input"] = stdin
    t0 = time.monotonic()
    try:
        p = subprocess.run(cmd, **kwargs)
    finally:
        _set_info(seconds=round(time.monotonic() - t0, 1))
    _set_info(exit_code=p.returncode, stderr=(p.stderr or "").strip()[-600:])
    return p


def _run(cmd: list[str], stdin: str | None, cwd: str, env: dict, timeout: float, check: bool = True) -> str:
    p = _run_full(cmd, stdin, cwd, env, timeout)
    if p.returncode != 0 and not (check is False and p.stdout.strip()):
        raise CLIError(f"退出码 {p.returncode}：{(p.stderr or p.stdout).strip()[-500:]}")
    return p.stdout


