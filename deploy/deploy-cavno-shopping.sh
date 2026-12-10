#!/usr/bin/env bash
# ==============================================================================
# 清滤选品 PurePick — 零精简、零源码污染 VPS 一键部署 / 程序更新移植脚本
# 适用主机：172.233.131.69 (cavno.org)，完全遵循 project_context.md 模板 A 与 SOP
#
# 用法（以 root 或具备 sudo 的 rr 执行）：
#   首次部署：bash deploy-cavno-shopping.sh
#   后续更新：bash deploy-cavno-shopping.sh --pull
# ==============================================================================
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/cavno/shopping.git}"
REPO_DIR="${REPO_DIR:-/home/rr/shopping}"
APP_ROOT="${APP_ROOT:-/srv/cavno/shopping}"
CADDY_SITE="${CADDY_SITE:-/srv/gateway/conf/sites/cavno.caddy}"
CAVNO_DIST="${CAVNO_DIST:-/srv/cavno/cavno-site/dist}"
DO_PULL=0

for arg in "$@"; do
  case "$arg" in
    --pull) DO_PULL=1 ;;
    *) echo "Unknown flag: $arg" >&2; exit 2 ;;
  esac
done

echo "==> [1/7] 同步纯净 Git 仓库到 ${REPO_DIR}（绝不修改源仓库）"
if [ ! -d "${REPO_DIR}/.git" ]; then
  sudo -u rr git clone "${REPO_URL}" "${REPO_DIR}"
elif [ "${DO_PULL}" -eq 1 ]; then
  sudo -u rr git -C "${REPO_DIR}" fetch origin
  # History may be rewritten upstream; the server copy is never edited, so match it exactly.
  sudo -u rr git -C "${REPO_DIR}" reset --hard origin/main
fi
echo "    当前提交：$(sudo -u rr git -C "${REPO_DIR}" log -1 --oneline)"

echo "==> [2/7] 完整无损同步源码到 ${APP_ROOT}/src（不拆分、不精简）"
sudo mkdir -p "${APP_ROOT}/src" "${APP_ROOT}/data"
sudo rsync -a --delete \
  --exclude='.git' \
  --exclude='backend/.venv' \
  --exclude='backend/data' \
  --exclude='web/node_modules' \
  --exclude='web/.next' \
  "${REPO_DIR}/" "${APP_ROOT}/src/"

sudo cp "${APP_ROOT}/src/deploy/compose.yaml" "${APP_ROOT}/compose.yaml"

# Non-root container user UID 10001 needs read/write on persistent SQLite WAL dir
sudo mkdir -p "${APP_ROOT}/ai-home" "${APP_ROOT}/ai-runner"
sudo chown rr:rr "${APP_ROOT}/ai-runner"
sudo chmod 0711 "${APP_ROOT}/ai-runner"
sudo chown -R 10001:10001 "${APP_ROOT}/data" "${APP_ROOT}/ai-home"
sudo chmod 0700 "${APP_ROOT}/ai-home"
sudo chmod 0750 "${APP_ROOT}/data"

echo "==> [3/7] 检查并保留生产 .env 配置（不覆盖已有凭据）"
if ! sudo test -f "${APP_ROOT}/.env"; then
  GEN_TOKEN="$(openssl rand -hex 24)"
  sudo cp "${APP_ROOT}/src/.env.example" "${APP_ROOT}/.env"
  sudo sed -i "s|^PUREPICK_ACCESS_TOKEN=.*|PUREPICK_ACCESS_TOKEN=${GEN_TOKEN}|" "${APP_ROOT}/.env"
  sudo sed -i "s|^DATABASE_URL=.*|DATABASE_URL=sqlite:////app/data/purepick.db|" "${APP_ROOT}/.env"
  sudo chmod 0600 "${APP_ROOT}/.env"
  echo "    已首次生成 ${APP_ROOT}/.env（权限 0600）。"
  echo "    已自动开启写保护令牌 PUREPICK_ACCESS_TOKEN（可在 ${APP_ROOT}/.env 查看或修改）。"
else
  echo "    保留已有 ${APP_ROOT}/.env（未改动）。"
fi

# Host-side AI runner for Antigravity CLI (its sign-in lives in the host keyring)
if ! command -v gnome-keyring-daemon >/dev/null || ! command -v dbus-run-session >/dev/null; then
  sudo apt-get update -qq && sudo apt-get install -y --no-install-recommends gnome-keyring dbus libsecret-1-0 >/dev/null
