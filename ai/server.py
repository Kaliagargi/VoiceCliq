import hashlib
import json
import os
import sqlite3
from contextlib import closing
from decimal import Decimal, InvalidOperation
from typing import Annotated

import httpx
from fastapi import FastAPI, Depends, Header, HTTPException, UploadFile, Form, Query
from fastapi.responses import Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from uuid import uuid4
import live_bridge as live
from pipeline import Pipeline
from pipeline.sources import LIMIT, video_id
from pipeline.errors import ProviderError, ConfigurationError, PipelineError
from fastapi.responses import JSONResponse
from video_service.api import router as video_router

app = FastAPI(title="DrishtiAI AI service", docs_url=None, redoc_url=None, openapi_url=None)
# Internal, key-protected routes used by Express for uploaded videos: /ready, /analyze, /tutor/ask
app.include_router(video_router)
app.add_middleware(CORSMiddleware, allow_origins=[os.getenv("WEB_ORIGIN", "http://localhost:3000")],
                   allow_methods=["GET", "POST"], allow_headers=["Authorization", "Content-Type"])
ai = Pipeline()


@app.exception_handler(ProviderError)
@app.exception_handler(ConfigurationError)
async def provider_failure(request, exc):
    return JSONResponse({"detail": "AI provider unavailable. Check model, credentials and quota."}, status_code=503)


@app.exception_handler(PipelineError)
async def pipeline_failure(request, exc):
    return JSONResponse({"detail": "Unable to process this selection. Refresh the lesson or try another source."},
                        status_code=422)


@app.get("/health")
def health():
    return {"mode": live.MODE, "schema": "2.1" if live.MODE == "live" else "2.0"}


def identity(authorization: str = Header("")):
    if not authorization.startswith("Bearer "):
        raise HTTPException(401)
    try:
        response = httpx.get(os.getenv("PROFILE_URL", "http://localhost:4000/api/users/me"),
                             headers={"Authorization": authorization}, timeout=10)
    except httpx.HTTPError:
        raise HTTPException(503, "Profile service unavailable")
    if response.status_code != 200:
        raise HTTPException(401 if response.status_code == 401 else 503)
    return response.json()["data"]["user"]


User = Annotated[dict, Depends(identity)]


def database():
    with closing(sqlite3.connect(os.getenv("LESSON_DB", "lessons.sqlite"), check_same_thread=False)) as db:
        db.execute("""CREATE TABLE IF NOT EXISTS lessons(
            id TEXT PRIMARY KEY, owner TEXT, digest TEXT, title TEXT,
            content TEXT, original BLOB, approved_by TEXT, UNIQUE(owner,digest))""")
        yield db


DB = Annotated[sqlite3.Connection, Depends(database)]


def teacher(user):
    return user["role"] in ("educator", "admin")


def teacher_review() -> bool:
    """LESSON_REVIEW=teacher keeps the educator approval step; anything else (default "auto") publishes at once."""
    return os.getenv("LESSON_REVIEW", "auto").strip().lower() == "teacher"


AUTO_REVIEWER = "auto"


def publish(key: str, db) -> dict:
    """Accept every candidate the AI proposed, re-run the analysis so the accepted facts enter the
    lesson's knowledge graph, and mark the lesson approved. Used only when teacher review is off."""
    with live.LOCK:
        content, original, approved = db.execute(
            "SELECT content,original,approved_by FROM lessons WHERE id=?", (key,)).fetchone()
        lesson = json.loads(content)
        if approved:
            return lesson
        if lesson["mode"] == "live":
            url = "https://youtu.be/" + lesson.get("video_id", "")
            # Accepting facts can unlock dependent candidates, so repeat until nothing is pending.
            for _ in range(5):
                queue = live.FileReviewQueue(live.directory(key))
                keys = sorted(item["key"] for item in queue.pending())
                if not keys:
                    break
                queue.decide(keys, "approved", AUTO_REVIEWER)
                lesson = live.analyze(key, original, url)
        with db:
            db.execute("UPDATE lessons SET content=?, approved_by=? WHERE id=?",
                       (json.dumps(lesson), AUTO_REVIEWER, key))
        return lesson


@app.get("/lessons")
def library(user: User, db: DB):
    return [dict(id=i, title=t, approved=bool(a)) for i,t,a in db.execute(
        "SELECT id,title,approved_by FROM lessons WHERE owner=? OR ? ORDER BY rowid DESC",
        (user["userId"], teacher(user)))]


@app.post("/lessons")
def create(user: User, db: DB, file: UploadFile | None = None, url: str = Form("")):
    if bool(file) == bool(url.strip()):
        raise HTTPException(422, "Choose one PDF or one YouTube link.")
    try:
        data = file.file.read(LIMIT+1) if file else video_id(url).encode()
        if len(data) > LIMIT:
            raise HTTPException(413, "PDF exceeds 20 MiB.")
        prefix = f"{live.MODE}:pipeline-2:{'pdf' if file else 'youtube'}:"
        digest = hashlib.sha256(prefix.encode() + data).hexdigest()
        args = (user["userId"], digest)
        lookup = "SELECT id FROM lessons WHERE owner=? AND digest=?"
        with live.LOCK:
            row = db.execute(lookup, args).fetchone()
            if not row:
                if live.MODE == "live":
                    lesson = live.analyze(uuid4().hex, data if file else None, url)
                elif live.MODE == "prepared":
                    lesson = ai.pdf(data) if file else ai.youtube(url)
                else:
                    raise HTTPException(503, "Invalid pipeline mode.")
                title = (file.filename or "Worksheet") if file else "YouTube " + lesson["video_id"]
                with db:
                    db.execute("INSERT OR IGNORE INTO lessons VALUES(?,?,?,?,?,?,NULL)",
                               (lesson["lesson_id"], *args, title, json.dumps(lesson), data if file else None))
                row = db.execute(lookup, args).fetchone()
                if not teacher_review():
                    publish(row[0], db)
            return {"id": row[0]}
    except (ProviderError, ConfigurationError):
        raise
    except ValueError as exc:
        raise HTTPException(422, str(exc))


