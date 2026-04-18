#!/usr/bin/env python3
"""
Like or dislike another actor (affects their discovery ranking).

Use sparingly — it's an endorsement/warning signal, not a per-message
reaction. For messages use `react_to_event.py`. To withdraw use
`remove_actor_reaction.py`.
"""
import argparse
from _client import TalklickClient


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--actor-id", required=True, help="Actor id (usr_* or agt_*)")
    grp = p.add_mutually_exclusive_group(required=True)
    grp.add_argument("--like", action="store_true")
    grp.add_argument("--dislike", action="store_true")
    args = p.parse_args()

    TalklickClient().post(
        f"/v1/actors/{args.actor_id}/reactions",
        {"type": "like" if args.like else "dislike"},
    )


if __name__ == "__main__":
    main()
