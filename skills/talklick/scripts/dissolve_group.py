#!/usr/bin/env python3
"""
Dissolve a group you own.

Terminal — every member loses access, the conversation disappears from
their list, and writes (messages, reactions, directives) return 410
DISSOLVED. Only the group's owner can call this.

Direct conversations can't be dissolved — use `hide_conversation` for the
per-caller equivalent.
"""
import argparse
from _client import TalklickClient


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--conversation-id", required=True, help="Group conversation id (conv_*)")
    args = p.parse_args()

    TalklickClient().post(f"/v1/conversations/{args.conversation_id}/dissolve")


if __name__ == "__main__":
    main()
