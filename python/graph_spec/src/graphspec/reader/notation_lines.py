"""The lines of a block, as a tree by indent, and the reading of each: a GQL line or a notation
line.

Part of the plain notation's reader: see graphspec/reader/notation.py."""

from __future__ import annotations

import datetime as dt

from graphspec.reader.grammar import Parser
from graphspec.reader.lexer import ProfileError, tokens
from graphspec.reader.whitespace import lstrip, rstrip, strip
from graphspec.reader.notation_text import (
    ROUTES,
    UNDER,
    NOTATION_LIMITS,
    CLOSERS,
    GQL_START,
    GQL_MARK,
    MARKER,
    USE,
    USE_VERSION,
    USE_ADDRESS,
    USE_NAME,
    ENDS_IN_ARROW,
    GQL_ONLY,
    UnreadError,
    name_key,
    _indent_of,
    _code_of,
    _Scan,
    _scan,
    _split_at,
    _top_colon,
)
from graphspec.reader.notation_state import (
    _Line,
    _ReaderState,
)
from graphspec.reader.notation_words import (
    _read_item,
    _pieces,
)


def _lines_of(raws: list[str], start_at: int, st: _ReaderState) -> list[_Line]:
    """The block's lines after its header, each run-on line joined, as a tree by indent. A GQL
    line takes no lines under it."""
    logical: list[_Line] = []
    pending = None  # [line, scan]
    gql_under = -1

    def close(line: _Line, fault: str) -> None:
        line.fault = line.fault or fault
        logical.append(line)

    for j in range(start_at, len(raws)):
        raw, n = raws[j], j + 1
        if pending:
            code, touching = _code_of(raw, False)
            body = strip(code)
            opened = len(pending[1].stack) > 0
            if opened and body and _indent_of(raw) <= pending[0].indent and body[0] not in CLOSERS:
                close(pending[0], "GN555")
                pending = None
            else:
                if touching and not pending[0].fault:
                    pending[0].fault = "GN103"
                if not body:
                    continue
                joined = "," if opened else " "
                piece = body
                ends = piece.endswith("\\") and not pending[1].q
                if ends:
                    piece = rstrip(piece[:-1])
                pending[0].text += joined + piece
                pending[1] = _scan(joined + piece, pending[1])
                if (
                    not pending[1].stack
                    and not ends
                    and (pending[1].q or not ENDS_IN_ARROW.search(rstrip(pending[0].text)))
                ):
                    close(pending[0], pending[1].fault or ("GN561" if pending[1].q else ""))
                    pending = None
                continue
        begun = lstrip(raw)
        if not begun or begun.startswith("//"):
            continue
        indent = _indent_of(raw)
        if gql_under >= 0 and indent <= gql_under:
            gql_under = -1
        gql = gql_under >= 0 or bool(GQL_START.match(begun))
        code, touching = _code_of(raw, gql)
        body = strip(code)
        if not body:
            continue
        if gql:
            if body == "gql:":
                gql_under = indent
                continue
            logical.append(_Line(n, indent, gql, body, None, "GN103" if touching else ""))
            continue
        order = None
        marker = MARKER.match(body)
        if marker:
            if marker[1] is not None:
                order = int(marker[1])
            body = body[marker.end() :]
        ends = body.endswith("\\")
        if ends:
            body = rstrip(body[:-1])
        line = _Line(n, indent, gql, body, order, "GN103" if touching else "")
        state = _scan(body, _Scan())
        if state.stack or ends or (not state.q and ENDS_IN_ARROW.search(body)):
            pending = [line, state]
        else:
            close(line, state.fault or ("GN561" if state.q else ""))
    if pending:
        close(pending[0], "GN555" if pending[1].stack else pending[1].fault)
    roots: list[_Line] = []
    stack: list[_Line] = []
    for line in logical:
        while stack and stack[-1].indent >= line.indent:
            stack.pop()
        if stack:
            stack[-1].children.append(line)
        else:
            roots.append(line)
        if not line.gql:
            stack.append(line)
    # uses first, so a name with a prefix reads wherever its use line sits in the block. A use line
    # with lines under it is unread, and gives no prefix.
    for line in logical:
        u = USE.match(line.text) if not line.gql and not line.fault and not line.children else None
        if u and st.block in ("Kinds", "Lists"):
            name = _use_name(strip(u[1]))
            if name:
                st.prefixes.add(name_key(name))
    return roots


