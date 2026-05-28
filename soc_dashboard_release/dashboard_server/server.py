#!/usr/bin/env python3
"""Read-only HTTP API + static UI for soc_dashboard.db (stdlib only)."""

from __future__ import annotations

import json
import mimetypes
import sqlite3
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = 8787
ROOT = Path(__file__).resolve().parents[1]
DB_PATH = ROOT / "data" / "soc_dashboard.db"
STATIC_DIR = ROOT / "dashboard_app" / "dist"


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def meta_dict(conn: sqlite3.Connection) -> dict:
    rows = conn.execute("SELECT key, value FROM meta").fetchall()
    out = {r["key"]: r["value"] for r in rows}
    for k in ("feature_names", "class_names", "lam", "min_coverage"):
        if k in out:
            try:
                out[k] = json.loads(out[k])
            except json.JSONDecodeError:
                pass
    return out


BUCKET_MS = {
    "minute": 60_000,
    "hour": 3_600_000,
    "day": 86_400_000,
}
TWO_HOURS_MS = 2 * 3_600_000
SEVEN_DAYS_MS = 7 * 24 * 3_600_000


def resolve_bucket_ms(conn: sqlite3.Connection, bucket_param: str) -> tuple[int, str]:
    if bucket_param in BUCKET_MS:
        label = bucket_param
        return BUCKET_MS[bucket_param], label

    row = conn.execute(
        """
        SELECT MIN(arrival_ts) AS min_ts, MAX(arrival_ts) AS max_ts
        FROM flows
        WHERE arrival_ts IS NOT NULL
        """
    ).fetchone()
    min_ts = row["min_ts"]
    max_ts = row["max_ts"]
    if min_ts is None or max_ts is None:
        return BUCKET_MS["minute"], "minute"

    span = max_ts - min_ts
    if span <= TWO_HOURS_MS:
        return BUCKET_MS["minute"], "minute"
    if span <= SEVEN_DAYS_MS:
        return BUCKET_MS["hour"], "hour"
    return BUCKET_MS["day"], "day"


