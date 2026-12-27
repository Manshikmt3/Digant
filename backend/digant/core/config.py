# MIT License - Copyright (c) 2026 hrishi (see backend/LICENSE)
"""
OURE Configuration Management
=============================
"""

from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

_ROOT_ENV = Path(__file__).resolve().parents[3] / ".env"


class OUREConfig(BaseSettings):
    """
    Global settings for the OURE engine, validated at startup.
    """

    model_config = SettingsConfigDict(
        env_file=(str(_ROOT_ENV), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Space-Track Credentials (never in frontend or Git)
    spacetrack_user: str = Field(default="", validation_alias="SPACETRACK_USER")
    spacetrack_pass: str = Field(default="", validation_alias="SPACETRACK_PASS")

    # API Security & Rate Limits
    api_key: str = Field(default="", validation_alias="OURE_API_KEY")
    api_rate_limit_per_min: int = Field(
        default=60, validation_alias="OURE_API_RATE_LIMIT_PER_MIN"
    )
    celery_broker_url: str = Field(
        default="redis://localhost:6379/0", validation_alias="CELERY_BROKER_URL"
    )

    # Storage & Seed Data
    db_path: str = Field(default="", validation_alias="OURE_DB_PATH")
    seed_tle_path: str = Field(
        default="", validation_alias="OURE_SEED_TLE_PATH"
    )

    # Default Physics Parameters
    default_sigma_km: float = Field(
        default=0.5, validation_alias="OURE_DEFAULT_COV_SIGMA_KM"
    )
    solar_flux_override: float | None = Field(
        default=None, validation_alias="OURE_SOLAR_FLUX_OVERRIDE"
    )
    tle_max_age_hours: float = Field(
        default=72.0, validation_alias="OURE_TLE_MAX_AGE_HOURS"
    )
    sync_interval_hours: float = Field(
        default=72.0, validation_alias="OURE_SYNC_INTERVAL_HOURS"
    )
    sync_check_interval_hours: float = Field(
        default=24.0, validation_alias="OURE_SYNC_CHECK_INTERVAL_HOURS"
    )

    # Analysis Defaults
    mc_samples: int = Field(default=1000, validation_alias="OURE_MC_SAMPLES")
    screening_dist_km: float = Field(
        default=5.0, validation_alias="OURE_SCREENING_DIST_KM"
    )
    watchlist_assets: str = Field(
        default="25544", validation_alias="OURE_WATCHLIST_ASSETS"
    )
    slack_webhook_url: str = Field(
        default="", validation_alias="OURE_SLACK_WEBHOOK_URL"
    )

    # Logging
    log_level: str = Field(default="INFO", validation_alias="OURE_LOG_LEVEL")
    log_format: str = Field(default="console", validation_alias="OURE_LOG_FORMAT")


settings = OUREConfig()  # type: ignore[call-arg]
