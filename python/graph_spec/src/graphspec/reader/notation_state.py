"""What reading one block holds while it reads, the block's graph line, and the block name
nearest a word.

Part of the plain notation's reader: see graphspec/reader/notation.py."""

from __future__ import annotations

import re

from graphspec.reader.whitespace import strip
from graphspec.reader.notation_text import (
    NOTATION_FORMAT,
    SPEC_READ,
    BLOCKS,
    OLD_WORDS,
    RETIRED,
    KEPT,
    UNDER,
    NOTATION_LIMITS,
    GRAPH_LINE,
    GRAPH_NAME,
    FORMAT,
    SPEC,
    SPACES,
    UnreadError,
    name_key,
)


class _Line:
    """One line of the block after its run-on lines are joined, and the lines under it."""

    __slots__ = ("n", "indent", "gql", "text", "order", "fault", "children")

    def __init__(self, n, indent, gql, text, order, fault):
        self.n = n
        self.indent = indent
        self.gql = gql
        self.text = text
        self.order = order
        self.fault = fault
        self.children: list[_Line] = []


class _ReaderState:
    """What reading one block holds while it reads."""

    def __init__(self, block: str):
        self.block = block
        self.default_type = "RELATES_TO" if block == "Things" else None
        self.prefixes: set[str] = set()
        self.things: dict[str, dict] = {}
        self.links: list[dict] = []
        self.uses: list[dict] = []
        self.problems: list[dict] = []
        # the links of a chain the limits count, narrower to broader: up from a thing, and down
        self.up: dict[str, list[str]] = {}
        self.down: dict[str, list[str]] = {}

    def chain_limit(self, typ):
        """The chain limit a link of this type counts towards in this block, or None."""
        if typ is None:
            return None
        key = name_key(typ)
        if self.block == "Kinds" and key in ("kind of", "subkind of"):
            return (NOTATION_LIMITS["subkind_chain"], "GN567")
        if self.block == "Lists" and key == UNDER:
            return (NOTATION_LIMITS["list_depth"], "GN566")
        return None

    def apply(self, ops: list[dict], line: int) -> None:
        """Applies a line's staged ops, or none of them when a chain would run past its limit."""
        added = []
        for o in ops:
            if o["op"] != "link":
                continue
            limit = self.chain_limit(o["link"]["type"])
            if not limit:
                continue
            a, b = name_key(o["link"]["from"]), name_key(o["link"]["to"])
            long = _longest(a, self.down) + 1 + _longest(b, self.up)
            self.up.setdefault(a, []).append(b)
            self.down.setdefault(b, []).append(a)
            added.append((a, b))
            if long > limit[0]:
                for x, y in reversed(added):
                    self.up[x].pop()
                    self.down[y].pop()
                raise UnreadError(line, limit[1])
        for o in ops:
            if o["op"] == "thing":
                key = name_key(o["name"])
                t = self.things.get(key)
                if t is None:
                    t = {"name": o["name"], "kinds": [], "props": {}, "line": line, "keys": set()}
                    self.things[key] = t
                for kind in o["kinds"]:
                    if name_key(kind) not in t["keys"]:
                        t["keys"].add(name_key(kind))
                        t["kinds"].append(kind)
                t["props"].update(o["props"])
            elif o["op"] == "link":
                self.links.append({**o["link"], "line": line})
            else:
                self.uses.append({**o["use"], "line": line})

    def name_of(self, name: str) -> str:
        """The thing a name names, as first written."""
        t = self.things.get(name_key(name))
        return t["name"] if t else name


def _longest(start: str, adj: dict[str, list[str]]) -> int:
    """The most links in one chain from a thing along `adj`, a loop cut where it closes."""
    memo: dict[str, int] = {}
    on: set[str] = set()

    def go(x: str) -> int:
        if x in memo:
            return memo[x]
        on.add(x)
        best = 0
        for p in adj.get(x, []):
            if p not in on:
                best = max(best, 1 + go(p))
        on.discard(x)
        memo[x] = best
        return best

    return go(start)


def _notation_header(first: str) -> dict:
    """The header of a notation block: its graph, block and format, or the problem that stops it
    being read."""
    out = {"graph": None, "block": "Things", "format": None, "problem": None}
    m = GRAPH_LINE.match(first)
    if not m:
        return {**out, "problem": "GN101"}
    parts = [strip(p) for p in re.split("[·|]", m[1])]
    name = parts[0]
    if not GRAPH_NAME.match(name):
        return {**out, "problem": "GN102"}
    out["graph"] = name
    named = False
    for part in parts[1:]:
        if not part:
            continue
        f = FORMAT.match(part)
        if f:
            if int(f[1]) > NOTATION_FORMAT:
                return {**out, "problem": "GN106"}
            out["format"] = int(f[1])
            continue
        sp = SPEC.match(part)
        if sp:
            if int(sp[1]) > SPEC_READ:
                return {**out, "problem": "GN107"}
            continue
        word = SPACES.split(part)[0]
        # a block name is the whole part
        block = (
            None
            if part != word
            else next((b for b in BLOCKS if b.lower() == word.lower()), None)
            or OLD_WORDS.get(word)
        )
        if block:
            if named:
                return {**out, "problem": "GN553"}
            named = True
            out["block"] = block
        elif word not in KEPT:
            # the nearest block name is offered (block_names_table)
            return {**out, "problem": "GN552", "near": nearest_block(word)}
    return out


def nearest_block(word: str) -> str:
    """The block name nearest a word that names none: a retired word's block, an old word's
    block in any case, else the fewest edits."""
    up = word.upper()
    if up in RETIRED:
        return RETIRED[up]
    if up in OLD_WORDS:
        return OLD_WORDS[up]
    w = word.lower()
    best, cost = BLOCKS[0], None
    for b in BLOCKS:
        d = _edits(w, b.lower())
        if cost is None or d < cost:
            best, cost = b, d
    return best


def _edits(a: str, b: str) -> int:
    """The edits from one text to another."""
    row = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        nxt = [i]
        for j in range(1, len(b) + 1):
            nxt.append(min(row[j] + 1, nxt[j - 1] + 1, row[j - 1] + (a[i - 1] != b[j - 1])))
        row = nxt
    return row[len(b)]
