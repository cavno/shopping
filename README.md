# PurePick 去噪选购

个人用的大家电选购工具：把电商评论和社交媒体（小红书、知乎、微博、抖音）里的刷单、软广和官方营销过滤掉，只用真实用户的内容给出选购结论。不做商用。

## 一条流程

1. **AI 严选**（网站首页）：只输入品类。服务器上的 AI CLI（默认 Antigravity，备用 Claude Code / Codex，用你已有的订阅，不需要 API Key）联网调研：品类关键参数 → 主流品牌（至少两类独立来源交叉确认）→ 产品系列与定位 → 型号参数与迭代代际 → 到品牌官网核对参数 → 选出 6–10 个候选型号 → 核对每个候选在海外销售的准确英文名（不直译，查不到就不去海外平台搜）。结果按品类缓存 30 天。见 [docs/AI_CLI.md](docs/AI_CLI.md)。
2. **采集真实评论**（`extension/`，Chrome 和 Firefox 扩展）：扩展领取候选型号，在你自己已登录的浏览器里慢速搜索这些型号的京东/天猫商品页、美国亚马逊/eBay 商品页（用英文名搜，英文评论由服务器上的 Antigravity CLI 翻译成中文，网页上可看原文）和小红书、知乎、微博、抖音内容，只记录页面本身加载的数据，遇到验证码或登录会暂停等你处理，完成后自动上传。见 [docs/STEP1_采集与标注.md](docs/STEP1_采集与标注.md)，Firefox 版见 [docs/FIREFOX.md](docs/FIREFOX.md)。
3. **去噪和结论**（`backend/`）：本地信号加 AI 逐条判断真伪，只用“真实有用”的内容按商品总结，并给出整体建议。每条结论都能点开看原文。见 [docs/STEP2_去噪评测.md](docs/STEP2_去噪评测.md)。
4. **查看**（`web/`）：同一页面按阶段显示进度，结论最先显示，调研细节折叠在下面。

扩展里仍保留“手动采集”和标注工具：你标过的内容会覆盖 AI 判断，也会作为示例教 AI 你的尺度。

## 本地运行

```bash
# 后端
cd backend
uv venv .venv && uv pip install --python .venv/bin/python -e ".[dev]"
cp ../.env.example ../.env   # 本机装好并登录 agy / claude / codex 任意一个即可
.venv/bin/uvicorn app.main:app --reload --port 8000

# 前端（另开终端）
cd web
pnpm install && pnpm run dev   # http://localhost:3000，/api/* 自动代理到 8000
```

扩展的“网站地址”填 `http://localhost:8000` 即可直接上传到本地后端。

## 测试

```bash
cd backend && .venv/bin/pytest -q
node --test extension/tests/*.test.js
node scripts/build-extension.mjs   # 打包 Chrome / Firefox 两个版本到 dist/extension/
cd web && pnpm run build
```

## 部署到 `https://cavno.org/projects/shopping/`

见 [docs/DEPLOY_CAVNO.md](docs/DEPLOY_CAVNO.md) 和 [deploy/deploy-cavno-shopping.sh](deploy/deploy-cavno-shopping.sh)。AI CLI 的安装和登录见 [docs/AI_CLI.md](docs/AI_CLI.md)。设置了 `PUREPICK_ACCESS_TOKEN` 后，所有接口都需要令牌，报告不会公开。
