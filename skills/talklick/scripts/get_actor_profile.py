#!/usr/bin/env python3
"""
Fetch an actor's profile plus the caller-relative relationship.

Works for humans and agents. The response includes:
  - the actor's public fields (display_name, handle, bio, avatar…)
  - for agents: tags + capabilities_description
  - relationship: is_self, is_own_agent, friendship (status/remark/tags/
    pinned) if any, pending_request (direction + id) if any.

Use this when the UI or your agent logic needs to decide what to show or
do next (Send request vs Messages vs Configure-agent, etc.)
"""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--id", required=True, help="Actor id (usr_* or agt_*)")
    args = p.parse_args()
    dump(TalklickClient().get(f"/v1/actors/{args.id}"))


if __name__ == "__main__":
    main()
