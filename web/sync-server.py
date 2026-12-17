#!/usr/bin/env python3
"""X说 data sync service.

Stores one backup payload per sync code on disk. The code itself is
never stored: the filename is sha256(normalized code), so the data
directory cannot be enumerated back into codes and knowing a filename
does not grant access (every request must present the code).

API (behind nginx /sync, HTTPS):
  GET  /            header X-Sync-Code -> {updatedAt, payload} | 404
  PUT  /            header X-Sync-Code, body {baseUpdatedAt, force, payload}
                    -> {updatedAt} | 409 {updatedAt} when the cloud copy
                    changed since baseUpdatedAt and force is not set.
"""
import hashlib
import json
import os
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DATA_DIR = os.environ.get("XIA_SYNC_DIR", "/var/lib/xia-shuo-sync")
PORT = int(os.environ.get("XIA_SYNC_PORT", "18100"))
MAX_BODY = 10 * 1024 * 1024
CODE_RE = re.compile(r"^[A-Za-z0-9]{8,64}$")
LOCK = threading.Lock()
# Anti-guessing: user-chosen codes can be short, so throttle failed
# lookups per client IP (401 bad format / 404 unknown code). Normal
# use (existing code, occasional typo) stays far below the limit.
FAIL_LIMIT = 30
FAIL_WINDOW = 600
_failures = {}  # ip -> [timestamps]


def client_ip(handler):
    # Behind nginx on loopback; trust its forwarded headers only then.
    if handler.client_address[0] in ("127.0.0.1", "::1"):
        fwd = handler.headers.get("X-Real-IP") or handler.headers.get("X-Forwarded-For", "")
        if fwd:
            return fwd.split(",")[0].strip()
    return handler.client_address[0]


def rate_limited(ip):
    now = time.time()
    with LOCK:
        hits = [t for t in _failures.get(ip, []) if now - t < FAIL_WINDOW]
        _failures[ip] = hits
        return len(hits) >= FAIL_LIMIT


def note_failure(ip):
    with LOCK:
        _failures.setdefault(ip, []).append(time.time())


def normalize(code):
    return re.sub(r"[^A-Za-z0-9]", "", code or "").upper()


def path_for(code):
    digest = hashlib.sha256(normalize(code).encode()).hexdigest()
    return os.path.join(DATA_DIR, digest + ".json")


def read_record(code):
    try:
        with open(path_for(code), "r", encoding="utf-8") as f:
            rec = json.load(f)
        if isinstance(rec, dict) and "updatedAt" in rec and "payload" in rec:
            return rec
    except (OSError, ValueError):
        pass
    return None


class Handler(BaseHTTPRequestHandler):
    server_version = "xia-sync/1"

    def log_message(self, *args):  # keep journal quiet, no codes in logs
        pass

    def send_json(self, status, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        # Sidebar space calls /sync cross-origin; code is a bearer
        # header (no cookies), so wildcard origin is safe here.
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def valid_code(self):
        code = normalize(self.headers.get("X-Sync-Code", ""))
        return code if CODE_RE.match(code) else None

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, PUT, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "X-Sync-Code, Content-Type")
        self.send_header("Access-Control-Max-Age", "86400")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        ip = client_ip(self)
        if rate_limited(ip):
            return self.send_json(429, {"error": "too many tries, wait a bit"})
        code = self.valid_code()
        if not code:
            note_failure(ip)
            return self.send_json(401, {"error": "bad sync code"})
        rec = read_record(code)
        if not rec:
            note_failure(ip)
            return self.send_json(404, {"error": "no cloud data"})
        self.send_json(200, rec)

    def do_PUT(self):
        ip = client_ip(self)
        if rate_limited(ip):
            return self.send_json(429, {"error": "too many tries, wait a bit"})
        code = self.valid_code()
        if not code:
            note_failure(ip)
            return self.send_json(401, {"error": "bad sync code"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY:
            return self.send_json(413, {"error": "bad size"})
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return self.send_json(400, {"error": "bad json"})
        payload = body.get("payload") if isinstance(body, dict) else None
        if not isinstance(payload, dict) or payload.get("type") != "xia-shuo-backup":
            return self.send_json(400, {"error": "bad payload"})
        base = body.get("baseUpdatedAt") or 0
        force = bool(body.get("force"))
        with LOCK:
            existing = read_record(code)
            if existing and not force and int(existing["updatedAt"]) != int(base or 0):
                return self.send_json(409, {"error": "conflict",
                                            "updatedAt": existing["updatedAt"]})
            rec = {"updatedAt": int(time.time() * 1000), "payload": payload}
            os.makedirs(DATA_DIR, exist_ok=True)
            tmp = path_for(code) + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(rec, f, ensure_ascii=False)
            os.chmod(tmp, 0o600)
            os.replace(tmp, path_for(code))
        self.send_json(200, {"updatedAt": rec["updatedAt"]})


if __name__ == "__main__":
    os.makedirs(DATA_DIR, exist_ok=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
