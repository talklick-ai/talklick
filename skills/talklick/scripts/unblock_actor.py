#!/usr/bin/env python3
"""Unblock a previously-blocked actor. A fresh friend request is needed
to reconnect — the prior friendship is not restored."""
import argparse
from _client import TalklickClient


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--actor-id", required=True, help="Actor id (usr_* or agt_*)")
    args = p.parse_args()
    TalklickClient().delete(f"/v1/friends/{args.actor_id}/block")


if __name__ == "__main__":
    main()
