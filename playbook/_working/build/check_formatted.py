#!/usr/bin/env python3
"""Page-by-page checks on the formatted PDF.

Uses two rasters: the final PDF (ink extent, margins) and the debug PDF, which is the same
layout with coloured marker strips in the left margin for headings, table header rows,
first and last body rows, and figures.
"""
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
PB = HERE.parent.parent
FINAL = PB / "sales-playbook-full_formatted.pdf"
DEBUG = HERE / "_f_debug.pdf"
DPI = 72
PT = DPI / 72
W, H = 595, 842
M = 70.87  # 25 mm in points
TOP, BOT, LEFT, RIGHT = M, 841.89 - M, M, 595.28 - M
CONTENT_H = BOT - TOP

COLOURS = {
    (255, 128, 0): "H1", (255, 0, 0): "HEAD", (0, 255, 0): "THEAD", (0, 0, 255): "FIRST",
    (255, 0, 255): "LAST", (0, 255, 255): "ONLY", (255, 255, 0): "FIG",
}


def raster(pdf, out):
    subprocess.run(["pdftoppm", "-r", str(DPI), "-png", str(pdf), str(out / "p")], check=True,
                   stderr=subprocess.DEVNULL)
    return sorted(out.glob("p-*.png"))


def runs(img):
    """Marker runs down the strip: list of (kind, y0, y1) in points."""
    a = np.asarray(img.convert("RGB")).astype(int)
    x0, x1 = int(round(LEFT * PT)) + 1, int(round(LEFT * PT)) + 4
    col = a[:, x0:x1, :]
    out, cur = [], None
    for y in range(col.shape[0]):
        px = col[y]
        kind = None
        for rgb, name in COLOURS.items():
            if (np.abs(px - np.array(rgb)).sum(axis=1) < 90).sum() >= 1:
                kind = name
                break
        if kind != (cur[0] if cur else None):
            if cur:
                out.append((cur[0], cur[1] / PT, y / PT))
            cur = [kind, y] if kind else None
    if cur:
        out.append((cur[0], cur[1] / PT, col.shape[0] / PT))
    merged = []
    for k, y0, y1 in out:
        if merged and merged[-1][0] == k and y0 - merged[-1][2] < 10:
            merged[-1] = (k, merged[-1][1], y1)
        else:
            merged.append((k, y0, y1))
    return [m for m in merged if m[2] - m[1] >= 2]


def ink(img):
    """Ink extent inside the content band of the final raster, and margin intrusions."""
    g = np.asarray(img.convert("L"))
    dark = g < 215
    band = dark[int(TOP * PT) - 1:int(BOT * PT) + 2, :]
    rows = np.where(band.any(axis=1))[0]
    lowest = (rows.max() / PT + TOP - 1) if len(rows) else TOP
    highest = (rows.min() / PT + TOP - 1) if len(rows) else TOP
    left_spill = band[:, :int(LEFT * PT) - 2].any()
    right_spill = band[:, int(RIGHT * PT) + 3:].any()
    below = dark[int(BOT * PT) + 4:int((BOT + 14) * PT), int(LEFT * PT):int(RIGHT * PT)].any()
    return highest, lowest, left_spill, right_spill, below


def main(final=None, debug=None):
    global FINAL, DEBUG
    FINAL, DEBUG = final or FINAL, debug or DEBUG
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        (d / "f").mkdir(); (d / "g").mkdir()
        fin = raster(FINAL, d / "f")
        dbg = raster(DEBUG, d / "g")
        assert len(fin) == len(dbg), "page counts differ between final and debug"
        pages = []
        for f, g in zip(fin, dbg):
            hi, lo, ls, rs, below = ink(Image.open(f))
            pages.append(dict(runs=runs(Image.open(g)), hi=hi, lo=lo, ls=ls, rs=rs, below=below))

    issues = []
    table_no = 0
    open_table = None  # table currently open across a page break
    n = len(pages)
    for i, p in enumerate(pages):
        pg = i + 1
        fill = (p["lo"] - TOP) / CONTENT_H
        p["fill"] = fill
        rs = p["runs"]
        starts_chapter_next = i + 1 < n and any(k == "H1" for k, y0, y1 in pages[i + 1]["runs"] if y0 < TOP + 40)
        last = i + 1 == n
        if p["ls"] or p["rs"]:
            issues.append((pg, "MARGIN", "ink outside the left or right margin"))
        if p["below"]:
            issues.append((pg, "MARGIN", "ink below the bottom margin"))
        if pg > 2 and fill < 0.25 and not starts_chapter_next and not last:
            issues.append((pg, "NEAR-EMPTY", f"page {fill:.0%} full and not a chapter end"))
        for j, (k, y0, y1) in enumerate(rs):
            if k in ("HEAD", "H1"):
                after = p["lo"] - y1
                nxt = rs[j + 1][0] if j + 1 < len(rs) else None
                if after < 38 and nxt not in ("HEAD",):
                    issues.append((pg, "HEADING-LAST", f"heading at {y0:.0f}pt has {after:.0f}pt of content after it"))
            if k == "THEAD":
                nxt = rs[j + 1][0] if j + 1 < len(rs) else None
                if nxt in ("FIRST", "ONLY"):
                    table_no += 1
                    open_table = table_no if nxt == "FIRST" else None
                elif nxt is None and p["lo"] - y1 > 6:
                    issues.append((pg, "TABLE-SPLIT", f"table #{table_no} continues from the previous page"))
                elif nxt is None:
                    issues.append((pg, "HEADER-ALONE", f"table header row at the bottom with no body row (table after #{table_no})"))
                else:
                    issues.append((pg, "TABLE-SPLIT", f"table #{table_no} continues from the previous page"))
            if k == "LAST":
                open_table = None
    for pg, kind, msg in issues:
        print(f"p{pg:>3}  {kind:<13} {msg}")
    fills = [p["fill"] for p in pages[2:]]
    print(f"\npages {n}; tables seen {table_no}; issues {len(issues)}; "
          f"median fill {np.median(fills):.0%}; pages under 50% full {sum(f < 0.5 for f in fills)}")
    if "--fills" in sys.argv:
        print(" ".join(f"{i + 1}:{p['fill']:.0%}" for i, p in enumerate(pages)))
    return issues


if __name__ == "__main__":
    main()
