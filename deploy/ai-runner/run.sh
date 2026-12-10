#!/usr/bin/env bash
# Start the host-side PurePick AI runner as user rr.
# If ~/.config/purepick/keyring-pass exists (created by agy-login.sh), unlock gnome-keyring
# inside a D-Bus session first; otherwise launch runner.py directly (works out of the box when
# rr already signed in to agy / codex directly on the host, e.g. for reflexive-reader).
set -euo pipefail

export PATH="${HOME}/.local/bin:/usr/local/bin:${PATH}"
APP_ROOT="${APP_ROOT:-/srv/cavno/shopping}"
PASS_FILE="${HOME}/.config/purepick/keyring-pass"
RUNNER_PY="${APP_ROOT}/src/deploy/ai-runner/runner.py"
SOCK="${APP_ROOT}/ai-runner/runner.sock"
SRC="${APP_ROOT}/src/backend"

if [ -f "${PASS_FILE}" ] && command -v dbus-run-session >/dev/null && command -v gnome-keyring-daemon >/dev/null; then
  exec dbus-run-session -- bash -c '
    gnome-keyring-daemon --unlock --components=secrets < "'"${PASS_FILE}"'" >/dev/null || true
    exec python3 "'"${RUNNER_PY}"'" --socket "'"${SOCK}"'" --src "'"${SRC}"'"
  '
fi

exec python3 "${RUNNER_PY}" --socket "${SOCK}" --src "${SRC}"
