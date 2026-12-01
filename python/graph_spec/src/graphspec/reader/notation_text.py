"""The plain notation's words and marks, mirrored from the grammar file, and the reading of one
name, value or quoted run.

Part of the plain notation's reader: see graphspec/reader/notation.py."""

from __future__ import annotations

import calendar
import re
import unicodedata

from graphspec.reader.whitespace import N, S, is_space, strip


# The notation's format, which its blocks name on their first line (decision D-03). Format 1, or
# none, is GQL.
NOTATION_FORMAT = 2
# The newest Graph Spec this reader implements, as the GQL header's SPEC_READ.
SPEC_READ = 1
# The nine blocks, Things first: the default when a graph line names none.
BLOCKS = ("Things", "Kinds", "Lists", "Numbers", "Questions", "Story", "Screen", "Layout", "Looks")
# The old role words, each the block it reads as, matched in its own case only (decision D-17).
OLD_WORDS = {
    "SCHEMA": "Kinds",
    "QUERY": "Questions",
    "BOARD": "Screen",
    "SKETCH": "Screen",
    "LAYOUT": "Layout",
    "STYLE": "Looks",
}
# The words the TAXONOMY and MODEL drafts used, never introduced: each names the block meant.
RETIRED = {"TAXONOMY": "Lists", "MODEL": "Numbers"}
# Words a graph line may carry that the GQL header gives a meaning: kept, and read by it alone.
KEPT = frozenset(("excerpt", "CHANGE", "schema", "FROM", "for"))
# The property lines under a line become, in the blocks that take a route.
ROUTES = {"Questions": "path", "Story": "highlight", "Screen": "arrow"}
# The tk links a line may name with no arrow, as Person matches foaf:Person, by block.
SENTENCE_LINKS = {"Kinds": ("kind of", "matches"), "Lists": ("matches",)}
# The link type an entry under another is stored with, narrower to broader.
UNDER = "under"
# First values, tuned in SL2a (notation_limits). Apart from the GQL reader's nesting of paths.
NOTATION_LIMITS = {"group_nesting": 16, "list_depth": 32, "subkind_chain": 32, "use_chain": 8}
# Each quote mark, and the mark that closes it.
QUOTES = {'"': '"', "'": "'", "“": "”", "‘": "’"}
CLOSE = {"{": "}", "(": ")", "[": "]"}
CLOSERS = "})]"
# The marks a quote may open after, besides a space and the line's start.
OPENS_AFTER = ",;{}()[]:=>"
# The characters a run of an arrow is made of.
DASHES = "-–—="

GRAPH_LINE = re.compile(f"^{S}*//{S}*graph:([^\n]*)$")
GRAPH_NAME = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
FORMAT = re.compile(f"^format{S}+([0-9]+)(?:\\.[0-9]+)?$")
SPEC = re.compile(f"^spec{S}+([0-9]+)(?:\\.[0-9]+)?$")
# decision D-07: a GQL line opens with INSERT, MATCH or SET as a word, with ( then a name then : or
# ), or with gql:
GQL_START = re.compile(
    f"^(?:(?:INSERT|MATCH|SET)(?![A-Za-z0-9_])|\\({S}*[A-Za-z_][A-Za-z0-9_]*{S}*[:)]|gql:)"
)
GQL_MARK = re.compile(f"^gql:{S}*")
MARKER = re.compile(f"^(?:[-*+]|([0-9]{{1,9}})[.)]){S}+")
USE = re.compile(f"^use{S}+([^\n]*)$")
USE_VERSION = re.compile(f"^([A-Za-z_][A-Za-z0-9_-]*)@({N}+)$")
USE_ADDRESS = re.compile(f"^([A-Za-z_][A-Za-z0-9_-]*){S}*={S}*({N}+)$")
USE_NAME = re.compile(r"^[A-Za-z_][A-Za-z0-9_-]*$")
PREFIX = re.compile(f"^([A-Za-z][A-Za-z0-9_-]*):{N}")
SPACES = re.compile(f"{S}+")
RUNS = re.compile(f"(?:{S}|_)+")
ENDS_IN_ARROW = re.compile("(?:[-–—=<]>|[→↔←]|<[-–—=]+)$")
# the words that give a kind and properties (grammar file, notation.words): whole words, spaces
# round them, any case
IS_A = re.compile(f"^{S}+is{S}+an?{S}+", re.I | re.A)
AND_A = re.compile(f"^{S}+and{S}+an?{S}+", re.I | re.A)
WITH = re.compile(f"^{S}+with{S}+", re.I | re.A)
KIND_OF = re.compile(f"^kind{S}+of{S}+", re.I | re.A)
NUMBER = re.compile(r"^-?[0-9]+(?:\.[0-9]+)?$")
DATE = re.compile(r"^([0-9]{4})-([0-9]{2})-([0-9]{2})$")
TIME = re.compile(r"^([0-9]{1,2}):([0-9]{2})(?::([0-9]{2}))?$")
LINK = re.compile(f"^https?://{N}+$")
YES = re.compile(r"^(?:yes|true)$", re.I | re.A)
NO = re.compile(r"^(?:no|false)$", re.I | re.A)
GQL_ONLY = re.compile(r"^(?:MATCH|SET)(?![A-Za-z0-9_])")


