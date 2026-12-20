"""Pydantic mirrors of contracts/schemas/*.schema.json for the Express <-> AI service boundary.

The JSON Schemas in contracts/schemas are the source of truth; tests/test_video_service.py checks
that the example payloads in contracts/examples validate against these models.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ANALYSIS_CONTRACT_VERSION = "1.1"
TUTOR_CONTRACT_VERSION = "1.0"

VisualType = Literal["diagram", "graph", "equation", "code", "table", "slide_text", "demonstration",
                     "animation", "scene", "other"]
ReviewState = Literal["automatic", "human", "fixture"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Frame(_Strict):
    timestamp: float = Field(ge=0)
    objectKey: str = Field(min_length=1)
    frameIndex: int = Field(ge=0)
    sceneScore: float | None = Field(None, ge=0, le=1)
    width: int | None = Field(None, ge=1)
    height: int | None = Field(None, ge=1)


class AnalysisConfig(_Strict):
    detectVisualGaps: bool
    generateDescriptions: bool
    confidenceThreshold: float = Field(ge=0, le=1)
    verbosity: Literal["concise", "standard", "detailed"] = "standard"
    maxDescriptions: int = Field(50, ge=1, le=500)


class Source(_Strict):
    objectKey: str = Field(min_length=1, max_length=1024)
    contentType: Literal["video/mp4", "video/webm", "video/quicktime"]


class VideoAnalysisInput(_Strict):
    schemaVersion: Literal["1.1"]
    jobId: str = Field(min_length=1, max_length=100)
    videoId: str = Field(min_length=1, max_length=100)
    duration: float = Field(ge=0)
    language: str = Field(min_length=2, max_length=16)
    topic: str | None = Field(None, max_length=200)
    transcriptObjectKey: str = Field(min_length=1)
    source: Source
    frames: list[Frame]
    analysisConfig: AnalysisConfig
    metadata: dict | None = None


class Evidence(_Strict):
    frameObjectKey: str
    transcriptStart: float = Field(ge=0)
    transcriptEnd: float = Field(ge=0)
    transcriptExcerpt: str | None = None


class Description(_Strict):
    id: str = Field(min_length=1)
    timestamp: float = Field(ge=0)
    endTimestamp: float = Field(ge=0)
    visualType: VisualType
    description: str = Field(max_length=4000)
    confidence: float | None = Field(ge=0, le=1)
    importance: float = Field(ge=0, le=1)
    requiresDescription: bool
    reason: str = Field(max_length=1000)
    evidence: Evidence
    playbackPolicy: Literal["pause_video", "verified_silence"] | None = None
    reviewState: ReviewState | None = None


class Statistics(_Strict):
    totalFrames: int = Field(ge=0)
    framesAnalyzed: int = Field(ge=0)
    gapsDetected: int = Field(ge=0)
    descriptionsGenerated: int = Field(ge=0)
    descriptionsRejected: int | None = Field(None, ge=0)
    processingTimeMs: float | None = Field(None, ge=0)


class Provider(_Strict):
    name: str
    model: str
    review: ReviewState


class ErrorInfo(_Strict):
    code: str
    message: str


class VideoAnalysisOutput(_Strict):
    schemaVersion: Literal["1.1"] = "1.1"
    jobId: str
    videoId: str
    status: Literal["completed", "partial", "failed"]
    descriptions: list[Description]
    statistics: Statistics
    provider: Provider | None = None
    error: ErrorInfo | None = None


class TranscriptLine(_Strict):
    startTime: float = Field(ge=0)
    endTime: float = Field(ge=0)
    text: str
    speaker: str | None = None


class NearbyDescription(_Strict):
    id: str
    timestamp: float = Field(ge=0)
    description: str
    visualType: str


class TutorContext(_Strict):
    videoTitle: str | None = None
    topic: str | None = None
    transcriptObjectKey: str | None = None
    nearbyTranscript: list[TranscriptLine]
    nearbyDescriptions: list[NearbyDescription]


class HistoryTurn(_Strict):
    role: Literal["user", "assistant"]
    content: str
    timestamp: float | None = Field(None, ge=0)


class TutorRequest(_Strict):
    schemaVersion: Literal["1.0"]
    conversationId: str = Field(min_length=1)
    videoId: str = Field(min_length=1)
    question: str = Field(min_length=1, max_length=2000)
    currentTimestamp: float = Field(ge=0)
    language: str | None = Field(None, min_length=2, max_length=16)
    context: TutorContext
    history: list[HistoryTurn] = Field(max_length=20)


class Citation(_Strict):
    type: Literal["transcript", "description", "frame"]
    timestamp: float = Field(ge=0)
    excerpt: str
    referenceId: str | None = None


class TutorResponse(_Strict):
    schemaVersion: Literal["1.0"] = "1.0"
    conversationId: str
    answer: str = Field(min_length=1, max_length=8000)
    citations: list[Citation]
    followUpQuestions: list[str] = Field(max_length=6)
    confidence: float | None = Field(None, ge=0, le=1)
    modelMetadata: dict | None = None
