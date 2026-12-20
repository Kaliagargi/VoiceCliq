"""Internal endpoints called only by the Express backend (never by browsers).

Every request must carry X-API-Key equal to AI_SERVICE_API_KEY. The service refuses to serve these
routes when the key is not configured, so an unconfigured deployment fails closed.
"""

from __future__ import annotations

import hmac
import logging
import os
from uuid import uuid4

from fastapi import APIRouter, Header, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from .contracts import ANALYSIS_CONTRACT_VERSION, TUTOR_CONTRACT_VERSION, TutorRequest, VideoAnalysisInput
from .errors import ServiceError
from .service import AnalysisService

logger = logging.getLogger("drishtiai.video_service.api")
router = APIRouter()
_state: dict = {}


def service() -> AnalysisService:
    if "analysis" not in _state:
        _state["analysis"] = AnalysisService()
    return _state["analysis"]


def tutor_factory():
    if "tutor" not in _state:
        from .tutor import GeminiTutor
        model = (os.getenv("DRISHTIAI_TUTOR_MODEL") or os.getenv("DRISHTIAI_INTENT_MODEL") or "").strip()
        _state["tutor"] = GeminiTutor(model)
    return _state["tutor"]


def error_response(exc: ServiceError, request_id: str) -> JSONResponse:
    return JSONResponse({"error": {"code": exc.code, "message": exc.message, "retryable": exc.retryable},
                         "requestId": request_id}, status_code=exc.status)


def _authorise(key: str | None, version: str | None, expected_version: str) -> None:
    configured = os.getenv("AI_SERVICE_API_KEY", "")
    if len(configured) < 16:
        raise ServiceError("AI_SERVICE_KEY_NOT_CONFIGURED", "The internal API key is not configured.", 503,
                           retryable=False)
    if not key or not hmac.compare_digest(key.encode(), configured.encode()):
        raise ServiceError("UNAUTHORIZED", "Invalid service credentials.", 401, retryable=False)
    if version and version != expected_version:
        raise ServiceError("CONTRACT_VERSION_MISMATCH", f"Expected contract version {expected_version}.", 409,
                           retryable=False)


def serialise(model) -> dict:
    """Drop absent optional fields but keep confidence=null, which the contract requires to be present."""
    data = model.model_dump(exclude_none=True)
    for item, original in zip(data.get("descriptions", []), getattr(model, "descriptions", [])):
        item["confidence"] = original.confidence
    return data


async def _body(request: Request, model):
    try:
        return model.model_validate(await request.json())
    except (ValidationError, ValueError) as exc:
        raise ServiceError("CONTRACT_VIOLATION", "The request does not match the contract.", 422,
                           retryable=False) from exc


@router.get("/ready")
def ready():
    checks = service().readiness()
    return JSONResponse({"ready": all(checks.values()), "checks": checks}, status_code=200 if all(checks.values())
                        else 503)


@router.post("/analyze")
async def analyze(request: Request, x_api_key: str | None = Header(None),
                  x_contract_version: str | None = Header(None), x_request_id: str | None = Header(None)):
    request_id = (x_request_id or uuid4().hex)[:64]
    try:
        _authorise(x_api_key, x_contract_version, ANALYSIS_CONTRACT_VERSION)
        payload = await _body(request, VideoAnalysisInput)
        from starlette.concurrency import run_in_threadpool
        output = await run_in_threadpool(service().analyse, payload)
        return serialise(output)
    except ServiceError as exc:
        logger.warning("analyze failed code=%s request=%s", exc.code, request_id)
        return error_response(exc, request_id)
    except Exception:
        logger.exception("analyze crashed request=%s", request_id)
        return error_response(ServiceError("INTERNAL_ERROR", "The AI service failed unexpectedly.", 500), request_id)


@router.post("/tutor/ask")
async def tutor_ask(request: Request, x_api_key: str | None = Header(None),
                    x_contract_version: str | None = Header(None), x_request_id: str | None = Header(None)):
    request_id = (x_request_id or uuid4().hex)[:64]
    try:
        _authorise(x_api_key, x_contract_version, TUTOR_CONTRACT_VERSION)
        payload = await _body(request, TutorRequest)
        from starlette.concurrency import run_in_threadpool
        output = await run_in_threadpool(tutor_factory().answer, payload)
        return serialise(output)
    except ServiceError as exc:
        logger.warning("tutor failed code=%s request=%s", exc.code, request_id)
        return error_response(exc, request_id)
    except Exception:
        logger.exception("tutor crashed request=%s", request_id)
        return error_response(ServiceError("INTERNAL_ERROR", "The AI service failed unexpectedly.", 500), request_id)
