from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "PurePick 去噪选购"
    database_url: str = "sqlite:///./data/purepick.db"
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000,https://cavno.org"

    # Personal tool: when a token is set, every /api/v1/* call except health needs it
    # (reports contain your shopping topics and scraped reviews; keep them private).
    purepick_access_token: str = ""
    # Only trust Remote-User from Caddy forward_auth (Authelia) when explicitly enabled.
    trust_forward_auth_headers: bool = False

    # AI: "cli" runs the subscribed command-line agents on the server (default);
    # "api" uses an OpenAI-compatible HTTP endpoint (LLM_API_* below).
    ai_backend: str = "cli"
    ai_cli_order: str = "agy,claude,codex"
    # Unix socket of the host-side runner (deploy/ai-runner), for CLIs that must run on the host
    ai_runner_socket: str = ""
    ai_cli_timeout_seconds: int = 900
    claude_path: str = ""
    codex_path: str = ""
    agy_path: str = ""
    claude_model: str = ""
    codex_model: str = ""
    agy_model: str = "gemini-4-neon-high"

    # Only for AI_BACKEND=api: any OpenAI-compatible chat endpoint.
    llm_api_base_url: str = "https://generativelanguage.googleapis.com/v1beta/openai"
    llm_api_key: str = ""
    llm_model: str = "gemini-flash-latest"
    llm_timeout_seconds: int = 120
    llm_batch_size: int = 30

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    def ensure_data_dir(self) -> None:
        if self.database_url.startswith("sqlite:///"):
            raw_path = self.database_url.replace("sqlite:///", "", 1)
            if raw_path != ":memory:":
                Path(raw_path).parent.mkdir(parents=True, exist_ok=True)


settings = Settings()
