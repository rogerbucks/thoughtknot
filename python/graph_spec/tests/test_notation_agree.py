"""The two readers of the plain notation agree (editor spec §77, notation_readers_agree).

Every case of tests/notation/agreement.json is read by this reader to the reading the file gives
it; test/notation-read-directly.test.js reads the same cases with the JavaScript reader. Every
example in docs/design/semantic-layers.md has its case, pulled as the JavaScript test pulls it, and
the limit and group cases are among them. The reader's constants are the grammar file's.

Usage:
  cd python/graph_spec && uv run --locked python -m unittest tests.test_notation_agree
"""

import json
import os
import re
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, os.path.join(HERE, "..", "src"))

from graphspec.reader import notation  # noqa: E402


def _load(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()


CASES = json.loads(_load("python/graph_spec/tests/notation/agreement.json"))
GRAMMAR = json.loads(_load("requirements/graph-spec-grammar.json"))["notation"]
DESIGN = "docs/design/semantic-layers.md"


def design_examples(text):
    """Every example in the design, as a case: each box, cut at a line that is only a block's
    name, its block from its heading, else Things. A line holding forms 3 spaces apart is cut into
    one line each, as designExamples in test/notation-read-directly.test.js pulls them."""
    lines = text.split("\n")
    out = []
    heading = ""
    i = 0
    while i < len(lines):
        if lines[i].startswith("### "):
            heading = lines[i][4:]
        if lines[i] != "```":
            i += 1
            continue
        j = i + 1
        while j < len(lines) and lines[j] != "```":
            j += 1
        if j == len(lines):
            raise ValueError(f"design: the box opened at line {i + 1} is never closed")
        m = re.match(r"^(\w+):", heading)
        block = m[1] if m and m[1] in notation.BLOCKS else "Things"
        body = []

        def flush(block, body):
            while body and not body[-1].strip():
                body.pop()
            if any(line.strip() for line in body):
                out.append(
                    {
                        "name": f"design: {heading} · {block}",
                        "lines": [f"// graph: example · {block} · format 2", *body],
                    }
                )

        for line in lines[i + 1 : j]:
            if line.strip() in notation.BLOCKS:
                flush(block, body)
                body = []
                block = line.strip()
                continue
            at = re.search(r"(^|\s)//", line)
            code = (line[: at.start()] if at else line).rstrip()
            if re.search(r"\S {3,}\S", code):
                indent = re.match(r"^ *", code)[0]
                body.extend(indent + form for form in re.split(r" {3,}", code.strip()))
            else:
                body.append(line)
        flush(block, body)
        i = j + 1
    return out


class UnclosedBox(unittest.TestCase):
    def test_a_box_that_never_closes_fails_naming_its_line(self):
        text = "\n".join(["### Things", "", "```", "a > b", "", "```text", "c > d"])
        with self.assertRaisesRegex(ValueError, "opened at line 3 is never closed"):
            design_examples(text)
        with self.assertRaisesRegex(ValueError, "opened at line 1 is never closed"):
            design_examples("```\nx")


class NotationReadersAgree(unittest.TestCase):
    def test_every_case_reads_to_its_reading(self):
        wrong = []
        for c in CASES["cases"]:
            got = json.loads(json.dumps(notation.read_notation("\n".join(c["lines"]))))
            if got != c["reading"]:
                wrong.append(c["name"])
        self.assertEqual(wrong, [], f"make them again: {CASES['update']}")

    def test_every_example_in_the_design_has_its_case(self):
        pulled = design_examples(_load(DESIGN))
        self.assertGreaterEqual(len(pulled), 15)
        ours = [
            {"name": c["name"], "lines": c["lines"]}
            for c in CASES["cases"]
            if c["from"] == "design"
        ]
        self.assertEqual(ours, pulled, f"make them again: {CASES['update']}")

    def test_the_limit_and_group_cases_are_run(self):
        codes = {p["code"] for c in CASES["cases"] for p in c["reading"]["problems"]}
        for key in ("group_nesting", "list_depth", "subkind_chain"):
            self.assertIn(GRAMMAR["limits"][key]["code"], codes, key)
        names = [c["name"] for c in CASES["cases"]]
        self.assertTrue(any(n.startswith("groups:") for n in names))
        self.assertTrue(any(n.startswith("limits: group nesting at") for n in names))

    def test_each_form_in_words_reads_as_its_bracket_form(self):
        # asked by the owner on 30 Nov 2026: is a, is an and with are the taught forms
        def graph(lines):
            r = notation.read_notation("\n".join(lines))
            return (
                [(t["name"], t["kinds"], t["props"]) for t in r["things"]],
                [{k: v for k, v in link.items() if k != "line"} for link in r["links"]],
                [p["code"] for p in r["problems"]],
            )

        by_name = {c["name"]: c for c in CASES["cases"]}
        wrong = []
        for c in GRAMMAR["words"]["cases"]:
            words = by_name[f"words: {c['line']}"]["lines"]
            brackets = by_name[f"words, as brackets: {c['line']}"]["lines"]
            if graph(words) != graph(brackets):
                wrong.append(c["line"])
        self.assertEqual(wrong, [])

    def test_the_constants_are_the_grammar_files(self):
        self.assertEqual(notation.NOTATION_FORMAT, GRAMMAR["format"])
        self.assertEqual(list(notation.BLOCKS), [b["name"] for b in GRAMMAR["blocks"]])
        self.assertEqual(
            notation.OLD_WORDS, {w: b["name"] for b in GRAMMAR["blocks"] for w in b["old"]}
        )
        self.assertEqual(notation.RETIRED, GRAMMAR["old_words"]["retired"])
        self.assertEqual(notation.ROUTES, GRAMMAR["routes"])
        for key, value in notation.NOTATION_LIMITS.items():
            self.assertEqual(value, GRAMMAR["limits"][key]["limit"], key)

    def test_every_code_given_is_in_the_grammar_file_or_the_gql_table(self):
        ours = {c["code"] for c in GRAMMAR["problems"]["codes"]}
        gql = {
            c["code"]
            for c in json.loads(_load("packages/graph-spec/src/reader/problem-codes.json"))[
                "codes"
            ]
        }
        # the reader is notation.py and its parts, the notation_*.py modules beside it
        reader = "python/graph_spec/src/graphspec/reader"
        given = {
            code
            for name in sorted(os.listdir(os.path.join(ROOT, reader)))
            if name.startswith("notation") and name.endswith(".py")
            for code in re.findall(r"GN\d{3}", _load(f"{reader}/{name}"))
        }
        self.assertGreaterEqual(len(given), 10)
        self.assertEqual(sorted(given - ours - gql), [])


if __name__ == "__main__":
    unittest.main()
