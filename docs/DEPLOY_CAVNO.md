# 部署到 `https://cavno.org/projects/shopping/` 完整指南

本部署方案严格遵循 `project_context.md`（VPS `172.233.131.69`、1 vCPU / 961 MiB RAM / 2.5 GiB Swap、`net_cavno` + Caddy 2 统一反代 + `/projects-shell.js` Shadow DOM 顶栏嵌入 + 零精简源码规范）。

## 一、架构与资源设计

| 项目 | 配置详情 |
| --- | --- |
| 公网入口 | `https://cavno.org/projects/shopping/`（`/projects/shopping` 自动 308 跳转带斜杠） |
| 归属分组与目录 | 个人学习用途组：`/srv/cavno/shopping/`，源仓库克隆在 `/home/rr/shopping`（零污染） |
| 容器与网络 | `cavno-shopping-api`（Python 3.12 FastAPI + SQLite WAL，上限 220m）+ `cavno-shopping-web`（Next.js `output: "standalone"`，上限 220m），均接入 `net_cavno` 与内部网络 `shopping_internal`，**不暴露任何宿主机端口** |
| 顶栏无缝融入 | 前端构建开启 `NEXT_PUBLIC_BASE_PATH=/projects/shopping` 与 `NEXT_PUBLIC_EMBED_CAVNO_SHELL=true`，自动加载 `/projects-shell.js` 并为 `body.cv-embedded` 与粘性顶栏预留 `68px` 偏移 |
| 菜单集成 | [integrate_cavno_site.py](../deploy/integrate_cavno_site.py) 幂等更新 `/srv/cavno/cavno-site/dist/` 的 `projects-shell.js`、`/projects/index.html`（03 号项目卡片）及全站 HTML 桌面/移动端 `Projects` 菜单 |
| 数据持久化 | `/srv/cavno/shopping/data/purepick.db`（WAL 模式）与 `/srv/cavno/shopping/.env`（权限 `0600`） |
| 安全边界 | 首次部署自动生成 `PUREPICK_ACCESS_TOKEN`，设置后除健康检查外所有接口都需要令牌（报告含个人选购主题，不公开）。大模型 Key 写在 `.env` 的 `LLM_API_KEY`；亦可按 [cavno.caddy.snippet](../deploy/cavno.caddy.snippet) 接入现有 Authelia v4（`auth.cavno.org`）2FA |

## 二、一键首次部署（从本地 Windows PowerShell 执行）

> 注意 `project_context.md` 第 8.3 节坑点：Windows PowerShell 管道传给远程 Linux SSH 必须使用 `tr -d '\r' | bash -s`。

确认本仓库已推送至 `https://github.com/cavno/shopping` 后，在本地 Windows PowerShell 执行：

```powershell
ssh -i "$env:USERPROFILE\.ssh\id_ed25519_vps172" rr@172.233.131.69 "curl -fsSL https://raw.githubusercontent.com/cavno/shopping/main/deploy/deploy-cavno-shopping.sh | tr -d '\r' | bash -s"
```

或在 VPS 上登录后直接执行：

```bash
git clone https://github.com/cavno/shopping.git /home/rr/shopping
cp /home/rr/shopping/deploy/deploy-cavno-shopping.sh /home/rr/deploy-cavno-shopping.sh
chmod +x /home/rr/deploy-cavno-shopping.sh
/home/rr/deploy-cavno-shopping.sh
```

## 三、后续「程序更新移植」一键升级

与 `deploy-cavno-rr.sh` / `deploy-cavno-emailmanager.sh` 保持完全一致的零侵入升级流程：

```bash
/home/rr/deploy-cavno-shopping.sh --pull
```

脚本会自动拉取最新 GitHub 提交、完整无损覆盖 `/srv/cavno/shopping/src`、保留既有 `.env` 与 SQLite 数据库、重建容器并验证全部公网接口返回 `200 OK`。

## 四、浏览器扩展直连线上工作台

1. 在 Chrome `chrome://extensions/` 加载仓库中的 `extension/` 目录；Firefox 见 [FIREFOX.md](FIREFOX.md)。
2. 点击扩展图标，点击右上角 `cavno.org` 按钮（填入 `https://cavno.org/projects/shopping`），并在下方输入 VPS `/srv/cavno/shopping/.env` 中的 `PUREPICK_ACCESS_TOKEN`。
3. 浏览京东 / 淘宝 / 天猫 / 拼多多 / 小红书 / 知乎时即可一键采集追评与同款 SKU 直入线上工作台！

## 五、备份与 `cavno-site` 源码回写提醒

- **纳入定期全量备份**（在原 `project_context.md` 备份命令后追加两项）：
  ```bash
  /srv/cavno/shopping/.env /srv/cavno/shopping/data
  ```
- **`cavno-site` 源码回写提醒**：下次重编本地 `cavno-site` Astro 源码库时，请在 `src/content/nav.json` 的 `projects.links` 数组中追加：
  ```json
  {
    "href": "/projects/shopping/",
    "en": "PurePick Shopping",
    "zh": "清滤选品 PurePick",
    "desc": "高客单价 3C/大家电反营销去噪、同款 SKU 跨平台比价与长周期口碑决策工作台"
  }
  ```
