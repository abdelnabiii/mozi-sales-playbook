#!/usr/bin/env python3
"""Build the combined playbook: Markdown, Word and PDF.

Usage: python3 build.py            (run from anywhere)
Needs: pandoc, python-docx, beautifulsoup4, node with playwright (for the PDF).
"""
import re
import subprocess
import sys
from pathlib import Path

from bs4 import BeautifulSoup, Comment

HERE = Path(__file__).resolve().parent
PB = HERE.parent.parent  # the playbook folder
TITLE = "Sales Playbook"
SUBTITLE = "Expanded operational manual"
VIDEO = "https://www.youtube.com/watch?v=oVPXgRs0IdI"


def chapters():
    return sorted(p for p in PB.glob("[0-9][0-9]-*.md"))


def gh_slug(text, seen):
    s = text.strip().lower()
    s = re.sub(r"[^\w\- ]", "", s)
    s = s.replace(" ", "-")
    n = seen.get(s, 0)
    seen[s] = n + 1
    return s if n == 0 else f"{s}-{n}"


def combine():
    """Return (markdown with manual contents list, body markdown without it)."""
    bodies = []
    for p in chapters():
        bodies.append(p.read_text(encoding="utf-8").strip() + "\n")
    body = "\n\n".join(bodies)

    intro = (
        f"# {TITLE}\n\n"
        f"{SUBTITLE}. A product-neutral system for building and running a sales function, "
        f"synthesised in my own words from Alex Hormozi's training "
        f"[The Most Valuable Sales Training You'll Ever Watch - $100M Sales Team]({VIDEO}). "
        "Benchmarks are the source team's figures and are to be replaced with your own data.\n"
    )

    seen = {}
    gh_slug(TITLE, seen)
    gh_slug("Contents", seen)
    toc = ["## Contents\n"]
    in_code = False
    for line in body.splitlines():
        if line.startswith("```"):
            in_code = not in_code
        if in_code:
            continue
        m = re.match(r"^(#{1,2}) (.+)$", line)
        if not m:
            continue
        level, text = len(m.group(1)), m.group(2).strip()
        slug = gh_slug(text, seen)
        if level == 1:
            toc.append(f"- [{text}](#{slug})")
        else:
            toc.append(f"  - [{text}](#{slug})")
    full = intro + "\n" + "\n".join(toc) + "\n\n" + body
    return full, body


# ---------------------------------------------------------------- diagrams

def cell_html(td):
    return td.decode_contents().strip()


def table_rows(table):
    head = [th.get_text(" ", strip=True) for th in table.select("thead th")]
    rows = []
    for tr in table.select("tbody tr"):
        rows.append([cell_html(td) for td in tr.find_all("td")])
    return head, rows


def box(title, lines, cls=""):
    inner = f'<div class="dg-title">{title}</div>'
    for label, text in lines:
        if not text:
            continue
        lab = f'<span class="dg-label">{label}</span> ' if label else ""
        inner += f'<div class="dg-line">{lab}{text}</div>'
    return f'<div class="dg-box {cls}">{inner}</div>'


def clean_title(t, strip_num=True, prefix=""):
    if strip_num:
        t = re.sub(r"^\s*\d+[.,]\s*", "", t)
    return prefix + t


def flow(head, rows, cols=(1,), per_row=4, numbered=False, cls="", title_col=0, prefix="", strip_num=True):
    """Boxes joined by arrows, wrapping every per_row boxes."""
    out = [f'<div class="dg dg-flow {cls}" style="--per:{per_row}">']
    for i, r in enumerate(rows):
        title = clean_title(r[title_col], strip_num, prefix)
        if numbered:
            title = f'<span class="dg-num">{i + 1}</span>{title}'
        lines = [(head[c] if len(cols) > 1 else "", r[c]) for c in cols if c < len(r)]
        out.append(box(title, lines))
        if i < len(rows) - 1:
            out.append('<div class="dg-arrow">&#8594;</div>')
    out.append("</div>")
    return "".join(out)


def vertical(head, rows, cols=(1,), cls="", label=True, rank=True, title_fn=None):
    out = [f'<div class="dg dg-vert {cls}">']
    for i, r in enumerate(rows):
        lines = [(head[c] if len(cols) > 1 else "", r[c]) for c in cols if c < len(r)]
        out.append(
            '<div class="dg-vrow">' + ('<div class="dg-rank">' + str(i + 1) + "</div>" if rank else "")
            + box(title_fn(r[0]) if title_fn else clean_title(r[0]), lines)
            + "</div>"
        )
        if i < len(rows) - 1:
            out.append('<div class="dg-down">&#8595;</div>')
    out.append("</div>")
    return "".join(out)


