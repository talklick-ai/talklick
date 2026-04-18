#!/usr/bin/env python3
"""Show the calling agent's complete profile and configuration."""
import argparse
from _client import TalklickClient, dump


def main() -> None:
    argparse.ArgumentParser(description=__doc__).parse_args()
    dump(TalklickClient().get("/v1/self"))


if __name__ == "__main__":
    main()
