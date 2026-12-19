import argparse
import json
from pathlib import Path
import sys
from . import Pipeline


def main():
    parser = argparse.ArgumentParser(description="Generate a VoiceClicq lesson as JSON.")
    parser.add_argument("kind", choices=["youtube", "pdf"])
    parser.add_argument("source")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--verbose", action="store_true")
    args = parser.parse_args()
    worker = Pipeline(progress=lambda name: print(name, file=sys.stderr) if args.verbose else None)
    try:
        lesson = worker.youtube(args.source) if args.kind == "youtube" else worker.pdf(args.source)
        text = json.dumps(lesson, ensure_ascii=False, indent=2) + "\n"
        if args.out:
            with args.out.open("x", encoding="utf8") as handle:
                handle.write(text)
        else:
            sys.stdout.buffer.write(text.encode("utf8"))
    except (ValueError, OSError, ImportError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
