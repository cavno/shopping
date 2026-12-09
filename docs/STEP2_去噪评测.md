# 第 2 步：去噪逻辑与评测

## 思路

旧的关键词规则在真实数据上只识别出 1% 的噪音：营销内容写得很像真人，靠关键词识别不出来。新做法分两层：

1. **本地信号**（`backend/app/denoise/features.py`）：一批内容里的雷同文本、同一作者反复出现、商家/机构样式的作者名、引流词、平台默认评价。这些是单看一条内容时看不出来的。
2. **大模型判断**（`backend/app/denoise/judge.py`）：逐条判为 有用 / 信息量低 / 噪音（刷单、软广、官方）/ 无关，并给出一句理由和可用于选购的具体事实。本地信号作为提示交给模型。可以附上用户本人的标注示例，让模型学习用户的尺度。

大模型接口用 OpenAI 兼容格式（`backend/app/denoise/llm.py`），默认走 Gemini，也可以换 DeepSeek、通义等：

```bash
export GEMINI_API_KEY=...              # 或 PUREPICK_LLM_API_KEY
export PUREPICK_LLM_MODEL=gemini-flash-latest
export PUREPICK_LLM_BASE_URL=...        # 不填默认 Gemini 的 OpenAI 兼容地址
```

## 评测

数据集按 id 随机分成两半：开发集用来调规则、挑示例，测试集只用来打分。

```bash
cd backend
.venv/bin/python scripts/eval_denoise.py 数据集.json --split test --examples-from dev --cache 缓存.jsonl --errors 分歧.json
```

模型结果会缓存，改了提示词之后换一个缓存文件。数据集含平台用户昵称，**不要提交到仓库**（仓库是公开的）。
