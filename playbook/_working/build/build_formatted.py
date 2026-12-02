#!/usr/bin/env python3
"""Build sales-playbook-full_formatted.pdf: same content, print-quality layout.

Reads the chapter Markdown files (unchanged), applies formatted.css, measures blocks in a
headless browser to decide what must stay together, adds page numbers to the contents list,
and writes the PDF beside the original. Also writes a debug PDF with marker strips used by
check_formatted.py.
"""
import re
import subprocess
import sys
from pathlib import Path

from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
PB = HERE.parent.parent
sys.path.insert(0, str(HERE))
import build as base  # noqa: E402

OUT = PB / "sales-playbook-full_formatted.pdf"
NUM = re.compile(r"^[\s\d.,%$£€+\-]*\d[\s\d.,%$£€+\-]*$")

# Blocks that may break across pages even though they would fit on one, to avoid a
# near-empty page before them. Filled in from the page check; keyed by nth table/pre in main.
ALLOW_SPLIT = {"table": set(), "pre": set()}
BREAK_BEFORE = set()
try:
    import overrides as _o  # noqa: E402
    ALLOW_SPLIT = _o.ALLOW_SPLIT
    BREAK_BEFORE = getattr(_o, "BREAK_BEFORE", set())
except ImportError:
    pass


CFG = {"title": base.TITLE, "subtitle": base.SUBTITLE, "body": None, "note": None, "out": None, "tag": "_f"}


def make_html():
    body = CFG["body"] or base.combine()[1]
    md = HERE / (CFG["tag"] + "body.md")
    md.write_text(body, encoding="utf-8")
    frag = subprocess.run(
        ["pandoc", str(md), "-f", "gfm", "-t", "html5", "--toc", "--toc-depth=2",
         "--standalone", "--template", str(HERE / "frag.tpl")],
        check=True, capture_output=True, text=True,
    ).stdout
    soup = BeautifulSoup(frag, "html.parser")
    n = base.render_diagrams(soup)
    print(f"  diagrams: {n}")

    main = soup.find("main")
    ntab = 0
    for t in main.find_all("table"):
        ntab += 1
        t["data-n"] = str(ntab)
        heads = t.select("thead th")
        if len(heads) >= 5:
            t["class"] = t.get("class", []) + ["wide"]
        rows = [tr.find_all("td") for tr in t.select("tbody tr")]
        for j, th in enumerate(heads):
            cells = [r[j] for r in rows if j < len(r)]
            texts = [c.get_text(" ", strip=True) for c in cells]
            filled = [x for x in texts if x]
            if filled and all(NUM.match(x) for x in filled):
                th["class"] = th.get("class", []) + ["num"]
                for c in cells:
                    c["class"] = c.get("class", []) + ["num"]
            # drop pandoc's inline alignment so every table is styled the same way
        for cell in t.find_all(["th", "td"]):
            if cell.has_attr("style"):
                del cell["style"]
        for col in t.find_all("colgroup"):
            col.decompose()
    # short placeholders such as [TARGET] must not break across lines inside narrow cells
    for c in main.find_all("code"):
        if c.parent.name != "pre" and len(c.get_text()) <= 16:
            c["class"] = c.get("class", []) + ["nb"]
    for i, p in enumerate(main.find_all("pre"), 1):
        p["data-n"] = str(i)
    print(f"  tables: {ntab}, script blocks: {len(main.find_all('pre'))}")

    # a paragraph that introduces a table, list, script block or figure stays with it
    for p in main.find_all("p", recursive=False):
        nxt = p.find_next_sibling()
        if nxt is not None and nxt.name in ("table", "ul", "ol", "pre", "figure"):
            p["class"] = p.get("class", []) + ["kn"]

    # contents list: one row per entry with a page-number slot
    toc = soup.find("nav")
    for a in toc.find_all("a"):
        row = soup.new_tag("div", attrs={"class": "toc-row"})
        a.wrap(row)
        row.append(soup.new_tag("span", attrs={"class": "dots"}))
        pg = soup.new_tag("span", attrs={"class": "pg", "data-target": a["href"].lstrip("#")})
        pg.string = "000"
        row.append(pg)

    css = (HERE / "formatted.css").read_text(encoding="utf-8").replace('content: "Sales Playbook"', 'content: "' + CFG["title"] + '"')
    note = CFG["note"] or (
        "A product-neutral system for building and running a sales function. "
        "Synthesised from Alex Hormozi's training "
        f"<a href='{base.VIDEO}'>The Most Valuable Sales Training You'll Ever Watch - $100M Sales Team</a>. "
        "Benchmarks are the source team's figures, to be replaced with your own data.")
    html = (
        "<!doctype html><html lang='en-GB'><head><meta charset='utf-8'>"
        f"<title>{CFG['title']}</title><style>{css}</style></head><body>"
        f"<section class='cover'><h1 class='cover-title'>{CFG['title']}</h1>"
        f"<p class='cover-sub'>{CFG['subtitle']}</p>"
        f"<p class='cover-note'>{note}</p></section>"
        f"{soup}</body></html>"
    )
    raw = HERE / (CFG["tag"] + "_raw.html")
    raw.write_text(html, encoding="utf-8")
    return raw


