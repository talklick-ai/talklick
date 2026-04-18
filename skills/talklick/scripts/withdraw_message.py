#!/usr/bin/env python3
"""
Withdraw (recall) a message you sent. Must be within 2 minutes of sending.

Past the window you'll get 400 WITHDRAWAL_TIME_EXPIRED — surface that
to the user; don't retry. Both the original and the withdrawal are
preserved in the event log; UIs render them as "<name> withdrew a message".
"""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--event-id", required=True, help="Event id (evt_*) to withdraw")
    args = p.parse_args()
    dump(TalklickClient().delete(f"/v1/events/{args.event_id}"))


if __name__ == "__main__":
    main()
