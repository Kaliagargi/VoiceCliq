import unittest
from dataclasses import replace

from pipeline.errors import AccessDeniedError
from pipeline.graph.build import mint_node
from pipeline.graph.schema import Alias, GraphConflictError, GraphIntegrityError, GraphNotFoundError
from pipeline.graph.store import SQLiteGraphStore
from test_graph_store import context, revision_spec


class NodeStoreTests(unittest.TestCase):
    def setUp(self):
        self.store = SQLiteGraphStore()
        self.addCleanup(self.store.close)
        self.ctx = context()
        self.build = self.store.begin_revision(self.ctx, "lesson", revision_spec())

    def test_create_node_and_idempotent_retry(self):
        node = mint_node(self.build.scope, "example", "e1", {"label": "Example 1"}, name="Example 1")
        self.assertEqual(self.store.add_node(self.ctx, self.build, node), node)
        self.assertEqual(self.store.add_node(self.ctx, self.build, node), node)
        with self.assertRaises(GraphConflictError):
            self.store.add_node(self.ctx, self.build, replace(node, name="Example changed"))
        child = mint_node(self.build.scope, "curve", "f", {}, name="f", parent_id=node.id)
        self.assertEqual(self.store.add_node(self.ctx, self.build, child).parent_id, node.id)

    def test_scope_and_parent_checks(self):
        other = self.store.begin_revision(context("other"), "lesson", revision_spec())
        parent = self.store.add_node(context("other"), other, mint_node(other.scope, "example", "e", {}, name="e"))
        with self.assertRaises(GraphIntegrityError):
            self.store.add_node(self.ctx, self.build, parent)
        scoped_child = mint_node(self.build.scope, "curve", "f", {}, name="f", parent_id=parent.id)
        with self.assertRaises(GraphNotFoundError):
            self.store.add_node(self.ctx, self.build, scoped_child)
        with self.assertRaises(AccessDeniedError):
            self.store.add_node(context("other"), self.build, scoped_child)

    def test_alias_creation_and_retry(self):
        node = self.store.add_node(self.ctx, self.build, mint_node(self.build.scope, "curve", "f", {}, name="f"))
        alias = Alias(node.id, "Solid curve")
        self.assertEqual(self.store.add_alias(self.ctx, self.build, alias), alias)
        self.assertEqual(self.store.add_alias(self.ctx, self.build, alias), alias)
        with self.assertRaises(GraphNotFoundError):
            self.store.add_alias(self.ctx, self.build, Alias("missing", "f"))
