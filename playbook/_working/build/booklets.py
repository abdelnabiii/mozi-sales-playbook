#!/usr/bin/env python3
"""Split the playbook into five role booklets (Markdown, Word, typeset PDF).

The chapter files are the single source. A booklet is a list of whole chapters, plus sections
reproduced from other chapters where a reader needs them, plus the glossary trimmed to the
chapters the booklet draws on. Cross-references to chapters held in another booklet are
labelled with that booklet's name.
"""
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PB = HERE.parent.parent
OUTDIR = PB / "booklets"
sys.path.insert(0, str(HERE))
import build as base  # noqa: E402
import build_formatted as bf  # noqa: E402
import check_formatted as chk  # noqa: E402

BOOKLETS = [
    dict(n=1, slug="owners-setup-guide", title="Owner's Setup Guide", reader="Founder or sales lead, before hiring",
         chapters=["00", "01", "02", "13"], extracts=[]),
    dict(n=2, slug="setter-handbook", title="Setter Handbook", reader="Setters",
         chapters=["03"],
         extracts=[("01", "The qualification rule"), ("01", "Deal breakers"), ("09", "Ramp gates"),
                   ("08", "Career ladder"), ("10", "The rep's daily checklist"), ("10", "The end-of-day report")]),
    dict(n=3, slug="closer-handbook", title="Closer Handbook", reader="Closers",
         chapters=["04", "05", "06"],
         extracts=[("09", "Ramp gates"), ("08", "Career ladder"),
                   ("10", "The rep's daily checklist"), ("10", "The end-of-day report")]),
    dict(n=4, slug="hiring-and-pay-kit", title="Hiring and Pay Kit", reader="Owner, or whoever recruits",
         chapters=["07", "08"], extracts=[]),
    dict(n=5, slug="managers-handbook", title="Manager's Handbook", reader="Sales manager",
         chapters=["09", "10", "11"], extracts=[]),
]
HOME = {c: b for b in BOOKLETS for c in b["chapters"]}
# page-break exceptions per booklet, found with the page checker (same meaning as overrides.py)
OVERRIDES = {}
try:
    from booklet_overrides import OVERRIDES as _O  # noqa: E402
    OVERRIDES = _O
except ImportError:
    pass


def chapter_file(num):
    return next(PB.glob(f"{num}-*.md"))


def chapter_title(num):
    return chapter_file(num).read_text(encoding="utf-8").splitlines()[0].lstrip("# ").strip()


def section(num, heading):
    """Return one '## heading' section of a chapter, up to the next '## '."""
    out, on, fence = [], False, False
    for line in chapter_file(num).read_text(encoding="utf-8").splitlines():
        if line.startswith("```"):
            fence = not fence
        if not fence and line.startswith("## "):
            if on:
                break
            on = line[3:].strip() == heading
        if on:
            out.append(line)
    if not out:
        raise SystemExit(f"section not found: {num} / {heading}")
    return "\n".join(out).rstrip() + "\n"


REF = re.compile(r"\b([Cc]hapters?) (\d\d(?:(?:, | and | or )\d\d)*)\b(?! to \d)")


def label_refs(text, b):
    """Name the booklet after any chapter reference that points outside this booklet."""
    inside = set(b["chapters"]) | {"12"}

    def fix(m):
        parts = re.split(r"(, | and | or )", m.group(2))
        nums = parts[0::2]
        known = [n for n in nums if n in HOME or n == "12"]
        mixed = any(n in inside for n in known) and any(n not in inside for n in known)
        out = []
        for i, num in enumerate(nums):
            piece = num
            home = HOME.get(num)
            nxt = nums[i + 1] if i + 1 < len(nums) else None
            if mixed:
                # say where every chapter is, so nothing is attributed to the wrong booklet
                same_next = nxt is not None and ((nxt in inside) == (num in inside)) and (num in inside or HOME.get(nxt) is home)
                if not same_next:
                    piece += " in this booklet" if num in inside else (f" in the {home['title']}" if home else "")
            elif num not in inside and home is not None and HOME.get(nxt) is not home:
                piece += f" in the {home['title']}"
            out.append(piece)
            if i < len(nums) - 1:
                out.append(parts[2 * i + 1])
        return f"{m.group(1)} {''.join(out)}"

    res, fence = [], False
    for line in text.splitlines():
        if line.startswith("```"):
            fence = not fence
        res.append(line if fence else REF.sub(fix, line))
    return "\n".join(res) + "\n"


def chapters_in(cell):
    cell = cell.strip()
    if cell.lower() == "all":
        return None
    found = set()
    for a, z in re.findall(r"(\d\d) to (\d\d)", cell):
        found |= {f"{i:02d}" for i in range(int(a), int(z) + 1)}
    found |= set(re.findall(r"\b\d\d\b", cell))
    return found


