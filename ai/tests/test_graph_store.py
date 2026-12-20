import sqlite3
import unittest
from contextlib import closing
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory

from pipeline.contracts import RequestContext
from pipeline.errors import AccessDeniedError, InputValidationError
from pipeline.graph.schema import GraphConflictError, GraphError, RevisionSpec
from pipeline.graph.store import SQLiteGraphStore


def context(owner="owner", lesson="lesson"):
    return RequestContext(owner, "session", (lesson,), "en", "request")


def revision_spec(**changes):
    spec = RevisionSpec("a" * 64, "pdf", "prepared", "en", "1", "parser", "model", "prompt", "rules", page_count=1)
    return replace(spec, **changes)


class RevisionStoreTests(unittest.TestCase):
    def setUp(self):
        self.store = SQLiteGraphStore()
        self.addCleanup(self.store.close)
        self.ctx = context()
        self.spec = revision_spec()

    def test_begin_revision_isolates_owners_and_versions(self):
        first = self.store.begin_revision(self.ctx, "lesson", self.spec)
        other = self.store.begin_revision(context("other"), "lesson", self.spec)
        changed = self.store.begin_revision(self.ctx, "lesson", revision_spec(rule_version="2"))
        self.assertNotEqual(first.scope, other.scope)
        self.assertNotEqual(first.scope.revision, changed.scope.revision)
        self.assertIsNone(self.store.active_ref(self.ctx, "lesson"))
        with self.assertRaises(GraphConflictError):
            self.store.begin_revision(self.ctx, "lesson", self.spec)
        with self.assertRaises(AccessDeniedError):
            self.store.begin_revision(self.ctx, "private", self.spec)
        with self.assertRaises(InputValidationError):
            self.store.begin_revision(self.ctx, "lesson", revision_spec(language="fr"))

    def test_fail_revision_releases_matching_build(self):
        build = self.store.begin_revision(self.ctx, "lesson", self.spec)
        with self.assertRaises(AccessDeniedError):
            self.store.fail_revision(context("other"), build)
        with self.assertRaises(GraphConflictError):
            self.store.fail_revision(self.ctx, replace(build, token="wrong"))
        self.store.fail_revision(self.ctx, build)
        with self.assertRaises(GraphConflictError):
            self.store.fail_revision(self.ctx, build)
        retry = self.store.begin_revision(self.ctx, "lesson", self.spec)
        self.assertNotEqual(retry.scope, build.scope)

    def test_persistent_schema_and_multi_connection_build_conflict(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "graph.db"
            first = SQLiteGraphStore(path)
            second = SQLiteGraphStore(path)
            try:
                build = first.begin_revision(self.ctx, "lesson", self.spec)
                with self.assertRaises(GraphConflictError):
                    second.begin_revision(self.ctx, "lesson", self.spec)
                second.fail_revision(self.ctx, build)
                self.assertNotEqual(first.begin_revision(self.ctx, "lesson", self.spec).scope, build.scope)
            finally:
                first.close()
                second.close()
            with closing(sqlite3.connect(path)) as db:
                self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], 1)
                db.execute("PRAGMA user_version=999")
            with self.assertRaises(GraphError):
                SQLiteGraphStore(path)
