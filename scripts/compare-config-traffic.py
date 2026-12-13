"""Read-only comparison of Firebase configuration lookups. No identifiers in output."""
from collections import Counter, defaultdict
import json
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

PROJECTS = ("microcuotas-e86ba", "formulario-reactjs-f7217", "microcuotas-dev")


def series_for(project, token, end, metric_filter, days):
    params = {
        "filter": metric_filter,
        "interval.startTime": (end - timedelta(days=days)).isoformat(),
        "interval.endTime": end.isoformat(),
        "pageSize": 100000,
    }
    while True:
        url = ("https://monitoring.googleapis.com/v3/projects/" + project +
               "/timeSeries?" + urllib.parse.urlencode(params))
        req = urllib.request.Request(url, headers={"Authorization": "Bearer " + token})
        with urllib.request.urlopen(req, timeout=60) as response:
            data = json.load(response)
        if data.get("executionErrors") or data.get("unreachable"):
            raise RuntimeError("partial response")
        yield from data.get("timeSeries", [])
        if not data.get("nextPageToken"):
            return
        params["pageToken"] = data["nextPageToken"]


def points(series):
    for point in series.get("points", []):
        count = int(point["value"]["int64Value"])
        if count:
            stamp = datetime.fromisoformat(point["interval"]["endTime"].replace("Z", "+00:00"))
            yield stamp, count


def registered_keys(project, token):
    url = "https://firebase.googleapis.com/v1beta1/projects/" + project + "/webApps"
    req = urllib.request.Request(url, headers={
        "Authorization": "Bearer " + token, "x-goog-user-project": project,
    })
    with urllib.request.urlopen(req, timeout=30) as response:
        payload = json.load(response)
    if payload.get("nextPageToken"):
        raise RuntimeError("Incomplete web app inventory")
    return {app["apiKeyId"] for app in payload.get("apps", []) if app.get("apiKeyId")}


def timeline(project, token, end):
    metric = ('metric.type="serviceruntime.googleapis.com/api/request_count" '
              'AND resource.type="consumed_api" '
              'AND resource.labels.service="identitytoolkit.googleapis.com"')
    keys = registered_keys(project, token)
    events = []
    for series in series_for(project, token, end, metric, 180):
        method = series["resource"]["labels"].get("method", "").split(".")[-1]
        if method == "GetProjectConfig":
            status = series["metric"].get("labels", {}).get("response_code")
            label = series["resource"]["labels"].get("credential_id", "")
            match = label.startswith("apikey:") and label.removeprefix("apikey:") in keys
            events.extend((stamp, count, status, match) for stamp, count in points(series))
    return sorted(events, key=lambda event: event[0])


def hosting(token, end, target):
    metric = 'metric.type="firebasehosting.googleapis.com/network/sent_bytes_count"'
    domains = defaultdict(Counter)
    for series in series_for(PROJECTS[1], token, end, metric, 90):
        name = series["resource"]["labels"]["domain_name"]
        for stamp, size in points(series):
            domains[name][stamp] += size
    print("Hosting: 90 days. Nonzero intervals are not visits.")
    for name, intervals in sorted(domains.items()):
        domain = next((d for d in ("firebaseapp.com", "web.app")
                       if name == PROJECTS[1] + "." + d), "custom")
        freq = Counter(intervals.values())
        nearby = sum(any(abs((t-stamp).total_seconds()) <= 300 for t in intervals)
                     for stamp, *_ in target if end - stamp <= timedelta(days=90))
        print(domain, "days", len({s.date() for s in intervals}),
              "intervals", len(intervals), "bytes", sum(intervals.values()),
              "target intervals within 5 minutes", nearby)
        for size, n in freq.most_common(3):
            if n < 3:
                continue
            dates = sorted({t.date() for t in intervals if intervals[t] == size})
            gaps = Counter((b-a).days for a,b in zip(dates, dates[1:]))
            print("  bytes", size, "intervals", n, "days", len(dates),
                  "gaps in calendar days", sorted(gaps.items()))


def main():
    gcloud = shutil.which("gcloud.cmd") or shutil.which("gcloud")
    if not gcloud:
        raise RuntimeError("gcloud")
    token = subprocess.check_output(
        [gcloud, "auth", "print-access-token", "--project=microcuotas-dev"],
        stderr=subprocess.DEVNULL, text=True,
    ).strip()
    end = datetime.now(timezone.utc)
    target, historical, current = [timeline(p, token, end) for p in PROJECTS]
    print("Interval end UTC | requests | status | web key | nearby Formulario (total, web) | nearby production (total, web)")
    for stamp, count, code, match in target:
        nearby = []
        for rows in (historical, current):
            pairs = [(n, web) for t, n, _, web in rows if abs((stamp-t).total_seconds()) <= 60]
            nearby.append((sum(n for n, _ in pairs), sum(n for n, web in pairs if web)))
        print(stamp.isoformat(), count, code, match, *nearby, sep=" | ")
    print("Intervals:", len(target), "Requests:", sum(event[1] for event in target))
    hosting(token, end, target)
    print("Coincidence within 60 seconds does not identify a caller or authorize deletion.")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        sys.exit("Incomplete monitoring query: " + type(error).__name__)
