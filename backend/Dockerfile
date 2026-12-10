# Node is only needed for the subscribed AI command-line tools (Claude Code, Codex).
FROM node:22-bookworm-slim AS node

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DATABASE_URL=sqlite:////app/data/purepick.db

WORKDIR /app

# Install package dependencies cleanly
COPY pyproject.toml ./
COPY app ./app
RUN pip install --no-cache-dir .

# AI command-line tools, signed in once with your own subscription (see docs/AI_CLI.md).
ARG AI_CLIS="@anthropic-ai/claude-code @openai/codex"
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
    && apt-get update && apt-get install -y --no-install-recommends ca-certificates git ripgrep \
    && rm -rf /var/lib/apt/lists/* \
    && if [ -n "$AI_CLIS" ]; then npm install -g $AI_CLIS && npm cache clean --force; fi

# Create non-root runtime user and persistent data directory
RUN groupadd --gid 10001 purepick \
    && useradd --uid 10001 --gid purepick --create-home purepick \
    && mkdir -p /app/data /home/purepick \
    && chown -R purepick:purepick /app /home/purepick

USER purepick
ENV HOME=/home/purepick

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health', timeout=3)" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--proxy-headers", "--forwarded-allow-ips", "*"]
