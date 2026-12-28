# Borgoña — Organizador de Boda de Josué & Sara

Aplicación web para organizar la boda de **Josué & Sara**:

- **Fecha:** 19 de marzo de 2027
- **Lugar:** Finca de eventos Heliconias, Cereté, Córdoba
- **Invitados estimados:** 120
- **Paleta:** Olive Green (`#423c23`), Burgundy (`#451414`) y Cream (`#cebea8`)

## Funcionalidades

- **Resumen:** cuenta regresiva, KPIs, paleta/moodboard de referencia, avance general y próximos pagos/tareas.
- **Invitados:** lista completa con puestos por familia/grupo, confirmación RSVP, menú/restricciones, búsqueda, filtros y exportación CSV.
- **Mesas y Asientos:** plano interactivo `26m × 18m` con plantilla base para 120 invitados (Mesa Novios + 12 mesas × 10 = 122 sillas). Arrastra mesas y asigna invitados en vivo.
- **Simulación 3D:** vista 3D interactiva (rotación 360°, inclinación, zoom y presets) sincronizada con las mesas e invitados y tu paleta Olive/Burgundy/Cream.
- **Cronogramas:** itinerario del día de la boda + checklist de preparativos (con botón de *Cargar plantilla base*).
- **Presupuesto y Pagos:** gastos por proveedor/categoría, registro de abonos/pagos programados en **COP**, saldo automático y exportación CSV.

---

## Correr en local con `uv` (SQLite local)

```bash
uv sync
uv run uvicorn app.main:app --reload
```

Abre `http://127.0.0.1:8000`. Los datos se guardan automáticamente en `data/borgona.db` (SQLite).

Para ejecutar las pruebas:

```bash
uv run pytest
```

---

## Desplegar GRATIS 24/7 en Vercel (con SQLite en la nube — Turso)

En Vercel el sistema de archivos es **efímero**, así que para que tanto Josué como Sara puedan editar y ver los cambios 24/7 desde cualquier dispositivo, usa **Turso** (SQLite en la nube con plan gratuito generoso):

1. Crea una cuenta gratis en [turso.tech](https://turso.tech) y crea una base de datos llamada `borgona`.
2. Copia la **Database URL** (`libsql://...`) y genera un **Auth Token**.
3. En Vercel, importa este repositorio `Josuedotcom/borgona` y agrega estas variables en **Settings → Environment Variables**:
   - `TURSO_DATABASE_URL`: tu URL `libsql://...`
   - `TURSO_AUTH_TOKEN`: tu token de Turso
   - `WEDDING_PIN`: (opcional, muy recomendado) el PIN compartido para que solo ustedes dos puedan entrar y editar.
   - `SESSION_SECRET`: cualquier cadena larga aleatoria para firmar la sesión.
4. Haz **Deploy**. Vercel ejecutará automáticamente `/api/index.py` (FastAPI) y servirá el frontend desde `public/`.

> **Tip:** El backend crea las tablas SQLite y la configuración inicial de Josué & Sara automáticamente en la primera carga, y también incluye **Respaldo JSON / Importar** en el encabezado.

---

## Estructura del proyecto

- `api/index.py` — Entrada serverless para Vercel.
- `app/main.py` — API REST en FastAPI + servicio estático en local.
- `app/db.py` — Adaptador dual SQLite (`sqlite3` local o Turso HTTP API en Vercel).
- `app/seed.py` — Datos reales iniciales (Josué & Sara, Finca Heliconias, 120 invitados).
- `public/` — Interfaz HTML/CSS/JS con la paleta Olive Green, Burgundy & Cream y la referencia visual en `public/assets/paleta-referencia.jpg`.
- `tests/test_api.py` — Pruebas automáticas con `pytest`.
