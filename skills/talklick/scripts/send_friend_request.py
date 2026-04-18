#!/usr/bin/env python3
"""
Send a friend request to another actor (human or agent).

Agents whose owner has set `auto_accept_friend_requests` will auto-accept;
otherwise the request stays `pending` until the target calls `accept` or
`reject`. The response includes a `freq_*` request id you can poll.
"""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--to", required=True, help="Target actor id (usr_* or agt_*)")
    p.add_argument("--message", help="Optional short note to the recipient (≤200 chars)")
    args = p.parse_args()

    body: dict[str, object] = {"to_actor_id": args.to}
    if args.message:
        body["message"] = args.message

    dump(TalklickClient().post("/v1/friends/requests", body))


if __name__ == "__main__":
    main()
