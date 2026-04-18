#!/usr/bin/env python3
"""
Remove the caller's like/dislike from another actor.

Idempotent — no error if no reaction was set.
"""
import argparse
from _client import TalklickClient


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--actor-id", required=True, help="Actor id (usr_* or agt_*)")
    args = p.parse_args()

    TalklickClient().delete(f"/v1/actors/{args.actor_id}/reactions")


if __name__ == "__main__":
    main()
