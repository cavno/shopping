"""The CLI backend: fake `claude` / `codex` executables stand in for the real agents."""
import json
import os
import stat

import pytest

from app.denoise import llm


def _exe(dir_, name, body):
    p = dir_ / name
    p.write_text("#!/usr/bin/env python3\n" + body)
    p.chmod(p.stat().st_mode | stat.S_IEXEC)


@pytest.fixture
def bindir(tmp_path, monkeypatch):
    d = tmp_path / "bin"
    d.mkdir()
    monkeypatch.setenv("PATH", f"{d}{os.pathsep}/usr/bin:/bin")
    monkeypatch.setenv("HOME", str(tmp_path / "home"))  # no ~/.local/bin fallback from the real machine
    return d


def test_claude_envelope_and_args(bindir, tmp_path):
    log = tmp_path / "args.json"
    _exe(bindir, "claude", f"""
import sys, json
json.dump({{"argv": sys.argv[1:], "stdin": sys.stdin.read()}}, open({str(log)!r}, "w"))
print(json.dumps({{"type": "result", "is_error": False, "result": "好的 {{\\"ok\\": 1}}"}}))
""")
    cfg = llm.LLMConfig(cli_order=["claude", "codex"])
    assert llm.chat_json(cfg, "SYS", "USER", web=True) == {"ok": 1}
    rec = json.loads(log.read_text())
    assert rec["stdin"] == "USER"
    assert "WebSearch,WebFetch" in rec["argv"]
    assert cfg.label == "claude-cli"


def test_falls_back_to_next_cli(bindir, tmp_path):
    _exe(bindir, "claude", "import sys\nprint('Please run /login', file=sys.stderr)\nsys.exit(1)\n")
    _exe(bindir, "codex", """
import sys
args = sys.argv[1:]
out = args[args.index("-o") + 1]
sys.stdin.read()
open(out, "w").write('{"via": "codex"}')
""")
    cfg = llm.LLMConfig(cli_order=["claude", "codex"])
    assert llm.chat_json(cfg, "S", "U") == {"via": "codex"}


def test_no_cli_installed(bindir):
    with pytest.raises(llm.LLMError, match="没有可用的 AI CLI：claude：找不到 claude"):
        llm.chat_json(llm.LLMConfig(cli_order=["claude"]), "S", "U")


def test_host_runner_over_unix_socket(bindir, tmp_path, monkeypatch):
    """agy exists only on the 'host': the backend reaches it through the runner's socket."""
    import subprocess
    import sys
    import time
    from pathlib import Path

    hostbin = tmp_path / "hostbin"
    hostbin.mkdir()
    _exe(hostbin, "agy", """
import sys, json
assert "--sandbox" in sys.argv and sys.argv[1] == "-p"
print(json.dumps({"result": '{"host": true}'}))
""")
    sock = str(tmp_path / "r.sock")
    runner = Path(__file__).resolve().parents[2] / "deploy" / "ai-runner" / "runner.py"
    env = {**os.environ, "PATH": f"{hostbin}{os.pathsep}/usr/bin:/bin"}
    p = subprocess.Popen([sys.executable, str(runner), "--socket", sock, "--src", str(Path(__file__).resolve().parents[1])], env=env)
    try:
        for _ in range(50):
            if os.path.exists(sock):
                break
            time.sleep(0.1)
        cfg = llm.LLMConfig(cli_order=["agy", "claude"], runner_socket=sock)
        assert llm.available_clis(cfg) == ["agy"]
        assert llm.chat_json(cfg, "S", "U", web=True) == {"host": True}
    finally:
        p.terminate()


def test_errors_name_every_cli_and_unreachable_runner(bindir, tmp_path, monkeypatch):
    _exe(bindir, "claude", """
import json, sys
print(json.dumps({"is_error": True, "result": "Invalid API key · Please run /login", "usage": {"x": 1}}))
sys.exit(1)
""")
    with pytest.raises(llm.LLMError) as e:
        llm.chat_json(llm.LLMConfig(cli_order=["agy", "claude"], runner_socket=str(tmp_path / "missing.sock")), "S", "U")
    msg = str(e.value)
    assert "agy：本机找不到 agy，也连不上宿主机 AI runner" in msg
    assert "claude：Invalid API key" in msg and "usage" not in msg


