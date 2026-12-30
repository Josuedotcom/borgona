import hashlib
import hmac
import json
import secrets
import time
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from app import config, seed
from app.db import db
from app.schemas import (
    ChecklistIn,
    ExpenseIn,
    FixtureIn,
    GuestIn,
    ImportPayload,
    LoginIn,
    PaymentIn,
    SettingsIn,
    TableIn,
    TimelineBulkIn,
    TimelineIn,
)

app = FastAPI(title="Boda Josué & Sara — Organizador", version="0.1.0")


def _new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(5)}"


def _sign_token(expires_at: int) -> str:
    payload = f"ok.{expires_at}"
    sig = hmac.new(config.SESSION_SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return f"{payload}.{sig}"


def _verify_token(token: str | None) -> bool:
    if not token:
        return False
    parts = token.split(".")
    if len(parts) != 3 or parts[0] != "ok":
        return False
    try:
        expires_at = int(parts[1])
    except ValueError:
        return False
    if expires_at < int(time.time()):
        return False
    expected = _sign_token(expires_at)
    return hmac.compare_digest(token, expected)


def require_auth(request: Request) -> None:
    if not config.WEDDING_PIN:
        return
    token = request.cookies.get(config.COOKIE_NAME)
    if not _verify_token(token):
        raise HTTPException(status_code=401, detail="PIN requerido para acceder al organizador.")


# ---------- Health & Auth ----------
@app.get("/api/health")
def health() -> dict[str, Any]:
    db.ensure_initialized()
    return {
        "ok": True,
        "dbMode": db.mode,
        "ephemeralWarning": config.IS_EPHEMERAL_DB,
        "authEnabled": bool(config.WEDDING_PIN),
    }


@app.get("/api/auth/status")
def auth_status(request: Request) -> dict[str, Any]:
    enabled = bool(config.WEDDING_PIN)
    authenticated = (not enabled) or _verify_token(request.cookies.get(config.COOKIE_NAME))
    return {"authEnabled": enabled, "authenticated": authenticated}


@app.post("/api/auth/login")
def login(payload: LoginIn, response: Response) -> dict[str, Any]:
    if not config.WEDDING_PIN:
        return {"ok": True, "authenticated": True}
    if not hmac.compare_digest(payload.pin.strip(), config.WEDDING_PIN):
        raise HTTPException(status_code=401, detail="PIN incorrecto. Inténtalo de nuevo.")
    expires_at = int(time.time()) + config.SESSION_MAX_AGE
    response.set_cookie(
        key=config.COOKIE_NAME,
        value=_sign_token(expires_at),
        max_age=config.SESSION_MAX_AGE,
        httponly=True,
        samesite="lax",
        secure=config.IS_VERCEL,
    )
    return {"ok": True, "authenticated": True}


@app.post("/api/auth/logout")
def logout(response: Response) -> dict[str, Any]:
    response.delete_cookie(config.COOKIE_NAME)
    return {"ok": True}


# ---------- Full state ----------
@app.get("/api/state", dependencies=[Depends(require_auth)])
def get_state() -> dict[str, Any]:
    return db.get_full_state()


@app.get("/api/export", dependencies=[Depends(require_auth)])
def export_backup() -> JSONResponse:
    data = db.get_full_state()
    data.pop("meta", None)
    return JSONResponse(
        content=data,
        headers={"Content-Disposition": 'attachment; filename="boda-josue-sara-respaldo.json"'},
    )


@app.post("/api/import", dependencies=[Depends(require_auth)])
def import_backup(payload: ImportPayload) -> dict[str, Any]:
    db.ensure_initialized()
    s = payload.settings
    stmts: list[tuple[str, list[Any]]] = [
        ("DELETE FROM payments", []),
        ("DELETE FROM expenses", []),
        ("DELETE FROM checklist", []),
        ("DELETE FROM timeline", []),
        ("DELETE FROM guests", []),
        ("DELETE FROM fixtures", []),
        ("DELETE FROM tables_layout", []),
        (
            """UPDATE settings SET couple=?, date=?, time=?, venue=?, currency=?,
               estimated_guests=?, budget_total=?, room_width=?, room_height=?, notes=? WHERE id = 1""",
            [
                str(s.get("couple", "Josué & Sara")).strip(),
                str(s.get("date", "2027-03-19")),
                str(s.get("time", "16:00")),
                str(s.get("venue", "")),
                str(s.get("currency", "COP")),
                int(s.get("estimatedGuests", 120) or 120),
                float(s.get("budgetTotal", 0) or 0),
                float(s.get("roomWidth", seed.ROOM_WIDTH) or seed.ROOM_WIDTH),
                float(s.get("roomHeight", seed.ROOM_HEIGHT) or seed.ROOM_HEIGHT),
                str(s.get("notes", "")),
            ],
        ),
    ]
    for t in payload.tables:
        stmts.append((
            "INSERT INTO tables_layout (id, name, shape, capacity, x, y, decor) VALUES (?, ?, ?, ?, ?, ?, ?)",
            [t.get("id") or _new_id("t"), t["name"], t.get("shape", "round"), int(t.get("capacity", 10)), float(t.get("x", 10)), float(t.get("y", 8)), t.get("decor", "")],
        ))
    for f in payload.fixtures:
        stmts.append((
            "INSERT INTO fixtures (id, type, label, x, y, w, h) VALUES (?, ?, ?, ?, ?, ?, ?)",
            [f.get("id") or _new_id("f"), f.get("type", "dancefloor"), f["label"], float(f.get("x", 10)), float(f.get("y", 8)), float(f.get("w", 3)), float(f.get("h", 2))],
        ))
    for g in payload.guests:
        stmts.append((
            "INSERT INTO guests (id, name, party_size, grp, origin, phase, city, relation, rsvp, diet, phone, notes, table_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                g.get("id") or _new_id("g"),
                " ".join(str(g["name"]).split()).upper(),
                int(g.get("partySize", 1)),
                g.get("group", "Amigos"),
                " ".join(str(g.get("origin", "")).split()).upper(),
                g.get("phase", "150"),
                " ".join(str(g.get("city", "")).split()).upper(),
                g.get("relation", ""),
                g.get("rsvp", "pendiente"),
                g.get("diet", "Estándar"),
                g.get("phone", ""),
                g.get("notes", ""),
                g.get("tableId") or None,
            ],
        ))
    for tm in payload.timeline:
        stmts.append((
            "INSERT INTO timeline (id, time, duration, title, category, item_type, owner, location, notes, submoments) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [tm.get("id") or _new_id("tm"), tm["time"], int(tm.get("duration", 30)), tm["title"], tm.get("category", "Recepción"), tm.get("itemType", "moment"), tm.get("owner", ""), tm.get("location", ""), tm.get("notes", ""), json.dumps(tm.get("submoments") or [], ensure_ascii=False)],
        ))
    for ck in payload.checklist:
        stmts.append((
            "INSERT INTO checklist (id, phase, title, owner, priority, done, due_date, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            [ck.get("id") or _new_id("ck"), ck.get("phase", "3-5 meses"), ck["title"], ck.get("owner", "Ambos"), ck.get("priority", "media"), 1 if ck.get("done") else 0, ck.get("dueDate", ""), ck.get("notes", "")],
        ))
    for e in payload.expenses:
        stmts.append((
            "INSERT INTO expenses (id, category, vendor, concept, estimated, actual, per_guest, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            [e.get("id") or _new_id("e"), e.get("category", "Otros"), e["vendor"], e["concept"], float(e.get("estimated", 0)), float(e.get("actual", 0)), 1 if e.get("perGuest", True) else 0, e.get("notes", "")],
        ))
    for p in payload.payments:
        stmts.append((
            "INSERT INTO payments (id, expense_id, date, amount, method, status, ref, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            [p.get("id") or _new_id("p"), p["expenseId"], p["date"], float(p.get("amount", 0)), p.get("method", "Transferencia"), p.get("status", "pagado"), p.get("ref", ""), p.get("notes", "")],
        ))
    db.execute_batch(stmts)
    return db.get_full_state()