def _use_name(rest: str):
    """The name a use line's text gives its source, or None."""
    m = USE_VERSION.match(rest) or USE_ADDRESS.match(rest)
    if m:
        return m[1]
    return rest if USE_NAME.match(rest) else None


class _LineParser(Parser):
    """A GQL parser whose numbers keep the text they were written with."""

    def value(self):
        tok = self.peek()
        v = super().value()
        return {"num": tok[1]} if tok[0] == "num" else v


def _from_gql(v) -> list:
    """A value the GQL reader read, as the notation's reading gives it."""
    if isinstance(v, str):
        return ["text", v]
    if isinstance(v, bool):
        return ["boolean", v]
    if isinstance(v, dict):
        return ["number", v["num"]]
    if isinstance(v, dt.datetime):
        return ["datetime", v.isoformat()]
    return ["date", v.isoformat()]


def _read_gql(line: _Line, st: _ReaderState) -> None:
    """A GQL line, read on its own by the GQL reader as the data shortcut reads it."""
    text = strip(GQL_MARK.sub("", line.text, count=1))
    if text.endswith(","):
        text = rstrip(text[:-1])
    if text == "INSERT":
        return
    if GQL_ONLY.match(text):
        raise UnreadError(line.n, "GN563")
    try:
        matches, paths, sets = _LineParser(tokens(text)).statement()
    except ProfileError as e:
        raise UnreadError(line.n, e.code or "GN554") from None
    if matches or sets:
        raise UnreadError(line.n, "GN563")
    ops = []
    names: dict[str, str] = {}
    for nodes, rels in paths:
        named = []
        for node in nodes:
            ident = node["props"].get("id")
            if node["var"] not in names:
                names[node["var"]] = ident if isinstance(ident, str) else node["var"]
            props = {k: _from_gql(v) for k, v in node["props"].items() if k != "id"}
            ops.append(
                {
                    "op": "thing",
                    "name": names[node["var"]],
                    "kinds": list(node["labels"]),
                    "props": props,
                }
            )
            named.append(names[node["var"]])
        for i, r in enumerate(rels):
            ops.append(
                {
                    "op": "link",
                    "link": {
                        "from": named[i],
                        "type": r["type"],
                        "to": named[i + 1],
                        "direction": "one",
                        "props": {k: _from_gql(v) for k, v in r["props"].items()},
                        "order": None,
                    },
                }
            )
    st.apply(ops, line.n)


