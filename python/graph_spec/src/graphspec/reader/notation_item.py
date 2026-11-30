"""One item of a notation line, read left to right: a chain, a thing with its brackets, or a
colon line.

Part of the plain notation's reader: see graphspec/reader/notation.py."""

from __future__ import annotations

from typing import TYPE_CHECKING

from graphspec.reader.whitespace import is_space, strip
from graphspec.reader.notation_text import (
    NOTATION_LIMITS,
    QUOTES,
    CLOSE,
    PREFIX,
    SPACES,
    UnreadError,
    _at,
    _quote,
    _opener,
    _closer,
    _dash,
    name_key,
    _clean_name,
    _opens_quote,
    _split_at,
    _colon_mark,
    _top_colon,
    _value_of,
    _quoted,
    _desc_of,
)

if TYPE_CHECKING:
    from graphspec.reader.notation_state import _ReaderState


class _Item:
    """One item of a line, read left to right: a chain of things and links, a thing with its
    brackets, a colon line, or a group. It stages what it reads in `ops`, applied only once the
    whole line reads."""

    def __init__(self, s: str, line: int, st: "_ReaderState", depth: int):
        self.s = s
        self.k = 0
        self.line = line
        self.st = st
        self.depth = depth
        self.ops: list[dict] = []
        self.empty: list[str] = []

    def fail(self, code: str = "GN554") -> UnreadError:
        return UnreadError(self.line, code)

    def ws(self) -> None:
        while self.k < len(self.s) and is_space(self.s[self.k]):
            self.k += 1

    def end(self) -> bool:
        self.ws()
        return self.k >= len(self.s)

    def arrow_at(self):
        """The arrow that starts here, without taking it: its kind and length, or None."""
        s, k = self.s, self.k
        c = _at(s, k)
        if c == "→":
            return ("one", 1)
        if c == "←":
            return ("back", 1)
        if c == "↔":
            return ("both", 1)
        if c == "<":
            j = k + 1
            while j < len(s) and _dash(s[j]):
                j += 1
            if _at(s, j) == ">":
                return ("both", j + 1 - k)
            if j > k + 1:
                return ("back", j - k)
            return None
        if not _dash(c):
            return None
        j = k
        while j < len(s) and _dash(s[j]):
            j += 1
        if _at(s, j) == ">":
            return ("one", j + 1 - k)
        spaced = k == 0 or is_space(s[k - 1])
        if c == "-" and j == k + 1 and _opener(_at(s, j)):
            return ("in", 1)
        if spaced and c == "-" and j == k + 1 and (j >= len(s) or is_space(s[j])):
            return ("none", 1)
        # -- then a space, or the long dash a Mac types for it: a -- likes --> b, a — likes —> b
        long = j == k + 1 and c in "–—"
        if (
            spaced
            and ((c == "-" and j >= k + 2 and j - k == _count_dashes(s, k)) or long)
            and is_space(_at(s, j))
        ):
            return ("label", j - k)
        # a dash touching the word after it: a -likes-> b
        if (
            spaced
            and c == "-"
            and j == k + 1
            and j < len(s)
            and not is_space(s[j])
            and not _quote(s[j])
            and s[j] not in ",;:<>"
        ):
            return ("label", 1)
        return None

    def stops(self) -> bool:
        """Whether s[k] stops a bare name: a mark, a colon mark, or an arrow."""
        c = self.s[self.k]
        return c in ",;{}()[]" or _colon_mark(self.s, self.k) or self.arrow_at() is not None

    def name(self) -> str:
        """A name, quoted or bare. A bare one runs to the next mark; an empty one is unread."""
        self.ws()
        s = self.s
        if self.k < len(s) and _quote(s[self.k]):
            text, end = _quoted(s, self.k, self.line)
            self.k = end
            return text
        start = self.k
        while self.k < len(s) and not self.stops():
            self.k += 1
        text = _clean_name(s[start : self.k])
        if not text:
            raise self.fail()
        return text

    def bracket(self) -> str:
        """The bracket that opens here, its content as written, taken whole."""
        s, opened = self.s, self.k
        stack = [CLOSE[s[opened]]]
        q = ""
        k = opened + 1
        while k < len(s):
            c = s[k]
            if q:
                if c == q:
                    if _at(s, k + 1) == q:
                        k += 1
                    else:
                        q = ""
            elif _quote(c) and _opens_quote(s, k):
                q = QUOTES[c]
            elif _opener(c):
                stack.append(CLOSE[c])
            elif _closer(c):
                if c != stack.pop():
                    raise self.fail("GN556")
                if not stack:
                    self.k = k + 1
                    return s[opened + 1 : k]
            k += 1
        raise self.fail("GN561" if q else "GN555")

    def desc(self, content: str, on_link: bool) -> dict:
        """A bracket after a thing or on a link: its first item with no key is its kind; every
        other item has a key."""
        out = _desc_of()
        first = True
        for piece in _split_at(content):
            it = strip(piece)
            if not it:
                continue
            mark = _key_mark(it)
            if mark >= 0:
                key_text = strip(it[:mark])
                key = (
                    _quoted(key_text, 0, self.line)[0]
                    if _quote(_at(key_text, 0))
                    else _clean_name(key_text)
                )
                if not key:
                    raise self.fail()
                raw = strip(it[mark + 1 :])
                if not raw:
                    out["empty"].append(key)
                else:
                    out["props"][key] = _value_of(raw, self.line)
            elif first and not on_link:
                out["kind"] = self.checked(
                    _quoted(it, 0, self.line)[0] if _quote(it[0]) else _clean_name(it)
                )
            else:
                raise self.fail("GN557")
            first = False
        return out

    def checked(self, name: str) -> str:
        """A name read through the source rule: a word NAME:WORD in it needs a use line naming NAME
        (GN558)."""
        for word in SPACES.split(name):
            m = PREFIX.match(word)
            if m and name_key(m[1]) != "tk" and name_key(m[1]) not in self.st.prefixes:
                raise self.fail("GN558")
        return name

    def thing(self, name: str, descs=()) -> str:
        """A thing named, staged with its kinds and properties."""
        kinds, props = [], {}
        for d in descs:
            if d["kind"] is not None:
                kinds.append(d["kind"])
            props.update(d["props"])
        self.ops.append(
            {"op": "thing", "name": self.checked(name), "kinds": kinds, "props": props}
        )
        return name

    def endpoint(self) -> dict:
        """One end of a link: a thing with the brackets after it, or a group whose items each give
        their first thing."""
        self.ws()
        if self.k < len(self.s) and _opener(self.s[self.k]):
            if self.depth + 1 > NOTATION_LIMITS["group_nesting"]:
                raise self.fail("GN565")
            content = self.bracket()
            heads = []
            for piece in _split_at(content):
                if not strip(piece):
                    continue
                if _top_colon(piece) >= 0:
                    raise self.fail()  # a group holds items with no key
                inner = _Item(piece, self.line, self.st, self.depth + 1)
                heads.extend(inner.chain())
                self.ops.extend(inner.ops)
            if not heads:
                raise self.fail()
            return {"heads": heads, "name": None, "descs": []}
        name = self.name()
        descs = []
        while True:
            self.ws()
            if self.k < len(self.s) and _opener(self.s[self.k]):
                descs.append(self.desc(self.bracket(), False))
            else:
                break
        return {"heads": [name], "name": name, "descs": descs}

    def arrow(self) -> dict:
        """The arrow here, taken, with its label's type and the bracket in it, if any."""
        kind, length = self.arrow_at()
        self.k += length
        out = {"kind": kind, "type": None, "props": {}}
        if kind == "in":
            out["props"] = self.desc(self.bracket(), True)["props"]
            self.ws()
            after = self.arrow_at()
            if not after or after[0] != "one":
                raise self.fail()
            self.k += after[1]
            out["kind"] = "one"
        elif kind == "label":
            start = self.k
            closed = -1
            while self.k < len(self.s):
                if _opener(self.s[self.k]):
                    type_end = self.k
                    out["props"] = self.desc(self.bracket(), True)["props"]
                    closed = type_end
                    continue
                after = self.arrow_at()
                if after and after[0] == "one":
                    text = _clean_name(self.s[start : closed if closed >= 0 else self.k])
                    self.k += after[1]
                    if not text:
                        raise self.fail()
                    out["type"] = self.checked(text)
                    out["kind"] = "one"
                    return out
                self.k += 1
            raise self.fail()
        return out

    def chain(self) -> list[str]:
        """A chain, staged, giving the first things of its first end."""
        ends, arrows = [self.endpoint()], []
        while True:
            self.ws()
            if self.k >= len(self.s) or not self.arrow_at():
                break
            arrows.append(self.arrow())
            ends.append(self.endpoint())
        self.ws()
        typ = None
        if _colon_mark(self.s, self.k):
            self.k += 1
            self.ws()
            start = self.k
            if self.k < len(self.s) and _quote(self.s[self.k]):
                text, end = _quoted(self.s, self.k, self.line)
                self.k = end
                typ = text
            else:
                while self.k < len(self.s) and not _opener(self.s[self.k]):
                    self.k += 1
                typ = _clean_name(self.s[start : self.k])
                if _top_colon(typ) >= 0:
                    raise self.fail()  # a type holding a colon needs quotes
            if not typ:
                raise self.fail("GN559")
            typ = self.checked(typ)
        tail = []
        while True:
            self.ws()
            if self.k < len(self.s) and _opener(self.s[self.k]):
                tail.append(self.desc(self.bracket(), len(arrows) > 0))
            else:
                break
        if not self.end():
            raise self.fail()
        last = ends[-1]
        if not arrows:
            if last["name"] is None:
                if tail or typ is not None:
                    raise self.fail()  # a group takes no kind, type or properties
                return last["heads"]
            descs = [*last["descs"], *tail]
            if typ is not None:
                descs.insert(0, _desc_of(kind=typ))
            self.thing(last["name"], descs)
            self.empty = [e for d in descs for e in d["empty"]]
            return last["heads"]
        if any(d["kind"] is not None for d in last["descs"]):
            raise self.fail("GN557")  # the end bracket is the link's
        link_props: dict = {}
        for d in [*last["descs"], *tail]:
            link_props.update(d["props"])
        for i, e in enumerate(ends):
            if e["name"] is not None:
                self.thing(e["name"], [] if i == len(ends) - 1 else e["descs"])
        for i, a in enumerate(arrows):
            for x in ends[i]["heads"]:
                for y in ends[i + 1]["heads"]:
                    frm, to = (y, x) if a["kind"] == "back" else (x, y)
                    t = a["type"] if a["type"] is not None else typ
                    self.ops.append(
                        {
                            "op": "link",
                            "link": {
                                "from": frm,
                                "type": t if t is not None else self.st.default_type,
                                "to": to,
                                "direction": a["kind"] if a["kind"] in ("both", "none") else "one",
                                "props": {**link_props, **a["props"]},
                                "order": None,
                            },
                        }
                    )
        return ends[0]["heads"]


def _count_dashes(s: str, k: int) -> int:
    """How many dashes run from s[k]."""
    j = k
    while _at(s, j) == "-":
        j += 1
    return j - k


def _key_mark(it: str) -> int:
    """Where an item's key mark is: its first colon mark or its first =, outside quotes, or -1."""
    q, k = "", 0
    while k < len(it):
        c = it[k]
        if q:
            if c == q:
                if _at(it, k + 1) == q:
                    k += 1
                else:
                    q = ""
        elif _quote(c) and _opens_quote(it, k):
            q = QUOTES[c]
        elif _opener(c):
            return -1  # a bracket before any key mark: no key
        elif c == "=" or _colon_mark(it, k):
            return k
        k += 1
    return -1