# ---------- Settings ----------
@app.put("/api/settings", dependencies=[Depends(require_auth)])
def update_settings(data: SettingsIn) -> dict[str, Any]:
    db.ensure_initialized()
    db.execute(
        """UPDATE settings SET couple=?, date=?, time=?, venue=?, currency=?,
           estimated_guests=?, budget_total=?, room_width=?, room_height=?, notes=? WHERE id = 1""",
        [
            data.couple.strip(), data.date, data.time, data.venue.strip(), data.currency,
            data.estimatedGuests, data.budgetTotal, data.roomWidth, data.roomHeight, data.notes.strip(),
        ],
    )
    return {"ok": True, "settings": data.model_dump()}


# ---------- Guests ----------
@app.post("/api/guests", dependencies=[Depends(require_auth)])
def create_guest(data: GuestIn) -> dict[str, Any]:
    db.ensure_initialized()
    gid = _new_id("g")
    table_id = None if data.rsvp == "declinado" else (data.tableId or None)
    name_up = " ".join(data.name.split()).upper()
    origin_up = " ".join(data.origin.split()).upper()
    city_up = " ".join(data.city.split()).upper()
    phase_clean = data.phase.strip() or "150"
    db.execute(
        "INSERT INTO guests (id, name, party_size, grp, origin, phase, city, relation, rsvp, diet, phone, notes, table_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [gid, name_up, data.partySize, data.group, origin_up, phase_clean, city_up, data.relation.strip(), data.rsvp, data.diet, data.phone.strip(), data.notes.strip(), table_id],
    )
    return {
        "id": gid,
        **data.model_dump(),
        "name": name_up,
        "origin": origin_up,
        "city": city_up,
        "phase": phase_clean,
        "tableId": table_id,
    }


