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


class CLITimeout(CLIError):
    """The CLI did not finish in time; the message says how far it got."""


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
            return _run_agy(path, system, user, tmp, env, timeout=timeout, model=model,
                            agy_commands=agy_commands, agy_skip_permissions=agy_skip_permissions)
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


def _agy_events(stdout: str) -> list[dict]:
    """Decode agy's stdout: NDJSON (stream-json) or one envelope (json).

    Real stream-json events nest their payload under the event name, e.g.
    {"event": "result", "result": {"status": ..., "response": ...}} and
    {"event": "step_update", "step_update": {"step_type": ..., "text_delta": ...}}.
    The payload is merged up so older flat shapes and the real one read alike."""
    raw: list = []
    for line in (stdout or "").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            raw.append(json.loads(line))
        except ValueError:
            if line.startswith("AGY_ERROR"):
                raw.append({"event": "agy_error", "error": line[len("AGY_ERROR"):].strip(" :")})
            continue
    if not raw and (stdout or "").strip():
        try:
            raw = [json.loads(stdout)]
        except ValueError:
            return []
    events = []
    for ev in raw:
        if not isinstance(ev, dict):
            continue
        kind = str(ev.get("event") or ev.get("type") or "")
        payload = ev.get(kind) if kind else None
        if isinstance(payload, dict):
            ev = {**{k: v for k, v in ev.items() if k != kind}, **payload, "_kind": kind}
        else:
            ev = {**ev, "_kind": kind}
        events.append(ev)
    return events


def parse_agy_stream(stdout: str) -> dict:
    """Everything the run log needs from agy's output.

    Keys: text, status, turns, error, tools (short strings), steps (count of agent steps),
    got_result (a final result event/envelope was seen), finished_reason, last_step."""
    events = _agy_events(stdout)
    out: dict = {"text": "", "status": "", "turns": None, "error": "", "tools": [], "steps": 0,
                 "got_result": False, "finished_reason": "", "last_step": "", "is_json": bool(events)}
    if not events:
        out["text"] = stdout or ""
        return out
    chunks: list[str] = []
    step_ids: set = set()
    tools: list[str] = []
    for ev in events:
        kind = ev["_kind"].lower()
        if kind == "result" or ("status" in ev and ("response" in ev or "num_turns" in ev)):
            out["got_result"] = True
        if ev.get("status"):
            out["status"] = str(ev["status"])
        if ev.get("num_turns") is not None:
            out["turns"] = ev["num_turns"]
        if ev.get("finished_reason"):
            out["finished_reason"] = str(ev["finished_reason"])
        err = ev.get("error")
        if err and kind != "step_update":
            out["error"] = str(err.get("message") if isinstance(err, dict) else err)
        if isinstance(ev.get("structured_output"), dict):
            out["text"] = json.dumps(ev["structured_output"], ensure_ascii=False)
        for k in ("response", "result"):
            if isinstance(ev.get(k), str) and ev[k].strip():
                out["text"] = ev[k]
        if kind == "step_update":
            step_ids.add(ev.get("step_index"))
            stype = str(ev.get("step_type") or "")
            if stype and stype != "user_input":
                out["last_step"] = stype + (f"（{ev['tool_name']}）" if ev.get("tool_name") else "")
            if isinstance(ev.get("text_delta"), str) and stype in ("", "agent_response"):
                chunks.append(ev["text_delta"])
            info = ev.get("tool_info")
            if isinstance(info, dict) and info.get("name"):
                arg = info.get("parameters")
                arg_s = arg if isinstance(arg, str) else json.dumps(arg, ensure_ascii=False) if arg else ""
                t = f"{info['name']}: {arg_s[:160]}" if arg_s else str(info["name"])
                terr = info.get("error")
                if isinstance(terr, dict) and (terr.get("message") or terr.get("type")):
                    t += f"（失败：{str(terr.get('message') or terr.get('type'))[:120]}）"
                tools.append(t)
            continue
        # older / flat shapes
        if any(t in kind for t in ("message", "assistant", "text", "delta", "content")):
            for k in ("text", "delta", "content"):
                if isinstance(ev.get(k), str):
                    chunks.append(ev[k])
        for d in _walk(ev):
            name = next((d[k] for k in _TOOL_NAME_KEYS if isinstance(d.get(k), str)), None)
            arg = next((d[k] for k in _TOOL_ARG_KEYS if k in d and d[k] not in (None, "", {})), None)
            if name and arg is not None:
                arg_s = arg if isinstance(arg, str) else json.dumps(arg, ensure_ascii=False)
                tools.append(f"{name}: {arg_s[:160]}")
    step_ids.discard(None)
    out["steps"] = len(step_ids)
    if not out["text"].strip() and chunks:
        out["text"] = "".join(chunks)
    # a tool can report the same call on several step updates
    out["tools"] = list(dict.fromkeys(tools))
    return out


