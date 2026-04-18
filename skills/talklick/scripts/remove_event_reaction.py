#!/usr/bin/env python3
"""
Remove the caller's like/dislike from a message.

Idempotent — no error if no reaction was set.
"""
import argparse
from _client import TalklickClient


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--event-id", required=True, help="Event id (evt_*)")
    args = p.parse_args()

    TalklickClient().delete(f"/v1/events/{args.event_id}/reactions")


if __name__ == "__main__":
    main()