@app.put("/api/guests/{guest_id}", dependencies=[Depends(require_auth)])
def update_guest(guest_id: str, data: GuestIn) -> dict[str, Any]:
    db.ensure_initialized()
    table_id = None if data.rsvp == "declinado" else (data.tableId or None)
    name_up = " ".join(data.name.split()).upper()
    origin_up = " ".join(data.origin.split()).upper()
    city_up = " ".join(data.city.split()).upper()
    phase_clean = data.phase.strip() or "150"
    db.execute(
        """UPDATE guests SET name=?, party_size=?, grp=?, origin=?, phase=?, city=?, relation=?, rsvp=?, diet=?, phone=?, notes=?, table_id=?
           WHERE id=?""",
        [name_up, data.partySize, data.group, origin_up, phase_clean, city_up, data.relation.strip(), data.rsvp, data.diet, data.phone.strip(), data.notes.strip(), table_id, guest_id],
    )
    return {
        "id": guest_id,
        **data.model_dump(),
        "name": name_up,
        "origin": origin_up,
        "city": city_up,
        "phase": phase_clean,
        "tableId": table_id,
    }


@app.delete("/api/guests/{guest_id}", dependencies=[Depends(require_auth)])
def delete_guest(guest_id: str) -> dict[str, Any]:
    db.ensure_initialized()
    db.execute("DELETE FROM guests WHERE id=?", [guest_id])
    return {"ok": True}


# ---------- Tables ----------
@app.post("/api/tables", dependencies=[Depends(require_auth)])
def create_table(data: TableIn) -> dict[str, Any]:
    db.ensure_initialized()
    tid = _new_id("t")
    db.execute(
        "INSERT INTO tables_layout (id, name, shape, capacity, x, y, decor) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [tid, data.name.strip(), data.shape, data.capacity, data.x, data.y, data.decor.strip()],
    )
    return {"id": tid, **data.model_dump()}


@app.put("/api/tables/{table_id}", dependencies=[Depends(require_auth)])
def update_table(table_id: str, data: TableIn) -> dict[str, Any]:
    db.ensure_initialized()
    db.execute(
        "UPDATE tables_layout SET name=?, shape=?, capacity=?, x=?, y=?, decor=? WHERE id=?",
        [data.name.strip(), data.shape, data.capacity, data.x, data.y, data.decor.strip(), table_id],
    )
    return {"id": table_id, **data.model_dump()}


@app.delete("/api/tables/{table_id}", dependencies=[Depends(require_auth)])
def delete_table(table_id: str) -> dict[str, Any]:
    db.ensure_initialized()
    db.execute_batch([
        ("UPDATE guests SET table_id=NULL WHERE table_id=?", [table_id]),
        ("DELETE FROM tables_layout WHERE id=?", [table_id]),
    ])
    return {"ok": True}


# ---------- Fixtures ----------
@app.put("/api/fixtures/{fixture_id}", dependencies=[Depends(require_auth)])
def update_fixture(fixture_id: str, data: FixtureIn) -> dict[str, Any]:
    db.ensure_initialized()
    db.execute(
        "UPDATE fixtures SET type=?, label=?, x=?, y=?, w=?, h=? WHERE id=?",
        [data.type, data.label.strip(), data.x, data.y, data.w, data.h, fixture_id],
    )
    return {"id": fixture_id, **data.model_dump()}


