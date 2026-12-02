# Sales playbook

An expanded, product-neutral sales playbook: preparation, scripts, objection handling, follow-up, hiring, pay, training, management and metrics. It is a synthesis, in new wording and structure, of Alex Hormozi's training [The Most Valuable Sales Training You'll Ever Watch - $100M Sales Team](https://www.youtube.com/watch?v=oVPXgRs0IdI). Benchmarks are the source team's figures and are to be replaced with your own data.

## Where to start

| File | What it is |
| --- | --- |
| `playbook/sales-playbook-full_formatted.pdf` | Typeset edition: A4, 25 mm margins, page-break rules applied, contents with page numbers |
| `playbook/sales-playbook-full.pdf` | Combined version with drawn diagrams (first layout) |
| `playbook/sales-playbook-full.docx` | Combined version for Word |
| `playbook/sales-playbook-full.md` | Combined version with a contents list |
| `playbook/00-how-to-use.md` to `playbook/13-rollout-checklist.md` | One chapter per file |
| `playbook/booklets/` | The playbook split into five role booklets (Markdown, Word, typeset PDF): owner's setup guide, setter handbook, closer handbook, hiring and pay kit, manager's handbook |
| `playbook/coverage-check.md` | Every item from the transcript mapped to a chapter, or listed as omitted with the reason |

## Working files

`playbook/_working/` holds the condensed first version, the coverage list built from the transcript (`part1.md` to `part6.md`), the item-by-item checks (`coverage-map/`), and the build scripts (`build/`).

To rebuild the combined files after editing a chapter:

```bash
python3 playbook/_working/build/coverage_check.py
```

```bash
python3 playbook/_working/build/build.py
```

To rebuild and check the typeset edition:

```bash
python3 playbook/_working/build/build_formatted.py
```

```bash
python3 playbook/_working/build/check_formatted.py
```

To rebuild the five booklets (all, or by number):

```bash
python3 playbook/_working/build/booklets.py
```

The build needs pandoc, python-docx, beautifulsoup4 and Node with Playwright.
