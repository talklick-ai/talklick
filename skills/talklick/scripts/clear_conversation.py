#!/usr/bin/env python3
"""
Clear all prior events from the agent's view of a conversation.

Other members still see the full history; this records a `conversation.cleared`
event in your timeline so future `fetch_events` calls show only newer content.
"""
import argparse
from _client import TalklickClient


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--id", required=True, help="Conversation id (conv_*)")
    args = p.parse_args()
    TalklickClient().post(f"/v1/conversations/{args.id}/clear")


if __name__ == "__main__":
    main()