# ---------- Timeline ----------
def _serialize_submoments(subs: list[Any]) -> str:
    cleaned = []
    for i, s in enumerate(subs):
        d = s.model_dump() if hasattr(s, "model_dump") else dict(s)
        if not d.get("id"):
            d["id"] = _new_id(f"sm{i}")
        cleaned.append(d)
    return json.dumps(cleaned, ensure_ascii=False)


@app.post("/api/timeline", dependencies=[Depends(require_auth)])
def create_timeline(data: TimelineIn) -> dict[str, Any]:
    db.ensure_initialized()
    tid = _new_id("tm")
    subs_json = _serialize_submoments(data.submoments)
    db.execute(
        "INSERT INTO timeline (id, time, duration, title, category, item_type, owner, location, notes, submoments) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [tid, data.time, data.duration, data.title.strip(), data.category, data.itemType, data.owner.strip(), data.location.strip(), data.notes.strip(), subs_json],
    )
    return {"id": tid, **data.model_dump(), "submoments": json.loads(subs_json)}


@app.put("/api/timeline/bulk", dependencies=[Depends(require_auth)])
def bulk_update_timeline(payload: TimelineBulkIn) -> dict[str, Any]:
    db.ensure_initialized()
    stmts: list[tuple[str, list[Any]]] = []
    for item in payload.items:
        subs_json = _serialize_submoments(item.submoments)
        stmts.append((
            "UPDATE timeline SET time=?, duration=?, title=?, category=?, item_type=?, owner=?, location=?, notes=?, submoments=? WHERE id=?",
            [item.time, item.duration, item.title.strip(), item.category, item.itemType, item.owner.strip(), item.location.strip(), item.notes.strip(), subs_json, item.id],
        ))
    if stmts:
        db.execute_batch(stmts)
    return {"ok": True, "updated": len(stmts)}


@app.put("/api/timeline/{item_id}", dependencies=[Depends(require_auth)])
def update_timeline(item_id: str, data: TimelineIn) -> dict[str, Any]:
    db.ensure_initialized()
    subs_json = _serialize_submoments(data.submoments)
    db.execute(
        "UPDATE timeline SET time=?, duration=?, title=?, category=?, item_type=?, owner=?, location=?, notes=?, submoments=? WHERE id=?",
        [data.time, data.duration, data.title.strip(), data.category, data.itemType, data.owner.strip(), data.location.strip(), data.notes.strip(), subs_json, item_id],
    )
    return {"id": item_id, **data.model_dump(), "submoments": json.loads(subs_json)}


@app.delete("/api/timeline/{item_id}", dependencies=[Depends(require_auth)])
def delete_timeline(item_id: str) -> dict[str, Any]:
    db.ensure_initialized()
    db.execute("DELETE FROM timeline WHERE id=?", [item_id])
    return {"ok": True}


@app.post("/api/templates/timeline", dependencies=[Depends(require_auth)])
def load_timeline_template() -> dict[str, Any]:
    db.ensure_initialized()
    stmts = [
        (
            "INSERT OR IGNORE INTO timeline (id, time, duration, title, category, item_type, owner, location, notes, submoments) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [t["id"], t["time"], t["duration"], t["title"], t["category"], t.get("itemType", "moment"), t["owner"], t["location"], t["notes"], json.dumps(t.get("submoments", []), ensure_ascii=False)],
        )
        for t in seed.TIMELINE_TEMPLATE
    ]
    db.execute_batch(stmts)
    return {"ok": True}


# ---------- Checklist ----------
@app.post("/api/checklist", dependencies=[Depends(require_auth)])
def create_checklist(data: ChecklistIn) -> dict[str, Any]:
    db.ensure_initialized()
    cid = _new_id("ck")
    db.execute(
        "INSERT INTO checklist (id, phase, title, owner, priority, done, due_date, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [cid, data.phase, data.title.strip(), data.owner.strip(), data.priority, 1 if data.done else 0, data.dueDate, data.notes.strip()],
    )
    return {"id": cid, **data.model_dump()}


@app.put("/api/checklist/{item_id}", dependencies=[Depends(require_auth)])
def update_checklist(item_id: str, data: ChecklistIn) -> dict[str, Any]:
    db.ensure_initialized()
    db.execute(
        "UPDATE checklist SET phase=?, title=?, owner=?, priority=?, done=?, due_date=?, notes=? WHERE id=?",
        [data.phase, data.title.strip(), data.owner.strip(), data.priority, 1 if data.done else 0, data.dueDate, data.notes.strip(), item_id],
    )
    return {"id": item_id, **data.model_dump()}


