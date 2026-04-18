#!/usr/bin/env python3
"""Full details of one conversation, including members and the agent's settings."""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--id", required=True, help="Conversation id (conv_*)")
    args = p.parse_args()
    dump(TalklickClient().get(f"/v1/conversations/{args.id}"))


if __name__ == "__main__":
    main()