def trimmed_glossary(b):
    """Glossary with table rows limited to the chapters this booklet draws on."""
    keep = set(b["chapters"]) | {c for c, _ in b["extracts"]}
    lines = chapter_file("12").read_text(encoding="utf-8").splitlines()
    out, i = [], 0
    while i < len(lines):
        line = lines[i]
        if line.startswith("|") and i + 1 < len(lines) and re.match(r"^\|[\s:|-]+\|$", lines[i + 1]):
            head = [c.strip() for c in line.strip().strip("|").split("|")]
            j = i + 2
            rows = []
            while j < len(lines) and lines[j].startswith("|"):
                rows.append(lines[j]); j += 1
            if head[-1] in ("Chapter", "Chapters"):
                kept = []
                for r in rows:
                    chs = chapters_in(r.strip().strip("|").split("|")[-1])
                    if chs is None or chs & keep:
                        kept.append(r)
                rows = kept
            if rows:
                out += [line, lines[i + 1]] + rows
            else:
                out.append("@@EMPTY@@")
            i = j
            continue
        out.append(line)
        i += 1
    # drop glossary groups that have no terms left for this booklet
    text = "\n".join(out) + "\n"
    pieces = re.split(r"(?m)^(?=## )", text)
    text = "".join(p for p in pieces if "@@EMPTY@@" not in p)
    first, rest = text.split("\n", 1)
    note = ("\nThis copy of the glossary lists only the terms, source labels and placeholders used by the "
            "chapters and sections in this booklet. The full glossary is in the complete playbook.\n")
    return first + "\n" + note + rest


def about(b):
    L = ["# About this booklet\n"]
    L.append(
        f"This is booklet {b['n']} of 5 from the Sales Playbook, written for this reader: {b['reader'].lower()}. "
        "The five booklets together contain the whole playbook; each one holds the chapters a single role works from. "
        "Chapter numbers are the same as in the complete playbook, so a reference such as chapter 05 means the same "
        "chapter in every booklet. Where a reference points to a chapter held in another booklet, that booklet is named beside it.\n"
    )
    L.append("## The five booklets\n")
    L.append("| Booklet | Reader | Chapters |")
    L.append("| --- | --- | --- |")
    for o in BOOKLETS:
        chs = "; ".join(chapter_title(c) for c in o["chapters"])
        name = o["title"] + (" (this booklet)" if o is b else "")
        L.append(f"| {o['n']}. {name} | {o['reader']} | {chs} |")
    L.append("")
    L.append("## What this booklet contains\n")
    L.append("| Part | Content |")
    L.append("| --- | --- |")
    for c in b["chapters"]:
        L.append(f"| Chapter | {chapter_title(c)} |")
    for c, h in b["extracts"]:
        L.append(f"| Section reproduced in Shared reference | {h}, from chapter {chapter_title(c)} |")
    L.append("| Reference | 12. Glossary, limited to the terms used here |")
    L.append("")
    if "00" not in b["chapters"]:
        L.append("The two sections that follow are reproduced from chapter 00 so that the templates and figures in this booklet can be read without it.\n")
        L.append(section("00", "Placeholders"))
        L.append(section("00", "How to read figures and labels"))
    return "\n".join(L) + "\n"


def shared(b):
    if not b["extracts"]:
        return ""
    L = ["# Shared reference\n",
         "The sections below are reproduced unchanged from chapters held in other booklets, because this booklet's reader works from them directly.\n"]
    for c, h in b["extracts"]:
        sec = section(c, h)
        first, rest = sec.split("\n", 1)
        L.append(first + "\n")
        L.append(f"Reproduced from {chapter_title(c).rstrip('.')}, in the {HOME[c]['title']}.\n")
        L.append(rest.lstrip("\n"))
    return "\n".join(L) + "\n"


def compose(b):
    parts = [about(b)]
    for c in b["chapters"]:
        parts.append(label_refs(chapter_file(c).read_text(encoding="utf-8").strip() + "\n", b))
    sh = shared(b)
    if sh:
        parts.append(label_refs(sh, b))
    parts.append(label_refs(trimmed_glossary(b), b))
    return "\n\n".join(p.strip() + "\n" for p in parts)


def contents(body):
    seen, toc = {}, ["## Contents\n"]
    base.gh_slug("x", seen)
    fence = False
    for line in body.splitlines():
        if line.startswith("```"):
            fence = not fence
        m = None if fence else re.match(r"^(#{1,2}) (.+)$", line)
        if m:
            slug = base.gh_slug(m.group(2).strip(), seen)
            toc.append(("- " if len(m.group(1)) == 1 else "  - ") + f"[{m.group(2).strip()}](#{slug})")
    return "\n".join(toc) + "\n"


def main(only=None):
    OUTDIR.mkdir(exist_ok=True)
    summary = []
    for b in BOOKLETS:
        if only and b["n"] not in only:
            continue
        print(f"Booklet {b['n']}: {b['title']}")
        body = compose(b)
        stem = f"{b['n']}-{b['slug']}"
        sub = f"Sales Playbook, booklet {b['n']} of 5"
        md = f"# {b['title']}\n\n{sub}. For: {b['reader'].lower()}.\n\n" + contents(body) + "\n" + body
        (OUTDIR / f"{stem}.md").write_text(md, encoding="utf-8")
        base.build_docx(body, out=OUTDIR / f"{stem}.docx", title=b["title"], subtitle=sub)
        ov = OVERRIDES.get(b["n"], {})
        bf.ALLOW_SPLIT = ov.get("allow_split", {"table": set(), "pre": set()})
        bf.BREAK_BEFORE = ov.get("break_before", set())
        bf.CFG.update(title=b["title"], subtitle=sub, body=body, out=OUTDIR / f"{stem}.pdf", tag=f"_b{b['n']}", note=None)
        pages = bf.main()
        issues = chk.main(OUTDIR / f"{stem}.pdf", HERE / f"_b{b['n']}_debug.pdf")
        summary.append((b["n"], b["title"], len(body.split()), pages, len(issues)))
    print()
    for row in summary:
        print("booklet %d  %-22s words %6d  pages %3d  flags %d" % row)


if __name__ == "__main__":
    main({int(a) for a in sys.argv[1:]} or None)
