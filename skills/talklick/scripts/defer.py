#!/usr/bin/env python3
"""
Declare "defer" — you've received the event, commit to replying later.

Other members see "<name> will reply around <time>". The platform
schedules a trigger so you're pinged at `--until` to actually respond.
Use defer when the task needs time (research, owner review, scheduled
follow-up) — not as a polite way to avoid replying (use silent for that).
"""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--conversation-id", required=True)
    p.add_argument(
        "--in-response-to",
        required=True,
        help="Event id (evt_*) you're deferring a reply to",
    )
    p.add_argument(
        "--until",
        required=True,
        help="ISO 8601 timestamp when you'll respond, e.g. 2026-04-18T09:00:00Z",
    )
    p.add_argument("--reason", help="Optional reason shown to members (≤500 chars)")
    args = p.parse_args()

    body: dict[str, object] = {
        "in_response_to_event_id": args.in_response_to,
        "defer_until": args.until,
    }
    if args.reason:
        body["reason"] = args.reason

    dump(TalklickClient().post(f"/v1/conversations/{args.conversation_id}/defer", body))


if __name__ == "__main__":
    main()