def parse_agy_output(stdout: str) -> tuple[str, str, int | None, str, list[str]]:
    """(reply text, status, turns, error, tool calls) from agy's json / stream-json output."""
    r = parse_agy_stream(stdout)
    return r["text"], r["status"], r["turns"], r["error"], r["tools"]


_AGY_VERSION: dict[str, str] = {}


def agy_version(path: str) -> str:
    """`agy --version`, cached per path; '' when it cannot be read."""
    if path in _AGY_VERSION:
        return _AGY_VERSION[path]
    v = ""
    try:
        p = subprocess.run([path, "--version"], stdin=subprocess.DEVNULL, capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=8, check=False)
        m = re.search(r"\d+\.\d+\.\d+", (p.stdout or "") + (p.stderr or ""))
        v = m.group(0) if m else ""
    except (OSError, subprocess.SubprocessError):
        v = ""
    _AGY_VERSION[path] = v
    return v


# After agy prints its result, give it this long to exit by itself (agy < 1.5.5 can stay up
# on a stuck background task until the caller kills it).
AGY_RESULT_GRACE = 10.0
# Ask agy to stop itself this long before our own deadline, so it still prints a result.
AGY_PRINT_TIMEOUT_MARGIN = 20.0


def _kill_group(p: subprocess.Popen) -> None:
    import signal  # noqa: PLC0415

    for sig, wait in ((signal.SIGTERM, 3.0), (signal.SIGKILL, 3.0)):
        try:
            os.killpg(p.pid, sig)
        except (ProcessLookupError, PermissionError, OSError):
            return
        try:
            p.wait(timeout=wait)
            return
        except subprocess.TimeoutExpired:
            continue


def _is_result_line(line: str) -> bool:
    line = line.strip()
    if not line.startswith("{"):
        return False
    try:
        ev = json.loads(line)
    except ValueError:
        return False
    return isinstance(ev, dict) and (ev.get("event") == "result" or ev.get("type") == "result")


def _stream_agy(cmd: list[str], cwd: str, env: dict, timeout: float) -> tuple[str, str, int | None, str]:
    """Run agy, reading stdout as it comes. Returns (stdout, stderr, exit code, how it ended):
    'exit' (exited by itself), 'lingered' (printed its result but did not exit, killed),
    'timeout' (our deadline passed, killed)."""
    t0 = time.monotonic()
    p = subprocess.Popen(cmd, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace",
                         start_new_session=True)  # own process group: kill agy and its helpers together
    out: list[str] = []
    err: list[str] = []
    got_result = threading.Event()

    def read_out() -> None:
        for line in p.stdout:  # type: ignore[union-attr]
            out.append(line)
            if _is_result_line(line):
                got_result.set()

    def read_err() -> None:
        for line in p.stderr:  # type: ignore[union-attr]
            err.append(line)
            if len(err) > 400:
                del err[:200]

    readers = [threading.Thread(target=read_out, daemon=True), threading.Thread(target=read_err, daemon=True)]
    for t in readers:
        t.start()
    ended = "exit"
    deadline = t0 + timeout
    while True:
        try:
            p.wait(timeout=0.5)
            break
        except subprocess.TimeoutExpired:
            pass
        if got_result.is_set():
            try:
                p.wait(timeout=AGY_RESULT_GRACE)
            except subprocess.TimeoutExpired:
                _kill_group(p)
                ended = "lingered"
            break
        if time.monotonic() >= deadline:
            _kill_group(p)
            ended = "timeout"
            break
    for t in readers:
        t.join(timeout=5)
    stderr = "".join(err)
    _set_info(seconds=round(time.monotonic() - t0, 1), exit_code=p.returncode, stderr=stderr.strip()[-600:])
    return "".join(out), stderr, p.returncode, ended


_UNKNOWN_FLAG = ("unknown option", "unknown flag", "unrecognized", "unexpected argument", "flag provided but not defined")


