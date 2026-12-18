import sqlite3
import unittest

from analytics import analyze


class PandasAnalyticsTests(unittest.TestCase):
    def setUp(self):
        self.connection = sqlite3.connect(":memory:")
        self.connection.execute(
            """
            CREATE TABLE events (
                site_id TEXT,
                session_id TEXT,
                type TEXT,
                path TEXT,
                scroll_pct INTEGER
            )
            """
        )

    def tearDown(self):
        self.connection.close()

    def test_page_metrics_aggregate_sessions_and_ignore_other_sites(self):
        self.connection.executemany(
            "INSERT INTO events VALUES (?, ?, ?, ?, ?)",
            [
                ("site-a", "s1", "pageview", "/home", None),
                ("site-a", "s1", "pageview", "/home", None),
                ("site-a", "s2", "pageview", "/home", None),
                ("site-a", "s1", "click", "/home", None),
                ("site-a", "s1", "scroll", "/home", 80),
                ("site-a", "s2", "scroll", "/home", 40),
                ("site-a", "s3", "pageview", "/home", None),
                ("site-a", "s3", "pageview", "/pricing", None),
                ("site-a", "s3", "click", "/pricing", None),
                ("site-b", "s4", "pageview", "/other", None),
            ],
        )

        pages = analyze(self.connection, "site-a")["pages"]

        self.assertEqual(
            pages,
            [
                {
                    "path": "/home",
                    "views": 4,
                    "visitors": 3,
                    "clicks": 1,
                    "avg_scroll_pct": 40.0,
                    "engagement_rate_pct": 66.7,
                },
                {
                    "path": "/pricing",
                    "views": 1,
                    "visitors": 1,
                    "clicks": 1,
                    "avg_scroll_pct": 0.0,
                    "engagement_rate_pct": 100.0,
                },
            ],
        )

    def test_returns_empty_pages_without_events(self):
        self.assertEqual(analyze(self.connection, "site-a"), {"pages": []})


if __name__ == "__main__":
    unittest.main()
