from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    app_name: str = 'KrishiNirnay AI Market Data API'
    app_version: str = '1.0.0'
    database_url: str = ''
    supabase_url: str = ''
    supabase_anon_key: str = ''
    data_gov_api_key: str = ''
    data_gov_resource_id: str = '9ef84268-d588-465a-a308-a864a43d0070'
    ceda_api_token: str = ''
    ceda_base_url: str = 'https://api.ceda.ashoka.edu.in/v1'
    ceda_timeout_seconds: float = 15.0
    ceda_max_retries: int = 3
    gemini_api_key: str = ''
    gemini_model: str = 'gemini-2.5-flash'
    cors_origins: str = 'http://localhost:5173,http://127.0.0.1:5173'
    cors_origin_regex: str = ''
    historical_csv_path: Path = BACKEND_ROOT / 'data' / 'historical_market_sample.csv'
    genuine_parquet_path: str = ''
    soybean_model_dir: str = ''
    use_genuine_parquet: bool = True

    @property
    def resolved_genuine_parquet_path(self) -> Path:
        raw = self.genuine_parquet_path.strip()
        if raw:
            p = Path(raw)
            return p if p.is_absolute() else (BACKEND_ROOT / p).resolve()
        runtime_in_backend = BACKEND_ROOT / 'data' / 'maharashtra_runtime_2022_2025.parquet'
        if runtime_in_backend.exists():
            return runtime_in_backend
        in_backend = BACKEND_ROOT / 'data' / 'maharashtra_target_commodities.parquet'
        if in_backend.exists():
            return in_backend
        return (BACKEND_ROOT.parent / 'dataset' / 'processed' / 'maharashtra_target_commodities.parquet').resolve()

    @property
    def resolved_soybean_model_dir(self) -> Path:
        raw = self.soybean_model_dir.strip()
        if raw:
            p = Path(raw)
            return p if p.is_absolute() else (BACKEND_ROOT / p).resolve()
        in_backend = BACKEND_ROOT / 'artifacts' / 'soybean'
        if (in_backend / 'xgboost_model.json').exists():
            return in_backend
        return (BACKEND_ROOT.parent / 'models' / 'soybean').resolve()

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ROOT / '.env'),
        env_file_encoding='utf-8',
        extra='ignore',
    )

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip().rstrip('/') for o in self.cors_origins.split(',') if o.strip()]

    @property
    def resolved_database_url(self) -> str:
        raw = self.database_url.strip()
        if not raw:
            sqlite_path = BACKEND_ROOT / 'krishinirnay_dev.db'
            return f'sqlite:///{sqlite_path.as_posix()}'
        if raw.startswith('postgres://'):
            return raw.replace('postgres://', 'postgresql+psycopg://', 1)
        if raw.startswith('postgresql://') and '+psycopg' not in raw:
            return raw.replace('postgresql://', 'postgresql+psycopg://', 1)
        return raw

    @property
    def is_postgres(self) -> bool:
        return self.resolved_database_url.startswith('postgresql')


settings = Settings()
