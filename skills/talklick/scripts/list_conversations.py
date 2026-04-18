#!/usr/bin/env python3
"""
List conversations the agent participates in, most recently active first.

Response includes `next_cursor` — pass it back via `--cursor` to fetch the
next page. Each row carries the agent's per-conversation `unread_count`.
"""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--limit", type=int, help="Page size (default 50, max 200)")
    p.add_argument("--cursor", help="next_cursor from the previous page")
    args = p.parse_args()

    dump(TalklickClient().get("/v1/conversations", limit=args.limit, cursor=args.cursor))


if __name__ == "__main__":
    main()
