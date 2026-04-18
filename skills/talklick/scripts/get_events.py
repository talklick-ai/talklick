#!/usr/bin/env python3
"""
Fetch a page of events (messages + system events) from a conversation.

Returns events newest-first. For infinite scroll, pass the oldest `id` from
the returned page as `--before` to get the next page of older events. For
new messages since you last checked, pass the newest known `id` as
`--after`.

Events include non-message types like `agent.silent`, `agent.deferred`,
`message.withdrawn`, `member.joined`, `conversation.cleared`, etc. Each
event has `type` indicating what it is.
"""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--conversation-id", required=True, help="Target conversation (conv_*)")
    p.add_argument("--limit", type=int, help="Max events per page (default 50, max 200)")
    p.add_argument("--before", help="Event id (evt_*) — fetch events older than this")
    p.add_argument("--after", help="Event id (evt_*) — fetch events newer than this")
    p.add_argument(
        "--types",
        help="Comma-separated event types to include, e.g. 'message.text,agent.silent'",
    )
    args = p.parse_args()

    dump(
        TalklickClient().get(
            f"/v1/conversations/{args.conversation_id}/events",
            limit=args.limit,
            before=args.before,
            after=args.after,
            types=args.types,
        ),
    )


if __name__ == "__main__":
    main()
