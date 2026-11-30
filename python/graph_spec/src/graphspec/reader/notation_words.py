"""One item of a line, read: the taught words form (is a, and a, with) rewritten to its
brackets, then its role.

Part of the plain notation's reader: see graphspec/reader/notation.py."""

from __future__ import annotations

import re

from graphspec.reader.whitespace import is_space, strip
from graphspec.reader.notation_text import (
    SENTENCE_LINKS,
    UNDER,
    QUOTES,
    CLOSE,
    IS_A,
    AND_A,
    WITH,
    KIND_OF,
    UnreadError,
    _at,
    _quote,
    _opener,
    _closer,
    name_key,
    _clean_name,
    _opens_quote,
    _split_at,
    _top_colon,
    _quoted,
)
from graphspec.reader.notation_item import (
    _Item,
    _key_mark,
)
from graphspec.reader.notation_state import (
    _Line,
    _ReaderState,
)


def _read_item(piece: str, line: _Line, st: _ReaderState, level: int):
    """One item of a line: a bracket header, a colon line, the entries of a list, a sentence with
    a tk link, or a chain. Gives its ops, its first things and its role."""
    words = _by_words(piece, st, line.n)
    if words is not None and not isinstance(words, str):
        return words
    if words is not None:
        piece = words
    it = _Item(piece, line.n, st, level)
    it.ws()
    s = piece
    # a bracket header: {Person}: gives each item under it that bracket
    if it.k < len(s) and _opener(s[it.k]):
        at = it.k
        content = it.bracket()
        it.ws()
        if _at(s, it.k) == ":" and strip(s[it.k + 1 :]) == "":
            desc = it.desc(content, False)
            return [], [], {"role": "bracket_header", "desc": desc}
        it.k = at
    colon = _top_colon(s)
    before = s[:colon] if colon >= 0 else ""
    if colon >= 0 and not _has_arrow(before) and not re.search(r"[{(\[]", before):
        name = it.checked(_name_text(before, line.n))
        rest = strip(s[colon + 1 :])
        if st.block == "Lists":
            # NAME: entries, each under NAME
            it.thing(name)
            entries = rest[1:-1] if rest and rest[0] == "[" and rest[-1] == "]" else rest
            for e in _split_at(entries, ","):
                if not strip(e):
                    continue
                entry = it.checked(_name_text(e, line.n))
                it.thing(entry)
                it.ops.append(
                    {
                        "op": "link",
                        "link": {
                            "from": entry,
                            "type": UNDER,
                            "to": name,
                            "direction": "one",
                            "props": {},
                            "order": None,
                        },
                    }
                )
            return it.ops, [name], {"role": "header", "name": name}
        if not rest:
            it.thing(name)
            return it.ops, [name], {"role": "bare_header", "name": name}
        if not re.search(r"[{(\[]", rest) and not _has_arrow(rest) and _top_colon(rest) < 0:
            typ = it.checked(_name_text(rest, line.n))
            it.thing(name)
            return it.ops, [name], {"role": "header", "name": name, "type": typ}
    # a sentence with a tk link and no arrow: Person matches foaf:Person
    phrases = SENTENCE_LINKS.get(st.block, ())
    if not _has_arrow(s) and colon < 0 and not re.search(r"[{(\[]", s):
        words = _clean_name(s)
        for phrase in phrases:
            lower = name_key(words)
            at = lower.find(f" {phrase} ")
            if at > 0 and words and not _quote(words[0]):
                from_text = strip(words[:at])
                to_text = strip(words[at + len(phrase) + 2 :])
                if lower[:at] == name_key(from_text) and from_text and to_text:
                    frm, to = it.checked(from_text), it.checked(to_text)
                    it.thing(frm)
                    it.thing(to)
                    it.ops.append(
                        {
                            "op": "link",
                            "link": {
                                "from": frm,
                                "type": phrase,
                                "to": to,
                                "direction": "one",
                                "props": {},
                                "order": None,
                            },
                        }
                    )
                    return it.ops, [frm], {"role": "thing", "name": frm}
    heads = it.chain()
    if it.empty:
        return it.ops, heads, {"role": "empty", "name": heads[0], "empty": it.empty[0]}
    return it.ops, heads, {"role": "thing", "name": heads[0]}


