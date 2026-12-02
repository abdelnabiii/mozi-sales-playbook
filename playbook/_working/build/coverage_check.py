#!/usr/bin/env python3
"""Assemble coverage-check.md from the six coverage maps and the chapters."""
import re
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
PB = HERE.parent.parent
MAPS = HERE.parent / "coverage-map"

RANGES = {
    1: "0:00 to 52:06", 2: "52:14 to 1:14:55", 3: "1:15:05 to 1:55:00",
    4: "1:55:03 to 2:20:31", 5: "2:20:39 to 2:51:26", 6: "2:51:32 to 3:21:27",
}
TOPICS = {
    1: "Framing, prerequisites, pre-education asset, script, discovery, pitch, voice, analogies, first loops",
    2: "Universal responses, bridge, specific objections, booking the next meeting, referral ask",
    3: "Hiring profile, order of hiring, managers, pay, recruiting funnel, candidate sources",
    4: "Bootcamp, ramp gates, contact cadence, letting go, career ladder, promotion, closer ramp",
    5: "Culture, manager's day, setter huddles, setter one-to-one, metric diagnosis, qualification",
    6: "Closer off-call work, follow-up sequences, closer diagnosis, voice, monthly meeting, closing remarks",
}


def rows(n):
    text = (MAPS / f"part{n}.md").read_text(encoding="utf-8")
    body = text.split("## Map", 1)[1].split("\n## ", 1)[0]
    out = []
    for line in body.splitlines():
        if not line.startswith("| P"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        while len(cells) < 6:
            cells.append("")
        if len(cells) > 6:  # a pipe inside a cell
            cells = cells[:5] + [" ".join(cells[5:])]
        out.append(cells)
    return out


def reason_class(note):
    n = note.lower()
    for key, label in [
        ("promotional", "Promotional"),
        ("caption", "Caption error only, no content"),
        ("recap", "Recap of the video's structure"),
        ("source-specific", "Source-specific example (rule kept)"),
        ("biography", "Biography or personal story"),
        ("personal story", "Biography or personal story"),
        ("not operational", "Not operational"),
    ]:
        if key in n:
            return label
    return "Other"


def constructed():
    found = []
    for p in sorted(PB.glob("[0-9][0-9]-*.md")):
        heading = ""
        for line in p.read_text(encoding="utf-8").splitlines():
            if re.match(r"^#{2,3} ", line):
                heading = line.lstrip("# ").strip()
            if "Constructed, not from the source." in line:
                found.append((p.name[:2], heading))
    seen, out = set(), []
    for f in found:
        if f not in seen:
            seen.add(f)
            out.append(f)
    return out


def main():
    allrows = {n: rows(n) for n in range(1, 7)}
    L = []
    L.append("# Coverage check\n")
    L.append(
        "This file accounts for every item on the coverage list built from the transcript. "
        "Each item is either carried in the playbook, with the chapter and section named, or listed as omitted with the reason. "
        "The coverage list itself is in `_working/part1.md` to `part6.md`; the item-by-item checks, including the discrepancies found and corrected, are in `_working/coverage-map/`.\n"
    )
    L.append("## How the check was done\n")
    L.append(
        "1. The whole transcript was read and every framework, rule, number, sequence and example was listed with an ID and a timestamp.\n"
        "2. The chapters were written from that list and from the condensed version.\n"
        "3. A separate reviewer for each part of the list searched the chapters for every item, read the surrounding text, and recorded where it sits. Numbers had to match the list.\n"
        "4. Items carrying a real rule that could not be found were recorded as gaps. Places where a chapter differed from the list were recorded as discrepancies.\n"
        "5. An editing pass closed the gaps and corrected the discrepancies. The tables below show the state after that pass.\n"
    )
    L.append(
        "An item counts as covered when its rule, figure, step or technique is present. "
        "The source's own examples and stories were replaced with newly written ones, as instructed, so an example item is covered when the rule it illustrates is present.\n"
    )
    L.append("## Summary\n")
    L.append("| Part | Transcript range | Topics | Items | Covered | Omitted | Gaps |")
    L.append("| --- | --- | --- | --- | --- | --- | --- |")
    tot = Counter()
    for n in range(1, 7):
        c = Counter(r[3] for r in allrows[n])
        cov, om = c.get("Covered", 0), c.get("Omitted", 0)
        gap = len(allrows[n]) - cov - om
        tot.update(items=len(allrows[n]), cov=cov, om=om, gap=gap)
        L.append(f"| {n} | {RANGES[n]} | {TOPICS[n]} | {len(allrows[n])} | {cov} | {om} | {gap} |")
    L.append(f"| Total | 0:00 to 3:21:27 | | {tot['items']} | {tot['cov']} | {tot['om']} | {tot['gap']} |\n")

    om_rows = [(n, r) for n in range(1, 7) for r in allrows[n] if r[3] == "Omitted"]
    rc = Counter(reason_class(r[5]) for _, r in om_rows)
    L.append("## Omitted items by reason\n")
    L.append("| Reason | Items |")
    L.append("| --- | --- |")
    for k, v in rc.most_common():
        L.append(f"| {k} | {v} |")
    L.append("")
    L.append("## Omitted items in full\n")
    L.append("| ID | Time | Item | Reason |")
    L.append("| --- | --- | --- | --- |")
    for _, r in om_rows:
        L.append(f"| {r[0]} | {r[1]} | {r[2]} | {r[5]} |")
    L.append("")

    L.append("## Deliberate omissions agreed before writing\n")
    L.append(
        "- Promotional segments and the speaker's credentials.\n"
        "- Named individuals and personal stories. Where a story carries a rule, the rule is stated without the story.\n"
        "- The source's own examples, analogies and illustrative figures. Each technique is illustrated with newly written wording and placeholders.\n"
        "- The source company's own career destinations and its practice of hiring only people who were first on their previous team (the latter is mentioned once, as theirs).\n"
        "- The source team's working hours, daily workout and stimulant rule appear once each, as the source team's practice and not as a requirement.\n"
    )

    unclear = [(n, r) for n in range(1, 7) for r in allrows[n] if "unclear" in r[5].lower()]
    L.append("## Unclear passages in the transcript\n")
    L.append(
        f"{len(unclear)} covered items rest on passages that are garbled, ambiguous or inconsistent in the transcript. "
        "The playbook states each as unclear where it appears and does not resolve it by guessing.\n"
    )
    L.append("| ID | Time | Item | Where it is stated as unclear |")
    L.append("| --- | --- | --- | --- |")
    for _, r in unclear:
        L.append(f"| {r[0]} | {r[1]} | {r[2]} | {r[4]} |")
    L.append("")

    cons = constructed()
    L.append("## Material constructed for this playbook\n")
    L.append(
        "These templates are not in the transcript, which either showed them on slides without reading them out or did not cover them. "
        "Each is built from rules the transcript does give, is marked in place, and uses `[TARGET]` wherever a number would be needed.\n"
    )
    L.append("| Chapter | Section |")
    L.append("| --- | --- |")
    for ch, h in cons:
        L.append(f"| {ch} | {h} |")
    L.append("")

    L.append("## Full map\n")
    L.append("Chapter numbers in the Where column refer to the chapter files. Chapter 12 (glossary) and chapter 13 (rollout checklist) restate material from chapters 00 to 11 and are not mapped separately.\n")
    for n in range(1, 7):
        L.append(f"### Part {n}: {RANGES[n]}\n")
        L.append("| ID | Time | Item | Status | Where | Note |")
        L.append("| --- | --- | --- | --- | --- | --- |")
        for r in allrows[n]:
            L.append("| " + " | ".join(r[:6]) + " |")
        L.append("")
    out = PB / "coverage-check.md"
    out.write_text("\n".join(L), encoding="utf-8")
    print(out, dict(tot), "unclear", len(unclear), "constructed", len(cons), "reasons", dict(rc))


if __name__ == "__main__":
    main()
