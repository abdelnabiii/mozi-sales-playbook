# Writer brief: expanded sales playbook

You are writing one or more chapters of a private, operational sales playbook. A new sales team must be able to run from it on day one. It expands a condensed version (v1) using a coverage list built from a long training video by Alex Hormozi ("The Most Valuable Sales Training You'll Ever Watch - $100M Sales Team", https://www.youtube.com/watch?v=oVPXgRs0IdI).

## Files

All in `/home/user/mozi-sales-playbook/playbook/_working/`:

- `playbook-v1.md`: the condensed playbook. Keep its substance; expand it.
- `part1.md` to `part6.md`: the coverage list, about 1,100 items with IDs (P1-001 and so on) and timestamps. This is your source of facts. Items tagged `unclear` are garbled or ambiguous in the source.
- Raw transcript parts, only to resolve doubt about a coverage item, never to copy wording: `/home/user/transcript.txt` (whole) .

Write each chapter to `/home/user/mozi-sales-playbook/playbook/NN-name.md` using the exact file name given in your assignment.

## Hard rules

1. Own words only. Never paste or closely paraphrase the transcript. Every example wording in a script, message or objection response must be newly written by you to illustrate the technique. Do not reuse the source's example lines, catchphrases or stories.
2. Generic. No company, product or industry. Use placeholders: `[PRODUCT]`, `[BUYER]`, `[PRICE]`, `[RESULT]`, `[COMPANY]`, and others in the same style as needed (`[REP NAME]`, `[CLOSER NAME]`, `[PROBLEM]`, `[DELIVERY LEAD]`, `[TIME A]`, `[TIME B]`, `[TARGET]`). Do not use the source's own examples (gyms, weight loss, workshops, Las Vegas) as the playbook's examples.
3. Numbers. Every benchmark or figure from the source is labelled as the source team's figure, to be replaced with the reader's own data. Use the wording "Source team's figure" (or a table column headed that way). Never invent a number. Where a template needs a number the source does not give, write `[TARGET]`.
4. Unclear passages. Where the coverage list tags something `unclear` and it matters, say plainly that the transcript is unclear and what the possible readings are. Do not resolve it by guessing.
5. Constructed material. Some templates requested are not in the transcript (it showed them on slides or did not cover them). Build them from the rules the transcript does give, and mark each one with the line: `Constructed, not from the source.` directly under its heading.
6. No promotional segments, no credentials of the speaker, no named individuals, no personal stories. Where a story carries a rule, state the rule only.
7. Organise by job to be done, not by the order of the video.
8. Pressure tactics. Messages that claim scarcity (another person wants the slot; an opening has come up) and the four-step decision-maker sequence are included, each with the explicit condition "use only when true" (scarcity) or the source's own caution that it walks a line and is for one-call sales with no other route (decision-maker). Keep v1's sentence that these techniques are for offers that truly suit the buyer and within consumer-protection and telemarketing law.
9. Source-team lifestyle practices (12-hour days, six-day weeks, daily workout, stimulant rule) appear once each, as the source team's practice, not as a requirement. Hours must sit within local labour law.
10. Cover every relevant coverage item in your assigned range. If you leave one out on purpose, list it in your hand-back report with the reason (the reasons allowed: promotional, biography, source-specific, duplicate of another chapter).

## Style

- Consulting-report tone. British spelling (organise, behaviour, programme, enquiry, practise as verb).
- Short paragraphs: one to four sentences.
- Tables for anything with rows. Numbered lists for sequences. Bullets only for unordered sets.
- No emojis, no decorative formatting, no horizontal rules, no bold used for decoration (bold is allowed for a lead-in label at the start of a paragraph or list item).
- No heading without content under it. Do not put a heading directly under another heading with nothing between unless the parent has an introductory sentence.
- No em dashes or en dashes used as punctuation; use commas, colons, full stops or brackets. Hyphens in compounds are fine. Ranges are written "2 to 3".
- No rhetorical flourishes, no "in conclusion", no motivational language. State what to do and why.
- Use plain role names: setter, closer, manager. Use plain technique names as the primary term and give the source's label once in brackets where it has one, for example "booking the next meeting on the call (the source calls this BAMFAM)". Primary terms to use consistently across chapters:
  - pre-education asset (source: VSL, video sales letter)
  - qualification rule: budget, authority, need, timing (source: BANT)
  - introduction, discovery, pitch, close (the four script stages)
  - loop: any response to a non-yes that ends by asking again
  - first loop: confirm value
  - the bridge: acknowledge, associate, ask (source: AAA)
  - universal responses (the five): the reason; the hypothetical; zoom out; one to ten; best case, worst case
  - specific objections (the five): time, money, decision maker, fit or preference, stalling
  - third-party example (source: the foil)
  - booking the next meeting on the call (source: BAMFAM)
  - call review (source: game tape)
  - cooperative role-play partner (source: NPC)
  - ramp gates
  - priority list
  - re-engagement sequence (source: value ladder)
  - off-call mode and on-call mode (source: hunt mode, kill mode)
  - huddle (source: kickoff)
  - appointment set = "set"; attended = "show"
- Script and message templates go in fenced code blocks, with placeholders, with pause marks where relevant: `(.)` short pause, `(..)` medium pause, `(...)` long pause meaning wait until the buyer speaks. These three symbols are constructed (the source used symbols on a slide that were not spoken); chapter 04 explains them.
- Each example wording set gives two or three alternatives labelled A, B, C where the user asked for example wordings.

## Chapter structure

Every chapter file follows this shape:

```
# NN. Chapter title

One-paragraph statement of the job this chapter does and what the reader will have at the end.

## sections...

## Scenario notes

A table: Scenario (Phone, In person, Short cycle, Long cycle) | What changes. Include a row only where the transcript addresses it; if the transcript is silent for a scenario, write "The source does not address this." Never invent scenario advice.

## Source timestamps

A table: Topic | Timestamp link.
```

Timestamp links use the form `[1:36:17](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=5777s)` where `t` is the time in seconds. Take times from the coverage items you used; 5 to 15 links per chapter, at the start of each topic.

Heading levels: `#` once for the chapter title, `##` for sections, `###` for subsections. No deeper.

## Diagram markers

Where your assignment names a diagram, put the HTML comment `<!-- diagram:ID -->` on its own line immediately before the table that carries the same information. The Markdown keeps the table; the PDF build draws a diagram there. Do not draw ASCII art.

## Chapter map (for cross-references; refer to other chapters as "chapter 05")

| File | Owns |
| --- | --- |
| 00-how-to-use.md | Roles, funnel, two levers, principles, placeholders, how to read benchmarks |
| 01-foundations.md | Prove the process first, seller's posture, why a script, qualification rule, deal breakers, funnel targets worksheet |
| 02-pre-education-asset.md | Outline template, placement map, enforcement wording, upkeep |
| 03-leads-contact-book.md | Speed to lead, contact cadence, setter call script, booking script, setter's handover message |
| 04-sales-conversation.md | Closer call script skeleton (introduction, discovery, pitch, ask), voice and pause marks, analogy bank, referral ask on the call, booking the next meeting on the call |
| 05-objection-library.md | First loop, bridge, universal responses, specific objections, all variants, what to train first |
| 06-follow-up-pipeline.md | Off-call and on-call modes, call notes, priority list, pulling appointments forward, confirmation sequence, no-show sequence, between-call nurture, re-engagement sequence, outbound block (referral follow-up, unscheduled leads), end-of-day checklist, closer calendar |
| 07-hiring-kit.md | Hiring profile, order of hiring, manager selection, application page, group call, skills call, culture call, offer, candidate sources, hiring budget |
| 08-pay-and-career-ladder.md | Pay philosophy, on-target earnings calculator, per-sale rate, tiers, setter pay, percentage fallback, career ladder, perks, lead tiers, milestones |
| 09-training.md | Bootcamp by day, role-play procedure, call review procedure, memorisation, cohort survey, ramp gates and tracker, promotion criteria, setter to closer, closer bootcamp and ramp, when to let someone go |
| 10-management-rhythm.md | Culture mechanisms, manager's day, huddles by weekday, weekly one-to-one template, monthly meeting, end-of-day report form, rep daily checklist, handbook, leaderboard |
| 11-metrics-diagnosis.md | Metric definitions, diagnosis tables for setter and closer, dashboard spec, master benchmark table |
| 12-glossary.md | Every term |
| 13-rollout-checklist.md | Checklist for a new project |

Stay inside what your chapters own. Where a topic belongs to another chapter, give one sentence and a cross-reference.

## Hand-back

When done, return: file names with word counts; the list of coverage IDs deliberately not used, with reasons; any conflict you found between v1 and the coverage list and how you handled it; every "Constructed, not from the source" item you wrote.
