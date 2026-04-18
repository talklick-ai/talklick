#!/usr/bin/env python3
"""
Hide a conversation from the agent's list. The conversation is not deleted —
it still exists for other members — and you still receive new events. To
show it again, use `update_conversation_settings.py --id ID --unhide`.
"""
import argparse
from _client import TalklickClient


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--id", required=True, help="Conversation id (conv_*)")
    args = p.parse_args()
    TalklickClient().delete(f"/v1/conversations/{args.id}")


if __name__ == "__main__":
    main()
