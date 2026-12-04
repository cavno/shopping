from __future__ import annotations

from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "清滤选品 PurePick API"
    database_url: str = "sqlite:///./data/purepick.db"
    api_host: str = "0.0.0.0"
    api_port: int = 8000
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000,https://cavno.org"

    # Optional access token protection when exposed publicly (e.g. https://cavno.org/projects/shopping/)
    # Leave empty when local or protected by Authelia forward_auth.
    # auth_mode: "write_only" (public read-only showcase, token for mutations/settings/LLM) | "all"
    purepick_access_token: str = ""
    purepick_auth_mode: str = "write_only"
    trust_forward_auth_headers: bool = False

    # OpenAI-compatible LLM
    llm_api_base_url: str = "https://api.deepseek.com/v1"
    llm_api_key: str = ""
    llm_model: str = "deepseek-chat"
    llm_timeout_seconds: int = 45

    # Affiliate / Union APIs (optional)
    taobao_app_key: str = ""
    taobao_app_secret: str = ""
    taobao_adzone_id: str = ""

    jd_app_key: str = ""
    jd_app_secret: str = ""
    jd_site_id: str = ""

    pdd_client_id: str = ""
    pdd_client_secret: str = ""
    pdd_pid: str = ""

    # Public search providers (optional)
    search_provider: str = "builtin"
    searxng_base_url: str = ""
    tavily_api_key: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    def ensure_data_dir(self) -> None:
        if self.database_url.startswith("sqlite:///"):
            raw_path = self.database_url.replace("sqlite:///", "", 1)
            if raw_path != ":memory:":
                Path(raw_path).parent.mkdir(parents=True, exist_ok=True)


settings = Settings()
