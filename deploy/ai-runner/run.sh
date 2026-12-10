#!/usr/bin/env bash
# Start the runner inside a D-Bus session with an unlocked keyring, so agy can read its sign-in.
# The keyring password is in ~/.config/purepick/keyring-pass (created by agy-login.sh).
set -euo pipefail
# the official installer puts agy in ~/.local/bin, which a systemd user service does not have on PATH
export PATH="${HOME}/.local/bin:${PATH}"
APP_ROOT="${APP_ROOT:-/srv/cavno/shopping}"
PASS_FILE="${HOME}/.config/purepick/keyring-pass"
exec dbus-run-session -- bash -c '
  gnome-keyring-daemon --unlock --components=secrets < "'"${PASS_FILE}"'" >/dev/null
  exec python3 "'"${APP_ROOT}"'/src/deploy/ai-runner/runner.py" \
    --socket "'"${APP_ROOT}"'/ai-runner/runner.sock" --src "'"${APP_ROOT}"'/src/backend"
'
