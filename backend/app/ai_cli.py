"""Headless calls to subscribed AI command-line tools. Standard library only, so the
host-side runner (deploy/ai-runner) can use it without the backend's dependencies."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import threading
import time
from pathlib import Path

CLI_NAMES = ("agy", "claude", "codex")
# Linux limits one argv string to 128 KiB; agy only takes the prompt as an argument.
_MAX_ARG = 120_000


class CLIError(RuntimeError):
    pass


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
            ensure_agy_permissions(agy_rules(AGY_DEFAULT_COMMANDS if agy_commands is None else agy_commands))
            prompt = f"{system}\n\n---\n\n{user}"
            if len(prompt.encode("utf-8")) > _MAX_ARG:
                # Too long for one argument: hand the agent a file to read instead.
                (Path(tmp) / "task.md").write_text(prompt, encoding="utf-8")
                prompt = f"阅读当前目录下的 task.md 并严格按其中要求完成任务。{JSON_RULE}"
            cmd = [path, "-p", prompt, "--output-format", "json", "--sandbox"]
            if agy_skip_permissions:
                # explicit opt-in from the AI settings dialog: approves every tool, shell included
                cmd.append("--dangerously-skip-permissions")
            if model:
                cmd += ["--model", model]
            p = _run_full(cmd, None, tmp, env, timeout)
            err_low = (p.stderr or "").lower()
            if p.returncode != 0 and any(k in err_low for k in ("unknown option", "unknown flag", "unrecognized", "unexpected argument")):
                p = _run_full([a for a in cmd if a != "--sandbox"], None, tmp, env, timeout)
            out = p.stdout
            text, status, turns = "", "", None
            try:
                env_json = json.loads(out)
            except ValueError:
                env_json = None
                text = out
            if isinstance(env_json, dict):
                status, turns = str(env_json.get("status") or ""), env_json.get("num_turns")
                sources = [env_json]
                if isinstance(env_json.get("result"), dict):
                    sources.append(env_json["result"])
                for src in sources:
                    if src.get("error"):
                        err = src["error"]
                        msg = err.get("message") if isinstance(err, dict) else str(err)
                        _set_info(status=status, turns=turns)
                        raise CLIError(f"agy 报错：{str(msg or status or '未知错误')[:400]}{_tail(p.stderr)}")
                    if isinstance(src.get("structured_output"), dict):
                        text = json.dumps(src["structured_output"], ensure_ascii=False)
                        break
                    for k in ("response", "result", "text", "output", "content"):
                        if isinstance(src.get(k), str) and src[k].strip():
                            text = src[k]
                            break
                    if text:
                        break
            if not text.strip():
                text = _written_files(tmp, {"task.md"})
                if text:
                    _set_info(note="回复为空，结果取自 agy 写入的文件")
            _set_info(status=status, turns=turns, out_chars=len(text))
            if not text.strip():
                raise CLIError(f"agy 返回了空回复（状态 {status or '未知'}，{turns if turns is not None else '?'} 轮，退出码 {p.returncode}）{_tail(p.stderr)}")
            return text
    raise CLIError(f"未知 CLI：{name}")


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


