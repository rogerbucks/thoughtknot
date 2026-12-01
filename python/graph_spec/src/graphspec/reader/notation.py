"""The plain notation's reader (editor spec §77, notation_read_directly).

It reads one block written in the notation to its reading: the things, links, uses and problems
both readers give alike. The rules are said once, in the notation part of
requirements/graph-spec-grammar.json. packages/graph-spec/src/reader/notation.js follows the same
steps, function for function, and python/graph_spec/tests/notation/agreement.json holds both to
the same readings.
Its parts are in the notation_*.py modules beside it."""

from __future__ import annotations

from graphspec.reader.whitespace import strip
from graphspec.reader.notation_text import (
    NOTATION_FORMAT,
    BLOCKS,
    OLD_WORDS,
    RETIRED,
    ROUTES,
    SENTENCE_LINKS,
    NOTATION_LIMITS,
    GQL_START,
    name_key,
    format_of,
)
from graphspec.reader.notation_state import (
    _ReaderState,
    _notation_header,
    nearest_block,
)
from graphspec.reader.notation_lines import (
    _lines_of,
    _read_line,
)

__all__ = [
    "read_notation",
    "format_of",
    "NOTATION_FORMAT",
    "NOTATION_LIMITS",
    "BLOCKS",
    "OLD_WORDS",
    "RETIRED",
    "ROUTES",
    "SENTENCE_LINKS",
    "GQL_START",
    "name_key",
    "nearest_block",
]


def read_notation(block: str) -> dict:
    """One block in the plain notation, read to its reading (grammar file, notation.reading). A
    line that cannot be read adds nothing and gives its problem; every other line is still read
    (decision D-13)."""
    raws = block.split("\n")
    at = next((i for i, raw in enumerate(raws) if strip(raw)), -1)
    head = _notation_header("" if at < 0 else raws[at])
    reading = {
        "graph": head["graph"],
        "block": head["block"],
        "format": head["format"],
        "things": [],
        "links": [],
        "uses": [],
        "problems": [],
    }
    if head["problem"]:
        problem = {"line": 1 if at < 0 else at + 1, "code": head["problem"]}
        if head.get("near"):
            problem["block"] = head["near"]
        reading["problems"].append(problem)
        return reading
    st = _ReaderState(head["block"])
    if head["format"] is None:
        st.problems.append({"line": at + 1, "code": "GN551"})
    for line in _lines_of(raws, at + 1, st):
        _read_line(line, st, 0, None)
    reading["things"] = [
        {"name": t["name"], "kinds": t["kinds"], "props": dict(t["props"]), "line": t["line"]}
        for t in st.things.values()
    ]
    reading["links"] = [
        {**k, "from": st.name_of(k["from"]), "to": st.name_of(k["to"]), "props": dict(k["props"])}
        for k in st.links
    ]
    reading["uses"] = st.uses
    reading["problems"] = sorted(st.problems, key=lambda p: p["line"])
    return reading