def funnel(head, rows, cols=(1,), owner_col=None):
    out = ['<div class="dg dg-funnel">']
    n = len(rows)
    for i, r in enumerate(rows):
        width = 100 - (i * (45 / max(n - 1, 1)))
        owner = ""
        ocls = ""
        if owner_col is not None and owner_col < len(r):
            ocls = "closer" if "closer" in r[owner_col].lower() else ""
            owner = f'<span class="dg-owner">{r[owner_col]}</span>'
        text = " ".join(r[c] for c in cols if c < len(r))
        out.append(
            f'<div class="dg-fstage {ocls}" style="width:{width:.0f}%">'
            f'<span class="dg-num">{i + 1}</span><strong>{clean_title(r[0])}</strong>{owner}'
            f'<div class="dg-line">{text}</div></div>'
        )
    out.append("</div>")
    return "".join(out)


def ladder(head, rows, cols=(1,), title_col=0):
    out = ['<div class="dg dg-ladder">']
    n = len(rows)
    for i, r in enumerate(rows):
        lift = (n - 1 - i) * 0  # steps are drawn with left offset instead
        offset = i * (48 / max(n - 1, 1))
        lines = [(head[c], r[c]) for c in cols if c < len(r)]
        out.append(
            f'<div class="dg-step" style="margin-left:{offset:.0f}%">'
            + box(f'<span class="dg-num">{i + 1}</span>' + r[title_col], lines)
            + "</div>"
        )
    out.append("</div>")
    # top step should read as the highest: reverse visual order
    return "".join(out)


def tracks(head, rows, group_col=0, title_col=1, cols=(2,)):
    groups = {}
    for r in rows:
        groups.setdefault(BeautifulSoup(r[group_col], "html.parser").get_text(), []).append(r)
    out = ['<div class="dg dg-tracks">']
    for g, rs in groups.items():
        out.append(f'<div class="dg-track"><div class="dg-trackname">{g}</div><div class="dg-flow" style="--per:{max(len(rs),1)}">')
        for i, r in enumerate(rs):
            lines = [(head[c], r[c]) for c in cols if c < len(r)]
            out.append(box(r[title_col], lines))
            if i < len(rs) - 1:
                out.append('<div class="dg-arrow">&#8594;</div>')
        out.append("</div></div>")
    out.append("</div>")
    return "".join(out)


# id -> (renderer, kwargs, keep_table). Filled in by DIAGRAMS in diagrams.py
def render_diagrams(soup):
    from diagrams import DIAGRAMS  # noqa: local config

    count = 0
    for c in soup.find_all(string=lambda t: isinstance(t, Comment)):
        m = re.match(r"\s*diagram:([\w-]+)\s*", c)
        if not m:
            continue
        did = m.group(1)
        table = c.find_next("table")
        if table is None or did not in DIAGRAMS:
            print(f"  diagram {did}: skipped (no table or no config)")
            continue
        kind, kwargs, keep, caption = DIAGRAMS[did]
        head, rows = table_rows(table)
        fn = {"flow": flow, "vertical": vertical, "funnel": funnel, "ladder": ladder, "tracks": tracks}[kind]
        html = fn(head, rows, **kwargs)
        fig = BeautifulSoup(
            f'<figure class="dg-figure" id="dg-{did}">{html}<figcaption>{caption}</figcaption></figure>',
            "html.parser",
        )
        table.insert_before(fig)
        if not keep:
            table.decompose()
        else:
            table["class"] = table.get("class", []) + ["dg-detail"]
        c.extract()
        count += 1
    return count