class UnreadError(Exception):
    """A line that cannot be read: its line and its code (grammar file, notation.problems)."""

    def __init__(self, line: int, code: str):
        super().__init__(f"line {line}: {code}")
        self.line = line
        self.code = code


def _at(s: str, k: int) -> str:
    """The character at k, or nothing past either end, as JavaScript's s[k] gives undefined."""
    return s[k] if 0 <= k < len(s) else ""


def _quote(c: str) -> bool:
    return c != "" and c in QUOTES


def _opener(c: str) -> bool:
    return c != "" and c in CLOSE


def _closer(c: str) -> bool:
    return c != "" and c in CLOSERS


def _dash(c: str) -> bool:
    return c != "" and c in DASHES


def name_key(name: str) -> str:
    """The key two names are the same thing by (name_identity): NFC, lower case, each run of
    spaces and underscores one space, trimmed."""
    return strip(RUNS.sub(" ", unicodedata.normalize("NFC", name).lower()))


def format_of(block: str) -> int:
    """The format a block is written in, read from its first line with the notation header's
    separator rule (grammar file, notation.header.format_of): 2 for format 2 and 2.N, 1 for
    format 1 or none named, and the number for a newer one. It judges the format alone."""
    first = next((line for line in block.split("\n") if strip(line)), None)
    m = None if first is None else GRAPH_LINE.match(first)
    if not m:
        return 1
    format = 1
    for part in re.split("[·|]", m[1])[1:]:
        f = FORMAT.match(strip(part))
        if not f:
            continue
        format = int(f[1])
        if format > NOTATION_FORMAT:
            break
    return format


def _clean_name(s: str) -> str:
    """A name as written: trimmed, each tab and run of spaces one space."""
    return strip(SPACES.sub(" ", s))


def _indent_of(raw: str) -> int:
    """A line's indent, a tab counting to the next multiple of 4, as Markdown counts it."""
    col = 0
    for c in raw:
        if not is_space(c):
            break
        col = col + 4 - (col % 4) if c == "\t" else col + 1
    return col


def _opens_quote(s: str, k: int) -> bool:
    """Whether a quote mark at s[k] opens a quoted text: at a name's or a value's start."""
    return k == 0 or is_space(s[k - 1]) or s[k - 1] in OPENS_AFTER


def _code_of(raw: str, gql: bool) -> tuple[str, bool]:
    """A line's code with its comment taken off (comment_after_space), and whether a // touched
    the code before it. // is a comment at the line's start or after a space; straight after a
    colon it is part of a word; straight after other code it is GN103. A GQL line's quotes are
    GQL's, a backslash escaping; the notation's are any quote mark, a closing mark written twice
    being one of the text."""
    q = ""
    k = 0
    while k < len(raw):
        c = raw[k]
        if q:
            if gql and c == "\\":
                k += 1
            elif c == q:
                if not gql and _at(raw, k + 1) == q:
                    k += 1
                else:
                    q = ""
            k += 1
            continue
        if (c == "'") if gql else (_quote(c) and _opens_quote(raw, k)):
            q = "'" if gql else QUOTES[c]
            k += 1
            continue
        if c == "/" and _at(raw, k + 1) == "/":
            if k == 0 or is_space(raw[k - 1]):
                return raw[:k], False
            if raw[k - 1] == ":":
                k += 2
                continue
            return raw, True
        k += 1
    return raw, False


