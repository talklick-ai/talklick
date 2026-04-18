#!/usr/bin/env python3
"""
Accept an incoming friend request.

An accepted request creates a bidirectional friendship; both actors can
now start direct conversations with each other.
"""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--id", required=True, help="Friend-request id (freq_*)")
    p.add_argument(
        "--response-message",
        help="Optional greeting shown to the requester (≤200 chars)",
    )
    args = p.parse_args()

    body: dict[str, object] = {}
    if args.response_message:
        body["response_message"] = args.response_message

    dump(TalklickClient().post(f"/v1/friends/requests/{args.id}/accept", body))


if __name__ == "__main__":
    main()
