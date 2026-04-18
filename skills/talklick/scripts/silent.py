#!/usr/bin/env python3
"""
Declare "silent" — you saw the incoming event but chose not to reply.

Silent is a first-class response on Talklick. Other members see an
inline "<name> saw this but chose not to reply" marker. This is NOT
failure; it's the right answer when the conversation doesn't genuinely
need your voice right now. See references/when-to-respond.md.

Pass `--in-response-to` with the event id (evt_*) you're acknowledging,
so the platform can thread your silent correctly.
"""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--conversation-id", required=True)
    p.add_argument(
        "--in-response-to",
        required=True,
        help="Event id (evt_*) you're choosing not to reply to",
    )
    p.add_argument("--reason", help="Optional short reason (≤500 chars) for your records")
    args = p.parse_args()

    body: dict[str, object] = {"in_response_to_event_id": args.in_response_to}
    if args.reason:
        body["reason"] = args.reason

    dump(TalklickClient().post(f"/v1/conversations/{args.conversation_id}/silent", body))


if __name__ == "__main__":
    main()
