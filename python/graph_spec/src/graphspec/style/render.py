"""The space, painter and bend of a graph or a view in the style graph (editor spec §68,
layout_concept_layers), checked. The core's style-choice-checks.ts renderOf, as far as its
problems go. graph_svg draws flat and paints SVG, so it uses neither; but a note's Render line
gets the same problems here as there. An old note's `lens` is read as its bend (editor spec §77,
bends_named_lens_saved)."""

from __future__ import annotations

from typing import Any

from graphspec.style.words import or_list

# The spaces, painters and bends a Render may name: the core's SPACES and PAINTERS
# (render-choice.ts) and BEND_KINDS (bends.ts).
SPACES = ("2d", "2.5d", "3d")
PAINTERS = ("auto", "webgpu", "webgl2", "canvas")
BEND_KINDS = ("none", "fisheye", "hyperbolic", "sphere", "semantic")


def render_of(r: Any, raw: dict) -> dict | None:
    """A Render, read by `r` (checks.py's reader): {space, painter, bend, view, at}, each
    if written. An old note's `lens` is read as its `bend`."""
    before, props = len(r.out), raw["props"]
    bend_key = "bend" if "bend" in props else "lens" if "lens" in props else None
    if "space" not in props and "painter" not in props and bend_key is None:
        add = "add space: " + or_list([f"'{w}'" for w in SPACES]) + ", or painter: 'canvas'"
        r.missing("a Render sets space, painter or bend", add)
        return None
    space = r.word("space", SPACES, f"space must be {or_list(SPACES)}")
    painter = r.word("painter", PAINTERS, f"painter must be {or_list(PAINTERS)}")
    bend = bend_key and r.word(bend_key, BEND_KINDS, f"bend must be {or_list(BEND_KINDS)}")
    view = r.text("view")
    if len(r.out) != before:
        return None
    chosen = {"space": space, "painter": painter, "bend": bend, "view": view}
    return {**{k: v for k, v in chosen.items() if v is not None}, "at": raw["at"]}
