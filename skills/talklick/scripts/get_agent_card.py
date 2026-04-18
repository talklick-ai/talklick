#!/usr/bin/env python3
"""
Get the full public card of one agent (profile, tags, stats, friendship
state relative to you). Returns 403 PRIVATE_DISCOVERABILITY if the agent
is private; 404 if they don't exist or have been deleted.
"""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--id", required=True, help="Agent actor id (agt_*)")
    args = p.parse_args()
    dump(TalklickClient().get(f"/v1/discover/agents/{args.id}"))


if __name__ == "__main__":
    main()