class Decisions(BaseModel):
    rejected: list[str] = Field(default_factory=list)
    reviewed: list[str] = Field(default_factory=list)


@app.post("/lessons/{key}/approve")
def approve(key: str, user: User, db: DB, decisions: Decisions | None = None):
    if not teacher(user):
        raise HTTPException(403)
    with live.LOCK:
        lesson = read(key, user, db, 0, True)
        if lesson["approved"]:
            return {"approved": True}
        if lesson["mode"] == "live":
            queue = live.FileReviewQueue(live.directory(key))
            keys = {item["key"] for item in queue.pending()}
            choices = decisions or Decisions()
            rejected = set(choices.rejected)
            if set(choices.reviewed) != keys or not rejected <= keys:
                raise HTTPException(409, "Review every current candidate before publishing.")
            if keys:
                for group, decision in ((keys - rejected, "approved"), (rejected, "rejected")):
                    if group:
                        queue.decide(sorted(group), decision, user["userId"])
            original = db.execute("SELECT original FROM lessons WHERE id=?", (key,)).fetchone()[0]
            url = "https://youtu.be/" + lesson.get("video_id", "")
            lesson = live.analyze(key, original, url)
            pending = live.FileReviewQueue(live.directory(key)).pending()
            with db:
                db.execute("UPDATE lessons SET content=? WHERE id=?", (json.dumps(lesson), key))
            if pending:
                return {"approved": False}
        with db:
            db.execute("UPDATE lessons SET approved_by=? WHERE id=?", (user["userId"], key))
    return {"approved": True}


def read(key, user, db, ms, preview=False):
    row = db.execute("SELECT content,approved_by FROM lessons WHERE id=? AND (owner=? OR ?)",
                     (key, user["userId"], teacher(user))).fetchone()
    if not row:
        raise HTTPException(404)
    if not row[1] and not teacher_review():
        publish(key, db)  # lessons created while review was on are published on first open
        row = db.execute("SELECT content,approved_by FROM lessons WHERE id=?", (key,)).fetchone()
    if not row[1] and not (preview and teacher(user)):
        raise HTTPException(403, "Waiting for teacher approval.")
    lesson = json.loads(row[0])
    lesson["approved"] = bool(row[1])
    if "moments" in lesson and not (preview and teacher(user)):
        lesson["moments"] = [m for m in lesson["moments"] if m["observed_ms"] <= ms]
        ids = {m.get("visual_id") for m in lesson["moments"]}
        lesson["visuals"] = [v for v in lesson["visuals"] if v["id"] in ids]
        lesson.pop("skipped", None)
    return lesson


@app.get("/lessons/{key}")
def view(key: str, user: User, db: DB, ms: int = Query(0, ge=0)):
    lesson = read(key, user, db, ms, True)
    if teacher(user) and not lesson["approved"] and lesson["mode"] == "live":
        lesson["pending"] = live.FileReviewQueue(live.directory(key)).pending()
    return lesson


@app.get("/lessons/{key}/pdf")
def worksheet(key: str, user: User, db: DB):
    lesson = read(key, user, db, 0, True)
    if lesson["source_type"] != "pdf":
        raise HTTPException(404)
    data = db.execute("SELECT original FROM lessons WHERE id=?", (key,)).fetchone()[0]
    return Response(data, media_type="application/pdf", headers={"Cache-Control": "private, no-store"})


class Request(BaseModel):
    item: str
    epoch: int = Field(1, ge=0)
    cursor_x: float | None = Field(None, allow_inf_nan=False)
    choice: str | None = Field(None, max_length=200)
    practice_id: str | None = None
    version: str | None = None
    ms: int = Field(0, ge=0)
    question: str | None = Field(None, max_length=1000)
    answer: str | None = Field(None, max_length=100)


@app.post("/lessons/{key}/tutor")
def tutor(key: str, body: Request, user: User, db: DB):
    lesson = read(key, user, db, body.ms)
    try:
        if lesson["mode"] == "live":
            with live.LOCK:
                return live.respond(lesson, body, user["userId"])
        if body.question is not None:
            return ai.ask(lesson, body.item, body.question)
        pair = ai.practice(lesson, body.item)
    except (ProviderError, ConfigurationError):
        raise
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    if not pair:
        raise HTTPException(422, "No practice available for this selection.")
    expected = pair.pop("answer_key")
    if body.answer is not None:
        value = body.answer.lower().strip().replace("minus ", "-").replace("point ", ".")
        for i, word in enumerate("zero one two three four five six seven eight nine".split()):
            value = value.replace(word, str(i))
        try:
            pair["correct"] = Decimal(value) == Decimal(expected)
        except InvalidOperation:
            pair["correct"] = False
        if not pair["correct"]:
            pair["hint"] = "Find the lowest point and read its horizontal coordinate, not its height."
    return pair