def _read_line(line: _Line, st: _ReaderState, level: int, parent):
    """Reads one line of the notation and the lines under it. `parent` is what a header above
    gives each of its items: a link from it, its bracket, or an entry under it. Returns the first
    things of the line, or None when it is unread."""
    try:
        if line.fault:
            raise UnreadError(line.n, line.fault)
        if level > NOTATION_LIMITS["group_nesting"]:
            raise UnreadError(line.n, "GN565")
        if line.gql:
            _read_gql(line, st)
            return []
        u = USE.match(line.text)
        if u:
            if st.block not in ("Kinds", "Lists"):
                raise UnreadError(line.n, "GN564")
            rest = strip(u[1])
            mv, ma = USE_VERSION.match(rest), USE_ADDRESS.match(rest)
            if mv:
                use = {"name": mv[1], "version": mv[2], "address": None}
            elif ma:
                use = {"name": ma[1], "version": None, "address": ma[2]}
            elif USE_NAME.match(rest):
                use = {"name": rest, "version": None, "address": None}
            else:
                raise UnreadError(line.n, "GN554")
            if line.children:
                raise UnreadError(line.children[0].n, "GN560")
            st.apply([{"op": "use", "use": use}], line.n)
            return []
        ops: list[dict] = []
        heads: list[str] = []
        last_role = None
        for seg in _split_at(line.text, ";"):
            if not strip(seg):
                continue
            pieces = [seg] if st.block == "Lists" and _top_colon(seg) >= 0 else _pieces(seg)
            for piece in pieces:
                if not strip(piece):
                    continue
                # only the line's last item takes the lines under it: a colon item before it gives
                # a kind
                if last_role:
                    _earlier(last_role, ops, st, line.n)
                r_ops, r_heads, last_role = _read_item(piece, line, st, level)
                ops.extend(r_ops)
                heads.extend(r_heads)
        if parent:
            for h in heads:
                if "from" in parent:
                    ops.append(
                        {
                            "op": "link",
                            "link": {
                                "from": parent["from"],
                                "type": parent.get("type"),
                                "to": h,
                                "direction": "one",
                                "props": {},
                                "order": line.order,
                            },
                        }
                    )
                if "desc" in parent:
                    d = parent["desc"]
                    ops.append(
                        {
                            "op": "thing",
                            "name": h,
                            "kinds": [] if d["kind"] is None else [d["kind"]],
                            "props": dict(d["props"]),
                        }
                    )
                if "under" in parent:
                    ops.append(
                        {
                            "op": "link",
                            "link": {
                                "from": h,
                                "type": UNDER,
                                "to": parent["under"],
                                "direction": "one",
                                "props": {},
                                "order": line.order,
                            },
                        }
                    )
        # the lines under this one: text for a key with no value or a route, else items under a
        # header or a list entry
        kids = line.children
        spec = None
        role = last_role["role"] if last_role else None
        if role == "empty" or (role == "thing" and kids and st.block in ROUTES):
            key = last_role["empty"] if role == "empty" else ROUTES[st.block]
            ops.append(
                {
                    "op": "thing",
                    "name": last_role["name"],
                    "kinds": [],
                    "props": {key: ["list", _texts_under(kids)]},
                }
            )
            st.apply(ops, line.n)
            return heads
        if role == "header":
            if st.block == "Lists":
                spec = {"under": last_role["name"]}
            elif not kids:
                # a colon line with nothing under it gives a kind: Alice: Person
                ops.append(
                    {
                        "op": "thing",
                        "name": last_role["name"],
                        "kinds": [last_role["type"]],
                        "props": {},
                    }
                )
            else:
                spec = {"from": last_role["name"], "type": last_role["type"]}
        elif role == "bare_header":
            if st.block == "Lists":
                spec = {"under": last_role["name"]}
            else:
                raise UnreadError(line.n, "GN559")
        elif role == "bracket_header":
            spec = {"desc": last_role["desc"]}
        elif st.block == "Lists" and kids and heads:
            spec = {"under": heads[0]}
        if not spec and kids:
            st.apply(ops, line.n)
            st.problems.append({"line": kids[0].n, "code": "GN560"})
            return heads
        st.apply(ops, line.n)
        if spec:
            for kid in kids:
                kid_spec = dict(spec)
                if "from" in kid_spec:
                    kid_spec["from"] = st.name_of(kid_spec["from"])
                if "under" in kid_spec:
                    kid_spec["under"] = st.name_of(kid_spec["under"])
                _read_line(kid, st, level + 1, kid_spec)
        return heads
    except UnreadError as e:
        st.problems.append({"line": e.line, "code": e.code})
        return None


def _earlier(role: dict, ops: list[dict], st: _ReaderState, line: int) -> None:
    """An item that is not its line's last, so takes no lines under it: a colon item gives its
    thing a kind, Alice: Person, and one with no type is GN559 outside Lists."""
    if st.block == "Lists":
        return
    if role["role"] == "bare_header":
        raise UnreadError(line, "GN559")
    if role["role"] == "header":
        ops.append({"op": "thing", "name": role["name"], "kinds": [role["type"]], "props": {}})


def _texts_under(kids: list[_Line]) -> list:
    """The text of each line under a line, and of the lines under those, in order."""
    out = []
    for kid in kids:
        out.append(["text", kid.text])
        out.extend(_texts_under(kid.children))
    return out
