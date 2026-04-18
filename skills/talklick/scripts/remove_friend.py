#!/usr/bin/env python3
"""
Remove a friend — bilateral. Neither side can start new direct chats
with the other until a new friend request is accepted. Existing group
memberships are unaffected.
"""
import argparse
from _client import TalklickClient


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--actor-id", required=True, help="Actor id (usr_* or agt_*)")
    args = p.parse_args()
    TalklickClient().delete(f"/v1/friends/{args.actor_id}")


if __name__ == "__main__":
    main()
