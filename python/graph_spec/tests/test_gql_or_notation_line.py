"""One rule tells a GQL line from a notation line (editor spec §77, gql_or_notation_line).

The grammar file holds the rule, decision D-07: a line is GQL when it opens with INSERT, MATCH or
SET in capitals as a word, with ( then a name then : or ), or with gql:, or sits under a line
that is gql: alone. Each line the grammar names as one that could be read both ways is told as
it says, by this reader, and has a case in tests/notation/agreement.json, which both readers read.

Usage:
  cd python/graph_spec && uv run --locked python -m unittest tests.test_gql_or_notation_line
"""

import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, os.path.join(HERE, "..", "src"))

from graphspec.reader import notation  # noqa: E402


def _json(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return json.load(f)


RULE = _json("requirements/graph-spec-grammar.json")["notation"]["gql_line"]
CASES = {c["name"]: c for c in _json("python/graph_spec/tests/notation/agreement.json")["cases"]}


class GqlOrNotationLine(unittest.TestCase):
    def test_the_grammar_file_holds_the_one_rule(self):
        self.assertIn("D-07", RULE["rule"])
        self.assertIn("in capitals", RULE["rule"])
        self.assertEqual(RULE["keywords"], ["INSERT", "MATCH", "SET"])
        self.assertEqual(RULE["mark"], "gql:")
        self.assertEqual({c["is"] for c in RULE["cases"]}, {"gql", "notation"})

    def test_each_line_is_told_as_the_grammar_says(self):
        wrong = []
        for c in RULE["cases"]:
            told = "gql" if notation.GQL_START.match(c["line"]) else "notation"
            if told != c["is"]:
                wrong.append(c["line"])
        self.assertEqual(wrong, [])

    def test_each_line_has_an_agreement_case_read_as_its_kind(self):
        missing = []
        for c in RULE["cases"]:
            case = CASES.get(f"gql_or_notation: {c['line']}")
            if case is None or case["lines"][1:] != [c["line"]]:
                missing.append(c["line"])
        self.assertEqual(missing, [])
        # read as GQL, a name before its colon is a variable and a bare word after it a kind
        self.assertEqual(
            CASES["gql_or_notation: (a:Person {age: 42})"]["reading"]["things"],
            [{"name": "a", "kinds": ["Person"], "props": {"age": ["number", "42"]}, "line": 2}],
        )
        # read as the notation, the same shape is a thing with a kind in brackets
        self.assertEqual(
            CASES["gql_or_notation: a (Person)"]["reading"]["things"],
            [{"name": "a", "kinds": ["Person"], "props": {}, "line": 2}],
        )

    def test_lines_under_a_gql_mark_alone_are_gql(self):
        reading = CASES["gql: lines already in a note read as GQL"]["reading"]
        self.assertIn("Cy", [t["name"] for t in reading["things"]])


if __name__ == "__main__":
    unittest.main()
