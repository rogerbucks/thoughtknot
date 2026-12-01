"""formatOf, the Python twin (editor spec §27, notation_format_named; §77, list_values_held; design
docs/design/notation-to-store.md, PR A). format_of reads the format a block names on its first line
with the notation header's separator rule, to the same answer as the JavaScript reader for every case
of packages/graph-spec/test/format-of-cases.json. The grammar file says how each block and value is
stored, and the Python reader's blocks agree with it.

Usage:
  cd python/graph_spec && uv run --locked python -m unittest tests.test_format_of
"""

import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, os.path.join(HERE, "..", "src"))

from graphspec.reader import notation  # noqa: E402


def _load(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return json.load(f)


CASES = _load("packages/graph-spec/test/format-of-cases.json")["cases"]
GRAMMAR = _load("requirements/graph-spec-grammar.json")["notation"]
STORED = GRAMMAR["stored"]


class FormatOf(unittest.TestCase):
    def test_each_shared_case(self):
        for c in CASES:
            with self.subTest(c["name"]):
                self.assertEqual(notation.format_of(c["block"]), c["format"])

    def test_agrees_with_the_format_the_notation_reader_reads(self):
        for c in CASES:
            if c["format"] > 2:
                continue
            with self.subTest(c["name"]):
                r = notation.read_notation(c["block"])
                if any(p["code"] in ("GN101", "GN102", "GN552") for p in r["problems"]):
                    continue
                self.assertEqual(r["format"] or 1, notation.format_of(c["block"]))

    def test_the_grammar_says_how_it_reads(self):
        self.assertIn("formatOf", GRAMMAR["header"]["format_of"])


class StoredGrammar(unittest.TestCase):
    def test_each_block_is_placed(self):
        placed = ["Things", "Kinds", "Lists", "Numbers", *STORED["graphs"]["not_stored"]]
        self.assertEqual(placed, list(notation.BLOCKS))

    def test_each_value_type_is_held(self):
        read = sorted(v["type"] for v in GRAMMAR["values"])
        self.assertEqual(sorted(STORED["values"]), read)
        self.assertIn("in written order", STORED["values"]["list"])
        self.assertIn("group_nesting", STORED["values"]["list"])
        self.assertIn("group_nesting", notation.NOTATION_LIMITS)

    def test_a_property_called_type_is_free_in_things_and_value_type_in_kinds(self):
        self.assertEqual(
            STORED["type"]["rename"], {"block": "Kinds", "from": "type", "to": "value_type"}
        )
        self.assertIn("hashes as before", STORED["links"]["fifth_part"])


if __name__ == "__main__":
    unittest.main()
