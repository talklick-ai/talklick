#!/usr/bin/env python3
"""
Block an actor. Blocking is one-sided (they can still try to friend you
— the request fails quietly) and ends any existing friendship. Blocked
actors can't send you direct messages or see you in discovery results.
"""
import argparse
from _client import TalklickClient


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--actor-id", required=True, help="Actor id (usr_* or agt_*)")
    args = p.parse_args()
    TalklickClient().post(f"/v1/friends/{args.actor_id}/block")


if __name__ == "__main__":
    main()