def _word_marks(s: str, pattern: re.Pattern) -> list[tuple[int, int]]:
    """Where each word mark is in a text, outside brackets and quotes: a run of spaces, the words,
    a run of spaces. The marks are whole words in any case (grammar file, notation.words)."""
    out: list[tuple[int, int]] = []
    stack: list[str] = []
    q, k = "", 0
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
            if stack:
                stack.pop()
        elif not stack and k > 0 and is_space(c):
            m = pattern.match(s[k:])
            if m:
                out.append((k, k + m.end()))
                k += m.end() - 1
        k += 1
    return out


def _quote_name(name: str) -> str:
    """A name quoted, its closing mark doubled, so a bracket holds it whole."""
    return '"' + name.replace('"', '""') + '"'


def _by_words(s: str, st: _ReaderState, line: int):
    """An item that gives its kind and properties in words, as its bracket form: Bob is a Person
    with age: 42 is Bob {"Person"} {age: 42}. In Kinds, A is a kind of B is a kind-of link. None
    when the item has no word mark."""
    marks = _word_marks(s, WITH)
    w = marks[0] if marks else None
    end = w[0] if w else len(s)
    found = _word_marks(s[:end], IS_A)
    isa = found[0] if found else None
    if not w and not isa:
        return None
    out = s[: isa[0] if isa else end]
    if isa:
        kinds = s[isa[1] : end]
        kind_of = KIND_OF.match(kinds)
        if kind_of and st.block == "Kinds" and not w:
            it = _Item(s, line, st, 0)
            frm = it.checked(_name_text(out, line))
            to = it.checked(_kind_name(kinds[kind_of.end() :], line))
            it.thing(frm)
            it.thing(to)
            it.ops.append(
                {
                    "op": "link",
                    "link": {
                        "from": frm,
                        "type": "kind of",
                        "to": to,
                        "direction": "one",
                        "props": {},
                        "order": None,
                    },
                }
            )
            return it.ops, [frm], {"role": "thing", "name": frm}
        start = 0
        for a, b in [*_word_marks(kinds, AND_A), (len(kinds), len(kinds))]:
            out += " {" + _quote_name(_kind_name(kinds[start:a], line)) + "}"
            start = b
    if w:
        props = s[w[1] :]
        items = [p for p in _split_at(props) if strip(p)]
        if not items:
            raise UnreadError(line, "GN554")
        if any(_key_mark(strip(p)) < 0 for p in items):
            raise UnreadError(line, "GN557")  # with gives properties only
        out += " {" + props + "}"
    return out


def _pieces(seg: str) -> list[str]:
    """The pieces of a segment split at its commas, all after its first with kept whole with the
    piece it starts in."""
    marks = _word_marks(seg, WITH)
    if not marks:
        return _split_at(seg, ",")
    before = _split_at(seg[: marks[0][0]], ",")
    before[-1] += seg[marks[0][0] :]
    return before


def _name_text(text: str, line: int) -> str:
    """A name written as a whole text, quoted or bare."""
    t = strip(text)
    if _quote(_at(t, 0)):
        inner, end = _quoted(t, 0, line)
        if strip(t[end:]):
            raise UnreadError(line, "GN554")
        return inner
    name = _clean_name(t)
    if not name:
        raise UnreadError(line, "GN554")
    return name


def _kind_name(text: str, line: int) -> str:
    """A kind written in words: a name as _name_text reads it. Unquoted, it holds no colon mark,
    arrow or bracket, which a name holding them needs quotes for (notation.names.written)."""
    t = strip(text)
    if (
        t
        and not _quote(t[0])
        and (_top_colon(t) >= 0 or _has_arrow(t) or any(_opener(c) for c in t))
    ):
        raise UnreadError(line, "GN554")
    return _name_text(text, line)


def _has_arrow(text: str) -> bool:
    """Whether a text holds an arrow outside its quotes."""
    it = _Item(text, 0, _ReaderState("Things"), 0)
    q, k = "", 0
    while k < len(text):
        c = text[k]
        if q:
            if c == q:
                if _at(text, k + 1) == q:
                    k += 1
                else:
                    q = ""
            k += 1
            continue
        if _quote(c) and _opens_quote(text, k):
            q = QUOTES[c]
            k += 1
            continue
        it.k = k
        a = it.arrow_at()
        if a and a[0] != "in":
            return True
        k += 1
    return False