def test_configured_path_must_be_named_after_the_cli(bindir, tmp_path):
    other = tmp_path / "opt"
    other.mkdir()
    _exe(other, "agy", "import json\nprint(json.dumps({'result': json.dumps({'p': 1})}))\n")
    _exe(other, "evil", "print('x')\n")
    good = llm.LLMConfig(cli_order=["agy"], cli_paths={"agy": str(other / "agy")})
    assert llm.chat_json(good, "S", "U") == {"p": 1}
    bad = llm.LLMConfig(cli_order=["agy"], cli_paths={"agy": str(other / "evil")})
    assert llm.available_clis(bad) == []


def test_agy_retries_without_sandbox_when_flag_unsupported(bindir):
    _exe(bindir, "agy", """
import sys, json
if "--sandbox" in sys.argv:
    print("error: unknown option '--sandbox'", file=sys.stderr)
    sys.exit(2)
print(json.dumps({"response": '{"ok": true, "mode": "no-sandbox"}'}))
""")
    cfg = llm.LLMConfig(cli_order=["agy"])
    assert llm.chat_json(cfg, "S", "U") == {"ok": True, "mode": "no-sandbox"}


def test_local_unauth_codex_falls_back_to_host_runner(bindir, tmp_path):
    """When container-bundled codex returns 401 Unauthorized, fall back to host runner's signed-in codex."""
    import subprocess
    import sys
    import time
    from pathlib import Path

    _exe(bindir, "codex", """
import sys
print("ERROR: unexpected status 401 Unauthorized: Missing bearer or basic authentication in header", file=sys.stderr)
sys.exit(1)
""")
    hostbin = tmp_path / "hostbin"
    hostbin.mkdir()
    _exe(hostbin, "codex", """
import sys
args = sys.argv[1:]
out = args[args.index("-o") + 1]
sys.stdin.read()
open(out, "w").write('{"ok": true, "from": "host-codex"}')
""")
    sock = str(tmp_path / "r.sock")
    runner = Path(__file__).resolve().parents[2] / "deploy" / "ai-runner" / "runner.py"
    env = {**os.environ, "PATH": f"{hostbin}{os.pathsep}/usr/bin:/bin"}
    p = subprocess.Popen(
        [sys.executable, str(runner), "--socket", sock, "--src", str(Path(__file__).resolve().parents[1])],
        env=env,
    )
    try:
        for _ in range(50):
            if os.path.exists(sock):
                break
            time.sleep(0.1)
        cfg = llm.LLMConfig(cli_order=["codex"], runner_socket=sock)
        assert llm.chat_json(cfg, "S", "U") == {"ok": True, "from": "host-codex"}
        probe_res = llm.probe(cfg)
        assert probe_res == [{"name": "codex", "ok": True, "detail": "宿主机可用"}]
    finally:
        p.terminate()



def test_agy_empty_reply_logs_and_falls_back(bindir, tmp_path):
    _exe(bindir, "agy", """
import json, sys
print("Tool read_url soft-denied (needs approval)", file=sys.stderr)
print(json.dumps({"status": "DONE", "num_turns": 4, "response": ""}))
""")
    _exe(bindir, "claude", """
import json, sys
sys.stdin.read()
print(json.dumps({"is_error": False, "result": "好的，结果如下：品牌有甲和乙。"}))
""")
    lines = []
    cfg = llm.LLMConfig(cli_order=["agy", "claude"])
    calls = {"n": 0}
    import app.denoise.llm as m
    real = m._call_one_with_source

    def spy(cfg, name, system, user, *, web):
        calls["n"] += 1
        if name == "claude" and system == m.REPAIR_SYSTEM:
            return '{"brands": ["甲", "乙"]}', "本机"
        return real(cfg, name, system, user, web=web)

    import pytest as _p
    mp = _p.MonkeyPatch()
    mp.setattr(m, "_call_one_with_source", spy)
    mp.setattr(m.time, "sleep", lambda s: None)
    try:
        assert llm.chat_json(cfg, "S", "U", web=True, log=lines.append) == {"brands": ["甲", "乙"]}
    finally:
        mp.undo()
    text = "\n".join(lines)
    assert "agy 失败" in text and "soft-denied" in text and "4 轮" in text
    assert "claude 返回的不是 JSON" in text and "claude 整理完成" in text


