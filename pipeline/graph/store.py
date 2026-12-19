"""Revision-scoped SQLite graph storage with explicit write transactions."""

import json
import sqlite3
from contextlib import contextmanager
from os import PathLike
from threading import RLock
from time import time
from typing import Iterator, Protocol
from uuid import uuid4

from ..contracts import RequestContext, record_dict, require_text
from ..errors import InputValidationError
from .schema import (Alias, BuildHandle, GraphConflictError, GraphError, GraphIntegrityError, GraphNotFoundError,
                     GraphRef, Node, RevisionScope, RevisionSpec, canonical_json, normalize_label)

GRAPH_SCHEMA_VERSION = 1

_SCHEMA = """
CREATE TABLE IF NOT EXISTS revisions (
    owner_scope TEXT NOT NULL, lesson_id TEXT NOT NULL, revision TEXT NOT NULL,
    fingerprint TEXT NOT NULL, spec_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('building','complete','failed')),
    build_token TEXT NOT NULL, base_revision TEXT, generation INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 0 CHECK(active IN (0,1)), manifest_json TEXT,
    created_at REAL NOT NULL,
    PRIMARY KEY(owner_scope, lesson_id, revision),
    CHECK(active = 0 OR status = 'complete')
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_revision
    ON revisions(owner_scope, lesson_id) WHERE active=1;
CREATE UNIQUE INDEX IF NOT EXISTS one_matching_complete
    ON revisions(owner_scope, lesson_id, fingerprint) WHERE status='complete';
CREATE UNIQUE INDEX IF NOT EXISTS one_matching_build
    ON revisions(owner_scope, lesson_id, fingerprint) WHERE status='building';

CREATE TABLE IF NOT EXISTS nodes (
    owner_scope TEXT NOT NULL, lesson_id TEXT NOT NULL, revision TEXT NOT NULL,
    node_id TEXT NOT NULL, kind TEXT NOT NULL, local_anchor TEXT NOT NULL,
    name TEXT NOT NULL, normalized_name TEXT NOT NULL, parent_id TEXT, item_id TEXT, visual_id TEXT,
    attributes_json TEXT NOT NULL,
    PRIMARY KEY(owner_scope, lesson_id, revision, node_id),
    FOREIGN KEY(owner_scope, lesson_id, revision) REFERENCES revisions ON DELETE CASCADE,
    FOREIGN KEY(owner_scope, lesson_id, revision, parent_id) REFERENCES nodes ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS node_labels
    ON nodes(owner_scope, lesson_id, revision, normalized_name);
CREATE INDEX IF NOT EXISTS node_items
    ON nodes(owner_scope, lesson_id, revision, item_id, visual_id);
CREATE TABLE IF NOT EXISTS aliases (
    owner_scope TEXT NOT NULL, lesson_id TEXT NOT NULL, revision TEXT NOT NULL,
    node_id TEXT NOT NULL, alias TEXT NOT NULL, normalized_alias TEXT NOT NULL,
    PRIMARY KEY(owner_scope, lesson_id, revision, node_id, alias),
    FOREIGN KEY(owner_scope, lesson_id, revision, node_id) REFERENCES nodes ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS alias_labels
    ON aliases(owner_scope, lesson_id, revision, normalized_alias);

CREATE TABLE IF NOT EXISTS evidence (
    owner_scope TEXT NOT NULL, lesson_id TEXT NOT NULL, revision TEXT NOT NULL,
    evidence_id TEXT NOT NULL, record_json TEXT NOT NULL,
    review_state TEXT NOT NULL CHECK(review_state IN ('proposed','accepted','disputed','rejected')),
    reviewer TEXT,
    PRIMARY KEY(owner_scope, lesson_id, revision, evidence_id),
    FOREIGN KEY(owner_scope, lesson_id, revision) REFERENCES revisions ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS edges (
    owner_scope TEXT NOT NULL, lesson_id TEXT NOT NULL, revision TEXT NOT NULL,
    edge_id TEXT NOT NULL, subject_id TEXT NOT NULL, predicate TEXT NOT NULL,
    object_id TEXT, literal_json TEXT, polarity INTEGER NOT NULL CHECK(polarity IN (0,1)),
    qualifiers_json TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('proposed','accepted','disputed','rejected')),
    extraction_version TEXT NOT NULL, reviewer TEXT,
    PRIMARY KEY(owner_scope, lesson_id, revision, edge_id),
    CHECK((object_id IS NULL) != (literal_json IS NULL)),
    FOREIGN KEY(owner_scope, lesson_id, revision) REFERENCES revisions ON DELETE CASCADE,
    FOREIGN KEY(owner_scope, lesson_id, revision, subject_id) REFERENCES nodes ON DELETE CASCADE,
    FOREIGN KEY(owner_scope, lesson_id, revision, object_id) REFERENCES nodes ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS outgoing_edges ON edges(owner_scope, lesson_id, revision, subject_id, predicate);
CREATE INDEX IF NOT EXISTS incoming_edges ON edges(owner_scope, lesson_id, revision, object_id, predicate);
CREATE TABLE IF NOT EXISTS claim_evidence (
    owner_scope TEXT NOT NULL, lesson_id TEXT NOT NULL, revision TEXT NOT NULL,
    edge_id TEXT NOT NULL, evidence_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('supports','contradicts')),
    PRIMARY KEY(owner_scope, lesson_id, revision, edge_id, evidence_id),
    FOREIGN KEY(owner_scope, lesson_id, revision, edge_id) REFERENCES edges ON DELETE CASCADE,
    FOREIGN KEY(owner_scope, lesson_id, revision, evidence_id) REFERENCES evidence ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS edge_conditions (
    owner_scope TEXT NOT NULL, lesson_id TEXT NOT NULL, revision TEXT NOT NULL,
    edge_id TEXT NOT NULL, condition_id TEXT NOT NULL,
    PRIMARY KEY(owner_scope, lesson_id, revision, edge_id, condition_id),
    FOREIGN KEY(owner_scope, lesson_id, revision, edge_id) REFERENCES edges ON DELETE CASCADE,
    FOREIGN KEY(owner_scope, lesson_id, revision, condition_id) REFERENCES nodes ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS search_chunks (
    owner_scope TEXT NOT NULL, lesson_id TEXT NOT NULL, revision TEXT NOT NULL,
    chunk_id TEXT NOT NULL, text TEXT NOT NULL, heading_path_json TEXT NOT NULL, item_ids_json TEXT NOT NULL,
    PRIMARY KEY(owner_scope, lesson_id, revision, chunk_id),
    FOREIGN KEY(owner_scope, lesson_id, revision) REFERENCES revisions ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS chunk_nodes (
    owner_scope TEXT NOT NULL, lesson_id TEXT NOT NULL, revision TEXT NOT NULL,
    chunk_id TEXT NOT NULL, node_id TEXT NOT NULL,
    PRIMARY KEY(owner_scope, lesson_id, revision, chunk_id, node_id),
    FOREIGN KEY(owner_scope, lesson_id, revision, chunk_id) REFERENCES search_chunks ON DELETE CASCADE,
    FOREIGN KEY(owner_scope, lesson_id, revision, node_id) REFERENCES nodes ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS chunk_evidence (
    owner_scope TEXT NOT NULL, lesson_id TEXT NOT NULL, revision TEXT NOT NULL,
    chunk_id TEXT NOT NULL, evidence_id TEXT NOT NULL,
    PRIMARY KEY(owner_scope, lesson_id, revision, chunk_id, evidence_id),
    FOREIGN KEY(owner_scope, lesson_id, revision, chunk_id) REFERENCES search_chunks ON DELETE CASCADE,
    FOREIGN KEY(owner_scope, lesson_id, revision, evidence_id) REFERENCES evidence ON DELETE CASCADE
);
"""