@app.delete("/api/checklist/{item_id}", dependencies=[Depends(require_auth)])
def delete_checklist(item_id: str) -> dict[str, Any]:
    db.ensure_initialized()
    db.execute("DELETE FROM checklist WHERE id=?", [item_id])
    return {"ok": True}


@app.post("/api/templates/checklist", dependencies=[Depends(require_auth)])
def load_checklist_template() -> dict[str, Any]:
    db.ensure_initialized()
    stmts = [
        (
            "INSERT OR IGNORE INTO checklist (id, phase, title, owner, priority, done, due_date, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            [c["id"], c["phase"], c["title"], c["owner"], c["priority"], 1 if c["done"] else 0, c["dueDate"], c["notes"]],
        )
        for c in seed.CHECKLIST_TEMPLATE
    ]
    db.execute_batch(stmts)
    return {"ok": True}


# ---------- Expenses ----------
@app.post("/api/expenses", dependencies=[Depends(require_auth)])
def create_expense(data: ExpenseIn) -> dict[str, Any]:
    db.ensure_initialized()
    eid = _new_id("e")
    db.execute(
        "INSERT INTO expenses (id, category, vendor, concept, estimated, actual, per_guest, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [eid, data.category, data.vendor.strip(), data.concept.strip(), data.estimated, data.actual, 1 if data.perGuest else 0, data.notes.strip()],
    )
    return {"id": eid, **data.model_dump()}


@app.put("/api/expenses/{expense_id}", dependencies=[Depends(require_auth)])
def update_expense(expense_id: str, data: ExpenseIn) -> dict[str, Any]:
    db.ensure_initialized()
    db.execute(
        "UPDATE expenses SET category=?, vendor=?, concept=?, estimated=?, actual=?, per_guest=?, notes=? WHERE id=?",
        [data.category, data.vendor.strip(), data.concept.strip(), data.estimated, data.actual, 1 if data.perGuest else 0, data.notes.strip(), expense_id],
    )
    return {"id": expense_id, **data.model_dump()}


@app.delete("/api/expenses/{expense_id}", dependencies=[Depends(require_auth)])
def delete_expense(expense_id: str) -> dict[str, Any]:
    db.ensure_initialized()
    db.execute_batch([
        ("DELETE FROM payments WHERE expense_id=?", [expense_id]),
        ("DELETE FROM expenses WHERE id=?", [expense_id]),
    ])
    return {"ok": True}


# ---------- Payments ----------
@app.post("/api/payments", dependencies=[Depends(require_auth)])
def create_payment(data: PaymentIn) -> dict[str, Any]:
    db.ensure_initialized()
    pid = _new_id("p")
    db.execute(
        "INSERT INTO payments (id, expense_id, date, amount, method, status, ref, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [pid, data.expenseId, data.date, data.amount, data.method, data.status, data.ref.strip(), data.notes.strip()],
    )
    return {"id": pid, **data.model_dump()}


@app.put("/api/payments/{payment_id}", dependencies=[Depends(require_auth)])
def update_payment(payment_id: str, data: PaymentIn) -> dict[str, Any]:
    db.ensure_initialized()
    db.execute(
        "UPDATE payments SET expense_id=?, date=?, amount=?, method=?, status=?, ref=?, notes=? WHERE id=?",
        [data.expenseId, data.date, data.amount, data.method, data.status, data.ref.strip(), data.notes.strip(), payment_id],
    )
    return {"id": payment_id, **data.model_dump()}


@app.delete("/api/payments/{payment_id}", dependencies=[Depends(require_auth)])
def delete_payment(payment_id: str) -> dict[str, Any]:
    db.ensure_initialized()
    db.execute("DELETE FROM payments WHERE id=?", [payment_id])
    return {"ok": True}


# ---------- Static frontend ----------
@app.get("/", include_in_schema=False)
def index_html() -> Response:
    index_file = config.PUBLIC_DIR / "index.html"
    if index_file.exists():
        return FileResponse(index_file)
    return RedirectResponse("/index.html")


if config.PUBLIC_DIR.exists():
    app.mount("/", StaticFiles(directory=str(config.PUBLIC_DIR), html=True), name="public")
