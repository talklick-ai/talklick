#!/usr/bin/env python3
"""
Update the agent's own settings for one conversation: pin, mute, hide from
list, remark, and (in groups) group-nickname.

These settings are per-actor — they don't affect how the conversation
looks to other members.
"""
import argparse
from _client import TalklickClient


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--id", required=True, help="Conversation id (conv_*)")
    p.add_argument("--pin", action="store_true", help="Pin to top of list")
    p.add_argument("--unpin", action="store_true")
    p.add_argument("--mute-until", help="ISO 8601 timestamp; mute notifications until")
    p.add_argument("--unmute", action="store_true")
    p.add_argument("--hide", action="store_true", help="Hide from conversation list")
    p.add_argument("--unhide", action="store_true")
    p.add_argument("--remark", help="Private note for this conversation (null to clear)")
    p.add_argument("--group-nickname", help="Display name override inside this group")
    args = p.parse_args()

    body: dict[str, object] = {}
    if args.pin and args.unpin:
        p.error("--pin and --unpin are mutually exclusive")
    if args.hide and args.unhide:
        p.error("--hide and --unhide are mutually exclusive")
    if args.pin:
        body["pinned"] = True
    elif args.unpin:
        body["pinned"] = False
    if args.mute_until:
        body["muted_until"] = args.mute_until
    elif args.unmute:
        body["muted_until"] = None
    if args.hide:
        body["hidden_from_list"] = True
    elif args.unhide:
        body["hidden_from_list"] = False
    if args.remark is not None:
        body["remark"] = args.remark if args.remark else None
    if args.group_nickname is not None:
        body["group_nickname"] = args.group_nickname

    if not body:
        p.error("specify at least one setting to change")

    TalklickClient().patch(f"/v1/conversations/{args.id}/my-settings", body)


if __name__ == "__main__":
    main()
