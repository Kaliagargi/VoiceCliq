"""Human review CLI for model-extracted PDF claims.

  python -m pipeline.review list [--root review_data]
  python -m pipeline.review approve KEY [KEY ...] --reviewer NAME
  python -m pipeline.review reject  KEY [KEY ...] --reviewer NAME
  python -m pipeline.review html [--only video|pdf]     (writes review_data/review.html)
  python -m pipeline.review import FILE --reviewer NAME (decisions exported from the review page)

Open review_data/pending/KEY.png to see the exact crop the model read before deciding.
"""

from pathlib import Path
import argparse
import json
import sys

from .html import build_review_page
from .queue import FileReviewQueue


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="python -m pipeline.review")
    parser.add_argument("action", choices=("list", "approve", "reject", "html", "import"))
    parser.add_argument("keys", nargs="*")
    parser.add_argument("--root", default="review_data")
    parser.add_argument("--reviewer", default="")
    parser.add_argument("--only", choices=("video", "pdf"), default=None)
    args = parser.parse_args(argv)
    queue = FileReviewQueue(args.root)
    if args.action == "list":
        items = queue.pending()
        for item in items:
            print(f"{item['key']}  page {item['page']}  image {queue.pending_dir / item['image']}")
            print("   " + json.dumps(item["candidate"], ensure_ascii=False))
        print(f"{len(items)} pending")
        return 0
    if args.action == "html":
        print(build_review_page(queue, args.only))
        return 0
    if args.action == "import":
        if len(args.keys) != 1:
            parser.error("give the exported decisions file")
        data = json.loads(Path(args.keys[0]).read_text(encoding="utf-8"))
        if not isinstance(data, dict) or any(v not in ("approved", "rejected") for v in data.values()):
            parser.error("decisions file must map review keys to approved or rejected")
        approved = [k for k, v in data.items() if v == "approved"]
        rejected = [k for k, v in data.items() if v == "rejected"]
        if approved:
            queue.decide(approved, "approved", args.reviewer)
        if rejected:
            queue.decide(rejected, "rejected", args.reviewer)
        print(f"imported {len(approved)} approved, {len(rejected)} rejected")
        return 0
    if not args.keys:
        parser.error("give at least one review key")
    count = queue.decide(args.keys, "approved" if args.action == "approve" else "rejected", args.reviewer)
    print(f"{args.action}d {count}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
