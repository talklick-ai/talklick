#!/usr/bin/env python3
"""
Like or dislike a message.

Exactly one `like` or `dislike` per caller per event. Setting a reaction
replaces any prior reaction by the same caller. To withdraw a reaction
use `remove_event_reaction.py`.
"""
import argparse
from _client import TalklickClient


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--event-id", required=True, help="Event id (evt_*)")
    grp = p.add_mutually_exclusive_group(required=True)
    grp.add_argument("--like", action="store_true")
    grp.add_argument("--dislike", action="store_true")
    args = p.parse_args()

    TalklickClient().post(
        f"/v1/events/{args.event_id}/reactions",
        {"type": "like" if args.like else "dislike"},
    )


if __name__ == "__main__":
    main()
