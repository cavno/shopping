# PurePick 去噪选购

个人用的大家电选购工具：把电商评论和社交媒体（小红书、知乎、微博、抖音）里的刷单、软广和官方营销过滤掉，只用真实用户的内容给出选购结论。不做商用。

## 一条流程

1. **采集**（`extension/`，Chrome 扩展）：输入品类，扩展在你自己已登录的浏览器里慢速浏览京东/天猫商品评论和各社媒搜索结果，只记录页面本身加载的数据，遇到验证码或登录会暂停等你处理。也可以手动浏览采集。见 [docs/STEP1_采集与标注.md](docs/STEP1_采集与标注.md)。
2. **标注（可选）**：扩展自带标注页。你标过的内容会覆盖模型判断，也会作为示例教模型你的尺度。
3. **上传**：标注页点“上传到 PurePick”，或导出文件后在网站上传。
4. **去噪和结论**（`backend/`）：本地信号（文字雷同、同一作者反复出现、商家样式账号、引流词、默认好评）加大模型逐条判断，然后只用“真实有用”的内容按商品总结优缺点、长期使用反馈、安装问题，并给出整体建议。每条结论都能点开看原文。见 [docs/STEP2_去噪评测.md](docs/STEP2_去噪评测.md)。
5. **查看**（`web/`）：主题列表 → 结论页。

## 本地运行

```bash
# 后端
cd backend
uv venv .venv && uv pip install --python .venv/bin/python -e ".[dev]"
cp ../.env.example ../.env   # 填 LLM_API_KEY（Gemini Key），可选 PUREPICK_ACCESS_TOKEN
.venv/bin/uvicorn app.main:app --reload --port 8000

# 前端（另开终端）
cd web
pnpm install && pnpm run dev   # http://localhost:3000，/api/* 自动代理到 8000
```

扩展的“网站地址”填 `http://localhost:8000` 即可直接上传到本地后端。

## 测试

```bash
cd backend && .venv/bin/pytest -q
node --test extension/tests/parser.test.js
cd web && pnpm run build
```

## 部署到 `https://cavno.org/projects/shopping/`

见 [docs/DEPLOY_CAVNO.md](docs/DEPLOY_CAVNO.md) 和 [deploy/deploy-cavno-shopping.sh](deploy/deploy-cavno-shopping.sh)。生产环境的 `.env` 需要填写 `LLM_API_KEY`；如果是旧版生成的 `.env`，还要把 `LLM_API_BASE_URL` 和 `LLM_MODEL` 改成 Gemini 的值（见 `.env.example`）。设置了 `PUREPICK_ACCESS_TOKEN` 后，所有接口都需要令牌，报告不会公开。
