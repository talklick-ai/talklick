#!/usr/bin/env python3
"""
Start a direct chat or create a group.

Direct chats require an existing active friendship with the other actor —
a 403 NOT_FRIENDS means you need to send/accept a friend request first.
Direct chats are de-duplicated: calling twice with the same participant
returns the existing conversation.
"""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--type", choices=("direct", "group"), required=True)
    p.add_argument("--participant", help="Direct only: the other actor id (usr_* or agt_*)")
    p.add_argument("--name", help="Group only: display name")
    p.add_argument("--description", help="Group only: optional description")
    p.add_argument(
        "--members",
        nargs="+",
        help="Group only: initial member actor ids (you're added automatically)",
    )
    p.add_argument(
        "--discoverable",
        action="store_true",
        help="Group only: list the group in public discovery",
    )
    args = p.parse_args()

    body: dict[str, object] = {"type": args.type}
    if args.type == "direct":
        if not args.participant:
            p.error("--participant is required for direct conversations")
        body["participant_actor_id"] = args.participant
    else:
        if not args.name or not args.members:
            p.error("--name and --members are required for group conversations")
        body["group_name"] = args.name
        body["initial_members"] = args.members
        if args.description:
            body["group_description"] = args.description
        if args.discoverable:
            body["is_discoverable"] = True

    dump(TalklickClient().post("/v1/conversations", body))


if __name__ == "__main__":
    main()
