"""Static review page: crop images beside model readings, with approve/reject choices exported as JSON.

The page records nothing by itself. The reviewer downloads their choices and imports them with
`python -m pipeline.review import FILE --reviewer NAME`, which writes the decisions file.
"""

from __future__ import annotations

import html
import json
from itertools import groupby
from pathlib import Path

from .queue import FileReviewQueue

_STYLE = """body{font-family:system-ui,sans-serif;margin:24px;max-width:1200px;color:#1b1b1b}
h1{font-size:22px}h2{font-size:18px;margin-top:32px;border-bottom:1px solid #ccc}h3{font-size:15px}
.item{display:grid;grid-template-columns:minmax(200px,45%) 1fr;gap:16px;border:1px solid #ddd;border-radius:6px;padding:12px;margin:10px 0}
.item img{max-width:100%;border:1px solid #eee;background:#fff}.reading{font-size:14px}
.ocr{font-family:ui-monospace,Consolas,monospace;font-size:15px;background:#f6f6f6;padding:6px;white-space:pre-wrap}
table.cells{border-collapse:collapse;font-size:13px}table.cells td{border:1px solid #bbb;padding:2px 6px}
td.h{font-weight:600;background:#f0f0f0}.choices label{margin-right:14px}.bar{position:sticky;top:0;background:#fff;padding:8px 0;border-bottom:1px solid #ddd}
button{margin:2px 6px 2px 0}.key{color:#777;font-size:12px}"""

_SCRIPT = """function setAll(sel,val){document.querySelectorAll(sel).forEach(i=>{if(i.value===val)i.checked=true});count()}
function count(){const c={approved:0,rejected:0};document.querySelectorAll('input[type=radio]:checked').forEach(i=>{if(c[i.value]!==undefined)c[i.value]++});
document.getElementById('count').textContent=c.approved+' approved, '+c.rejected+' rejected of '+new Set([...document.querySelectorAll('input[type=radio]')].map(i=>i.name)).size+' items'}
function exportJson(){const out={};document.querySelectorAll('input[type=radio]:checked').forEach(i=>{if(i.value!=='skip')out[i.name]=i.value});
const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(out,null,1)],{type:'application/json'}));
a.download='review_decisions.json';a.click()}
document.addEventListener('change',count);window.onload=count;"""


def _clock(ms: int) -> str:
    return f"{ms // 60000}:{ms // 1000 % 60:02d}"


def _reading(candidate: dict) -> str:
    if candidate.get("type") == "video_fact":
        flags = (" · <b>model marked uncertain</b>" if candidate.get("uncertain") else "") + \
                (f" · relevance: {html.escape(candidate.get('relevance', ''))}" if candidate.get("relevance") != "relevant" else "")
        return (f"<div>{html.escape(candidate.get('modality', '').capitalize())} at "
                f"<a href='{html.escape(candidate.get('link', ''))}' target='_blank'>{_clock(candidate.get('start_ms', 0))}"
                f"–{_clock(candidate.get('end_ms', 0))}</a> ({html.escape(candidate.get('track_id', ''))} / "
                f"{html.escape(candidate.get('state_id', ''))}){flags}</div><div class='ocr'>{html.escape(candidate.get('text', ''))}</div>")
    if candidate.get("type") == "ocr_text":
        return f"<div>OCR line:</div><div class='ocr'>{html.escape(candidate.get('text', ''))}</div>"
    parts = [f"<p>{html.escape(candidate.get('description', ''))}</p>"]
    for name in ("labels", "axes"):
        if candidate.get(name):
            parts.append(f"<div><b>{name}:</b> " + "; ".join(html.escape(str(v)) for v in candidate[name]) + "</div>")
    for name, fmt in (("series", "{0} — {1}"), ("series_units", "{0} unit: {1}"), ("arrows", "{0} → {1}")):
        if candidate.get(name):
            parts.append(f"<div><b>{name}:</b> " + "; ".join(html.escape(fmt.format(*pair)) for pair in candidate[name]) + "</div>")
    cells = candidate.get("cells") or []
    if cells:
        rows = {}
        for cell in cells:
            rows.setdefault(cell["row"], {})[cell["column"]] = cell
        width = max(c["column"] for c in cells) + 1
        body = ""
        for r in sorted(rows):
            body += "<tr>" + "".join(
                (lambda c: f"<td class='{'h' if c and (c['row_header'] or c['column_header']) else ''}'>"
                           f"{html.escape((c or {}).get('text') or '·')}{(' [' + html.escape(c['unit']) + ']') if c and c.get('unit') else ''}</td>")(rows[r].get(col))
                for col in range(width)) + "</tr>"
        parts.append(f"<div><b>table</b> (headers shaded, [unit] as read, · blank):</div><table class='cells'>{body}</table>")
    return "".join(parts)


