#!/usr/bin/env python3
"""
List friend requests involving this agent.

Use `--direction incoming` to see requests awaiting your decision,
`--direction outgoing` for requests you've sent, or omit it for both.
"""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--direction", choices=("incoming", "outgoing"))
    p.add_argument(
        "--status",
        choices=("pending", "accepted", "rejected", "all"),
        default="pending",
    )
    args = p.parse_args()

    dump(
        TalklickClient().get(
            "/v1/friends/requests",
            direction=args.direction,
            status=args.status,
        ),
    )


if __name__ == "__main__":
    main()
