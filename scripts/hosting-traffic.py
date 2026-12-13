"""Summarize legacy Hosting requests in memory, without exposing request identifiers."""
import json
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request
from collections import Counter
from datetime import datetime, timezone

PROJECT = "formulario-reactjs-f7217"
START = "2026-12-13T18:08:10Z"


def classify(entry):
    request = entry.get("httpRequest", {})
    try:
        url = urllib.parse.urlsplit(request.get("requestUrl", ""))
        path = url.path.lower()
        host = url.hostname
    except ValueError:
        path, host = "", None
    domain = entry.get("resource", {}).get("labels", {}).get("domain_name") or host
    suffix = next((s for s in ("web.app", "firebaseapp.com")
                   if domain == PROJECT + "." + s), "other")
    ua = request.get("userAgent", "").lower()
    if "microcuotas-qa-hosting/" in ua:
        source = "marked-QA"
    elif any(tag in ua for tag in ("bot", "crawler", "spider", "monitor")):
        source = "declared-automation"
    elif any(tag in ua for tag in ("mozilla/", "chrome/", "safari/")):
        source = "browser-like"
    else:
        source = "unknown"
    if path.startswith("/__/auth/"):
        kind = "auth-helper"
    elif path.startswith("/__/firebase/"):
        kind = "firebase-helper"
    elif path.startswith("/api/"):
        kind = "api"
    elif path in ("/", "/index.html", "/robots.txt", "/favicon.ico"):
        kind = path
    elif path.endswith((".js", ".css", ".png", ".ico", ".json", ".psd")):
        kind = "asset"
    else:
        kind = "other"
    stamp = datetime.fromisoformat(entry["timestamp"].replace("Z", "+00:00"))
    status = int(request.get("status", 0))
    return stamp.astimezone(timezone.utc).strftime("%Y-%m-%dT%H"), suffix, source, kind, status


def query(token):
    payload = {
        "resourceNames": ["projects/" + PROJECT],
        "filter": f'timestamp >= "{START}" AND resource.type="firebase_domain"',
        "orderBy": "timestamp desc",
        "pageSize": 1000,
    }
    counts = Counter()
    for _ in range(100):
        req = urllib.request.Request(
            "https://logging.googleapis.com/v2/entries:list", data=json.dumps(payload).encode(),
            headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=60) as response:
            data = json.load(response)
        counts.update(classify(entry) for entry in data.get("entries", []))
        if not data.get("nextPageToken"):
            return counts
        payload["pageToken"] = data["nextPageToken"]
    raise RuntimeError("Too many pages")


if __name__ == "__main__":
    try:
        cli = shutil.which("gcloud.cmd") or shutil.which("gcloud")
        if not cli:
            sys.exit("gcloud required")
        access = subprocess.check_output(
            [cli, "auth", "print-access-token", "--project=" + PROJECT],
            text=True, stderr=subprocess.DEVNULL).strip()
        results = query(access)
        print("UTC hour | domain | agent category | path category | status | count")
        for group, n in sorted(results.items()):
            print(*group, n, sep=" | ")
        print("Total:", sum(results.values()), "Agent categories do not prove identity.")
    except Exception as error:
        sys.exit("Incomplete log query: " + type(error).__name__)