fi
# earlier versions installed a per-user unit; replace it with a system unit that runs as rr
if sudo test -f /home/rr/.config/systemd/user/purepick-ai-runner.service; then
  sudo -u rr XDG_RUNTIME_DIR="/run/user/$(id -u rr)" systemctl --user disable --now purepick-ai-runner 2>/dev/null || true
  sudo rm -f /home/rr/.config/systemd/user/purepick-ai-runner.service
fi
sudo cp "${APP_ROOT}/src/deploy/ai-runner/purepick-ai-runner.service" /etc/systemd/system/purepick-ai-runner.service
sudo systemctl daemon-reload
HOST_HAS_CLI=0
for c in agy codex claude; do
  if sudo -u rr bash -lc "export PATH=\"\$HOME/.local/bin:/usr/local/bin:\$PATH\"; command -v ${c} >/dev/null 2>&1"; then
    HOST_HAS_CLI=1
    break
  fi
done
if sudo test -f /home/rr/.config/purepick/keyring-pass || [ "${HOST_HAS_CLI}" -eq 1 ]; then
  sudo systemctl enable purepick-ai-runner >/dev/null 2>&1
  sudo systemctl restart purepick-ai-runner
  sleep 3
  if sudo test -S "${APP_ROOT}/ai-runner/runner.sock"; then
    echo "    [OK] 宿主机 AI runner 已启动：$(sudo journalctl -u purepick-ai-runner -n 1 --no-pager -o cat)"
  else
    echo "    [WARN] 宿主机 AI runner 没有启动，最近日志：" >&2
    sudo journalctl -u purepick-ai-runner -n 20 --no-pager -o cat >&2 || true
  fi
else
  echo "    [提示] 宿主机 rr 用户尚未安装 agy / codex / claude，跳过 purepick-ai-runner；见 ${APP_ROOT}/src/docs/AI_CLI.md。"
fi

echo "==> [4/7] 在纯净仓库外构建并启动 Docker 容器（接入 net_cavno，零宿主机端口暴露）"
cd "${APP_ROOT}"
sudo docker compose up -d --build

echo "==> [5/7] 幂等注册 Caddy /projects/shopping/* 路由并校验重载"
sudo python3 "${APP_ROOT}/src/deploy/patch_caddy.py" --caddy "${CADDY_SITE}"
sudo docker exec caddy caddy validate --config /etc/caddy/Caddyfile
sudo docker exec caddy caddy reload --config /etc/caddy/Caddyfile

echo "==> [6/7] 幂等接入 cavno.org 全站 Projects 菜单、/projects/ 列表页与 /projects-shell.js"
sudo python3 "${APP_ROOT}/src/deploy/integrate_cavno_site.py" --dist "${CAVNO_DIST}"

echo "==> [7/7] 全链路一致性与公网 HTTPS 实测"
CLEAN_STATUS="$(sudo -u rr git -C "${REPO_DIR}" status -s)"
if [ -n "${CLEAN_STATUS}" ]; then
  echo "[WARN] 源仓库存在未预期变更：${CLEAN_STATUS}" >&2
else
  echo "    [OK] 源仓库 ${REPO_DIR} git status 为空（零污染）。"
fi

sleep 3
for url in \
  "https://cavno.org/projects/" \
  "https://cavno.org/projects/shopping/" \
  "https://cavno.org/projects/shopping/api/v1/health"
do
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "${url}")"
  echo "    HTTP ${code}  ${url}"
  if [ "${code}" != "200" ]; then
    echo "[ERROR] 验证失败：${url} 返回 HTTP ${code}" >&2
    exit 1
  fi
done
# Verify non-trailing-slash URL redirects cleanly (max 3 redirects, no loop!)
redir_code="$(curl -sS -L --max-redirs 3 -o /dev/null -w '%{http_code}' --max-time 10 "https://cavno.org/projects/shopping")"
echo "    HTTP ${redir_code}  https://cavno.org/projects/shopping (redirect check)"
if [ "${redir_code}" != "200" ]; then
  echo "[ERROR] 重定向验证失败：https://cavno.org/projects/shopping 返回 HTTP ${redir_code}" >&2
  exit 1
fi

echo ""
echo "✅ 清滤选品 PurePick 已完整部署至 https://cavno.org/projects/shopping/"
echo "   查看访问令牌：sudo grep '^PUREPICK_ACCESS_TOKEN=' ${APP_ROOT}/.env"
echo "   AI CLI 登录状态："
sudo docker exec cavno-shopping-api python -m app.ai_status || true
echo "   未登录时见 ${APP_ROOT}/src/docs/AI_CLI.md（Antigravity：agy-login.sh；Claude Code：CLAUDE_CODE_OAUTH_TOKEN；Codex：设备码登录）"
echo "   查看容器状态：  docker ps --filter name=cavno-shopping"