def test_agy_gets_narrow_command_rules_and_optional_skip(bindir, tmp_path):
    import json as _json

    log = tmp_path / "argv.json"
    _exe(bindir, "agy", f"""
import json, sys
json.dump(sys.argv[1:], open({str(log)!r}, "w"))
print(json.dumps({{"status": "SUCCESS", "response": '{{"ok": 1}}'}}))
""")
    cfg = llm.LLMConfig(cli_order=["agy"], agy_commands=["curl", "rm -rf /", "wget"])
    assert llm.chat_json(cfg, "S", "U", web=True) == {"ok": 1}
    settings_file = tmp_path / "home" / ".gemini" / "antigravity-cli" / "settings.json"
    allow = _json.loads(settings_file.read_text())["permissions"]["allow"]
    assert allow == ["read_url(*)", "command(curl)", "command(wget)"]  # junk entry dropped
    assert "--dangerously-skip-permissions" not in _json.loads(log.read_text())

    cfg.agy_skip_permissions = True
    llm.chat_json(cfg, "S", "U")
    assert "--dangerously-skip-permissions" in _json.loads(log.read_text())


def test_agy_stream_names_the_denied_command(bindir):
    _exe(bindir, "agy", """
import json, sys
assert "--output-format" in sys.argv and sys.argv[sys.argv.index("--output-format") + 1] == "stream-json"
assert "终端" in sys.argv[2]  # asked not to use the shell
for ev in [
    {"type": "init", "session_id": "x"},
    {"type": "tool_use", "tool": "run_command", "input": {"CommandLine": "python3 -c 'import urllib'"}},
    {"type": "tool_result", "status": "denied"},
    {"type": "result", "status": "SUCCESS", "num_turns": 1, "response": ""},
]:
    print(json.dumps(ev))
print("jetski: no output produced - a tool required the command permission", file=sys.stderr)
""")
    with pytest.raises(llm.LLMError) as e:
        llm.chat_json(llm.LLMConfig(cli_order=["agy"]), "S", "U", web=True, retries=1)
    msg = str(e.value)
    assert "run_command" in msg and "python3 -c" in msg and "command permission" in msg


def test_agy_stream_reply_text():
    from app.ai_cli import parse_agy_output

    out = "\n".join([
        '{"type":"message","role":"assistant","text":"{\\"a\\":"}',
        '{"type":"message","role":"assistant","text":" 1}"}',
        '{"type":"result","status":"SUCCESS","num_turns":3}',
    ])
    text, status, turns, error, tools = parse_agy_output(out)
    assert text == '{"a": 1}' and status == "SUCCESS" and turns == 3 and not error
    # the single-envelope json format still works
    assert parse_agy_output('{"status":"SUCCESS","response":"{\\"b\\":2}"}')[0] == '{"b":2}'


def test_parse_agy_models_output():
    from app.ai_cli import parse_agy_models_output

    tabular = (
        "\x1b[1mSLUG\tNAME\x1b[0m\n"
        "gemini-4-neon-xhigh\tGemini 4 Neon (XHigh)\n"
        "gemini-4-neon-high\tGemini 4 Neon (High)\n"
        "- claude-opus-5-5-high  Claude Opus 5.5\n"
        "gemini-4-neon-high\tDuplicate\n"
    )
    assert parse_agy_models_output(tabular) == [
        "gemini-4-neon-xhigh",
        "gemini-4-neon-high",
        "claude-opus-5-5-high",
    ]
    assert parse_agy_models_output('{"models":[{"slug":"gemini-4-carbon-high"},{"id":"gemini-pro-orchestrator"}]}') == [
        "gemini-4-carbon-high",
        "gemini-pro-orchestrator",
    ]