def flow_to_json(row: sqlite3.Row, shap_rows: list[sqlite3.Row] | None = None) -> dict:
    d = {
        "flow_id": row["flow_id"],
        "arrival_time": row["arrival_time"],
        "arrival_ts": row["arrival_ts"],
        "source_ip": row["source_ip"],
        "destination_ip": row["destination_ip"],
        "triage": row["triage"],
        "model_class": row["model_class"],
        "accepted": bool(row["accepted"]),
        "confidence": row["confidence"],
        "confRange": [row["conf_lo"], row["conf_hi"]],
        "packets_rate": row["packets_rate"],
        "src_port": row["src_port"],
        "dst_port": row["dst_port"],
        "stats": json.loads(row["stats_json"]),
        "clipped_features": json.loads(row["clipped_json"]),
    }
    if shap_rows is not None:
        d["shap_top"] = [
            {
                "name": r["feature_name"],
                "value": r["value"],
                "shap": r["shap"],
            }
            for r in shap_rows
        ]
    return d


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:
        print(f"{self.address_string()} - {fmt % args}")

    def _cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _json(self, code: int, payload: object) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self._cors()
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path.startswith("/api/"):
            self._api(path, qs)
            return

        if STATIC_DIR.exists():
            self._static(path)
        else:
            self._json(
                503,
                {
                    "error": "UI not built. Run: cd dashboard_app && npm install && npm run build"
                },
            )

    def _api(self, path: str, qs: dict) -> None:
        if not DB_PATH.exists():
            self._json(503, {"error": f"Missing database: {DB_PATH}"})
            return

        conn = get_db()
        try:
            if path == "/api/meta":
                self._json(200, meta_dict(conn))
                return

            if path == "/api/summary":
                row = conn.execute("SELECT * FROM summary WHERE id = 1").fetchone()
                self._json(200, dict(row) if row else {})
                return

            if path == "/api/rejections":
                rows = conn.execute(
                    """
                    SELECT class_name, rejection_rate, n_rejected, n_total
                    FROM rejection_by_class
                    ORDER BY rejection_rate DESC
                    """
                ).fetchall()
                self._json(200, [dict(r) for r in rows])
                return

            if path == "/api/global-shap":
                cls = qs.get("class", [""])[0]
                if not cls:
                    classes = conn.execute(
                        "SELECT DISTINCT class_name FROM global_shap ORDER BY class_name"
                    ).fetchall()
                    self._json(200, {"classes": [r[0] for r in classes]})
                    return
                rows = conn.execute(
                    """
                    SELECT feature_name, mean_abs, rank
                    FROM global_shap
                    WHERE class_name = ?
                    ORDER BY rank
                    """,
                    (cls,),
                ).fetchall()
                self._json(
                    200,
                    {
                        "class_name": cls,
                        "features": [
                            {"name": r["feature_name"], "mean_abs": r["mean_abs"]}
                            for r in rows
                        ],
                    },
                )
                return

            if path == "/api/flows/dubious":
                page = max(int(qs.get("page", ["1"])[0]), 1)
                size = min(max(int(qs.get("size", ["50"])[0]), 1), 500)
                offset = (page - 1) * size
                total = conn.execute(
                    "SELECT COUNT(*) FROM flows WHERE accepted = 0"
                ).fetchone()[0]
                rows = conn.execute(
                    """
                    SELECT * FROM flows WHERE accepted = 0
                    ORDER BY arrival_ts
                    LIMIT ? OFFSET ?
                    """,
                    (size, offset),
                ).fetchall()
                self._json(
                    200,
                    {
                        "page": page,
                        "size": size,
                        "total": total,
                        "flows": [flow_to_json(r) for r in rows],
                    },
                )
                return

            if path.startswith("/api/flows/") and path != "/api/flows/":
                fid = urllib.parse.unquote(path[len("/api/flows/") :])
                row = conn.execute(
                    "SELECT * FROM flows WHERE flow_id = ?", (fid,)
                ).fetchone()
                if not row:
                    self._json(404, {"error": "flow not found"})
                    return
                shap = conn.execute(
                    """
                    SELECT * FROM flow_shap_top
                    WHERE flow_id = ?
                    ORDER BY rank
                    """,
                    (fid,),
                ).fetchall()
                self._json(200, flow_to_json(row, shap))
                return

            if path == "/api/flows":
                page = max(int(qs.get("page", ["1"])[0]), 1)
                size = min(max(int(qs.get("size", ["50"])[0]), 1), 500)
                offset = (page - 1) * size
                total = conn.execute("SELECT COUNT(*) FROM flows").fetchone()[0]
                rows = conn.execute(
                    """
                    SELECT * FROM flows
                    ORDER BY arrival_ts
                    LIMIT ? OFFSET ?
                    """,
                    (size, offset),
                ).fetchall()
                self._json(
                    200,
                    {
                        "page": page,
                        "size": size,
                        "total": total,
                        "flows": [flow_to_json(r) for r in rows],
                    },
                )
                return

            if path == "/api/analytics/triage":
                rows = conn.execute(
                    "SELECT triage, COUNT(*) AS n FROM flows GROUP BY triage"
                ).fetchall()
                counts = {"attack": 0, "benign": 0, "dubious": 0}
                for r in rows:
                    t = r["triage"]
                    if t in counts:
                        counts[t] = r["n"]
                total = sum(counts.values())
                self._json(200, {"total": total, "counts": counts})
                return

            if path == "/api/analytics/timeseries":
                bucket_param = qs.get("bucket", ["auto"])[0].lower()
                bucket_ms, bucket_label = resolve_bucket_ms(conn, bucket_param)
                bounds = conn.execute(
                    """
                    SELECT MIN(arrival_ts) AS min_ts, MAX(arrival_ts) AS max_ts
                    FROM flows
                    WHERE arrival_ts IS NOT NULL
                    """
                ).fetchone()
                min_ts = bounds["min_ts"]
                max_ts = bounds["max_ts"]
                if min_ts is None or max_ts is None:
                    self._json(
                        200,
                        {
                            "bucket_ms": bucket_ms,
                            "bucket_label": bucket_label,
                            "min_ts": None,
                            "max_ts": None,
                            "buckets": [],
                        },
                    )
                    return
                rows = conn.execute(
                    """
                    SELECT
                        (arrival_ts / ?) * ? AS bucket_ts,
                        COUNT(*) AS n_flows,
                        SUM(CASE WHEN accepted = 1 THEN 1 ELSE 0 END) AS n_accepted,
                        CAST(SUM(CASE WHEN accepted = 1 THEN 1 ELSE 0 END) AS REAL)
                            / NULLIF(COUNT(*), 0) AS coverage,
                        AVG(packets_rate) AS mean_packets_rate,
                        MAX(packets_rate) AS max_packets_rate,
                        SUM(CASE WHEN triage = 'attack' THEN 1 ELSE 0 END) AS n_attack,
                        SUM(CASE WHEN triage = 'benign' THEN 1 ELSE 0 END) AS n_benign,
                        SUM(CASE WHEN triage = 'dubious' THEN 1 ELSE 0 END) AS n_dubious,
                        COALESCE(SUM(CASE WHEN triage = 'attack' THEN packets_rate ELSE 0 END), 0) AS attack_packets_rate,
                        COALESCE(SUM(CASE WHEN triage = 'benign' THEN packets_rate ELSE 0 END), 0) AS benign_packets_rate,
                        COALESCE(SUM(CASE WHEN triage = 'dubious' THEN packets_rate ELSE 0 END), 0) AS dubious_packets_rate
                    FROM flows
                    WHERE arrival_ts IS NOT NULL
                    GROUP BY bucket_ts
                    ORDER BY bucket_ts
                    """,
                    (bucket_ms, bucket_ms),
                ).fetchall()
                buckets = [
                    {
                        "bucket_ts": r["bucket_ts"],
                        "n_flows": r["n_flows"],
                        "n_accepted": r["n_accepted"],
                        "coverage": (
                            float(r["coverage"])
                            if r["coverage"] is not None
                            else 0.0
                        ),
                        "mean_packets_rate": r["mean_packets_rate"],
                        "max_packets_rate": r["max_packets_rate"],
                        "n_attack": r["n_attack"],
                        "n_benign": r["n_benign"],
                        "n_dubious": r["n_dubious"],
                        "attack_packets_rate": r["attack_packets_rate"],
                        "benign_packets_rate": r["benign_packets_rate"],
                        "dubious_packets_rate": r["dubious_packets_rate"],
                    }
                    for r in rows
                ]
                self._json(
                    200,
                    {
                        "bucket_ms": bucket_ms,
                        "bucket_label": bucket_label,
                        "min_ts": min_ts,
                        "max_ts": max_ts,
                        "buckets": buckets,
                    },
                )
                return

            self._json(404, {"error": "unknown endpoint"})
        finally:
            conn.close()

    def _static(self, path: str) -> None:
        if path == "/" or path == "":
            path = "/index.html"
        file_path = (STATIC_DIR / path.lstrip("/")).resolve()
        if not str(file_path).startswith(str(STATIC_DIR.resolve())):
            self.send_error(403)
            return
        if not file_path.is_file():
            file_path = STATIC_DIR / "index.html"
            if not file_path.is_file():
                self.send_error(404)
                return
        content = file_path.read_bytes()
        ctype = mimetypes.guess_type(str(file_path))[0] or "application/octet-stream"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)


def main() -> None:
    if not DB_PATH.exists():
        print(f"Warning: {DB_PATH} not found. Run notebook Section 9 export first.")
    print(f"Serving API + UI at http://localhost:{PORT}")
    print(f"  Database: {DB_PATH}")
    print(f"  Static:   {STATIC_DIR}")
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    server.serve_forever()


if __name__ == "__main__":
    main()
