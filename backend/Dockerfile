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

# Create non-root runtime user and persistent data directory
RUN groupadd --gid 10001 purepick \
    && useradd --uid 10001 --gid purepick --create-home purepick \
    && mkdir -p /app/data \
    && chown -R purepick:purepick /app

USER purepick

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health', timeout=3)" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--proxy-headers", "--forwarded-allow-ips", "*"]
