import importlib

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path, monkeypatch):
    db_file = tmp_path / "test_borgona.db"
    monkeypatch.setenv("SQLITE_PATH", str(db_file))
    monkeypatch.delenv("TURSO_DATABASE_URL", raising=False)
    monkeypatch.delenv("TURSO_AUTH_TOKEN", raising=False)
    monkeypatch.delenv("WEDDING_PIN", raising=False)

    import app.config as cfg
    import app.db as db_mod
    import app.main as main_mod

    importlib.reload(cfg)
    importlib.reload(db_mod)
    importlib.reload(main_mod)

    return TestClient(main_mod.app)


def test_seed_real_wedding_data(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["dbMode"] == "sqlite-local"

    st = client.get("/api/state").json()
    assert st["settings"]["couple"] == "Josué & Sara"
    assert st["settings"]["date"] == "2027-03-20"
    assert "Heliconias" in st["settings"]["venue"]
    assert st["settings"]["estimatedGuests"] == 120
    assert len(st["guests"]) == 168
    assert all(g["name"] == g["name"].upper() for g in st["guests"])
    assert sum(1 for g in st["guests"] if g["phase"] == "120") == 63
    assert sum(1 for g in st["guests"] if g["phase"] == "150") == 105
    eva = [g for g in st["guests"] if g["name"] == "EVA PARTENIDA"]
    assert len(eva) == 1
    assert "Karina Castillo" in eva[0]["notes"]
    assert st["expenses"] == []
    assert st["payments"] == []
    # Mesa Novios (2) + 12 mesas redondas (10) = 122 sillas
    assert sum(t["capacity"] for t in st["tables"]) == 122


def test_crud_flow(client):
    initial_count = len(client.get("/api/state").json()["guests"])

    # Create guest in lowercase and verify normalization + Mesa 1 assignment
    g = client.post(
        "/api/guests",
        json={
            "name": "familia ejemplo",
            "partySize": 3,
            "group": "Familia Novia",
            "origin": "sara",
            "phase": "150",
            "city": "cereté",
            "relation": "Familia",
            "rsvp": "confirmado",
            "diet": "Estándar",
            "phone": "3001234567",
            "notes": "Llegada temprana",
            "tableId": "t1",
        },
    )
    assert g.status_code == 200
    assert g.json()["name"] == "FAMILIA EJEMPLO"
    assert g.json()["city"] == "CERETÉ"
    gid = g.json()["id"]

    # Move guest phase 150 -> 120
    upd = client.put(
        f"/api/guests/{gid}",
        json={
            "name": "Familia Ejemplo",
            "partySize": 3,
            "group": "Familia Novia",
            "origin": "SARA",
            "phase": "120",
            "city": "CERETÉ",
            "relation": "Familia",
            "rsvp": "confirmado",
            "diet": "Estándar",
            "phone": "3001234567",
            "notes": "Llegada temprana",
            "tableId": "t1",
        },
    )
    assert upd.status_code == 200
    assert upd.json()["phase"] == "120"

    # Create individual expense (perGuest=False) and payment
    e = client.post(
        "/api/expenses",
        json={
            "category": "Vestuario",
            "vendor": "Sastrería",
            "concept": "Traje novio",
            "estimated": 2000000,
            "actual": 2000000,
            "perGuest": False,
            "notes": "",
        },
    )
    assert e.status_code == 200
    assert e.json()["perGuest"] is False
    eid = e.json()["id"]

    p = client.post(
        "/api/payments",
        json={
            "expenseId": eid,
            "date": "2027-01-05",
            "amount": 5000000,
            "method": "Bancolombia",
            "status": "pagado",
            "ref": "TRX-1",
            "notes": "Primer abono",
        },
    )
    assert p.status_code == 200

    # Templates (includes submoments & break)
    assert client.post("/api/templates/timeline").status_code == 200
    assert client.post("/api/templates/checklist").status_code == 200

    # Bulk update timeline (magnetic shift)
    tl_list = client.get("/api/state").json()["timeline"]
    ceremony = [x for x in tl_list if x["title"] == "Ceremonia"][0]
    assert len(ceremony["submoments"]) >= 3
    bulk_res = client.put(
        "/api/timeline/bulk",
        json={"items": [{**ceremony, "time": "16:15"}]},
    )
    assert bulk_res.status_code == 200

    st = client.get("/api/state").json()
    assert len(st["guests"]) == initial_count + 1
    created = [x for x in st["guests"] if x["id"] == gid][0]
    assert created["tableId"] == "t1"
    assert created["phase"] == "120"
    assert created["city"] == "CERETÉ"
    assert len(st["expenses"]) == 1
    assert len(st["payments"]) == 1
    assert len(st["timeline"]) > 0
    assert any(x["time"] == "16:15" for x in st["timeline"])
    assert any(x["itemType"] == "break" for x in st["timeline"])
    assert len(st["checklist"]) > 0

    # Delete guest & expense (cascades payments)
    assert client.delete(f"/api/guests/{gid}").status_code == 200
    assert client.delete(f"/api/expenses/{eid}").status_code == 200
    st2 = client.get("/api/state").json()
    assert len(st2["guests"]) == initial_count
    assert st2["expenses"] == []
    assert st2["payments"] == []


def test_pin_auth_gate(tmp_path, monkeypatch):
    monkeypatch.setenv("SQLITE_PATH", str(tmp_path / "auth.db"))
    monkeypatch.setenv("WEDDING_PIN", "1903")
    monkeypatch.delenv("TURSO_DATABASE_URL", raising=False)

    import app.config as cfg
    import app.db as db_mod
    import app.main as main_mod

    importlib.reload(cfg)
    importlib.reload(db_mod)
    importlib.reload(main_mod)

    c = TestClient(main_mod.app)
    assert c.get("/api/state").status_code == 401
    assert c.post("/api/auth/login", json={"pin": "wrong"}).status_code == 401
    assert c.post("/api/auth/login", json={"pin": "1903"}).status_code == 200
    assert c.get("/api/state").status_code == 200
