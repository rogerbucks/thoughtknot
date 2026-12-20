#!/usr/bin/env python3
"""Rebuilds the research board's pages from the standard, so the board is a view that cannot drift.

Usage:
  python3 apps/research-board/rebuild.py              # write board.json next to this file
  python3 apps/research-board/rebuild.py --check      # exit 1 if versions differ or board.json is stale
  python3 apps/research-board/rebuild.py --ops DIR --board-url URL [--current FILE]

Reads: standard/SKILL.md and app/index.html, next to this file
Writes: board.json (the generated pages, elements and order), or with --ops, batches of at most
50 database ops for the whiteboard, one JSON file per batch

The generator owns pages 1 to 6 and the .Rules rules table. Elements e901 to e904 belong to the
board (.Plan, the change log, board rules 25 onwards and the named readers): a rebuild never
writes their content, only their x and y, so they sit clear of what it draws.

--current takes a JSON Lines export of the board's elements (one {"id", "data"} object a line)
and adds a delete op for each generated element that a rebuild no longer draws.
"""

import argparse
import itertools
import json
import math
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SKILL = HERE / "standard" / "SKILL.md"
APP = HERE / "app" / "index.html"
BOARD = HERE / "board.json"
URL_PLACEHOLDER = "BOARD_URL"
MAX_OPS = 50
MAX_WORDS = 25

PAGES = {
    "p1": {"at": 1, "name": "Overview", "parent": None},
    "p2": {"at": 2, "name": "Skill map", "parent": "p1"},
    "p3": {"at": 3, "name": "Research loop", "parent": "p1"},
    "p4": {"at": 4, "name": "Template and trust", "parent": "p1"},
    "p5": {"at": 5, "name": "Sync", "parent": "p1"},
    "p6": {"at": 6, "name": "Sub-agents", "parent": "p1"},
    "p8": {"at": 8, "name": ".Plan", "parent": "p1"},
    "p9": {"at": 9, "name": ".Rules", "parent": "p1"},
}
BOARD_OWNED = {"e901": "p8", "e902": "p5", "e903": "p9", "e904": "p9"}
GROUPS = (
    ("Build the board", (0, 1, 2, 3, 16, 19)),
    ("Trust the facts", (4, 5, 14, 15, 18)),
    ("Run and maintain", (6, 7, 8, 10, 13, 17)),
    ("Make it easy to read", (9, 12, 11)),
)
LOOP = (1, 16, 13, 14, 15, 10)
VERSION_LINE = re.compile(r"^Version (\d{4}-\d{2}-\d{2}\.\d+)", re.MULTILINE)
APP_VERSION = re.compile(r"standard (?:itself \()?version (\d{4}-\d{2}-\d{2}\.\d+)")
EMBEDDED = re.compile(
    r'<script type="application/json" id="standard-text">(.*?)</script>', re.DOTALL
)
BOARD_VERSION = re.compile(r"Represents skill version (\d{4}-\d{2}-\d{2}\.\d+)")
HEADING = re.compile(r"^## (\d+)\. (.+)$")
ITEM = re.compile(r"^(?:- |\d+[a-z]?\. )(.*)$")
PRIORITY = re.compile(r"(High|Medium|Low) for ([^.]+)\.")
WIDTH = 1476


# ---------- reading the standard ----------


def plain(text):
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    return text.replace("**", "").replace("`", "").strip()


def parse(text):
    """Returns title, intro, version and {number: {title, lines}} from the standard."""
    title = re.search(r"^# (.+)$", text, re.MULTILINE).group(1).strip()
    version = VERSION_LINE.search(text)
    sections, current, intro = {}, None, []
    body = text.split(f"# {title}", 1)[1]
    for line in body.splitlines():
        match = HEADING.match(line)
        if match:
            current = int(match.group(1))
            sections[current] = {"title": match.group(2).strip(), "lines": []}
        elif current is None:
            if line.strip() and not intro:
                intro.append(line.strip())
        else:
            sections[current]["lines"].append(line)
    return {
        "title": title,
        "intro": plain(intro[0]) if intro else "",
        "version": version.group(1) if version else None,
        "sections": sections,
    }


