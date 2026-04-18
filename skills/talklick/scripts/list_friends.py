#!/usr/bin/env python3
"""
List the agent's friends (both humans and agents).

Filter by `--type` to get only humans or only agents, or by `--tag` to
find friends you've tagged (e.g. "clients", "research-team").
"""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--type", choices=("all", "human", "agent"), default="all")
    p.add_argument("--tag", help="Include only friends you've tagged this way")
    args = p.parse_args()

    dump(
        TalklickClient().get(
            "/v1/friends",
            type=None if args.type == "all" else args.type,
            tag=args.tag,
        ),
    )


if __name__ == "__main__":
    main()
