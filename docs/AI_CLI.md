# 用已订阅的 AI CLI 驱动 PurePick

PurePick 的 AI（AI 严选调研、评论去噪、结论汇总）默认在服务器上调用你已订阅的命令行工具，不需要 API Key。
按 `.env` 里 `AI_CLI_ORDER`（默认 `agy,claude,codex`）依次尝试，第一个已安装且已登录的工具来回答。

默认用 Antigravity（`agy`），不可用时自动换 Claude Code、Codex。

## Antigravity（默认）

Antigravity CLI 把登录凭据存在系统钥匙串里，Docker 容器里存不住，所以它装在 VPS 宿主机上，以 `rr` 用户运行。
后端容器通过一个 Unix 套接字（`/srv/cavno/shopping/ai-runner/runner.sock`）调用宿主机上的 `deploy/ai-runner/runner.py`，不开放任何网络端口。

一次性设置（以 rr 身份 SSH 登录 VPS，不要用 sudo）：

1. 安装 CLI：`curl -fsSL https://antigravity.google/cli/install.sh | bash`，然后 `export PATH="$HOME/.local/bin:$PATH"; agy --version` 确认能运行（[官方说明](https://antigravity.google/docs/getting-started?tab=cli#download-and-install)）。
2. 运行 `/srv/cavno/shopping/src/deploy/ai-runner/agy-login.sh`。它会显示一个登录链接：在你自己电脑的浏览器里打开、登录，把显示的代码粘回终端。登录后输入 `/quit`，脚本会再做一次无界面测试。
3. 重新运行部署脚本，它会自动启用 `purepick-ai-runner` 系统服务（以 `rr` 身份运行）。若宿主机 `rr` 用户已经直接登录过 `agy` 或 `codex`（无需 `keyring-pass`），部署脚本同样会自动启动 `purepick-ai-runner`，后端也会在容器内 `codex`/`claude` 未登录时自动回退到宿主机版本。排查：`sudo systemctl status purepick-ai-runner`、`sudo journalctl -u purepick-ai-runner -n 50`。

注意：Google 尚未明确表态“在远程服务器上用个人订阅跑 Antigravity CLI”是否允许；它的无界面模式也有过卡住不返回的问题。PurePick 对每次调用设了超时，失败时会自动换下一个 CLI。

后端镜像另外内置了 Claude Code 和 Codex 作为备用，凭据保存在 `/srv/cavno/shopping/ai-home`（容器重建后仍在）或 `.env` 中。

## Claude Code（备用）

1. 在任意一台能开浏览器的电脑上运行 `claude setup-token`，用你的订阅账号登录，得到一个长期令牌。
2. 在 VPS 的 `/srv/cavno/shopping/.env` 里加一行 `CLAUDE_CODE_OAUTH_TOKEN=<令牌>`。
3. `cd /srv/cavno/shopping && sudo docker compose up -d`。

## Codex（备用）

```bash
sudo docker exec -it cavno-shopping-api codex login --device-auth
```
按提示在浏览器打开链接并输入设备码（需先在 ChatGPT 账号安全设置中允许设备码登录）。

## 在网站上设置

网站右上角“⚙ AI 设置”可以直接改：用 CLI 还是 API 接口、CLI 的启用和顺序、每个 CLI 的路径和模型、超时、宿主机 runner 套接字；API 接口可选服务商（Gemini、DeepSeek、通义千问、智谱、Kimi、OpenAI、OpenRouter 或自定义），填接口地址、Key 和模型。
“测试连接”会用表单里的设置（不保存）给每个 CLI 发一条测试请求，并逐个显示结果。保存后立即生效，覆盖 `.env` 里的默认值；“恢复默认”回到 `.env`。
API Key 保存在服务器数据库里，页面上只显示末四位。AI 严选需要联网检索，只能用 CLI；API 方式只用于评论去噪和总结。

## 运行日志

调研页的“运行日志”会逐条显示每一步调用了哪个 CLI、用了多久、几轮、失败原因（含 CLI 的 stderr，例如被拒绝的工具）。服务器端：
`sudo docker logs -f cavno-shopping-api`（后端）和 `sudo journalctl -u purepick-ai-runner -f`（宿主机 runner，每次调用的用时、退出码、stderr）。

agy 在无界面模式下会拒绝需要确认的工具。PurePick 调用 agy 时，会在 rr 的 `~/.gemini/antigravity-cli/settings.json` 的 `permissions.allow` 里加上 `read_url(*)` 和 AI 设置里“Antigravity 可以执行的命令”（默认 `command(curl)`、`command(wget)`），其他设置和规则不动。也可以在 AI 设置里勾选完全放开权限（`--dangerously-skip-permissions`），但不推荐：网页内容可能诱导它在服务器上执行任意命令。

### agy 超时或空回复时

PurePick 用 `agy -p "…" --output-format stream-json --print-timeout <单次超时-20>s` 调用 agy，stdin 关闭，边运行边读输出：
看到最终的 `result` 事件后，agy 若 10 秒内不退出（agy 1.5.5 之前的已知问题）会被结束，结果照常使用；超时时，错误信息会写出 agy 已进行几步、最后调用了什么工具、agy 版本。

在宿主机上以 rr 手动复现（与 runner 相同的环境）：

```bash
export PATH="$HOME/.local/bin:$PATH"
agy --version
agy update            # 建议 1.5.5 或更新
cd /tmp && time agy -p '只回复 {"ok": true}' --output-format stream-json --print-timeout 120s < /dev/null
```

最后一行应是 `{"event":"result","result":{"status":"SUCCESS","response":"{\"ok\": true}",…}}`。若什么都不输出或一直不返回，多半是没登录或钥匙串没解锁：重新运行 `agy-login.sh`。

## 检查

```bash
sudo docker exec cavno-shopping-api python -m app.ai_status
```

## 其他设置（`.env`）

| 变量 | 默认 | 说明 |
|---|---|---|
| `AI_BACKEND` | `cli` | 设为 `api` 时改用 `LLM_API_*` 指定的 OpenAI 兼容接口 |
| `AI_CLI_ORDER` | `agy,claude,codex` | 尝试顺序 |
| `AGY_PATH` / `CLAUDE_PATH` / `CODEX_PATH` | 宿主机部署 `AGY_PATH=/home/rr/.local/bin/agy`，其余空 | 指定 CLI 可执行路径，空则自动查找 |
| `AGY_MODEL` | `gemini-4-neon-high` | Antigravity 默认模型（页面会自动调用宿主机 `agy models` 同步全部可行模型，离线时回退至全部 19 个内置模型，也支持自定义） |
| `CLAUDE_MODEL` / `CODEX_MODEL` | 空 | 指定模型，空则用 CLI 默认 |
| `AI_CLI_TIMEOUT_SECONDS` | `900` | 单次调用超时 |
