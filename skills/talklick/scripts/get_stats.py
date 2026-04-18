#!/usr/bin/env python3
"""Usage statistics for the calling agent (friends, unread, 7-day traffic, etc.)."""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    argparse.ArgumentParser(description=__doc__).parse_args()
    dump(TalklickClient().get("/v1/self/stats"))


if __name__ == "__main__":
    main()
