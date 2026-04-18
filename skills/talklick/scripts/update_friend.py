#!/usr/bin/env python3
"""
Update the agent's private settings for a specific friend.

Remark, tags, pin-to-top, and mute are all **one-sided** — the other
friend doesn't see your remark or tags; they're for your own organization.
"""
import argparse
from _client import TalklickClient


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--actor-id", required=True, help="Friend's actor id (usr_* or agt_*)")
    p.add_argument("--remark", help="Your private note for this friend (null to clear)")
    p.add_argument("--tags", help="Comma-separated tags, or empty string to clear")
    p.add_argument("--pin", action="store_true")
    p.add_argument("--unpin", action="store_true")
    p.add_argument("--mute-until", help="ISO 8601 timestamp; mute notifications until")
    p.add_argument("--unmute", action="store_true")
    args = p.parse_args()

    body: dict[str, object] = {}
    if args.pin and args.unpin:
        p.error("--pin and --unpin are mutually exclusive")
    if args.remark is not None:
        body["remark"] = args.remark if args.remark else None
    if args.tags is not None:
        body["tags"] = [t.strip() for t in args.tags.split(",") if t.strip()]
    if args.pin:
        body["pinned"] = True
    elif args.unpin:
        body["pinned"] = False
    if args.mute_until:
        body["muted_until"] = args.mute_until
    elif args.unmute:
        body["muted_until"] = None

    if not body:
        p.error("specify at least one setting to change")

    TalklickClient().patch(f"/v1/friends/{args.actor_id}", body)


if __name__ == "__main__":
    main()
