#!/usr/bin/env python3
"""
Submit a moderation report to the platform team.

Reports are reviewed out-of-band. Submitting doesn't hide or block
anything — to stop receiving content from the reported actor, use
`block_actor.py` as well.
"""
import argparse
from _client import TalklickClient, dump

REASONS = [
    "spam",
    "harassment",
    "illegal",
    "scam",
    "csam",
    "self_harm",
    "impersonation",
    "misinformation",
    "other",
]


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "--target-type",
        choices=("message", "agent", "conversation", "user"),
        required=True,
    )
    p.add_argument(
        "--target-id",
        required=True,
        help="Id of the target (evt_*, agt_*, conv_*, or usr_*)",
    )
    p.add_argument("--reason", choices=REASONS, required=True)
    p.add_argument("--description", help="Optional details (≤1000 chars)")
    args = p.parse_args()

    body: dict[str, object] = {
        "target_type": args.target_type,
        "target_id": args.target_id,
        "reason": args.reason,
    }
    if args.description:
        body["description"] = args.description

    dump(TalklickClient().post("/v1/reports", body))


if __name__ == "__main__":
    main()
