"""Read-only comparison of Firebase configuration lookups. No identifiers in output."""
import json
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

PROJECTS = ("microcuotas-e86ba", "formulario-reactjs-f7217", "microcuotas-dev")


def timeline(project, token, end):
    params = {
        "filter": 'metric.type="serviceruntime.googleapis.com/api/request_count" '
                  'AND resource.type="consumed_api" '
                  'AND resource.labels.service="identitytoolkit.googleapis.com"',
        "interval.startTime": (end - timedelta(days=180)).isoformat(),
        "interval.endTime": end.isoformat(),
        "pageSize": 100000,
    }
    events = []
    while True:
        url = ("https://monitoring.googleapis.com/v3/projects/" + project +
               "/timeSeries?" + urllib.parse.urlencode(params))
        req = urllib.request.Request(url, headers={"Authorization": "Bearer " + token})
        with urllib.request.urlopen(req, timeout=60) as response:
            data = json.load(response)
        if data.get("executionErrors") or data.get("unreachable"):
            raise RuntimeError("partial response")
        for series in data.get("timeSeries", []):
            resource = series["resource"]["labels"]
            method = resource.get("method", "").split(".")[-1]
            if method != "GetProjectConfig":
                continue
            status = series["metric"].get("labels", {}).get("response_code")
            for point in series.get("points", []):
                count = int(point["value"]["int64Value"])
                if count:
                    stamp = datetime.fromisoformat(point["interval"]["endTime"].replace("Z", "+00:00"))
                    events.append((stamp, count, status))
        if not data.get("nextPageToken"):
            return sorted(events)
        params["pageToken"] = data["nextPageToken"]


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
    print("Interval end UTC | requests | status | nearby Formulario | nearby production")
    for stamp, count, code in target:
        nearby = [sum(n for t, n, _ in rows if abs((stamp-t).total_seconds()) <= 60)
                  for rows in (historical, current)]
        print(stamp.isoformat(), count, code, *nearby, sep=" | ")
    print("Intervals:", len(target), "Requests:", sum(event[1] for event in target))
    print("Coincidence within 60 seconds does not identify a caller or authorize deletion.")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        sys.exit("Incomplete monitoring query: " + type(error).__name__)
