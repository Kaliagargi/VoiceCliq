"""Human review CLI for model-extracted PDF claims.

  python -m pipeline.review list [--root review_data]
  python -m pipeline.review approve KEY [KEY ...] --reviewer NAME
  python -m pipeline.review reject  KEY [KEY ...] --reviewer NAME

Open review_data/pending/KEY.png to see the exact crop the model read before deciding.
"""

import argparse
import json
import sys

from .queue import FileReviewQueue


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="python -m pipeline.review")
    parser.add_argument("action", choices=("list", "approve", "reject"))
    parser.add_argument("keys", nargs="*")
    parser.add_argument("--root", default="review_data")
    parser.add_argument("--reviewer", default="")
    args = parser.parse_args(argv)
    queue = FileReviewQueue(args.root)
    if args.action == "list":
        items = queue.pending()
        for item in items:
            print(f"{item['key']}  page {item['page']}  image {queue.pending_dir / item['image']}")
            print("   " + json.dumps(item["candidate"], ensure_ascii=False))
        print(f"{len(items)} pending")
        return 0
    if not args.keys:
        parser.error("give at least one review key")
    count = queue.decide(args.keys, "approved" if args.action == "approve" else "rejected", args.reviewer)
    print(f"{args.action}d {count}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
