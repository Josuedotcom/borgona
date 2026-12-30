import json
import sqlite3
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from app import config, seed

SCHEMA_STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        couple TEXT NOT NULL,
        date TEXT NOT NULL,
        time TEXT NOT NULL,
        venue TEXT NOT NULL,
        currency TEXT NOT NULL,
        estimated_guests INTEGER NOT NULL DEFAULT 120,
        budget_total REAL NOT NULL DEFAULT 0,
        room_width REAL NOT NULL DEFAULT 26,
        room_height REAL NOT NULL DEFAULT 18,
        notes TEXT NOT NULL DEFAULT ''
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS guests (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        party_size INTEGER NOT NULL DEFAULT 1,
        grp TEXT NOT NULL DEFAULT 'Familia Novia',
        origin TEXT NOT NULL DEFAULT '',
        phase TEXT NOT NULL DEFAULT '150',
        city TEXT NOT NULL DEFAULT '',
        relation TEXT NOT NULL DEFAULT '',
        rsvp TEXT NOT NULL DEFAULT 'pendiente',
        diet TEXT NOT NULL DEFAULT 'Estándar',
        phone TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        table_id TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS tables_layout (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        shape TEXT NOT NULL DEFAULT 'round',
        capacity INTEGER NOT NULL DEFAULT 10,
        x REAL NOT NULL,
        y REAL NOT NULL,
        decor TEXT NOT NULL DEFAULT ''
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS fixtures (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        label TEXT NOT NULL,
        x REAL NOT NULL,
        y REAL NOT NULL,
        w REAL NOT NULL,
        h REAL NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS timeline (
        id TEXT PRIMARY KEY,
        time TEXT NOT NULL,
        duration INTEGER NOT NULL DEFAULT 30,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Recepción',
        item_type TEXT NOT NULL DEFAULT 'moment',
        owner TEXT NOT NULL DEFAULT '',
        location TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        submoments TEXT NOT NULL DEFAULT '[]'
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS checklist (
        id TEXT PRIMARY KEY,
        phase TEXT NOT NULL,
        title TEXT NOT NULL,
        owner TEXT NOT NULL DEFAULT 'Ambos',
        priority TEXT NOT NULL DEFAULT 'media',
        done INTEGER NOT NULL DEFAULT 0,
        due_date TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT ''
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS expenses (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        vendor TEXT NOT NULL,
        concept TEXT NOT NULL,
        estimated REAL NOT NULL DEFAULT 0,
        actual REAL NOT NULL DEFAULT 0,
        per_guest INTEGER NOT NULL DEFAULT 1,
        notes TEXT NOT NULL DEFAULT ''
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY,
        expense_id TEXT NOT NULL,
        date TEXT NOT NULL,
        amount REAL NOT NULL DEFAULT 0,
        method TEXT NOT NULL DEFAULT 'Transferencia',
        status TEXT NOT NULL DEFAULT 'pagado',
        ref TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT ''
    )
    """,
]


def _encode_turso_arg(value: Any) -> dict[str, Any]:
    if value is None:
        return {"type": "null"}
    if isinstance(value, bool):
        return {"type": "integer", "value": "1" if value else "0"}
    if isinstance(value, int):
        return {"type": "integer", "value": str(value)}
    if isinstance(value, float):
        return {"type": "float", "value": value}
    return {"type": "text", "value": str(value)}


def _decode_turso_cell(cell: dict[str, Any]) -> Any:
    ctype = cell.get("type")
    if ctype == "null":
        return None
    if ctype == "integer":
        return int(cell["value"])
    if ctype == "float":
        return float(cell["value"])
    return cell.get("value")


class Database:
    """Dual SQLite adapter: local sqlite3 file or Turso cloud SQLite via HTTP pipeline API."""

    def __init__(self) -> None:
        self._initialized = False

    @property
    def mode(self) -> str:
        if config.USE_TURSO:
            return "turso"
        if config.IS_EPHEMERAL_DB:
            return "sqlite-ephemeral"
        return "sqlite-local"

    def _turso_pipeline_url(self) -> str:
        url = config.TURSO_DATABASE_URL.rstrip("/")
        if url.startswith("libsql://"):
            url = "https://" + url[len("libsql://"):]
        return f"{url}/v2/pipeline"

    def _turso_exec_batch(self, statements: list[tuple[str, list[Any]]]) -> list[list[dict[str, Any]]]:
        requests_payload: list[dict[str, Any]] = []
        for sql, params in statements:
            stmt: dict[str, Any] = {"sql": sql}
            if params:
                stmt["args"] = [_encode_turso_arg(p) for p in params]
            requests_payload.append({"type": "execute", "stmt": stmt})
        requests_payload.append({"type": "close"})

        req = urllib.request.Request(
            self._turso_pipeline_url(),
            data=json.dumps({"requests": requests_payload}).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {config.TURSO_AUTH_TOKEN}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                body = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="ignore")
            raise RuntimeError(f"Error de Turso HTTP {exc.code}: {detail}") from exc

        results: list[list[dict[str, Any]]] = []
        for item in body.get("results", []):
            if item.get("type") == "error":
                raise RuntimeError(f"Error SQL en Turso: {item.get('error')}")
            resp_obj = item.get("response", {})
            if resp_obj.get("type") != "execute":
                continue
            exec_res = resp_obj.get("result", {})
            cols = [c["name"] for c in exec_res.get("cols", [])]
            rows = []
            for raw_row in exec_res.get("rows", []):
                rows.append({cols[i]: _decode_turso_cell(raw_row[i]) for i in range(len(cols))})
            results.append(rows)
        return results

    def _sqlite_connect(self) -> sqlite3.Connection:
        path = Path(config.SQLITE_PATH)
        path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(path), timeout=10)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        return conn

    def execute_batch(self, statements: list[tuple[str, list[Any]]]) -> list[list[dict[str, Any]]]:
        if config.USE_TURSO:
            return self._turso_exec_batch(statements)
        conn = self._sqlite_connect()
        try:
            results: list[list[dict[str, Any]]] = []
            with conn:
                for sql, params in statements:
                    cur = conn.execute(sql, params)
                    if cur.description:
                        results.append([dict(r) for r in cur.fetchall()])
                    else:
                        results.append([])
            return results
        finally:
            conn.close()

    def execute(self, sql: str, params: list[Any] | None = None) -> list[dict[str, Any]]:
        return self.execute_batch([(sql, params or [])])[0]

    def ensure_initialized(self) -> None:
        if self._initialized:
            return
        self.execute_batch([(stmt, []) for stmt in SCHEMA_STATEMENTS])

        # Safe column migration for existing SQLite / Turso databases
        cols_rows = self.execute("PRAGMA table_info(guests)")
        existing_cols = {r.get("name") for r in cols_rows}
        alter_stmts: list[tuple[str, list[Any]]] = []
        for col, ddl in [
            ("origin", "TEXT NOT NULL DEFAULT ''"),
            ("phase", "TEXT NOT NULL DEFAULT '150'"),
            ("city", "TEXT NOT NULL DEFAULT ''"),
            ("relation", "TEXT NOT NULL DEFAULT ''"),
        ]:
            if col not in existing_cols:
                alter_stmts.append((f"ALTER TABLE guests ADD COLUMN {col} {ddl}", []))
        exp_cols_rows = self.execute("PRAGMA table_info(expenses)")
        exp_existing_cols = {r.get("name") for r in exp_cols_rows}
        if "per_guest" not in exp_existing_cols:
            alter_stmts.append(("ALTER TABLE expenses ADD COLUMN per_guest INTEGER NOT NULL DEFAULT 1", []))
        tl_cols_rows = self.execute("PRAGMA table_info(timeline)")
        tl_existing_cols = {r.get("name") for r in tl_cols_rows}
        if "item_type" not in tl_existing_cols:
            alter_stmts.append(("ALTER TABLE timeline ADD COLUMN item_type TEXT NOT NULL DEFAULT 'moment'", []))
        if "submoments" not in tl_existing_cols:
            alter_stmts.append(("ALTER TABLE timeline ADD COLUMN submoments TEXT NOT NULL DEFAULT '[]'", []))
        if alter_stmts:
            self.execute_batch(alter_stmts)

        existing = self.execute("SELECT id FROM settings WHERE id = 1")
        if not existing:
            s = seed.DEFAULT_SETTINGS
            stmts: list[tuple[str, list[Any]]] = [
                (
                    """INSERT OR IGNORE INTO settings
                       (id, couple, date, time, venue, currency, estimated_guests, budget_total, room_width, room_height, notes)
                       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    [
                        s["couple"], s["date"], s["time"], s["venue"], s["currency"],
                        s["estimatedGuests"], s["budgetTotal"], s["roomWidth"], s["roomHeight"], s["notes"],
                    ],
                )
            ]
            for t in seed.DEFAULT_TABLES:
                stmts.append((
                    "INSERT OR IGNORE INTO tables_layout (id, name, shape, capacity, x, y, decor) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    [t["id"], t["name"], t["shape"], t["capacity"], t["x"], t["y"], t["decor"]],
                ))
            for f in seed.DEFAULT_FIXTURES:
                stmts.append((
                    "INSERT OR IGNORE INTO fixtures (id, type, label, x, y, w, h) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    [f["id"], f["type"], f["label"], f["x"], f["y"], f["w"], f["h"]],
                ))
            self.execute_batch(stmts)

        # Auto-load the 168-guest initial list once if guests table is empty
        meta_row = self.execute("SELECT value FROM app_meta WHERE key = 'initial_guests_loaded'")
        if not meta_row:
            cnt_row = self.execute("SELECT COUNT(*) AS cnt FROM guests")
            cnt = int((cnt_row[0].get("cnt") if cnt_row else 0) or 0)
            seed_file = Path(__file__).resolve().parent / "guests_seed.json"
            guest_stmts: list[tuple[str, list[Any]]] = []
            if cnt == 0 and seed_file.exists():
                initial_guests = json.loads(seed_file.read_text(encoding="utf-8"))
                for g in initial_guests:
                    guest_stmts.append((
                        """INSERT OR IGNORE INTO guests
                           (id, name, party_size, grp, origin, phase, city, relation, rsvp, diet, phone, notes, table_id)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                        [
                            g["id"], g["name"], int(g.get("partySize", 1)), g.get("group", "Amigos"),
                            g.get("origin", ""), g.get("phase", "150"), g.get("city", ""), g.get("relation", ""),
                            g.get("rsvp", "pendiente"), g.get("diet", "Estándar"), g.get("phone", ""),
                            g.get("notes", ""), g.get("tableId"),
                        ],
                    ))
            guest_stmts.append(("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('initial_guests_loaded', '1')", []))
            self.execute_batch(guest_stmts)

        # One-time migration: update wedding date 2027-03-19 -> 2027-03-20
        if not self.execute("SELECT value FROM app_meta WHERE key = 'date_fix_2027_03_20'"):
            self.execute_batch([
                ("UPDATE settings SET date = '2027-03-20' WHERE id = 1 AND date = '2027-03-19'", []),
                ("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('date_fix_2027_03_20', '1')", []),
            ])

        # One-time migration: homogenize all existing guest names & cities to UPPERCASE
        if not self.execute("SELECT value FROM app_meta WHERE key = 'guests_uppercase_v1'"):
            rows = self.execute("SELECT id, name, city, origin FROM guests")
            up_stmts: list[tuple[str, list[Any]]] = []
            for r in rows:
                n_up = " ".join((r.get("name") or "").split()).upper()
                c_up = " ".join((r.get("city") or "").split()).upper()
                o_up = " ".join((r.get("origin") or "").split()).upper()
                if n_up != r.get("name") or c_up != (r.get("city") or "") or o_up != (r.get("origin") or ""):
                    up_stmts.append(("UPDATE guests SET name=?, city=?, origin=? WHERE id=?", [n_up, c_up, o_up, r["id"]]))
            up_stmts.append(("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('guests_uppercase_v1', '1')", []))
            self.execute_batch(up_stmts)

        self._initialized = True

    def get_full_state(self) -> dict[str, Any]:
        self.ensure_initialized()
        s_rows, g_rows, t_rows, f_rows, tm_rows, ck_rows, e_rows, p_rows = self.execute_batch([
            ("SELECT * FROM settings WHERE id = 1", []),
            ("SELECT * FROM guests ORDER BY rowid ASC", []),
            ("SELECT * FROM tables_layout ORDER BY rowid ASC", []),
            ("SELECT * FROM fixtures ORDER BY rowid ASC", []),
            ("SELECT * FROM timeline ORDER BY time ASC, rowid ASC", []),
            ("SELECT * FROM checklist ORDER BY rowid ASC", []),
            ("SELECT * FROM expenses ORDER BY rowid ASC", []),
            ("SELECT * FROM payments ORDER BY date DESC, rowid DESC", []),
        ])
        s = s_rows[0] if s_rows else seed.DEFAULT_SETTINGS
        return {
            "settings": {
                "couple": s.get("couple", seed.DEFAULT_SETTINGS["couple"]),
                "date": s.get("date", seed.DEFAULT_SETTINGS["date"]),
                "time": s.get("time", seed.DEFAULT_SETTINGS["time"]),
                "venue": s.get("venue", seed.DEFAULT_SETTINGS["venue"]),
                "currency": s.get("currency", "COP"),
                "estimatedGuests": int(s.get("estimated_guests", 120) or 120),
                "budgetTotal": float(s.get("budget_total", 0) or 0),
                "roomWidth": float(s.get("room_width", seed.ROOM_WIDTH) or seed.ROOM_WIDTH),
                "roomHeight": float(s.get("room_height", seed.ROOM_HEIGHT) or seed.ROOM_HEIGHT),
                "notes": s.get("notes", ""),
            },
            "guests": [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "partySize": int(r["party_size"] or 1),
                    "group": r["grp"],
                    "origin": r.get("origin") or "",
                    "phase": r.get("phase") or "150",
                    "city": r.get("city") or "",
                    "relation": r.get("relation") or "",
                    "rsvp": r["rsvp"],
                    "diet": r["diet"],
                    "phone": r.get("phone") or "",
                    "notes": r.get("notes") or "",
                    "tableId": r.get("table_id") or None,
                }
                for r in g_rows
            ],
            "tables": [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "shape": r["shape"],
                    "capacity": int(r["capacity"] or 10),
                    "x": float(r["x"]),
                    "y": float(r["y"]),
                    "decor": r.get("decor") or "",
                }
                for r in t_rows
            ],
            "fixtures": [
                {
                    "id": r["id"],
                    "type": r["type"],
                    "label": r["label"],
                    "x": float(r["x"]),
                    "y": float(r["y"]),
                    "w": float(r["w"]),
                    "h": float(r["h"]),
                }
                for r in f_rows
            ],
            "timeline": [
                {
                    "id": r["id"],
                    "time": r["time"],
                    "duration": int(r["duration"] or 30),
                    "title": r["title"],
                    "category": r["category"],
                    "itemType": r.get("item_type") or "moment",
                    "owner": r.get("owner") or "",
                    "location": r.get("location") or "",
                    "notes": r.get("notes") or "",
                    "submoments": json.loads(r.get("submoments") or "[]") if isinstance(r.get("submoments"), str) else (r.get("submoments") or []),
                }
                for r in tm_rows
            ],
            "checklist": [
                {
                    "id": r["id"],
                    "phase": r["phase"],
                    "title": r["title"],
                    "owner": r.get("owner") or "Ambos",
                    "priority": r.get("priority") or "media",
                    "done": bool(r.get("done")),
                    "dueDate": r.get("due_date") or "",
                    "notes": r.get("notes") or "",
                }
                for r in ck_rows
            ],
            "expenses": [
                {
                    "id": r["id"],
                    "category": r["category"],
                    "vendor": r["vendor"],
                    "concept": r["concept"],
                    "estimated": float(r.get("estimated") or 0),
                    "actual": float(r.get("actual") or 0),
                    "perGuest": bool(r.get("per_guest", 1)),
                    "notes": r.get("notes") or "",
                }
                for r in e_rows
            ],
            "payments": [
                {
                    "id": r["id"],
                    "expenseId": r["expense_id"],
                    "date": r["date"],
                    "amount": float(r.get("amount") or 0),
                    "method": r.get("method") or "Transferencia",
                    "status": r.get("status") or "pagado",
                    "ref": r.get("ref") or "",
                    "notes": r.get("notes") or "",
                }
                for r in p_rows
            ],
            "meta": {
                "dbMode": self.mode,
                "ephemeralWarning": config.IS_EPHEMERAL_DB,
                "authEnabled": bool(config.WEDDING_PIN),
            },
        }


db = Database()