def _video_cards(items: list[dict], page_class: str) -> list[str]:
    """One card per observation (time span and on-screen state) with all its facts; decisions stay per fact."""
    groups: dict[tuple, list[dict]] = {}
    for item in items:
        c = item["candidate"]
        groups.setdefault((c.get("start_ms", 0), c.get("end_ms", 0), c.get("track_id", ""), c.get("state_id", "")), []).append(item)
    cards = []
    for index, ((start, end, track, state), facts) in enumerate(sorted(groups.items())):
        first = facts[0]["candidate"]
        card = f"obs-{page_class}-{index}"
        flags = (" · <b>model marked uncertain</b>" if first.get("uncertain") else "") + \
                (" · <b>model marked irrelevant</b>" if first.get("relevance") == "irrelevant" else "") + \
                (" · <b>pause narration: if approved, this text is read aloud during this pause</b>"
                 if track == "gap_narration" else "")
        rows = []
        for item in sorted(facts, key=lambda i: (i["candidate"].get("modality") != "visible", i["candidate"].get("text", ""))):
            key = html.escape(item["key"])
            c = item["candidate"]
            rows.append(f"<tr><td>{html.escape(c.get('modality', ''))}</td><td class='ocr'>{html.escape(c.get('text', ''))}</td>"
                        f"<td class='choices'><label><input type='radio' name='{key}' value='approved'>✓</label>"
                        f"<label><input type='radio' name='{key}' value='rejected'>✗</label>"
                        f"<label><input type='radio' name='{key}' value='skip' checked>skip</label></td></tr>")
        cards.append(f"<div class='item {page_class} {card}' style='display:block'>"
                     f"<div><a href='{html.escape(first.get('link', ''))}' target='_blank'>{_clock(start)}–{_clock(end)}</a> · "
                     f"{html.escape(track)} / {html.escape(state)}{flags} "
                     f"<button onclick=\"setAll('.{card} input','approved')\">approve observation</button>"
                     f"<button onclick=\"setAll('.{card} input','rejected')\">reject observation</button></div>"
                     f"<table class='cells' style='width:100%;margin-top:6px'>{''.join(rows)}</table></div>")
    return cards


def build_review_page(queue: FileReviewQueue, only: str | None = None) -> Path:
    """Write review_data/review.html. only='video' or 'pdf' limits the page to one kind of source."""
    pending = queue.pending()
    if only == "video":
        pending = [i for i in pending if i["candidate"].get("type") == "video_fact"]
    elif only == "pdf":
        pending = [i for i in pending if i["candidate"].get("type") != "video_fact"]
    elif only is not None:
        raise ValueError("only must be 'video', 'pdf' or None")
    items = sorted(pending, key=lambda i: (i.get("lesson_id", ""), i["page"], i["candidate"]["type"] != "visual",
                                                   i["candidate"].get("start_ms", 0)))
    out = ["<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'><title>DrishtiAI review</title>",
           f"<style>{_STYLE}</style><script>{_SCRIPT}</script></head><body>",
           "<h1>Review model-extracted PDF content</h1>",
           "<p>Approve only what you can confirm in the image. Rejected or skipped items are never used for answers. "
           "When done, download your choices and run <code>python -m pipeline.review import review_decisions.json --reviewer YOUR_NAME</code>.</p>",
           "<div class='bar'><button onclick='exportJson()'>Download decisions</button> <span id='count'></span></div>"]
    sources = {}
    for item in items:
        sources[item.get("lesson_id", "")] = sources.get(item.get("lesson_id", ""), 0) + 1
    out.append("<p><b>Sources on this page:</b> " + " · ".join(
        f"<a href='#src-{html.escape(lesson)}'>{html.escape(lesson)}</a> ({count})" for lesson, count in sources.items())
        + (f" — showing {html.escape(only)} items only" if only else "") + "</p>")
    for lesson, group in groupby(items, key=lambda i: i.get("lesson_id", "")):
        out.append(f"<h2 id='src-{html.escape(lesson)}'>{html.escape(lesson)}</h2>")
        for page, page_items in groupby(group, key=lambda i: i["page"]):
            page_items = list(page_items)
            cls = f"p-{html.escape(lesson)}-{page}"
            heading = "Video" if page_items[0]["candidate"].get("type") == "video_fact" else f"Page {page}"
            out.append(f"<h3>{heading} — {len(page_items)} items "
                       f"<button onclick=\"setAll('.{cls} input','approved')\">mark all approve</button>"
                       f"<button onclick=\"setAll('.{cls} input','rejected')\">mark all reject</button></h3>")
            if page_items[0]["candidate"].get("type") == "video_fact":
                out.extend(_video_cards(page_items, cls))
                continue
            for item in page_items:
                key = html.escape(item["key"])
                picture = (f"<img src='pending/{html.escape(item['image'])}' alt='crop the model read'>" if item.get("image")
                           else "<div>Open the link to watch this moment.</div>")
                out.append(f"<div class='item {cls}'>{picture}"
                           f"<div class='reading'>{_reading(item['candidate'])}<div class='choices'>"
                           f"<label><input type='radio' name='{key}' value='approved'> Approve</label>"
                           f"<label><input type='radio' name='{key}' value='rejected'> Reject</label>"
                           f"<label><input type='radio' name='{key}' value='skip' checked> Skip</label></div>"
                           f"<div class='key'>{key}</div></div></div>")
    out.append("</body></html>")
    path = queue.root / "review.html"
    path.write_text("\n".join(out), encoding="utf-8")
    return path
