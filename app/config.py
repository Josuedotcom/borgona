import hashlib
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
PUBLIC_DIR = BASE_DIR / "public"

IS_VERCEL = os.getenv("VERCEL") == "1" or bool(os.getenv("VERCEL_ENV"))

TURSO_DATABASE_URL = os.getenv("TURSO_DATABASE_URL", "").strip()
TURSO_AUTH_TOKEN = os.getenv("TURSO_AUTH_TOKEN", "").strip()

_default_sqlite = "/tmp/borgona.db" if IS_VERCEL else str(BASE_DIR / "data" / "borgona.db")
SQLITE_PATH = os.getenv("SQLITE_PATH", _default_sqlite).strip() or _default_sqlite

WEDDING_PIN = os.getenv("WEDDING_PIN", "").strip()
_raw_secret = os.getenv("SESSION_SECRET", "").strip()
if _raw_secret:
    SESSION_SECRET = _raw_secret
elif WEDDING_PIN:
    SESSION_SECRET = hashlib.sha256(f"borgona:{WEDDING_PIN}:session".encode()).hexdigest()
else:
    SESSION_SECRET = "local-dev-borgona-secret"

USE_TURSO = bool(TURSO_DATABASE_URL)
IS_EPHEMERAL_DB = IS_VERCEL and not USE_TURSO
COOKIE_NAME = "borgona_session"
SESSION_MAX_AGE = 60 * 60 * 24 * 30  # 30 días