def items(lines):
    """Splits a section body into its paragraphs, bullets and numbered steps, in order."""
    found = []
    for line in lines:
        stripped = line.strip()
        if not stripped:
            continue
        match = ITEM.match(stripped)
        kind = "step" if re.match(r"^\d", stripped) else "bullet" if match else "para"
        found.append((kind, plain(match.group(1) if match else stripped)))
    return found


def ideas(text):
    """One idea per element: split text over the word limit at sentence ends, never mid-sentence."""
    if len(text.split()) <= MAX_WORDS:
        return [text]
    sentences = re.split(r"(?<=[.;:])\s+(?=[A-Z0-9-])", text)
    chunks, chunk = [], ""
    for sentence in sentences:
        joined = f"{chunk} {sentence}".strip()
        if chunk and len(joined.split()) > MAX_WORDS:
            chunks.append(chunk)
            chunk = sentence
        else:
            chunk = joined
    return chunks + [chunk] if chunk else chunks


def section_block(sections, number, after=None):
    """The items of one section, or of the part of it that follows a lead-in paragraph."""
    lines = sections.get(number, {}).get("lines", [])
    if after:
        start = next((i for i, line in enumerate(lines) if after in line), None)
        if start is None:
            return []
        lines = lines[start + 1 :]
        while lines and not lines[0].strip():
            lines = lines[1:]
        end = next(
            (
                i
                for i, line in enumerate(lines)
                if line.strip() and not ITEM.match(line)
            ),
            len(lines),
        )
        lines = lines[:end]
    return items(lines)


def rule_priorities(sections):
    text = " ".join(sections.get(16, {}).get("lines", []))
    found = {}
    for level, spec in PRIORITY.findall(text):
        for part in re.split(r",\s*|\s+and\s+", spec):
            bounds = re.findall(r"\d+", part)
            if len(bounds) == 2:
                for number in range(int(bounds[0]), int(bounds[1]) + 1):
                    found[number] = level
            elif len(bounds) == 1:
                found[int(bounds[0])] = level
    return found


# ---------- layout ----------


def lines_needed(text, width, font=16):
    per_line = max(1, int((width - 24) / (0.52 * font)))
    return sum(max(1, math.ceil(len(part) / per_line)) for part in text.split("\n"))


def shape_height(text, width):
    return max(64, round(30 + 22.4 * lines_needed(text, width)))


class Page:
    def __init__(self, board, page):
        self.board, self.page = board, page

    def add(self, element_type, **fields):
        return self.board.add(self.page, element_type, **fields)


