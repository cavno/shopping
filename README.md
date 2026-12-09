# 清滤选品 PurePick — 反营销去噪与跨平台同 SKU 理性选购系统

面向**高客单价 3C 数码与大家电**（显示器、扫拖机器人、意式咖啡机、空调、洗烘套装等）的本地/自托管决策工作台。

## 核心解决什么问题？

在中国主流电商与内容生态中，高客单价选购有三大痛点：
1. **营销噪音淹没真实反馈**：小红书软广、直播间大V导流话术、好评返现模板、同时间段集中刷评水军，让平台展示的「99%好评」与「近30天销量 10,000+」严重失真。
2. **跨平台同款比价不透明**：同一个 SKU 在京东自营、天猫官旗、拼多多百亿补贴的标价、店铺券、国补/百亿补贴、质保政策与“先涨后降”套路差异巨大。
3. **传统硬爬虫不可持续**：淘宝/京东/拼多多具有强登录拦截、滑块验证与动态风控签名，盲目写爬虫极易失效且维护成本极高。

## 系统架构（三端协同）

- **`backend/`（Python 3.12 + FastAPI + SQLAlchemy）**
  - **需求拆解与品牌去魅引擎**（`app/engine/planner.py`）：解析自然语言需求与预算，拆解硬性参数、避坑项与品牌阵营（区分研发品控实力派 vs 强投放贴牌网红），支持接入任意 OpenAI 兼容大模型（DeepSeek / 通义千问 / OpenAI / Gemini / 本地 Ollama），未配置 Key 时也可基于内置 3C/大家电专家库开箱运行。
  - **反营销/反水军去噪引擎**（`app/engine/noise_filter.py`）：逐条检测默认好评、返现/凑字模板、直播间/大V导流、社媒软广、仅评物流未实测、72 小时集中雷同水军批次；内置反误杀护栏（如“被博主种草买但 90 天追评实测漏水/啸叫”不会被误删）；提取追评时长、回头客、问大家与量化实测信号，并将中差评按根因分离（硬件品控/设计通病/售后推诿 vs 快递偶发）。
  - **同款 SKU 对齐与真实到手价引擎**（`app/engine/sku_matcher.py`）：剥离电商标题 SEO 垃圾词，将不同平台的同型号规格归并到唯一 `canonical_key`；计算真实到手价、质保服务折算价、渠道可靠度，并标记疑似“先涨后降”虚标。
  - **去销量偏见的透明评分引擎**（`app/engine/scorer.py`）：彻底摒弃可刷的近 30 天销量作为加分项（相反，当高销量与高噪音率并存时主动弹出泡沫预警），以「长周期追评满意度、口碑含真率、回头客与问大家、品控安全、跨平台真实性价比」动态加权排名。
  - **可插拔官方数据源适配器**（`app/providers/`）：内置淘宝客（TOP MD5 签名）、京东联盟（MD5 签名）、拼多多多多进宝（MD5 签名）及公开评测检索（Tavily / SearXNG）适配器。
- **`web/`（Next.js App Router + TypeScript + Vanilla CSS）**
  - **决策工作台（`/`）**：选品档案管理、自然语言建档、实时权重滑块重排、同款 SKU 跨平台排行表、首评 vs 30/90/180 天追评满意度曲线、中差评根因拆解、逐条评价清洗证据链、品牌系列去魅图谱、Markdown 报告导出。
  - **采集与去噪实验室（`/ingest`）**：反营销去噪实时沙盒、跨平台联盟比价检索、手工录入同款报价与追评入库。
  - **配置中心（`/settings`）**：LLM 端点/Key 配置与连通测试、淘/京/拼联盟凭证配置、Chrome 扩展安装向导。
- **`extension/`（Chrome Extension Manifest V3）**
  - **被动采集与本地标注**：在你自己浏览京东/淘宝/天猫评论以及小红书、知乎、微博、抖音时，记录页面本身加载的评论和帖子，不主动请求、不翻页、不绕过验证。自带标注页，用来建立去噪评测集。使用方法见 [docs/STEP1_采集与标注.md](docs/STEP1_采集与标注.md)。

> 正在按新计划重构：1）采集真实数据并建立评测集；2）用评测集重做去噪逻辑（电商评论与社媒营销综合判断）；3）简化为一条选购流程；4）可选接入联盟价格数据。后端和前端会在第 2、3 步重写。

## 快速启动

### 1. 启动后端（FastAPI，默认端口 `8000`）
```bash
cd backend
uv venv .venv && uv pip install --python .venv/bin/python -e ".[dev]"
.venv/bin/uvicorn app.main:app --reload --port 8000
```
首次启动会自动在 `backend/data/purepick.db` 初始化 3 个 3C/大家电深度标杆档案（27寸 4K 显示器、养宠防缠绕扫拖机器人、58mm 半自动意式咖啡机），所有评价均通过真实去噪引擎实时审计入库。

### 2. 启动前端（Next.js，默认端口 `3000`）
```bash
cd web
pnpm install
pnpm run dev
```
打开 `http://localhost:3000` 即可使用（Next.js 已配置 `/api/*` 自动代理到 `http://127.0.0.1:8000`）。

### 3. 安装 Chrome 扩展
见 [docs/STEP1_采集与标注.md](docs/STEP1_采集与标注.md)。

## 运行测试
```bash
cd backend && .venv/bin/pytest -v
cd web && pnpm run build
```

## 部署到 `https://cavno.org/projects/shopping/`

本仓库已内置完整的 Docker Compose（Template A、`net_cavno` 隔离）、Caddy 路由补丁、`cavno-site` 菜单与 Shadow DOM `/projects-shell.js` 顶栏嵌入集成及零精简一键部署脚本：
- 详细指南见 [docs/DEPLOY_CAVNO.md](docs/DEPLOY_CAVNO.md)
- 一键部署/更新脚本：[deploy/deploy-cavno-shopping.sh](deploy/deploy-cavno-shopping.sh)

更多算法公式与架构细节见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
