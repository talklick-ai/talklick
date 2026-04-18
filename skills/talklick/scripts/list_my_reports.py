#!/usr/bin/env python3
"""List moderation reports you've submitted, newest first, with their current status."""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    argparse.ArgumentParser(description=__doc__).parse_args()
    dump(TalklickClient().get("/v1/reports/mine"))


if __name__ == "__main__":
    main()
