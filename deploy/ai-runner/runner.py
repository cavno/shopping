#!/usr/bin/env python3
"""PurePick AI runner: runs subscribed AI CLIs on the VPS host for the backend container.

Antigravity CLI keeps its sign-in in the system keyring, which a container cannot hold,
so `agy` runs here, on the host, as the user who signed in. The backend reaches this
runner through a Unix socket mounted into its container (no network port is opened).

  python3 runner.py --socket /srv/cavno/shopping/ai-runner/runner.sock --src /srv/cavno/shopping/src/backend
"""
from __future__ import annotations

import argparse
import json
import os
import socketserver
import subprocess
import sys
from http.server import BaseHTTPRequestHandler

ALLOWED = ("agy", "claude", "codex")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--socket", required=True)
    ap.add_argument("--src", required=True, help="path to the backend source (for app/ai_cli.py)")
    args = ap.parse_args()
    sys.path.insert(0, args.src)
    from app.ai_cli import CLITimeout, discover_agy_models, last_info, resolve, run_cli  # noqa: PLC0415 - standard library only

    class Handler(BaseHTTPRequestHandler):
        def _send(self, code: int, obj: dict) -> None:
            body = json.dumps(obj, ensure_ascii=False).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):  # noqa: N802
            if self.path == "/clis":
                return self._send(200, {"clis": [c for c in ALLOWED if resolve(c)]})
            if self.path == "/models":
                return self._send(200, {"models": discover_agy_models()})
            self._send(404, {"error": "not found"})

        def do_POST(self):  # noqa: N802
            try:
                req = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            except ValueError:
                return self._send(400, {"error": "bad json"})
            if self.path == "/clis":
                # paths set in the website's AI settings; resolve() only accepts files named agy/claude/codex
                paths = req.get("paths") or {}
                return self._send(200, {"clis": [c for c in ALLOWED if resolve(c, str(paths.get(c) or ""))]})
            if self.path == "/models":
                exe = str(req.get("exe") or "")
                force = bool(req.get("force"))
                return self._send(200, {"models": discover_agy_models(exe, force=force)})
            if self.path != "/run":
                return self._send(404, {"error": "not found"})
            try:
                name, exe = req["name"], str(req.get("exe") or "")
                if name not in ALLOWED or not resolve(name, exe):
                    return self._send(400, {"error": f"宿主机上找不到 {exe or name}"})
                sys.stderr.write(f"ai-runner: run {name} web={bool(req.get('web'))} prompt={len(req['user'])} chars\n")
                text = run_cli(name, req["system"], req["user"], web=bool(req.get("web")),
                               model=str(req.get("model") or ""), timeout=float(req.get("timeout") or 900), exe=exe,
                               agy_commands=req.get("agy_commands"),
                               agy_skip_permissions=bool(req.get("agy_skip_permissions")))
                info = last_info()
                sys.stderr.write(f"ai-runner: done {name} {info}\n")
                self._send(200, {"text": text, "info": info})
            except CLITimeout as e:
                sys.stderr.write(f"ai-runner: timeout {str(e)[:300]} {last_info()}\n")
                self._send(504, {"error": str(e)[:1200], "timeout": True, "info": last_info()})
            except subprocess.TimeoutExpired:
                sys.stderr.write(f"ai-runner: timeout {last_info()}\n")
                self._send(504, {"error": "超时", "timeout": True, "info": last_info()})
            except Exception as e:  # noqa: BLE001
                sys.stderr.write(f"ai-runner: failed {str(e)[:300]} {last_info()}\n")
                self._send(500, {"error": str(e)[:800], "info": last_info()})

        def log_message(self, fmt, *a):
            sys.stderr.write("ai-runner: " + fmt % a + "\n")

    class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
        daemon_threads = True

    if os.path.exists(args.socket):
        os.unlink(args.socket)
    with Server(args.socket, Handler) as srv:
        os.chmod(args.socket, 0o666)  # the directory itself is only mounted into the PurePick API container
        print(f"ai-runner listening on {args.socket}; CLIs: {[c for c in ALLOWED if resolve(c)]}", flush=True)
        srv.serve_forever()


if __name__ == "__main__":
    main()
