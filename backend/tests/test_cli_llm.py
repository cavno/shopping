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
    with pytest.raises(llm.LLMError, match="没有可用的 AI CLI：claude：未安装"):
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
        from app.config import settings
        monkeypatch.setattr(settings, "ai_runner_socket", sock)
        cfg = llm.LLMConfig(cli_order=["agy", "claude"])
        assert llm.available_clis(cfg.cli_order) == ["agy"]
        assert llm.chat_json(cfg, "S", "U", web=True) == {"host": True}
    finally:
        p.terminate()


def test_errors_name_every_cli_and_unreachable_runner(bindir, tmp_path, monkeypatch):
    from app.config import settings

    _exe(bindir, "claude", """
import json, sys
print(json.dumps({"is_error": True, "result": "Invalid API key · Please run /login", "usage": {"x": 1}}))
sys.exit(1)
""")
    monkeypatch.setattr(settings, "ai_runner_socket", str(tmp_path / "missing.sock"))
    with pytest.raises(llm.LLMError) as e:
        llm.chat_json(llm.LLMConfig(cli_order=["agy", "claude"]), "S", "U")
    msg = str(e.value)
    assert "agy：连不上宿主机 AI runner" in msg
    assert "claude：Invalid API key" in msg and "usage" not in msg
