"""Sanitized regression cases. These tests make no network calls."""
import contextlib
import io
import runpy
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

here = Path(__file__).parent
logs = runpy.run_path(str(here / "hosting-traffic.py"))
traffic = runpy.run_path(str(here / "compare-config-traffic.py"))


class Traffic(unittest.TestCase):
    def test_redaction(self):
        for ua, source in [("Microcuotas-QA-Hosting/1.0", "marked-QA"),
                           ("ExampleBot/1", "declared-automation"),
                           ("Mozilla/5.0", "browser-like"), ("", "unknown")]:
            event = {"timestamp": "2026-12-13T19:11:12+01:00",
                     "httpRequest": {"requestUrl": "https://example.invalid/private?token=hidden",
                                     "userAgent": ua, "remoteIp": "192.0.2.1", "status": 200}}
            self.assertEqual(logs["classify"](event),
                             ("2026-12-13T18", "other", source, "other", 200))

    def test_categories(self):
        for path, group in [("/robots.txt", "/robots.txt"), ("/__/auth/handler", "auth-helper"),
                            ("/__/firebase/init.js", "firebase-helper"),
                            ("/api/example", "api"), ("/site.png", "asset")]:
            event = {"timestamp": "2026-12-13T18:11:00Z",
                     "httpRequest": {"requestUrl": "https://" + logs["PROJECT"] + ".web.app" + path}}
            result = logs["classify"](event)
            self.assertEqual((result[1], result[3]), ("web.app", group))

    def test_intervals_are_not_visits(self):
        end = datetime(2026, 12, 13, tzinfo=timezone.utc)
        series = {"resource": {"labels": {"domain_name": logs["PROJECT"] + ".web.app"}},
                  "points": [{"interval": {"endTime": (end-timedelta(days=d)).isoformat()},
                              "value": {"int64Value": "10"}} for d in (0, 5, 10)]}
        output = io.StringIO()
        with patch.dict(traffic["hosting"].__globals__, {"series_for": lambda *args: [series, series]}):
            with contextlib.redirect_stdout(output):
                traffic["hosting"]("unused", end, [(end, 1, 200)])
        self.assertIn("days 3 intervals 3 bytes 60 target intervals within 5 minutes 1", output.getvalue())
        self.assertIn("[(5, 2)]", output.getvalue())


if __name__ == "__main__":
    unittest.main()