class Board:
    def __init__(self, url):
        self.url = url
        self.elements = {}
        self.order = []
        self.owned = {}

    def add(self, page, element_type, **fields):
        element = f"e{len(self.elements) + 1}"
        self.elements[element] = {"type": element_type, "page": page, **fields}
        self.order.append(element)
        return element

    def link(self, page):
        return f"{self.url}#page-{page}"

    def minimap(self, page):
        lines = ["Where you are"]
        for pid, info in sorted(PAGES.items(), key=lambda kv: kv[1]["at"]):
            indent = "" if info["parent"] is None else "   "
            if pid == page:
                lines.append(f"{indent}\u25cf **{info['name']}**")
            else:
                lines.append(f"{indent}\u25cb [@{info['name']}]({self.link(pid)})")
        return "\n".join(lines)

    def head(self, page, title, intro):
        here = Page(self, page)
        here.add("text", size="title", text=title, x=0, y=0)
        here.add("text", size="small", text=self.minimap(page), x=WIDTH + 64, y=0)
        if intro:
            here.add("text", size="body", text=intro, wrap=900, x=0, y=86)
        return here

    def grid(self, page, title, texts, y, color="blue"):
        """A container of one-idea boxes, three to a row. Returns the y below it."""
        texts = [chunk for text in texts for chunk in ideas(text)]
        if not texts:
            return y
        here = Page(self, page)
        box = here.add("container", text=title, w=WIDTH, h=0, x=0, y=y)
        row_y, column, row_h = y + 52, 0, 0
        for text in texts:
            height = shape_height(text, 460)
            here.add(
                "shape",
                color=color,
                kind="rounded",
                size="body",
                text=text,
                w=460,
                h=height,
                x=24 + column * 484,
                y=row_y,
            )
            row_h = max(row_h, height)
            column += 1
            if column == 3:
                row_y, column, row_h = row_y + row_h + 24, 0, 0
        bottom = row_y + row_h + 24 if column else row_y
        self.elements[box]["h"] = bottom - y
        return bottom + 40

    def table(self, page, widths, rows, y):
        cols = {f"c{i + 1}": {"at": i + 1, "w": w} for i, w in enumerate(widths)}
        data = {}
        height = 0
        for at, row in enumerate(rows, start=1):
            data[f"r{at}"] = {"at": at, **{f"c{i + 1}": v for i, v in enumerate(row)}}
            height += 40 * max(lines_needed(v, w) for v, w in zip(row, widths))
        Page(self, page).add("table", cols=cols, rows=data, x=0, y=y)
        return y + height + 40

    def own(self, element, y):
        self.owned[element] = {"page": BOARD_OWNED[element], "x": 0, "y": y}
        self.order.append(element)


# ---------- pages ----------


def section_name(sections, number):
    return f"{number} {sections.get(number, {}).get('title', 'Missing section')}"


