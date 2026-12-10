#!/usr/bin/env bash
# One-time Antigravity CLI sign-in on the VPS (run as rr over SSH, not with sudo).
# agy prints a sign-in link: open it in your own browser, sign in, paste the code back here.
set -euo pipefail
# the official installer puts agy in ~/.local/bin, which a systemd user service does not have on PATH
export PATH="${HOME}/.local/bin:${PATH}"
PASS_FILE="${HOME}/.config/purepick/keyring-pass"
if [ ! -f "${PASS_FILE}" ]; then
  mkdir -p "$(dirname "${PASS_FILE}")"
  openssl rand -hex 24 | tr -d '\n' > "${PASS_FILE}"
  chmod 600 "${PASS_FILE}"
fi
echo "登录完成后在 agy 里输入 /quit 退出。"
exec dbus-run-session -- bash -c '
  gnome-keyring-daemon --unlock --components=secrets < "'"${PASS_FILE}"'" >/dev/null
  agy
  echo; echo "测试一次无界面调用："
  agy -p "只回复 {\"ok\": true}" --output-format json || true
'