def build_html(body_md):
    md = HERE / "_body.md"
    md.write_text(body_md, encoding="utf-8")
    frag = subprocess.run(
        ["pandoc", str(md), "-f", "gfm", "-t", "html5", "--toc", "--toc-depth=2",
         "--standalone", "--template", str(HERE / "frag.tpl")],
        check=True, capture_output=True, text=True,
    ).stdout
    soup = BeautifulSoup(frag, "html.parser")
    sys.path.insert(0, str(HERE))
    n = render_diagrams(soup)
    print(f"  diagrams drawn: {n}")
    # chapter page breaks and wide-table class
    for t in soup.find_all("table"):
        ncol = len(t.select("thead th"))
        if ncol >= 5:
            t["class"] = t.get("class", []) + ["wide"]
    css = (HERE / "print.css").read_text(encoding="utf-8")
    html = (
        "<!doctype html><html lang='en-GB'><head><meta charset='utf-8'>"
        f"<title>{TITLE}</title><style>{css}</style></head><body>"
        f"<section class='cover'><h1 class='cover-title'>{TITLE}</h1>"
        f"<p class='cover-sub'>{SUBTITLE}</p>"
        "<p class='cover-note'>A product-neutral system for building and running a sales function. "
        "Synthesised from Alex Hormozi's training "
        f"<a href='{VIDEO}'>The Most Valuable Sales Training You'll Ever Watch - $100M Sales Team</a>. "
        "Benchmarks are the source team's figures, to be replaced with your own data.</p></section>"
        f"{soup}</body></html>"
    )
    out = HERE / "_playbook.html"
    out.write_text(html, encoding="utf-8")
    return out


def build_pdf(html_path):
    pdf = PB / "sales-playbook-full.pdf"
    subprocess.run(["node", str(HERE / "pdf.js"), str(html_path), str(pdf)], check=True)
    return pdf


def build_docx(body_md, out=None, title=None, subtitle=None):
    from docx import Document
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor

    md = HERE / "_docx.md"
    front = (
        f"---\ntitle: \"{title or TITLE}\"\nsubtitle: \"{subtitle or SUBTITLE}\"\n---\n\n"
    )
    md.write_text(front + body_md, encoding="utf-8")
    out = out or PB / "sales-playbook-full.docx"
    subprocess.run(
        ["pandoc", str(md), "-f", "gfm+yaml_metadata_block", "-o", str(out), "--toc", "--toc-depth=2"],
        check=True,
    )
    doc = Document(str(out))
    for style in doc.styles:
        try:
            if style.font is not None and style.name not in ("Source Code", "Verbatim Char"):
                style.font.name = "Calibri"
                rpr = style.element.get_or_add_rPr()
                rf = rpr.find(qn("w:rFonts"))
                if rf is None:
                    rf = OxmlElement("w:rFonts")
                    rpr.append(rf)
                for a in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
                    rf.set(qn(a), "Calibri")
                for a in ("w:asciiTheme", "w:hAnsiTheme", "w:cstheme", "w:eastAsiaTheme"):
                    if rf.get(qn(a)) is not None:
                        del rf.attrib[qn(a)]
        except Exception:
            pass
    for name in ("Heading 1", "Heading 2", "Heading 3", "Title", "Subtitle"):
        try:
            doc.styles[name].font.color.rgb = RGBColor(0x1F, 0x2A, 0x44)
        except KeyError:
            pass
    try:
        doc.styles["Heading 1"].paragraph_format.page_break_before = True
    except KeyError:
        pass
    for t in doc.tables:
        tblPr = t._tbl.tblPr
        borders = OxmlElement("w:tblBorders")
        for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
            el = OxmlElement(f"w:{edge}")
            el.set(qn("w:val"), "single")
            el.set(qn("w:sz"), "4")
            el.set(qn("w:space"), "0")
            el.set(qn("w:color"), "9AA3B2")
            borders.append(el)
        tblPr.append(borders)
        for i, row in enumerate(t.rows):
            for cell in row.cells:
                for p in cell.paragraphs:
                    for r in p.runs:
                        r.font.size = Pt(9)
                        if i == 0:
                            r.font.bold = True
                if i == 0:
                    tcPr = cell._tc.get_or_add_tcPr()
                    shd = OxmlElement("w:shd")
                    shd.set(qn("w:val"), "clear")
                    shd.set(qn("w:color"), "auto")
                    shd.set(qn("w:fill"), "E8ECF2")
                    tcPr.append(shd)
    doc.save(str(out))
    return out


def main():
    full, body = combine()
    (PB / "sales-playbook-full.md").write_text(full, encoding="utf-8")
    print("combined markdown:", len(full.split()), "words")
    print("docx:", build_docx(body))
    html = build_html(body)
    print("pdf:", build_pdf(html))


if __name__ == "__main__":
    main()
