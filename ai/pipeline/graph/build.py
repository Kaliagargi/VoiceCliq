"""Deterministic graph identity and relation rules, independent of persistence."""

from collections.abc import Mapping
from dataclasses import dataclass

from ..contracts import Lesson, PdfLocation, VideoLocation, require_text, require_text_tuple
from ..errors import InputValidationError
from ..validation import validate_prepared_lesson
from .schema import (ClaimEvidence, Edge, GraphIntegrityError, GraphManifest, LiteralValue, ManifestItem, NODE_KINDS, Node,
                     RevisionScope, canonical_json, stable_id)


@dataclass(frozen=True, slots=True)
class RelationRule:
    """Allowed subject/target kinds or literal type and cardinality."""

    subjects: frozenset[str]
    objects: frozenset[str] = frozenset()
    literal_types: tuple[type, ...] = ()
    single_value: bool = False


_READABLE = frozenset({"page", "section", "example", "block", "figure", "table", "caption", "footnote"})
_RULES = {
    "CONTAINS": RelationRule(frozenset({"document", "page", "section", "example", "figure", "table", "row", "visual_state"}), NODE_KINDS - {"document"}),
    "HAS_SERIES": RelationRule(frozenset({"figure", "visual_state"}), frozenset({"curve"})),
    "DEFINED_BY": RelationRule(frozenset({"curve", "concept"}), frozenset({"equation"}), single_value=True),
    "DERIVED_VERTEX": RelationRule(frozenset({"equation", "curve"}), frozenset({"point"}), single_value=True),
    "HAS_STYLE": RelationRule(frozenset({"curve", "diagram_component"}), frozenset({"label"}), single_value=True),
    "HAS_UNIT": RelationRule(frozenset({"column", "row", "cell", "curve", "equation", "point", "block"}), frozenset({"unit"}), single_value=True),
    "HAS_COLUMN_HEADER": RelationRule(frozenset({"cell"}), frozenset({"column"}), single_value=True),
    "HAS_ROW_HEADER": RelationRule(frozenset({"cell"}), frozenset({"row"}), single_value=True),
    "FLOWS_TO": RelationRule(frozenset({"diagram_component"}), frozenset({"diagram_component"})),
    "CAPTION_OF": RelationRule(frozenset({"caption"}), frozenset({"figure", "table", "visual_state"})),
    "CONTINUES_ON": RelationRule(_READABLE, _READABLE),
    "READING_ORDER": RelationRule(_READABLE, _READABLE),
    "EXCEPT_WHEN": RelationRule(NODE_KINDS, frozenset({"condition"})),
    "QUALIFIES": RelationRule(frozenset({"footnote", "condition", "caption"}), NODE_KINDS),
    "SUPERSEDES": RelationRule(frozenset({"visual_state", "observation"}), frozenset({"visual_state", "observation"})),
    "VALUE": RelationRule(frozenset({"cell", "point", "block", "equation"}), literal_types=(str, int, float, bool), single_value=True),
    "EXPRESSION": RelationRule(frozenset({"equation"}), literal_types=(str,), single_value=True),
    "COEFFICIENT_A": RelationRule(frozenset({"equation"}), literal_types=(int, float), single_value=True),
    "COEFFICIENT_H": RelationRule(frozenset({"equation"}), literal_types=(int, float), single_value=True),
    "COEFFICIENT_K": RelationRule(frozenset({"equation"}), literal_types=(int, float), single_value=True),
    "DOMAIN_MIN": RelationRule(frozenset({"equation", "curve"}), literal_types=(int, float), single_value=True),
    "DOMAIN_MAX": RelationRule(frozenset({"equation", "curve"}), literal_types=(int, float), single_value=True),
    "PLOT_MIN": RelationRule(frozenset({"curve", "equation"}), literal_types=(int, float), single_value=True),
    "PLOT_MAX": RelationRule(frozenset({"curve", "equation"}), literal_types=(int, float), single_value=True),
    "LABEL": RelationRule(NODE_KINDS, literal_types=(str,), single_value=True),
}


def relation_rule(predicate: str) -> RelationRule:
    """Read a supported graph predicate rule or reject an unknown relationship."""
    require_text(predicate, "predicate")
    if predicate not in _RULES:
        raise GraphIntegrityError("Unsupported graph predicate.")
    return _RULES[predicate]


