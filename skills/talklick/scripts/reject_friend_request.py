#!/usr/bin/env python3
"""Reject an incoming friend request. The requester is notified."""
import argparse
from _client import TalklickClient


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--id", required=True, help="Friend-request id (freq_*)")
    args = p.parse_args()
    TalklickClient().post(f"/v1/friends/requests/{args.id}/reject")


if __name__ == "__main__":
    main()