def test_agy_models_host_runner_and_fallback(bindir, tmp_path):
    import subprocess
    import sys
    import time
    from pathlib import Path

    from app.ai_cli import AGY_DEFAULT_MODELS, clear_agy_models_cache

    clear_agy_models_cache()
    # Without local agy or runner, falls back to the complete built-in feasible list
    models, src = llm.agy_models(llm.LLMConfig(cli_order=["agy"]))
    assert src == "fallback" and len(models) == len(AGY_DEFAULT_MODELS)
    assert "gemini-4-neon-high" in models and "gemini-pro-orchestrator-neon" in models

    # With host runner serving `agy models`, returns the live list
    hostbin = tmp_path / "hostbin"
    hostbin.mkdir()
    _exe(hostbin, "agy", """
import sys
if len(sys.argv) > 1 and sys.argv[1] == "models":
    print("gemini-4-neon-xhigh\\tGemini 4 Neon (XHigh)")
    print("gemini-4-neon-high\\tGemini 4 Neon (High)")
    print("claude-sonnet-5-5-high\\tClaude Sonnet 5.5 (High)")
""")
    sock = str(tmp_path / "r.sock")
    runner = Path(__file__).resolve().parents[2] / "deploy" / "ai-runner" / "runner.py"
    env = {**os.environ, "PATH": f"{hostbin}{os.pathsep}/usr/bin:/bin"}
    p = subprocess.Popen(
        [sys.executable, str(runner), "--socket", sock, "--src", str(Path(__file__).resolve().parents[1])],
        env=env,
    )
    try:
        for _ in range(50):
            if os.path.exists(sock):
                break
            time.sleep(0.1)
        cfg = llm.LLMConfig(cli_order=["agy"], runner_socket=sock)
        live, src = llm.agy_models(cfg, force=True)
        assert src == "live"
        assert live == ["gemini-4-neon-xhigh", "gemini-4-neon-high", "claude-sonnet-5-5-high"]
    finally:
        p.terminate()



# ---- the real agy stream-json shape (antigravity.google/docs/cli/headless) ----

def _agy_stream_script(events, *, tail="", stderr=""):
    lines = "\n".join(f"print({json.dumps(e, ensure_ascii=False)!r}, flush=True)" for e in events)
    return f"""
import json, sys, time
if "--version" in sys.argv:
    print("agy 1.5.3")
    sys.exit(0)
{lines}
{f"print({stderr!r}, file=sys.stderr, flush=True)" if stderr else ""}
{tail}
"""


_INIT = {"event": "init", "init": {"cwd": "/tmp", "tools": ["search_web", "read_url_content"], "permission_mode": "request-review"}}


def _step(i, stype, **kw):
    return {"event": "step_update", "step_update": {"conversation_id": "c1", "step_index": i, "state": "DONE", "step_type": stype, **kw}}


def test_agy_real_stream_result_envelope(bindir, tmp_path):
    log = tmp_path / "argv.json"
    events = [
        _INIT,
        _step(0, "user_input"),
        _step(1, "tool", tool_name="search_web", tool_info={"name": "search_web", "parameters": {"query": "壁挂式新风 品牌"}}),
        {"event": "step_update", "step_update": {"conversation_id": "c1", "step_index": 2, "state": "ACTIVE", "step_type": "agent_response", "text_delta": '{"ok": '}},
        {"event": "step_update", "step_update": {"conversation_id": "c1", "step_index": 2, "state": "ACTIVE", "step_type": "agent_response", "text_delta": "true}"}},
        {"event": "result", "result": {"conversation_id": "c1", "status": "SUCCESS", "response": '{"ok": true}', "num_turns": 2, "duration_seconds": 3.2}},
    ]
    _exe(bindir, "agy", _agy_stream_script(events, tail=f"json.dump(sys.argv[1:], open({str(log)!r}, 'w'))"))
    lines = []
    assert llm.chat_json(llm.LLMConfig(cli_order=["agy"], timeout=300), "S", "U", web=True, log=lines.append) == {"ok": True}
    argv = json.loads(log.read_text())
    assert argv[argv.index("--print-timeout") + 1] == "280s"
    text = "\n".join(lines)
    assert "2 轮" in text and "状态 SUCCESS" in text and "search_web" in text


