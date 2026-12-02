# Coverage checker brief

A sales playbook has been written in `/home/user/mozi-sales-playbook/playbook/` as chapter files `00-*.md` to `11-*.md` (chapters 12 glossary and 13 rollout checklist are being written separately). It was built from a coverage list in `_working/part1.md` to `part6.md`. Read `_working/WRITER-BRIEF.md` for the rules the writers followed and the chapter map.

Your job: for ONE coverage part file (named in your assignment), check every item against the chapters and produce a coverage map. Do not edit any chapter file.

Method: read your part file fully. For each item, find where the playbook carries its substance (use Grep on the chapter files with distinctive keywords, then Read the surrounding lines to confirm it is really there and says the same thing). An item counts as Covered when its rule, number, sequence step or technique is present, even though the wording and the examples are new (writers were told to replace the source's examples and stories with newly written ones and keep only the rule). Numbers must match the coverage item.

Write your output to `_working/coverage-map/partN.md` (N = your part number) with exactly these sections:

## Map
A markdown table with one row per coverage item, in ID order:
`| ID | Time | Item (max 12 words, your own words) | Status | Where | Note |`
- Status is one of: Covered, Omitted.
- Where: chapter number(s) and section heading, for example `05, The bridge`. Blank if Omitted.
- Note: for Omitted, one of these reasons: Promotional; Biography or personal story (rule kept in NN where it is); Source-specific example (rule kept in NN); Caption error only, no content; Recap of the video's structure; Not operational. For Covered items leave blank unless the source was unclear and the chapter says so ("stated as unclear").
- If an item carries a real rule, number, step or technique and you cannot find it anywhere in chapters 00 to 11, do NOT mark it Omitted. Mark Status as `GAP` and list it below.

## Gaps
Each GAP item: ID, what is missing, and which chapter and section it belongs in. Be strict: check twice before declaring a gap (search synonyms and the plain-language term names from the writer brief).

## Discrepancies
Any place where a chapter contradicts a coverage item, gives a different number, presents a source figure without labelling it as the source team's, states as certain something the coverage list tags unclear, or includes a figure that looks invented (not in the coverage list and not marked `[TARGET]` or as the playbook's own arithmetic). Give file, the heading, the quoted phrase (short), and the coverage ID.

Return a short summary: counts of Covered, Omitted, GAP, and the number of discrepancies, plus the output path.