def mint_node(scope: RevisionScope, kind: str, local_anchor: str, attrs: Mapping[str, object], *,
              name: str, parent_id: str | None = None, item_id: str | None = None,
              visual_id: str | None = None) -> Node:
    """Derive a stable node ID from scope, kind, parent and local source anchor."""
    if not isinstance(scope, RevisionScope) or not isinstance(attrs, Mapping) or any(not isinstance(key, str) for key in attrs):
        raise InputValidationError("Node requires a revision scope and string-keyed attributes.")
    return Node(scope, stable_id(*scope.key, kind, parent_id, local_anchor), kind, local_anchor,
                name, parent_id, item_id, visual_id, canonical_json(dict(attrs)))


def validate_relation(subject_kind: str, predicate: str, object_kind: str | None,
                      literal: LiteralValue | None) -> None:
    """Enforce allowed node pairs or typed literals for one graph relationship."""
    rule = relation_rule(predicate)
    if subject_kind not in rule.subjects:
        raise GraphIntegrityError("Unsupported subject kind for graph predicate.")
    if object_kind is not None:
        if literal is not None or object_kind not in rule.objects:
            raise GraphIntegrityError("Unsupported target kind for graph predicate.")
    elif literal is None or type(literal) not in rule.literal_types:
        raise GraphIntegrityError("Unsupported literal type for graph predicate.")


def make_edge(scope: RevisionScope, subject: Node, predicate: str, *, object_node: Node | None = None,
              literal: LiteralValue | None = None, polarity: bool, qualifiers: tuple[str, ...] = (),
              condition_ids: tuple[str, ...] = (), evidence: tuple[ClaimEvidence, ...], extraction_version: str) -> Edge:
    """Construct a proposed claim with typed targets, polarity and scoped identity."""
    if not isinstance(subject, Node) or subject.scope != scope or (object_node is not None and
            (not isinstance(object_node, Node) or object_node.scope != scope)):
        raise GraphIntegrityError("Claim endpoints must be nodes in the same revision.")
    validate_relation(subject.kind, predicate, object_node.kind if object_node else None, literal)
    target = object_node.id if object_node else None
    # Sorting makes identity independent of discovery order, while preserving the condition facts.
    require_text_tuple(qualifiers, "qualifiers")
    require_text_tuple(condition_ids, "condition_ids")
    qualifier_tuple = tuple(sorted(qualifiers))
    condition_tuple = tuple(sorted(condition_ids))
    edge_id = stable_id(*scope.key, subject.id, predicate, target, literal, polarity, qualifier_tuple, condition_tuple)
    return Edge(scope, edge_id, subject.id, predicate, target, literal, polarity, qualifier_tuple,
                condition_tuple, evidence, "proposed", extraction_version)


def claims_conflict(left: Edge, right: Edge) -> bool:
    """Identify contradictory polarity or competing single-valued facts in the same scope."""
    if (left.scope, left.subject_id, left.predicate, tuple(sorted(left.qualifiers)), tuple(sorted(left.condition_ids))) != (
            right.scope, right.subject_id, right.predicate, tuple(sorted(right.qualifiers)), tuple(sorted(right.condition_ids))):
        return False
    same_object = left.object_id == right.object_id and left.literal == right.literal
    if type(left.literal) is bool or type(right.literal) is bool:
        same_object = same_object and type(left.literal) is type(right.literal)
    if same_object:
        return left.polarity != right.polarity
    return left.polarity and right.polarity and relation_rule(left.predicate).single_value


def manifest_from_lesson(lesson: Lesson | dict, *, coverage: float | None = None,
                         warnings: tuple[str, ...] = ()) -> GraphManifest:
    """Project a typed live or prepared runtime lesson into revision navigation anchors."""
    if isinstance(lesson, Lesson):
        data = lesson.to_dict()
        coverage = lesson.coverage if coverage is None else coverage
        warnings = lesson.warnings + warnings
    elif isinstance(lesson, dict) and lesson.get("mode") == "prepared":
        validate_prepared_lesson(lesson)
        data = lesson
        if coverage is None:
            raise InputValidationError("Prepared graph manifests require declared fixture coverage.")
    else:
        raise InputValidationError("Expected a typed live lesson or prepared runtime lesson.")
    if data["source_type"] == "pdf":
        items = tuple(ManifestItem(block["id"], PdfLocation(page["page"], block["id"]), block.get("visual_id"))
                      for page in data["pages"] for block in page["blocks"])
    else:
        items = tuple(ManifestItem(moment["id"], VideoLocation(moment["observed_ms"], moment.get("end_ms")), moment.get("visual_id"))
                      for moment in data["moments"])
    return GraphManifest(items, coverage, warnings, lesson=lesson if isinstance(lesson, Lesson) else None)