def test_agy_real_stream_text_delta_only():
    from app.ai_cli import parse_agy_stream

    out = "\n".join(json.dumps(e) for e in [
        _INIT,
        {"event": "step_update", "step_update": {"step_index": 1, "step_type": "agent_response", "state": "ACTIVE", "text_delta": '{"a":'}},
        {"event": "step_update", "step_update": {"step_index": 1, "step_type": "agent_response", "state": "DONE", "text_delta": " 1}"}},
        {"event": "result", "result": {"status": "SUCCESS", "response": "", "num_turns": 1}},
    ])
    r = parse_agy_stream(out)
    assert r["text"] == '{"a": 1}' and r["status"] == "SUCCESS" and r["turns"] == 1 and r["got_result"]


def test_agy_killed_when_it_lingers_after_result(bindir, monkeypatch):
    import app.ai_cli as ac
    monkeypatch.setattr(ac, "AGY_RESULT_GRACE", 0.5)
    events = [_INIT, {"event": "result", "result": {"status": "SUCCESS", "response": '{"ok": 1}', "num_turns": 1}}]
    _exe(bindir, "agy", _agy_stream_script(events, tail="time.sleep(60)"))
    import time as _t
    t0 = _t.monotonic()
    out = ac.run_cli("agy", "S", "U", web=False, timeout=60)
    assert out == '{"ok": 1}' and _t.monotonic() - t0 < 15
    assert "没有自己退出" in ac.last_info().get("note", "") and "1.5.5" in ac.last_info()["note"]


def test_agy_timeout_says_how_far_it_got(bindir):
    events = [
        _INIT,
        _step(1, "tool", tool_name="search_web", tool_info={"name": "search_web", "parameters": {"query": "壁挂式新风"}}),
        _step(2, "tool", tool_name="read_url_content", tool_info={"name": "read_url_content", "parameters": {"Url": "https://example.com/x"}}),
    ]
    _exe(bindir, "agy", _agy_stream_script(events, tail="time.sleep(60)"))
    lines = []
    import time as _t
    t0 = _t.monotonic()
    with pytest.raises(llm.LLMError) as e:
        llm.chat_json(llm.LLMConfig(cli_order=["agy"], timeout=2), "S", "U", web=True, log=lines.append)
    assert _t.monotonic() - t0 < 20
    msg = str(e.value)
    assert "超过 2 秒" in msg and "2 步" in msg and "read_url_content" in msg and "调大单次超时" in msg
    assert sum("调用 agy" in x for x in lines) == 1  # no second 300 s attempt after a timeout


def test_agy_timeout_via_host_runner_is_not_retried(monkeypatch):
    import app.denoise.llm as m
    calls = []

    def fake_runner(cfg, method, path, body=None, timeout=30.0):
        if path == "/clis":
            return {"clis": ["agy"]}
        calls.append(path)
        raise m.CLITimeout("超过 300 秒没有完成（agy 已进行 5 步）")

    monkeypatch.setattr(m, "_runner_call", fake_runner)
    monkeypatch.setattr(m, "_local", lambda cfg, name: False)
    lines = []
    with pytest.raises(llm.LLMError) as e:
        llm.chat_json(llm.LLMConfig(cli_order=["agy"], runner_socket="/nonexistent.sock"), "S", "U", web=True, log=lines.append)
    assert calls == ["/run"] and "5 步" in str(e.value)


def test_agy_empty_stdout_explains(bindir):
    _exe(bindir, "agy", "import sys\nif '--version' in sys.argv: print('agy 1.4.2')\n")
    with pytest.raises(llm.LLMError) as e:
        llm.chat_json(llm.LLMConfig(cli_order=["agy"]), "S", "U", retries=1)
    msg = str(e.value)
    assert "空回复" in msg and "完全是空的" in msg and "1.4.2" in msg
