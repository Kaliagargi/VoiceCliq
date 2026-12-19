"""Connect the scoped graph store to the pipeline's live evidence and retrieval ports."""

from ..contracts import Evidence, Focus, RequestContext, require_text_tuple
from ..errors import InputValidationError
from .schema import GraphIntegrityError, GraphRef, GraphSnapshot, RevisionScope
from .search import retrieve
from .store import GraphStore


class LiveGraphAccess:
    """Implements both live evidence access and retrieval, excluding prepared revisions."""

    def __init__(self, store: GraphStore) -> None:
        if not callable(getattr(store, "snapshot", None)) or not callable(getattr(store, "get_evidence", None)):
            raise InputValidationError("Live graph access requires a graph store.")
        self.store = store

    def _live_snapshot(self, context: RequestContext, lesson_id: str, revision: str) -> GraphSnapshot:
        """Authorize and load only a completed live revision in the caller's scope."""
        if not isinstance(context, RequestContext):
            raise InputValidationError("Expected an authorised RequestContext.")
        ref = GraphRef(RevisionScope(context.owner_scope, lesson_id, revision))
        snapshot = self.store.snapshot(context, ref)
        if snapshot.spec.mode != "live":
            raise GraphIntegrityError("Prepared fixture graphs are unavailable through live graph ports.")
        return snapshot

    def get_evidence(self, lesson_id: str, revision: str, evidence_ids: tuple[str, ...],
                     context: RequestContext) -> tuple[Evidence, ...]:
        """Return requested source evidence in a live graph, preserving explicit review states."""
        require_text_tuple(evidence_ids, "evidence IDs")
        snapshot = self._live_snapshot(context, lesson_id, revision)
        return self.store.get_evidence(context, snapshot.ref, evidence_ids)

    def retrieve(self, focus: Focus, query: str, context: RequestContext) -> tuple[Evidence, ...]:
        """Return accepted evidence candidates for the live retrieval port."""
        if not isinstance(focus, Focus):
            raise InputValidationError("Expected a typed Focus.")
        snapshot = self._live_snapshot(context, focus.lesson_id, focus.revision)
        return retrieve(snapshot, query, focus).graph.evidence
