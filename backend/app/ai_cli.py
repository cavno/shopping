"""Headless calls to subscribed AI command-line tools. Standard library only, so the
host-side runner (deploy/ai-runner) can use it without the backend's dependencies."""
from __future__ import annotations

import json
import os
import subprocess
import tempfile
from pathlib import Path

CLI_NAMES = ("agy", "claude", "codex")
# Linux limits one argv string to 128 KiB; agy only takes the prompt as an argument.
_MAX_ARG = 120_000


class CLIError(RuntimeError):
    pass


JSON_RULE = "只输出一个 JSON 对象，不要输出任何其他文字，不要用代码块包裹。"


def run_cli(name: str, system: str, user: str, *, web: bool, model: str = "", timeout: float = 600.0) -> str:
    """Run one headless CLI call and return the model's final text."""
    system = f"{system}\n\n{JSON_RULE}"
    with tempfile.TemporaryDirectory(prefix="pp-ai-") as tmp:
        env = {**os.environ, "NO_COLOR": "1"}
        if name == "claude":
            cmd = ["claude", "-p", "--output-format", "json", "--system-prompt", system,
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
            cmd = ["codex"] + (["--search"] if web else []) + [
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
            prompt = f"{system}\n\n---\n\n{user}"
            if len(prompt.encode("utf-8")) > _MAX_ARG:
                # Too long for one argument: hand the agent a file to read instead.
                (Path(tmp) / "task.md").write_text(prompt, encoding="utf-8")
                prompt = f"阅读当前目录下的 task.md 并严格按其中要求完成任务。{JSON_RULE}"
            cmd = ["agy", "-p", prompt, "--output-format", "json", "--sandbox"]
            if model:
                cmd += ["--model", model]
            out = _run(cmd, None, tmp, env, timeout)
            try:
                env_json = json.loads(out)
            except ValueError:
                return out
            for k in ("result", "response", "text", "output", "content"):
                if isinstance(env_json.get(k), str):
                    return env_json[k]
            return out
    raise CLIError(f"未知 CLI：{name}")


def _run(cmd: list[str], stdin: str | None, cwd: str, env: dict, timeout: float, check: bool = True) -> str:
    p = subprocess.run(cmd, input=stdin, cwd=cwd, env=env, capture_output=True, text=True,
                       encoding="utf-8", timeout=timeout)
    if p.returncode != 0 and not (check is False and p.stdout.strip()):
        raise CLIError(f"退出码 {p.returncode}：{(p.stderr or p.stdout).strip()[-500:]}")
    return p.stdout