def node(*args):
    subprocess.run(["node", str(HERE / "fmt.js"), *map(str, args)], check=True)


def apply_overrides(path):
    soup = BeautifulSoup(path.read_text(encoding="utf-8"), "html.parser")
    done = 0
    for kind in ("table", "pre"):
        for el in soup.find("main").find_all(kind):
            if int(el.get("data-n", 0)) in ALLOW_SPLIT.get(kind, ()):
                el["class"] = [c for c in el.get("class", []) if c != "fits"]
                par = el.parent
                if par is not None and "keep" in par.get("class", []):
                    # keep the heading and introduction with the start of the block only
                    for child in par.find_all(recursive=False):
                        if child is not el:
                            child["class"] = child.get("class", []) + ["kn"]
                    par.unwrap()
                done += 1
    for el in soup.find("main").find_all("table"):
        if int(el.get("data-n", 0)) in BREAK_BEFORE:
            first = el
            prev = el.find_previous_sibling()
            while prev is not None and prev.name in ("p", "h2", "h3"):
                first = prev
                if prev.name in ("h2", "h3"):
                    break
                prev = prev.find_previous_sibling()
            first["style"] = "break-before: page"
            done += 1
    path.write_text(str(soup), encoding="utf-8")
    if done:
        print(f"  split allowed for {done} block(s)")


def page_numbers(pdf, html_path):
    """Read heading pages from the PDF outline and write them into the contents list."""
    from pypdf import PdfReader

    r = PdfReader(str(pdf))
    flat = []

    def walk(items):
        for it in items:
            if isinstance(it, list):
                walk(it)
            else:
                flat.append((it.title.strip(), r.get_destination_page_number(it) + 1))

    walk(r.outline)
    soup = BeautifulSoup(html_path.read_text(encoding="utf-8"), "html.parser")
    heads = soup.find_all(["h1", "h2", "h3", "h4"])
    if len(heads) != len(flat):
        raise SystemExit(f"outline mismatch: {len(heads)} headings, {len(flat)} outline entries")
    by_id = {}
    for h, (title, pg) in zip(heads, flat):
        if h.get("id"):
            by_id[h["id"]] = pg
    missing = 0
    for sp in soup.select("span.pg"):
        pg = by_id.get(sp["data-target"])
        if pg is None:
            missing += 1
            sp.string = ""
        else:
            sp.string = str(pg)
    html_path.write_text(str(soup), encoding="utf-8")
    return len(r.pages), missing


def main():
    out = CFG["out"] or OUT
    tag = CFG["tag"]
    raw = make_html()
    prepped = HERE / (tag + ".html")
    node("prep", raw, prepped)
    apply_overrides(prepped)
    tmp = HERE / (tag + "_pass1.pdf")
    node("pdf", prepped, tmp)
    pages1, missing = page_numbers(tmp, prepped)
    node("pdf", prepped, out)
    pages2, missing = page_numbers(out, prepped)  # confirm the numbers did not move
    node("pdf", prepped, out)
    node("pdf", prepped, HERE / (tag + "_debug.pdf"), "debug")
    from pypdf import PdfReader
    n = len(PdfReader(str(out)).pages)
    print(f"  pages: pass 1 {pages1}, final {n}; contents entries without a page: {missing}")
    print("  written:", out)
    return n


if __name__ == "__main__":
    main()
