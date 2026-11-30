"""unread_line_stays (decision D-13, the owner's go-ahead of 30 Nov 2026) on the engine's routes: a
line the reader cannot read adds nothing and is given as a problem, every other line is still read,
and the engine is given only the lines that read.

Usage:
  cd python/graph_spec && uv run --locked python -m unittest tests.test_unread_line_stays
"""

import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "src"))
sys.path.insert(0, HERE)

import graph_spec as gs  # noqa: E402
from graphspec.engine.queries import Q  # noqa: E402
from graphspec.reader.store import Store  # noqa: E402
from engine_support import module_needs_engine  # noqa: E402


def setUpModule():  # noqa: N802
    module_needs_engine()


TEXT = "// graph: g\n(a:T {id: 'a'})\n(b:T {id: 1})\n(c:T {id: 'c'})"


class UnreadLineStays(unittest.TestCase):
    def test_the_store_applies_the_lines_that_read_and_gives_the_rest_as_problems(self):
        st = Store()
        readable, problems = st.apply_readable(TEXT)
        self.assertEqual([p["line"] for p in problems], [3])
        self.assertEqual(readable.split("\n")[2], "", "the line is left empty, so no line moves")
        self.assertEqual(
            sorted(n["props"]["id"] for n in st.graph("g")["nodes"].values()), ["a", "c"]
        )

    def test_a_block_with_no_unread_line_has_no_problem(self):
        _, problems = Store().apply_readable("// graph: g\n(a:T {id: 'a'})")
        self.assertEqual(problems, [])

    def test_a_header_the_reader_refuses_still_refuses_the_block(self):
        with self.assertRaises(Exception):
            Store().apply_readable("(a:T {id: 'a'})")

    def test_load_gives_the_engine_only_the_lines_that_read(self):
        problems = []
        db = gs.load(TEXT.replace("// graph: g", "// graph: joined"), problems)
        self.assertEqual([p["line"] for p in problems], [3])
        self.assertEqual(
            sorted(r["id"] for r in Q(db, "MATCH (n:T) RETURN n.id AS id")), ["a", "c"]
        )

    def test_a_text_of_only_unread_lines_loads_nothing_and_does_not_fail(self):
        problems = []
        gs.load("// graph: joined\n(b:T {id: 1})", problems)
        self.assertEqual([p["line"] for p in problems], [2])


if __name__ == "__main__":
    unittest.main()