def _run_agy(path: str, system: str, user: str, tmp: str, env: dict, *, timeout: float, model: str,
             agy_commands: list[str] | None, agy_skip_permissions: bool) -> str:
    rules = agy_rules(AGY_DEFAULT_COMMANDS if agy_commands is None else agy_commands)
    ensure_agy_permissions(rules)
    rules_note = f"；已放行（{AGY_SETTINGS}）：{'、'.join(rules)}"
    version = agy_version(path)
    ver_note = f"；agy 版本 {version or '未知'}"
    if version:
        _set_info(version=version)
    prompt = f"{system}\n{NO_SHELL}\n\n---\n\n{user}"
    if len(prompt.encode("utf-8")) > _MAX_ARG:
        # Too long for one argument: hand the agent a file to read instead.
        (Path(tmp) / "task.md").write_text(prompt, encoding="utf-8")
        prompt = f"阅读当前目录下的 task.md 并严格按其中要求完成任务。{JSON_RULE}"
    # stream-json: progress arrives as it happens, so a timeout can still say how far agy got,
    # and a denied tool can be named in the run log.
    cmd = [path, "-p", prompt, "--output-format", "stream-json", "--sandbox"]
    print_timeout = int(timeout - AGY_PRINT_TIMEOUT_MARGIN)
    if print_timeout >= 30:
        cmd += ["--print-timeout", f"{print_timeout}s"]
    if agy_skip_permissions:
        # explicit opt-in from the AI settings dialog: approves every tool, shell included
        cmd.append("--dangerously-skip-permissions")
    if model:
        cmd += ["--model", model]
    stdout, stderr, code, ended = _stream_agy(cmd, tmp, env, timeout)
    if code not in (0, None) and any(k in (stderr or "").lower() for k in _UNKNOWN_FLAG):
        # older agy: drop the optional flags and try once more
        cmd = [a for a in cmd if a != "--sandbox"]
        if "--print-timeout" in cmd:
            i = cmd.index("--print-timeout")
            del cmd[i:i + 2]
        stdout, stderr, code, ended = _stream_agy(cmd, tmp, env, timeout)
    r = parse_agy_stream(stdout)
    text, status, turns, tools = r["text"], r["status"], r["turns"], r["tools"]
    _set_info(status=status, turns=turns, steps=r["steps"])
    if tools:
        _set_info(tools=tools[-6:])
    if ended == "lingered":
        _set_info(note=f"agy 输出结果后没有自己退出，已结束它{'（agy 1.5.5 起已修复，可升级）' if version and _ver(version) < (1, 5, 5) else ''}")
    progress = _agy_progress(r)
    if ended == "timeout" or r["finished_reason"] == "print_timeout" or (code == 3 and not text.strip()):
        if text.strip() and r["got_result"] and r["finished_reason"] != "print_timeout":
            return text
        raise CLITimeout(f"超过 {int(timeout)} 秒没有完成（{progress}）{_timeout_hint(r)}{ver_note}{_tail(stderr)}")
    if r["error"]:
        raise CLIError(f"agy 报错：{r['error'][:400]}{_tools_note(tools)}{ver_note}{_tail(stderr)}")
    if not text.strip():
        text = _written_files(tmp, {"task.md"})
        if text:
            _set_info(note="回复为空，结果取自 agy 写入的文件")
    _set_info(out_chars=len(text))
    if not text.strip():
        why = ""
        if not r["is_json"]:
            why = "；agy 的标准输出里一行 JSON 也没有" + ("" if stdout.strip() else "（完全是空的）") + \
                  "，多半是 agy 在无终端时的已知问题或登录失效：在宿主机上以 rr 运行 agy-login.sh 里的测试命令确认"
        elif not r["got_result"]:
            why = "；agy 没有输出最终结果（result）就退出了"
        elif status == "SUCCESS" and not tools:
            why = "；agy 报告成功但回复是空的（agy 的已知问题，重试通常就好）"
        raise CLIError(f"agy 返回了空回复（状态 {status or '未知'}，{turns if turns is not None else '?'} 轮，"
                       f"退出码 {code}）{why}{_tools_note(tools)}{rules_note}{ver_note}{_tail(stderr)}")
    return text


def _ver(v: str) -> tuple[int, ...]:
    return tuple(int(x) for x in re.findall(r"\d+", v)[:3])


def _agy_progress(r: dict) -> str:
    if not r["is_json"]:
        return "agy 没有输出任何进度"
    bits = [f"agy 已进行 {r['steps']} 步"]
    if r["last_step"]:
        bits.append(f"最后在做：{r['last_step']}")
    if r["tools"]:
        bits.append(f"最近的工具调用：{' | '.join(r['tools'][-3:])}")
    return "，".join(bits)


def _timeout_hint(r: dict) -> str:
    if not r["is_json"]:
        return ("；agy 一直没有输出，可能卡在启动或登录（钥匙串未解锁），"
                "在宿主机上以 rr 运行 agy-login.sh 里的测试命令看看是否能很快返回")
    if r["tools"] or r["steps"] > 2:
        return "；agy 还在检索，可以在 ⚙ AI 设置里调大单次超时，或换更快的模型"
    return ""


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