def overview(board, skill):
    sections = skill["sections"]
    here = board.head("p1", skill["title"], skill["intro"])
    here.add(
        "text",
        size="small",
        wrap=900,
        x=0,
        y=230,
        text=(
            "This board represents the skill. Every page except .Plan is rebuilt from the "
            "skill's text and never hand-edited, so it cannot drift. .Plan is the board's own "
            "and is the priority queue the work runs from.\n"
            f"Represents skill version {skill['version']}."
        ),
    )
    legend = (
        ("blue", "Blue: from the skill"),
        ("orange", "Orange: open decision on .Plan"),
        ("gray", "Gray: context, not a claim"),
    )
    for i, (color, text) in enumerate(legend):
        here.add(
            "shape",
            color=color,
            kind="rounded",
            size="body",
            text=text,
            w=300,
            h=44,
            x=i * 324,
            y=318,
        )
    loop = [n for n in LOOP if n in sections]
    boxes = []
    for i, number in enumerate(loop):
        boxes.append(
            here.add(
                "shape",
                color="blue",
                kind="rounded",
                size="body",
                text=section_name(sections, number),
                w=190,
                h=110,
                x=i * 244,
                y=402,
            )
        )
    for start, end in itertools.pairwise(boxes):
        here.add("arrow", **{"from": start}, fromSide="right", to=end, toSide="left")
    if 13 in loop and len(boxes) > 1:
        here.add(
            "arrow",
            **{"from": boxes[-1]},
            fromSide="bottom",
            to=boxes[loop.index(13)],
            toSide="bottom",
            bends=["v", 70],
            label="repeat",
        )
    here.add("text", size="large", text="Go deeper", x=0, y=592)
    others = [pid for pid in sorted(PAGES, key=lambda p: PAGES[p]["at"]) if pid != "p1"]
    for i, pid in enumerate(others):
        here.add(
            "link",
            href=board.link(pid),
            look="page",
            x=(i % 4) * 264,
            y=656 + (i // 4) * 200,
        )
    bottom = 656 + math.ceil(len(others) / 4) * 200 + 40
    here.add(
        "text",
        size="small",
        wrap=900,
        x=0,
        y=bottom,
        text=f"Open decisions live on [@.Plan]({board.link('p8')}), not here.",
    )


def skill_map(board, skill):
    sections = skill["sections"]
    board.head(
        "p2",
        "Skill map",
        "An index of the skill's sections. Open the skill for the text: these boxes carry no copy of it.",
    )
    here = Page(board, "p2")
    placed = {n for _, numbers in GROUPS for n in numbers}
    groups = [(t, [n for n in ns if n in sections]) for t, ns in GROUPS]
    extra = [n for n in sorted(sections) if n not in placed]
    if extra:
        groups.append(("Other sections", extra))
    for g, (title, numbers) in enumerate(groups):
        x = g * 364
        here.add(
            "container", text=title, w=340, h=52 + len(numbers) * 72 + 24, x=x, y=230
        )
        for i, number in enumerate(numbers):
            here.add(
                "shape",
                color="blue",
                kind="rounded",
                size="body",
                text=section_name(sections, number),
                w=292,
                h=56,
                x=x + 24,
                y=282 + i * 72,
            )


def research_loop(board, skill):
    sections = skill["sections"]
    found = items(sections.get(13, {}).get("lines", []))
    lead = next((t for k, t in found if k == "para"), "")
    board.head("p3", "Research loop and review", lead)
    here = Page(board, "p3")
    steps = [t for k, t in found if k == "step"]
    height = max((shape_height(t, 230) for t in steps), default=64)
    boxes = [
        here.add(
            "shape",
            color="blue",
            kind="rounded",
            size="body",
            text=t,
            w=230,
            h=height,
            x=i * 254,
            y=230,
        )
        for i, t in enumerate(steps)
    ]
    for start, end in itertools.pairwise(boxes):
        here.add("arrow", **{"from": start}, fromSide="right", to=end, toSide="left")
    y = 230 + height + 40
    after = [t for k, t in found if k == "para" and t != lead]
    y = board.grid("p3", section_name(sections, 13) + ": after the steps", after, y)
    review = items(sections.get(14, {}).get("lines", []))
    y = board.grid(
        "p3",
        "14 Adversarial review: the floor the reviewer must clear",
        [t for k, t in review if k == "bullet"],
        y,
    )
    board.grid(
        "p3",
        "14 Adversarial review: how it runs",
        [t for k, t in review if k == "para"],
        y,
    )


def template_and_trust(board, skill):
    sections = skill["sections"]
    board.head(
        "p4",
        "Template and trust",
        "How a new board starts, and how every fact on it earns its label.",
    )
    y = 230
    for number in (16, 19, 5, 15):
        if number in sections:
            texts = [t for _, t in items(sections[number]["lines"])]
            y = board.grid("p4", section_name(sections, number), texts, y)


def sync(board, skill):
    board.head("p5", "Sync", "How this board and the skill stay in step.")
    here = Page(board, "p5")
    skill_box = here.add(
        "shape",
        color="blue",
        kind="rounded",
        size="body",
        text="The skill\nthe normative text",
        w=300,
        h=120,
        x=0,
        y=230,
    )
    view = here.add(
        "shape",
        color="blue",
        kind="rounded",
        size="body",
        text="This board\na view of it",
        w=300,
        h=120,
        x=900,
        y=230,
    )
    here.add(
        "arrow",
        **{"from": skill_box},
        fromSide="right",
        to=view,
        toSide="left",
        label="a rebuild regenerates every page but .Plan",
    )
    here.add(
        "arrow",
        **{"from": view},
        fromSide="bottom",
        to=skill_box,
        toSide="bottom",
        bends=["v", 70],
        label="a board finding goes to .Plan, then into the skill",
    )
    rules = section_block(
        skill["sections"], 0, after="How a board and its skill stay in step"
    )
    y = board.grid("p5", "The representation rules", [t for _, t in rules], 490)
    here.add(
        "text",
        size="small",
        wrap=900,
        x=0,
        y=y,
        text="The change log below is the board's own record and survives a rebuild.",
    )
    board.own("e902", y + 60)


def sub_agents(board, skill):
    sections = skill["sections"]
    found = items(sections.get(17, {}).get("lines", []))
    lead = found[0][1] if found else ""
    board.head("p6", sections.get(17, {}).get("title", "Sub-agents"), lead)
    here = Page(board, "p6")
    main = here.add(
        "shape",
        color="blue",
        kind="rounded",
        size="body",
        text="Main agent\nplans, writes the board, synthesises",
        w=230,
        h=150,
        x=0,
        y=350,
    )
    workers = (
        ("orange", "Sub-agent\none question\ncheap model"),
        ("orange", "Sub-agent\none question\ncheap model"),
        ("blue", "Sub-agent\nverify a fact\nstrong model"),
        ("blue", "Reviewer\nhas not seen the work\nstrong model"),
    )
    reports = here.add(
        "shape",
        color="blue",
        kind="rounded",
        size="body",
        text="Short reports\nfinding, source, version, confidence, gaps",
        w=230,
        h=150,
        x=690,
        y=350,
    )
    for i, (color, text) in enumerate(workers):
        worker = here.add(
            "shape",
            color=color,
            kind="rounded",
            size="body",
            text=text,
            w=250,
            h=100,
            x=340,
            y=230 + i * 130,
        )
        here.add(
            "arrow",
            **{"from": main},
            fromSide="right",
            to=worker,
            toSide="left",
            label="brief",
        )
        here.add(
            "arrow", **{"from": worker}, fromSide="right", to=reports, toSide="left"
        )
    here.add(
        "arrow",
        **{"from": reports},
        fromSide="bottom",
        to=main,
        toSide="bottom",
        bends=["v", 130],
        label="the main agent writes the board, alone",
    )
    board.grid("p6", section_name(sections, 17), [t for _, t in found[1:]], 790)


def plan(board, skill):
    found = items(skill["sections"].get(7, {}).get("lines", []))
    board.head("p8", ".Plan", found[0][1] if found else "")
    board.own("e901", 230)


def rules(board, skill):
    sections = skill["sections"]
    board.head(
        "p9",
        ".Rules",
        "The skill's standing rules. Board-specific rules and named readers are the board's own "
        "and sit below; they survive a rebuild.",
    )
    levels = rule_priorities(sections)
    steps = [t for k, t in items(sections.get(8, {}).get("lines", [])) if k == "step"]
    rows = [["No.", "Priority", "Rule"]] + [
        [str(i), levels.get(i, ""), t.rstrip(".")] for i, t in enumerate(steps, start=1)
    ]
    y = board.table("p9", (60, 110, 980), rows, 230)
    board.own("e903", y)
    board.own("e904", y + 320)


def build(skill, url):
    board = Board(url)
    for page in (
        overview,
        skill_map,
        research_loop,
        template_and_trust,
        sync,
        sub_agents,
        plan,
        rules,
    ):
        page(board, skill)
    return {
        "skill_version": skill["version"],
        "pages": PAGES,
        "elements": board.elements,
        "order": board.order,
        "board_owned": board.owned,
    }


# ---------- output ----------


def ops(snapshot, current_ids=()):
    """Database ops for the whiteboard, in batches of at most MAX_OPS, one op per path."""
    found = [{"op": "set", "path": "board/pages", "data": {"pages": snapshot["pages"]}}]
    for element, data in snapshot["elements"].items():
        found.append({"op": "set", "path": f"elements/{element}", "data": data})
    for element, place in snapshot["board_owned"].items():
        found.append(
            {
                "op": "merge",
                "path": f"elements/{element}",
                "data": {"x": place["x"], "y": place["y"]},
            }
        )
    for element in sorted(
        set(current_ids) - set(snapshot["elements"]) - set(BOARD_OWNED)
    ):
        found.append({"op": "delete", "path": f"elements/{element}"})
    found.append(
        {"op": "merge", "path": "board/meta", "data": {"order": snapshot["order"]}}
    )
    return [found[i : i + MAX_OPS] for i in range(0, len(found), MAX_OPS)]


def render(snapshot):
    return json.dumps(snapshot, indent=2, ensure_ascii=False) + "\n"


def body_lines(text):
    """The standard without its frontmatter, as non-blank lines with no trailing space.

    Blank lines are ignored because the repo's Markdown linter adds them around lists."""
    text = re.sub(r"\A---\n.*?\n---\n", "", text, flags=re.DOTALL)
    return [line.rstrip() for line in text.splitlines() if line.strip()]


def check_embedded(skill_text, app_text):
    """The app carries the standard word for word; it must equal standard/SKILL.md."""
    match = EMBEDDED.search(app_text)
    if not match:
        return ["app: carries no embedded standard (script id standard-text)"]
    try:
        embedded = json.loads(match.group(1))
    except json.JSONDecodeError:
        return ["app: embedded standard is not a JSON string"]
    if not isinstance(embedded, str):
        return ["app: embedded standard is not a JSON string"]
    if body_lines(embedded) != body_lines(skill_text):
        return ["app: embedded standard differs from standard/SKILL.md"]
    return []


def check(skill_text, app_text, board_text):
    """Returns the findings that make --check fail: version mismatches and a stale board.json."""
    skill = parse(skill_text)
    findings = []
    if not skill["version"]:
        return ["standard: no 'Version YYYY-MM-DD.N' line"]
    app = APP_VERSION.search(app_text)
    if not app:
        findings.append("app: states no standard version")
    elif app.group(1) != skill["version"]:
        findings.append(f"app: follows {app.group(1)}, standard is {skill['version']}")
    findings += check_embedded(skill_text, app_text)
    try:
        board = json.loads(board_text)
    except json.JSONDecodeError:
        return findings + ["board.json: missing or not JSON; run rebuild.py"]
    stated = [
        m.group(1)
        for e in board.get("elements", {}).values()
        for m in [BOARD_VERSION.search(str(e.get("text", "")))]
        if m
    ]
    if board.get("skill_version") != skill["version"] or set(stated) != {
        skill["version"]
    }:
        findings.append(
            f"board: represents {board.get('skill_version')}, standard is {skill['version']}"
        )
    if board_text != render(build(skill, URL_PLACEHOLDER)):
        findings.append(
            "board.json: stale; run apps/research-board/rebuild.py and commit it"
        )
    return findings


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--ops", metavar="DIR")
    parser.add_argument("--board-url", default=URL_PLACEHOLDER)
    parser.add_argument("--current", metavar="FILE")
    args = parser.parse_args()
    skill_text = SKILL.read_text(encoding="utf-8")
    if args.check:
        board_text = BOARD.read_text(encoding="utf-8") if BOARD.is_file() else ""
        findings = check(skill_text, APP.read_text(encoding="utf-8"), board_text)
        for finding in findings:
            print(finding)
        print(f"{len(findings)} problem(s).")
        return 1 if findings else 0
    skill = parse(skill_text)
    if not skill["version"]:
        print("standard: no 'Version YYYY-MM-DD.N' line", file=sys.stderr)
        return 1
    if args.ops:
        current = []
        if args.current:
            for line in Path(args.current).read_text(encoding="utf-8").splitlines():
                start = line.find("{")
                if start >= 0:
                    current.append(json.loads(line[start:])["id"])
        out = Path(args.ops)
        out.mkdir(parents=True, exist_ok=True)
        batches = ops(build(skill, args.board_url), current)
        for i, batch in enumerate(batches, start=1):
            (out / f"ops-{i:02}.json").write_text(
                json.dumps(batch, ensure_ascii=False) + "\n"
            )
        print(f"{len(batches)} batch(es) written to {out}")
        return 0
    BOARD.write_text(render(build(skill, URL_PLACEHOLDER)), encoding="utf-8")
    print(f"board.json written for standard {skill['version']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