_SCOPE_WHERE = "owner_scope=? AND lesson_id=? AND revision=?"


class GraphStore(Protocol):
    """Storage boundary for scoped graph lifecycle and immutable revisions."""

    def begin_revision(self, context: RequestContext, lesson_id: str, spec: RevisionSpec) -> BuildHandle: ...
    def active_ref(self, context: RequestContext, lesson_id: str) -> GraphRef | None: ...
    def fail_revision(self, context: RequestContext, build: BuildHandle) -> None: ...
    def add_node(self, context: RequestContext, build: BuildHandle, node: Node) -> Node: ...
    def add_alias(self, context: RequestContext, build: BuildHandle, alias: Alias) -> Alias: ...


class SQLiteGraphStore:
    """Local SQLite implementation; all data access uses the revision composite key."""

    def __init__(self, database: str | PathLike[str] = ":memory:") -> None:
        """Open a database and initialize schema v1 with enforced composite foreign keys."""
        self._lock = RLock()
        try:
            self._db = sqlite3.connect(database, isolation_level=None, timeout=5, check_same_thread=False)
            self._db.row_factory = sqlite3.Row
            self._db.execute("PRAGMA foreign_keys=ON")
            version = self._db.execute("PRAGMA user_version").fetchone()[0]
            if version not in (0, GRAPH_SCHEMA_VERSION):
                raise GraphError(f"Unsupported graph database schema version {version}.")
            if version == 0:
                self._db.executescript(f"BEGIN IMMEDIATE;\n{_SCHEMA}\nPRAGMA user_version={GRAPH_SCHEMA_VERSION};\nCOMMIT;")
        except (sqlite3.Error, GraphError) as exc:
            if hasattr(self, "_db"):
                self._db.close()
            if isinstance(exc, GraphError):
                raise
            raise GraphError("Cannot initialize graph database.") from exc

    def close(self) -> None:
        """Release the connection after outstanding operations finish."""
        with self._lock:
            self._db.close()

    @contextmanager
    def _transaction(self, *, write: bool = False) -> Iterator[sqlite3.Connection]:
        """Serialize connection access; roll back every failed operation."""
        with self._lock:
            try:
                self._db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
                yield self._db
                self._db.commit()
            except BaseException as exc:
                if self._db.in_transaction:
                    self._db.rollback()
                if isinstance(exc, sqlite3.IntegrityError):
                    raise GraphIntegrityError("Graph database constraint failed.") from exc
                if isinstance(exc, sqlite3.Error):
                    raise GraphError("Graph database operation failed.") from exc
                raise

    @staticmethod
    def _authorize(context: RequestContext, scope: RevisionScope) -> None:
        """Authorize a composite revision scope before any SQL read or write."""
        if not isinstance(context, RequestContext) or not isinstance(scope, RevisionScope):
            raise InputValidationError("Graph operations require a RequestContext and revision scope.")
        context.require_lesson(scope.lesson_id, scope.owner_scope)

    @staticmethod
    def _revision_row(db: sqlite3.Connection, scope: RevisionScope) -> sqlite3.Row:
        """Load exactly one scoped revision or raise a typed missing-record error."""
        row = db.execute(f"SELECT * FROM revisions WHERE {_SCOPE_WHERE}", scope.key).fetchone()
        if row is None:
            raise GraphNotFoundError("Graph revision is unavailable.")
        return row

    def _require_build(self, db: sqlite3.Connection, context: RequestContext, build: BuildHandle) -> sqlite3.Row:
        """Check caller scope, handle token and mutable building status."""
        if not isinstance(build, BuildHandle):
            raise InputValidationError("Expected a graph build handle.")
        self._authorize(context, build.scope)
        row = self._revision_row(db, build.scope)
        if build.reused or row["status"] != "building" or row["build_token"] != build.token:
            raise GraphConflictError("Graph build is immutable or the handle is stale.")
        return row

    @staticmethod
    def _touch(db: sqlite3.Connection, scope: RevisionScope) -> None:
        """Invalidate any prior validation report after a build mutation."""
        db.execute(f"UPDATE revisions SET generation=generation+1 WHERE {_SCOPE_WHERE}", scope.key)

    def begin_revision(self, context: RequestContext, lesson_id: str, spec: RevisionSpec) -> BuildHandle:
        """Reuse only complete matching content or allocate a new isolated build."""
        if not isinstance(context, RequestContext) or not isinstance(spec, RevisionSpec):
            raise InputValidationError("Expected an authorised context and RevisionSpec.")
        context.require_lesson(lesson_id, context.owner_scope)
        if spec.language != context.language:
            raise InputValidationError("Revision language must match the caller context.")
        identity = (context.owner_scope, lesson_id)
        fingerprint = spec.fingerprint
        with self._transaction(write=True) as db:
            matched = db.execute("SELECT revision, build_token FROM revisions WHERE owner_scope=? AND lesson_id=? AND fingerprint=? AND status='complete'",
                                 (*identity, fingerprint)).fetchone()
            if matched is not None:
                return BuildHandle(RevisionScope(*identity, matched["revision"]), matched["build_token"], reused=True)
            if db.execute("SELECT 1 FROM revisions WHERE owner_scope=? AND lesson_id=? AND fingerprint=? AND status='building'",
                          (*identity, fingerprint)).fetchone() is not None:
                raise GraphConflictError("A matching graph build is already in progress.")
            active = db.execute("SELECT revision FROM revisions WHERE owner_scope=? AND lesson_id=? AND active=1", identity).fetchone()
            scope = RevisionScope(*identity, uuid4().hex)
            token = uuid4().hex
            db.execute("INSERT INTO revisions(owner_scope,lesson_id,revision,fingerprint,spec_json,status,build_token,base_revision,created_at) VALUES(?,?,?,?,?,'building',?,?,?)",
                       (*scope.key, fingerprint, canonical_json(record_dict(spec)), token, active["revision"] if active else None, time()))
            return BuildHandle(scope, token)

    def active_ref(self, context: RequestContext, lesson_id: str) -> GraphRef | None:
        """Return the currently active completed revision for an authorised lesson."""
        if not isinstance(context, RequestContext):
            raise InputValidationError("Expected an authorised context.")
        context.require_lesson(lesson_id, context.owner_scope)
        with self._transaction() as db:
            row = db.execute("SELECT revision FROM revisions WHERE owner_scope=? AND lesson_id=? AND active=1 AND status='complete'",
                             (context.owner_scope, lesson_id)).fetchone()
            return GraphRef(RevisionScope(context.owner_scope, lesson_id, row["revision"])) if row else None

    def fail_revision(self, context: RequestContext, build: BuildHandle) -> None:
        """Mark a failed build without altering any active published revision."""
        with self._transaction(write=True) as db:
            self._require_build(db, context, build)
            db.execute(f"UPDATE revisions SET status='failed' WHERE {_SCOPE_WHERE}", build.scope.key)

    @staticmethod
    def _node_from_row(scope: RevisionScope, row: sqlite3.Row) -> Node:
        """Decode an entity row into its validated scoped identity record."""
        return Node(scope, row["node_id"], row["kind"], row["local_anchor"], row["name"], row["parent_id"],
                    row["item_id"], row["visual_id"], row["attributes_json"])

    def _node(self, db: sqlite3.Connection, scope: RevisionScope, node_id: str) -> Node:
        """Read only the requested node within a previously authorised revision."""
        require_text(node_id, "node ID")
        row = db.execute(f"SELECT * FROM nodes WHERE {_SCOPE_WHERE} AND node_id=?", (*scope.key, node_id)).fetchone()
        if row is None:
            raise GraphNotFoundError("Node is unavailable in the graph revision.")
        return self._node_from_row(scope, row)

    def add_node(self, context: RequestContext, build: BuildHandle, node: Node) -> Node:
        """Insert a stable entity, reusing identical content and rejecting conflicting IDs."""
        with self._transaction(write=True) as db:
            self._require_build(db, context, build)
            scope = build.scope
            if not isinstance(node, Node) or node.scope != scope:
                raise GraphIntegrityError("Node must belong to the build revision.")
            row = db.execute(f"SELECT * FROM nodes WHERE {_SCOPE_WHERE} AND node_id=?", (*scope.key, node.id)).fetchone()
            if row is not None:
                if self._node_from_row(scope, row) != node:
                    raise GraphConflictError("Conflicting content for a stable node ID.")
                return node
            if node.parent_id is not None:
                self._node(db, scope, node.parent_id)
            db.execute("INSERT INTO nodes VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                       (*scope.key, node.id, node.kind, node.local_anchor, node.name, normalize_label(node.name),
                        node.parent_id, node.item_id, node.visual_id, node.attributes_json))
            self._touch(db, scope)
            return node

    def add_alias(self, context: RequestContext, build: BuildHandle, alias: Alias) -> Alias:
        """Persist an independent alias in the same revision as its existing entity."""
        with self._transaction(write=True) as db:
            self._require_build(db, context, build)
            if not isinstance(alias, Alias):
                raise InputValidationError("Expected a typed node alias.")
            self._node(db, build.scope, alias.node_id)
            cursor = db.execute("INSERT OR IGNORE INTO aliases VALUES(?,?,?,?,?,?)",
                                (*build.scope.key, alias.node_id, alias.text, normalize_label(alias.text)))
            if cursor.rowcount:
                self._touch(db, build.scope)
            return alias