class _Scan:
    """Where brackets and quotes stand at the end of a text: the closing marks still awaited, the
    quote still open, the last character, and the first fault, GN556 for a close with no open."""

    __slots__ = ("stack", "q", "prev", "fault")

    def __init__(self, stack=None, q="", prev="", fault=""):
        self.stack = list(stack or [])
        self.q = q
        self.prev = prev
        self.fault = fault


def _scan(s: str, state: _Scan) -> _Scan:
    out = _Scan(state.stack, state.q, state.prev, state.fault)
    k = 0
    while k < len(s):
        c = s[k]
        if out.q:
            if c == out.q:
                if _at(s, k + 1) == out.q:
                    k += 1
                else:
                    out.q = ""
        elif _quote(c) and (out.prev == "" or is_space(out.prev) or out.prev in OPENS_AFTER):
            out.q = QUOTES[c]
        elif _opener(c):
            out.stack.append(CLOSE[c])
        elif _closer(c):
            if out.stack and out.stack[-1] == c:
                out.stack.pop()
            elif not out.fault:
                out.fault = "GN556"
        out.prev = s[k]
        k += 1
    return out


def _split_at(s: str, marks: str = ",;") -> list[str]:
    """The text split at each comma or semicolon outside brackets and quotes (`marks` says
    which), each piece as written."""
    out, stack = [], []
    q, start, k = "", 0, 0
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
        elif not stack and c in marks:
            out.append(s[start:k])
            start = k + 1
        k += 1
    out.append(s[start:])
    return out


def _colon_mark(s: str, k: int) -> bool:
    """Whether s[k] is a colon mark: a colon with a space after it, at the end, or with a space
    before it."""
    return _at(s, k) == ":" and (
        k + 1 >= len(s) or is_space(s[k + 1]) or (k > 0 and is_space(s[k - 1]))
    )


def _top_colon(s: str) -> int:
    """Where the first colon mark outside brackets and quotes is, or -1."""
    stack = []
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
        elif not stack and _colon_mark(s, k):
            return k
        k += 1
    return -1


def _real_day(y: int, mo: int, d: int) -> bool:
    """Whether a day of these parts is a real one."""
    if y < 1 or mo < 1 or mo > 12 or d < 1:
        return False
    return d <= calendar.monthrange(y, mo)[1]


def _value_of(raw: str, line: int, depth: int = 0) -> list:
    """A value read by its shape (grammar file, notation.values): quoted text, a list, a number,
    yes or no, a date, a time, a link, or else text. It is [type, value]. A list inside a list
    counts towards the group nesting limit (GN565), as a group inside a group does."""
    v = strip(raw)
    if _quote(_at(v, 0)):
        text, end = _quoted(v, 0, line)
        if strip(v[end:]):
            raise UnreadError(line, "GN554")
        return ["text", text]
    if _at(v, 0) == "[":
        if v[-1] != "]":
            raise UnreadError(line, "GN554")
        if depth + 1 > NOTATION_LIMITS["group_nesting"]:
            raise UnreadError(line, "GN565")
        return ["list", [_value_of(x, line, depth + 1) for x in _split_at(v[1:-1]) if strip(x)]]
    text = v.replace("\t", " ")
    if NUMBER.match(text):
        return ["number", text]
    if YES.match(text):
        return ["boolean", True]
    if NO.match(text):
        return ["boolean", False]
    d = DATE.match(text)
    if d:
        if not _real_day(int(d[1]), int(d[2]), int(d[3])):
            raise UnreadError(line, "GN562")
        return ["date", text]
    t = TIME.match(text)
    if t:
        if int(t[1]) > 23 or int(t[2]) > 59 or int(t[3] or 0) > 59:
            raise UnreadError(line, "GN562")
        return ["time", text]
    if LINK.match(text):
        return ["link", text]
    return ["text", text]


def _quoted(s: str, k: int, line: int) -> tuple[str, int]:
    """The quoted text that opens at s[k], and where it ends: the closing mark written twice is
    one of the text."""
    close = QUOTES[s[k]]
    out = []
    i = k + 1
    while i < len(s):
        if s[i] == close:
            if _at(s, i + 1) == close:
                out.append(close)
                i += 1
            else:
                return "".join(out), i + 1
        else:
            out.append(s[i])
        i += 1
    raise UnreadError(line, "GN561")


def _desc_of(kind=None, props=None, empty=None) -> dict:
    """A bracket after a thing: its kind, its properties, and its keys with no value."""
    return {"kind": kind, "props": props or {}, "empty": empty or []}
