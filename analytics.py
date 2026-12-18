import json
import sqlite3
import sys

import pandas as pd


def analyze(connection, site_id):
    events = pd.read_sql_query(
        """
        SELECT type, path, session_id, scroll_pct
        FROM events
        WHERE site_id = ?
        """,
        connection,
        params=(site_id,),
    )
    if events.empty:
        return {"pages": []}

    events["path"] = events["path"].fillna("/")
    pageviews = events[events["type"] == "pageview"]
    if pageviews.empty:
        return {"pages": []}

    pages = (
        pageviews.groupby("path")
        .agg(views=("session_id", "size"), visitors=("session_id", "nunique"))
        .reset_index()
    )

    clicks = (
        events[events["type"] == "click"]
        .groupby("path")
        .size()
        .rename("clicks")
    )
    pages = pages.merge(clicks, on="path", how="left")

    scrolls = events[events["type"] == "scroll"].copy()
    scrolls["scroll_pct"] = pd.to_numeric(scrolls["scroll_pct"], errors="coerce")
    scroll_by_session = scrolls.groupby(["path", "session_id"])["scroll_pct"].max()
    session_scrolls = pageviews[["path", "session_id"]].drop_duplicates().merge(
        scroll_by_session.rename("scroll_pct"),
        on=["path", "session_id"],
        how="left",
    )
    avg_scroll = (
        session_scrolls.assign(scroll_pct=session_scrolls["scroll_pct"].fillna(0))
        .groupby("path")["scroll_pct"]
        .mean()
        .rename("avg_scroll_pct")
    )
    pages = pages.merge(avg_scroll, on="path", how="left")

    page_sessions = pageviews[["path", "session_id"]].drop_duplicates()
    interactions = events[events["type"].isin(["click", "scroll"])]
    engaged_sessions = (
        interactions[["path", "session_id"]]
        .drop_duplicates()
        .merge(page_sessions, on=["path", "session_id"])
        .groupby("path")["session_id"]
        .nunique()
        .rename("engaged_sessions")
    )
    pages = pages.merge(engaged_sessions, on="path", how="left")
    pages["clicks"] = pages["clicks"].fillna(0).astype(int)
    pages["avg_scroll_pct"] = pages["avg_scroll_pct"].fillna(0).round(1)
    pages["engagement_rate_pct"] = (
        pages["engaged_sessions"].fillna(0).div(pages["visitors"]).mul(100).round(1)
    )

    pages = pages.sort_values(
        ["views", "path"], ascending=[False, True]
    ).head(10)
    return {
        "pages": pages[
            ["path", "views", "visitors", "clicks", "avg_scroll_pct", "engagement_rate_pct"]
        ].to_dict(orient="records")
    }


def main():
    database_path, site_id = sys.argv[1:3]
    with sqlite3.connect(database_path) as connection:
        print(json.dumps(analyze(connection, site_id), allow_nan=False))


if __name__ == "__main__":
    main()
