# BCCC SOC Dashboard (release bundle)

Precomputed operational triage dashboard — **no notebook, dataset, or GPU required**.

## Prerequisites

- **Python 3.10+** (stdlib only for the server)

## Quick start

```bash
cd soc_dashboard_release
python dashboard_server/server.py
```

Open **http://localhost:8787** in your browser.

The server reads `data/soc_dashboard.db` and serves the built UI from `dashboard_app/dist/`.

## Rebuild UI (optional)

If `dashboard_app/dist/` is missing:

```bash
cd dashboard_app
npm install
npm run build
cd ..
python dashboard_server/server.py
```

## Data notes

- Flow **arrival times**, **flow IDs**, and **IP addresses** are **synthetic** (simulated DDoS scenario).
- The UI shows **model predictions only** (no ground-truth labels).
- Database is produced by running Section 9 of the training notebook on the author's machine, or from the repo root: `python scripts/export_dashboard_from_artifacts.py`.
- Abstained flows store **median confidence for the selective class** (the score compared to λ*), not zero.

## API endpoints

| Endpoint | Description |
|----------|-------------|
| `GET /api/meta` | Scenario banner, feature/class lists |
| `GET /api/summary` | Coverage, dubious count, λ* |
| `GET /api/analytics/triage` | Full-dataset triage counts (pie chart) |
| `GET /api/analytics/timeseries?bucket=auto` | Time-bucketed packets rate over all flows |
| `GET /api/flows?page=&size=` | Paginated triage feed (table only) |
| `GET /api/flows/dubious?page=` | Abstained flows |
| `GET /api/flows/{flow_id}` | Drill-down detail + SHAP |
| `GET /api/global-shap?class=` | Global importance |
| `GET /api/rejections` | Rejection rates by predicted class |
