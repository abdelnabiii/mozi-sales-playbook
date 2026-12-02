# 11. Metrics and diagnosis

This chapter does one job: find the weak stage of the funnel and fix it. It defines one number for each stage, gives the causes and corrections for a low figure at each, specifies a dashboard, and collects every benchmark the source quotes into one table. At the end the reader can look at a week of numbers, name the stage that is failing, and choose the one behaviour to coach.

## The principle

Each funnel stage has one number. A low number points to a short list of causes, and each cause has a specific fix.

Coaching always pairs one metric with one behaviour: this behaviour moves that number, the number needs to rise, so the rep does the behaviour. The weekly one-to-one in chapter 10 exists to choose that pair. The source says this routine of metric, diagnosis and fix is what its managers run with every setter every week.

## Metric definitions

The source names five setter metrics in funnel order and diagnoses closers on whether qualified buyers who attend go on to buy. It defines one term precisely: a true conversation is a connected call lasting three minutes or more (source team's figure). The source words it as "over 3 minutes" in one place and "3 minutes or longer" in another; this playbook uses three minutes or more throughout.

### Formulas

Constructed, not from the source.

The metric names come from the source. The source does not state denominators, so the formulas below are the plain reading of each name. Each uses named ranges for one rep and one period. Keep inbound and outbound in separate ranges.

| Metric | Formula | Owner | Source of data |
| --- | --- | --- | --- |
| Dials made | `=SUM(Dials)` | Setter | Dialler |
| Connect rate | `=Connects/Dials` | Setter | Dialler |
| Connect to conversation | `=COUNTIF(CallSeconds,">=180")/Connects` | Setter | Dialler call length |
| Conversation to appointment | `=Sets/Conversations` | Setter | CRM, dialler |
| Show rate | `=Shows/(Sets-TestBookings)` | Setter, with the closer's handover | CRM outcome tags |
| Sets per close | `=Sets/Closes` | Setter | CRM outcome tags |
| Offer rate | `=OffersMade/Shows` | Closer | CRM, end-of-day form |
| Close rate | `=Closes/Shows` | Closer | CRM outcome tags |
| Calls held against scheduled | `=CallsHeld/CallsScheduled` | Closer | Calendar, end-of-day form |
| Self-generated sets | `=COUNTIFS(SetSource,"self",SetOwner,[CLOSER NAME])` | Closer | CRM |
| Referral share of sales | `=COUNTIF(CloseSource,"referral")/Closes` | Closer | CRM |
| Referrals asked per close | `=ReferralsAsked/Closes` | Closer | End-of-day form |
| Speed to lead | `=MEDIAN(FirstCallTime-OptInTime)` | Setter; manager audits by lead tier | CRM, dialler |

Two cautions. "Offer rate" is a reading of a garbled caption in the closer ramp thresholds and is taken to mean the share of attended calls on which an offer was made; the transcript does not confirm it. The 180-second threshold is the source team's definition of a conversation, to be replaced if your own calls differ.

## Setter diagnosis

Work down the five metrics in order. The first one that is low is the one to fix.

### Dials made

**Definition.** The count of call attempts. It measures activity only.

**What a low figure means.** The rep is not spending enough time dialling.

**Root causes.** Poor scheduling of the day, or inefficient dialling.

**Fixes, in the source's order.**

1. Review the rep's activity record.
2. Set clear dialling blocks.
3. Coach timing and approach, meaning how the rep manages their own time.

**Coaching drill.** No pause after a success. New reps tend to book an appointment or close a sale and then leave the desk to be congratulated. The best moment to book is straight after booking, and the best moment to close is straight after closing. The drill is to log the outcome and dial the next number at once, and for the manager to watch for the gap.

### Connect rate

**Definition.** The share of dials answered by a live person.

**What a low figure means.** Usually a systems fault, not a rep fault. The caption is garbled at this point; the reading from context is that it is more often a systems problem than a rep problem.

**Root causes.**

- Numbers flagged as spam by phone carriers.
- Recycled numbers.
- Slow speed to lead.
- Calls made at the wrong time of day.
- Lists that have been worked too many times.
- One rep-side cause: skipped dials. Depending on how the dialler reports, a rep can load a number and skip it, so that it counts as a dial without a call being made. The result is a very low connect rate.

**Consequence of skipped dials.** The source treats skipping as grounds for immediate dismissal, because the rep is pretending to work. Chapter 09 covers dismissal.

**Fixes, in the source's four-step order.**

1. Find the time of day when buyers answer most.
2. Structure dial sprints at that time.
3. Check the rep is not doing anything improper, meaning skipped dials.
4. Only if steps 1 to 3 are in order, inspect the dialler and the lists for a system fault.

**Coaching drill.** The source names no drill for this metric; this one is constructed from its four steps. Run one sprint with the rep at the peak hour and compare the connect rate with their usual figure. If it rises, the fix is scheduling. If it does not, go to step 3 and then step 4.

### Connect to conversation

**Definition.** The share of answered calls that become a true conversation, defined by the source team as lasting three minutes or more.

**What a low figure means.** The top of the call is weak: the introduction and the first part of discovery.

**Root causes.**

- Flat, poor or robotic tone.
- No clear ask in the opening.
- Early objections not handled.

**Fixes, in the source's order.**

1. Review only the first 30 seconds, across 10, 20 or 30 of the rep's calls (source team's figures).
2. Role-play the opening ask. The source's opening ask requests a short, stated amount of time to see whether the call is relevant to the buyer (chapter 03).
3. Role-play the early objections, such as the buyer saying they are busy (chapter 05).

**Coaching drill.** Drill the opening 30 seconds until the rep reliably reaches a real conversation. Nothing later in the script is practised in this drill.

### Conversation to appointment

**Definition.** The share of true conversations that end in a set.

**What a low figure means.** Usually a discovery problem. The rep has not uncovered a problem strong enough to give the buyer a reason to take the next step.

**Root causes.** Weak discovery takes two forms.

| Form | What it sounds like | Fix | Drill |
| --- | --- | --- | --- |
| A. No desired state | The buyer never states clearly where they want to be | Review the recording to find the moment the desired state was missed | Role-play drawing out the desired state |
| B. Desired state without an obstacle | The buyer knows where they want to go and says nothing is in the way, or that they already have a solution | Review the recording to find where the rep stopped digging | Role-play asking what is in the way, repeatedly, until a real obstacle appears |

For a buyer who is already doing well, the source's line of questioning is: could it be better, do they want it to be, and what is stopping that. This moves the target and exposes the current constraint.

### Show rate

**Definition.** The share of booked buyers who attend. It measures what happens after the set.

**What a low figure means.** The appointment was weakly qualified, too far away, badly timed, or the buyer was not prepared for it.

**Root causes.**

- Poor qualification on the setting call.
- Too much time between the booking and the closing call.
- An appointment at a time of day when the buyer cannot concentrate.
- The pre-education asset was not consumed, so the buyer arrives without the frame.
- Slow speed to lead. When show rates are low across the whole team, the source's explanation is that buyers are less interested than when they opted in, because it took too long to reach them.
- A slow closer reply at the handover.

**Fixes, in the source's order.**

1. Check that all four qualification tests were covered on the setting call (chapter 01).
2. Book the same day or the next day wherever possible. Offer it as the default. The buyer has to give a real reason for a later slot, and even then the setter works on why this is a priority.
3. Overcome objections to booking soon.
4. Book a time when the buyer can give full attention, not when they are travelling.
5. Fix speed to lead.
6. Have the closer open the three-way message thread quickly at handover, so the buyer sees both the setter and the closer are engaged (chapter 03).

The general rule is to book no more than 4 days out (source team's figure). Same-day and next-day bookings have the highest show rates and the highest close rates.

**Coaching drill.** The source names no drill for this metric; this one is constructed from its fixes. Role-play the booking step with the manager as a buyer who asks for a later slot. The rep practises offering today or tomorrow and asking for the reason behind any later date.

### Setter diagnosis in one table

| Metric | Low figure usually means | Root causes | First fix | Which chapter fixes it |
| --- | --- | --- | --- | --- |
| Dials made | Too little time dialling | Poor scheduling; inefficient dialling; pauses after each success | Fixed dialling blocks; straight back on the phone | 10 (daily checklist), 06 |
| Connect rate | Systems fault more often than rep fault | Flagged numbers; recycled numbers; slow first contact; wrong hour; overworked lists; skipped dials | Peak-hour sprints, then check for skipping, then audit dialler and lists | 03, 10 (CRM and tech hygiene) |
| Connect to conversation | Weak first 30 seconds | Flat tone; no clear ask; early objections unhandled | Review the first 30 seconds of 10 to 30 calls and role-play them | 03, 05, 09 |
| Conversation to appointment | Shallow discovery | No desired state; or no obstacle | Find where the rep stopped digging; role-play past it | 03, 04, 09 |
| Show rate | Weak, distant or badly timed appointment | Poor qualification; long gap; bad time; asset not consumed; slow first contact; slow closer reply | Recheck the four tests; book same or next day; fast three-way handover | 01, 02, 03, 06 |

## Closer diagnosis

The starting condition is specific: buyers are attending, they are the right buyers, and they are not buying. The source gives three possible causes and checks them in this order.

| Order | Cause | Signs | Fix | Which chapter fixes it |
| --- | --- | --- | --- | --- |
| 1 | The offer is weak | The source gives no signs; it is the first thing to rule out | Fix the offer, not the rep | Outside this playbook; see chapter 01 on proving the process first |
| 2 | The buyer is not ready | Calls run long; too many questions; a sense the buyer is not ready; several calls where fewer should do; sales take too long to close | Use a pre-education asset at every step; set a multi-call agenda at the start; send specific proof between calls | 02, 06 |
| 3 | Rep skill | The offer is sound and buyers are ready | Diagnose by script stage from recordings | 04, 05, 09 |

### The multi-call agenda

Where the sale needs more than one conversation, the source's fix is to set the agenda for the whole series of calls at the start, then send proof between them, instead of forcing a single-call close or drifting into extra calls. The source gives no further detail and no script for it.

### Diagnosis by script stage

The closer's manager diagnoses rep skill from call recordings (chapter 09 gives the call review procedure). Each row below is a symptom the source lists.

| Stage | Symptom on the recording | Cause | Correction | Which chapter fixes it |
| --- | --- | --- | --- | --- |
| Introduction | The buyer opens by asking what the call is about | The rep did not set the agenda, or set it apologetically, and handed control to the buyer | State the agenda plainly, lead, stay on the point | 04 |
| Introduction | The rep states the agenda and moves on without agreement | The rep pushes through instead of checking | Ask whether the agenda suits them and wait for the yes. It is the first yes of the call and it brings out resistance while the stakes are lowest | 04 |
| Introduction | The buyer explains again what they told the setter | The rep did not use the call notes. Buyers conclude the process is not personal | Read the notes, pick up where the setter stopped, mention details the buyer already gave. The source values about 3 minutes of preparation here (source team's figure) | 03, 06 |
| Discovery | Current and desired states are vague | Vague goals do not motivate; the problem is felt in specifics | Get numbers and, where possible, what the buyer feels about them | 04 |
| Discovery | The buyer gives a surface goal and the rep accepts it | The rep stops at the first answer | Ask follow-up questions and go one or two levels below the first answer | 04 |
| Discovery | The rep hurries to the offer while the buyer is still on the surface | Usually fear of asking hard questions | Have the buyer explain, give examples, say why it matters and what happens if it goes wrong or does not happen | 04 |
| Discovery | The rep does most of the talking | Typical of newer reps, who fill silences | The buyer talks; the rep asks questions and says almost nothing else | 04 |
| Discovery | The rep reaches the offer quickly and does not close | Rushing, which looks from outside like the short, precise discovery of an experienced closer | Stay longer; ask more questions about the buyer's answers | 04 |
| Discovery | An answer is left abstract | The rep did not ask for the specific event | Ask what happened recently. Have the buyer attach an amount, a timescale or a person to the problem | 04 |
| Pitch | The pitch runs over 2 minutes (source team's figure) | Added features, jargon or flourishes | The outcome plus one analogy. Follow the script and say less | 04 |
| Pitch | The rep raises things the buyer never asked about | Talking creates objections: each extra point is one more thing to disagree with | Pitch only what answers the problems the buyer stated; keep the rest in reserve | 04 |
| Pitch | The offer trails off, or the rep keeps talking after the ask | Discomfort with silence | Ask, then stay silent. Whoever speaks first gives ground | 04 |
| Close | The rep answers the objection exactly as stated | The stated objection could mean several things | Isolate first: confirm value, then ask what the main concern is or what they fear might happen | 05 |
| Close | The rep handles one objection and stops | Objections come in layers, and early ones often cover the real one | Handle it and ask again; when the next appears, handle it and ask again | 05 |
| Close | The rep asks twice and then stops asking | The rep treats the second refusal as final | Keep looping and asking. The source states no maximum | 05 |
| Close | The rep argues or tries to prove the buyer wrong | The rep treats the objection as an attack | An objection signals interest; uninterested buyers leave. Agree first, join with "and" not "but", then ask again (the bridge) | 05 |

The test for leaving discovery is that the buyer says the rep has described their problem exactly. The source's claim is that a qualified buyer who says this will almost always buy.

A steady tone matters in the close. The more practised a rep is at looping, the less threatened they sound, and a buyer who hears no threat relaxes.

### Voice faults

When a script sounds wrong in a rep's mouth, the source's explanation is that the rep pauses and raises pitch in the wrong places. Each fault below can be heard on a recording and named to the rep in observable terms.

| Fault heard | Effect | Correction | Which chapter fixes it |
| --- | --- | --- | --- |
| Pause in the wrong place | The wrong words are emphasised and the line stops doing its job | Pause exactly where the script marks a pause | 04 |
| Pitch does not rise on questions | The buyer does not hear a request for an answer | Raise pitch at each question mark in the script | 04 |
| Pace too fast | The buyer cannot follow. The source's range is 150 to 170 words a minute (source team's figure) | Pronounce every word fully; full enunciation slows a fast talker to the right pace | 04 |
| Too quiet or unclear | The buyer misses words | Speak loudly enough and enunciate | 04 |
| Volume rises when responding to an objection | The rep sounds argumentative | Keep the same level tone through every loop | 05 |
| Speaking soon after the ask | The ask loses its weight | Stay silent after the ask; the source's figure is 8 seconds or more | 04 |
| Words that do no job | The line is longer and weaker | Every word in the script must have a job; cut the rest | 04 |

The transcript is unclear on one point: whether the pitch should also rise on the ask itself.

## KPI dashboard specification

Constructed, not from the source.

The source says only that reps' end-of-day forms feed a dashboard for the manager automatically. This specification is built from the metrics above, the manager's morning review and the one-to-one agenda in chapter 10. Every alert uses `[TARGET]`; the benchmark table at the end of this chapter shows the source team's figures as a starting point where they exist.

### Data sources and refresh

| Source | Supplies | Refresh |
| --- | --- | --- |
| CRM outcome tags | Sets, shows, closes, next meetings booked, pipeline, opt-outs, lead source, lead tier | On every change |
| Dialler | Dials, connects, call length, time of first call | On every call |
| End-of-day form | Calls scheduled and held, referrals asked and received, admin check answers, hardest-call link, blockers | Once a day, on submission |

Close-driven tiles should update as each sale is tagged, because the leaderboard must be real time (chapter 10). The remaining tiles should be complete before the manager's morning review.

### Rules

1. Show inbound and outbound separately on every tile. Never blend them.
2. Remove test and fake bookings before any rate is calculated.
3. Compare each figure with last week and with the team average.
4. Show each rep's one focus metric from the last one-to-one beside their name.

### Team view

| Tile | Formula | Period | Comparison | Alert rule |
| --- | --- | --- | --- | --- |
| Sets | `=SUM(Sets)-TestBookings` | Day, week | Last week | Below `[TARGET]` |
| Show rate | `=Shows/(Sets-TestBookings)` | Week | Last week | Below `[TARGET]` |
| Close rate | `=Closes/Shows` | Week | Last week | Below `[TARGET]` |
| Sets per close | `=Sets/Closes` | Month | Last month | Above `[TARGET]` |
| Speed to lead by tier | `=MEDIAN(FirstCallTime-OptInTime)` | Hour, day | Other tiers | Above `[TARGET]` |
| Referral share of sales | `=COUNTIF(CloseSource,"referral")/Closes` | Month | Last month | Below `[TARGET]` |
| Leaderboard | Closes by rep, ranked | Day, month | None | None |

### Setter view

| Tile | Formula | Period | Comparison | Alert rule |
| --- | --- | --- | --- | --- |
| Dials made | `=SUM(Dials)` | Day, week | Last week; team average | Below `[TARGET]` |
| Connect rate | `=Connects/Dials` | Week | Last week; team average | Below `[TARGET]`; or far below team average, which prompts a skipped-dial check |
| Connect to conversation | `=COUNTIF(CallSeconds,">=180")/Connects` | Week | Last week; team average | Below `[TARGET]` |
| Conversation to appointment | `=Sets/Conversations` | Week | Last week; team average | Below `[TARGET]` |
| Show rate | `=Shows/(Sets-TestBookings)` | Week | Last week; team average | Below `[TARGET]` |
| Closes from own sets | `=COUNTIFS(SetOwner,[REP NAME],Outcome,"closed")` | Week, month | Last month; team average | Below `[TARGET]` |
| Booking window | `=AVERAGE(AppointmentDate-BookingDate)` | Week | Team average | Above `[TARGET]` days |

### Closer view

| Tile | Formula | Period | Comparison | Alert rule |
| --- | --- | --- | --- | --- |
| Calls scheduled | `=SUM(CallsScheduled)` | Day | Daily cap | Above `[TARGET]` |
| Calls held against scheduled | `=CallsHeld/CallsScheduled` | Day, week | Last week; team average | Below `[TARGET]` |
| Offer rate | `=OffersMade/Shows` | Week | Last week; team average | Below `[TARGET]` |
| Close rate | `=Closes/Shows` | Week | Last week; team average | Below `[TARGET]` |
| Self-generated sets | `=COUNTIFS(SetSource,"self",SetOwner,[CLOSER NAME])` | Day, week | Own previous weeks | Falling week on week |
| Referrals asked per close | `=ReferralsAsked/Closes` | Week | Team average | Below `[TARGET]` |
| Referral closes | `=COUNTIFS(CloseSource,"referral",CloseOwner,[CLOSER NAME])` | Week, month | Last month | Below `[TARGET]` |
| Outcome mix | Count by tag: closed, next meeting booked, pipeline, opt-out | Week | Last week | Calls with no tag: any |

The self-generated sets tile carries the early warning described in chapter 10: a falling count is read as the first sign that a closer's effort is slipping.

### Manager view

| Tile | Formula | Period | Comparison | Alert rule |
| --- | --- | --- | --- | --- |
| Admin check | Count of reps answering no to any of the four questions | Day | None | Any |
| End-of-day forms received | `=COUNTA(FormsToday)/COUNTA(ActiveReps)` | Day | None | Any form missing |
| Stalled deals | Open deals with no contact logged in `[TARGET]` days | Day | Last week | Any |
| Unworked referrals | Referrals received with no call logged | Day | None | Any |
| No-shows without follow-up | No-show tags with no later contact | Day | None | Any |
| Reps behind a ramp gate | Reps below the gate figure for their stage (chapter 09) | Week | None | Any |
| Lead quality notes | Blockers text from forms, grouped by lead source | Day | None | Manual read |
| Delivery capacity | Open delivery slots | Day | Sets expected | Below `[TARGET]` |

### Weekly review procedure

Constructed, not from the source.

Run this once a week for each rep, before the one-to-one. It applies the source's rules: funnels separately, clean data, last week against this week and against the team average, one metric and one behaviour.

1. Confirm the data is clean: test bookings removed, every call tagged, forms received for every working day.
2. Open the rep's view for inbound and outbound separately.
3. Read the funnel from the top. Mark each metric as above or below last week and above or below the team average.
4. Take the first metric in funnel order that is below both. That is the candidate focus.
5. Check whether the team as a whole is low on the same metric. If it is, suspect a system or lead cause before a rep cause, and raise it in the daily note to marketing and leadership.
6. Open the diagnosis section for that metric and list the possible causes.
7. Listen to the recordings that match the metric: the first 30 seconds for connect to conversation, discovery for conversation to appointment, the booking step for show rate, the weakest script stage for a closer.
8. Choose one cause and the one behaviour that corrects it.
9. Take the metric, the behaviour and the recordings into the one-to-one. Agree what done looks like and the figure expected by the next meeting.
10. The following week, start by checking whether the behaviour happened and whether the number moved.

## Master benchmark table

Every figure below is the source team's own, from its own operation. None is a universal standard. Record your own figure beside each one and manage to that.

### Activity and contact

| Measure | Source team's figure | Context | Your figure |
| --- | --- | --- | --- |
| Daily dial block | 50 dials | One of the five daily items, for setters (pipeline dials) and closers (outbound) | |
| Dials expected per day | 200, 300 or 400 | Stated to reps as an expectation; not reconciled with the 50 | |
| Full dial time once ramped | 6 hours or more a day | After both setter gates; also a condition for promotion | |
| Dialler lines | 2 at most | For expensive leads; more lines where leads are cheap | |
| Peak answering window | 2 pm to 4 pm Pacific time | For the source team's own buyers; find your own | |
| Contact attempts per new lead | 7 over 4 days: 3, 2, 1, 1 | Each attempt a double dial. Unclear whether 7 means 7 double dials | |
| Earlier cadence | 14 attempts | The last 7 produced about 10% of sales; halving roughly doubled team utilisation | |
| Messages in the cadence | Text on opt-in; day 1 one email and one text; day 3 one email and one text | Unclear whether the opt-in text is the day 1 text | |
| True conversation | Three minutes or more | A definition, not a target | |
| Booking window | Same or next day; 4 days at most | Applies to every set | |

### Setter output

| Measure | Source team's figure | Context | Your figure |
| --- | --- | --- | --- |
| Gate 1 cap | 30 connects, read as per day | Ramp. The transcript does not say "per day" outright | |
| Gate 1 conversion | About 10 true conversations and 2 to 3 sets from those connects | Held for a week, about 10 sets | |
| Gate 2 cap | 3 sets a day until show rate passes 60% | Ramp | |
| After both gates | About 6 qualified shows a week at minimum | Ramp | |
| Sets per month | 50 | Ramped setter | |
| Sets per week, fully ramped | More than 12 | Ramped setter | |
| Show rate | 70% or higher; 60% is the threshold; 70 to 75% quoted as the target at the gate | Setter | |
| Closes from own sets | 10 or more a month; more than 3 a week when fully ramped | Setter | |
| Sets per close | 5 to 1; 2.5 or 3 to 1 rated excellent | Setter | |
| Self-set allowance on promotion eligibility | 1 a day | Setter eligible for closer | |

### Closer output

| Measure | Source team's figure | Context | Your figure |
| --- | --- | --- | --- |
| Scheduled calls per day | 20 at most | Hard cap | |
| Calls held per day | 12 to 15 | From 20 scheduled | |
| Daily outbound block | 2 hours, as a minimum | Every closer | |
| Sets from unscheduled leads | About 2 an hour, 4 over the block | Outbound block | |
| Closes from those sets | At least 1 from 4 | Outbound block | |
| Deals from referral follow-up | About 1 extra a day for each closer | Outbound block | |
| Self-generated deals per day | About 2, with 1 as the minimum | Garbled passage; a probable reading only | |
| Closer gate 1 | 2 to 3 self-set closes a week for three weeks in a row | Closer ramp | |
| Thresholds to move up within outbound | 60% show rate, 90% offer rate, close rate above 30% | Closer ramp. "Offer rate" is a reading of a garbled caption | |
| Referral share of sales | 20 to 30% in one passage; over 30% in another | See inconsistencies below | |
| Referrals obtained on the closing call | About half; the rest in follow-up | Closer | |
| Pipeline look-back | 60 days, newest first | Priority list | |

### Conversation

| Measure | Source team's figure | Context | Your figure |
| --- | --- | --- | --- |
| Speaking pace | 150 to 170 words a minute | Stated without a source | |
| Silence after the ask | 8 seconds or more | See inconsistencies below | |
| Pitch length | 2 minutes at most | Closer call | |
| Preparation before a call | About 3 minutes | Reading the call notes | |
| Call note | 6 lines, readable in about 30 seconds | After every contact | |
| Time kept to book the next meeting | 2 to 3 minutes in one passage; 3 or 4 in another | End of a call with no decision | |
| Closed by the first loop | About a quarter of sales | Estimate | |
| Closed on the first ask | 30 or 40% | Admitted guess, not data | |
| Closed by the universal responses | A further 30 to 40% or so | Admitted guess; total given as about 80% | |
| Closed by specific responses | The remaining 20% | Admitted guess | |
| First decision-maker step alone | Works about one time in three | Claim | |
| Pre-education trade | About 10 minutes of viewing saves 20 to 30 minutes of call | Claim used in the handover message | |
| Script cuts | About 90% of scripts reviewed are cut by 50 to 75% | Claim | |
| Call length | 45 minutes cut to 20 or 30 | Example of the efficiency gain | |

### Follow-up cadence

| Measure | Source team's figure | Context | Your figure |
| --- | --- | --- | --- |
| No reply after booking | Message at 12 hours | Clock runs from the booking | |
| Unconfirmed before the call | Message at 24 hours before; cancel at 12 hours before | Confirmation sequence | |
| No-show, week one | One call and one text a day | Week two is "lighter", no figure | |
| No-show, move to re-engagement | After two weeks | Re-engagement sequence | |
| Value message before a booked follow-up | "3 days out" | Unclear whether before the next call or after the last | |

### Time to ramp

| Measure | Source team's figure | Context | Your figure |
| --- | --- | --- | --- |
| Setter bootcamp | 14 days, sometimes running into a third week | Training | |
| Script read aloud | 25 times a day, about 2 hours | Bootcamp | |
| Clearing both setter gates | About one month | Ramp | |
| Fully ramped setter | Within 2 months | Ramp | |
| Performance window | 60 days | Stated on day one | |
| Behind during ramp | 1 week behind leads to a 2-week coaching plan | Ramp | |
| Promotion targets held | One full quarter | Setter to closer | |
| Setter to closer | 12 to 18 months | Expectation given to candidates | |
| Closer bootcamp | 7 days inside a 30-day cycle | Training | |
| Switch a top closer's one-to-one to long-term goals | Three months in a row at the top | Chapter 10 | |

### Management rhythm

| Measure | Source team's figure | Context | Your figure |
| --- | --- | --- | --- |
| Manager's morning review | 30 minutes | Chapter 10 | |
| Pipeline inspection | 30 minutes | Chapter 10 | |
| Office hours for individuals | About 2 hours | Chapter 10 | |
| Manager's end of day | About 30 minutes | Chapter 10 | |
| Rep's end-of-day checklist | About 60 minutes; less if done after each call | Chapter 06 | |
| Shout-outs | Under 5 minutes | Huddle | |
| Saturday team pipeline review | "5 to 10", unit not spoken | Huddle | |
| Saturday one-to-one pipeline review | 15 minutes | Closers | |
| Daily touch-base | 5 to 15 minutes | Mature teams | |
| One-to-one preparation | Template done 30 minutes before | Rep | |
| Calls reviewed for a one-to-one | Rep sends 1 or 2 and manager adds 1 or 2; 3 for a closer | Chapter 10 | |
| Hard calls submitted | 1 a day, given as 5 a week | Does not match a six-day week | |
| Monthly meeting | 30 minutes | Chapter 10 | |
| Daily study | 20 minutes | Rep daily checklist | |

Pay figures and the worked pay example are excluded from this table. They are in chapter 08.

### Inconsistencies in the source

**Sets per week.** The source gives 50 sets a month and, in the same breath, calls that about two and a half a week. The arithmetic does not hold: 50 a month is roughly 12 a week, or about two and a half for each working day. The weekly remark is most likely a slip for "per day". The fully ramped figure of more than 12 a week agrees with 50 a month. Do not use the weekly remark.

**Silence after the ask.** Early in the source, reps who wait at least 8 seconds are said to close 30% more. Later, the same 8 seconds is said to produce 23 to 40% more closes, restated as losing up to 40% of deals by not staying quiet. No origin is given for either figure. The 8 seconds is consistent; the size of the effect is not. Treat the effect as unmeasured until you test it.

**Referral share.** One passage attributes 20 to 30% of sales to referrals. Another says over 30%, first as a fact about the source team and then as what "can" come from referrals. Use neither as a target until you have your own count.

**Other points to note.** The gate figures round 2 to 3 sets a day to "around 10" a week. The show-rate target appears as 70% or higher in one place and 70 to 75% in another. The closing estimates (first ask, universal responses, specific responses) are described by the source as guesses and do not add up cleanly.

### Metrics with no benchmark in the source

The source gives causes and fixes for these metrics and no target figure:

- Dials made, as a diagnostic metric (the daily dial figures above are not reconciled with each other).
- Connect rate.
- Connect to conversation, beyond the gate 1 ratio of about 10 conversations from 30 connects.
- Conversation to appointment, beyond the gate 1 ratio of 2 to 3 sets from about 10 conversations.
- Close rate for a fully ramped closer on inbound leads. The only close-rate figure is the threshold above 30% in the closer ramp.
- Speed to lead as a time. The source audits it and reports it hourly by lead tier, and gives no target figure.
- Referrals asked per close.
- The second week of the no-show cadence and the intervals of the re-engagement sequence.

For each of these, record your own data, take the team average as the first `[TARGET]`, and revise it as the data accumulates. That procedure is a suggestion of this playbook, not the source's.

## Scenario notes

| Scenario | What changes |
| --- | --- |
| Phone | The setter metrics assume a dialler that records dials, connects and call length. Connect-rate causes are specific to phone work (flagged numbers, recycled numbers, dialler faults). Book appointments for a time when the buyer can concentrate, not while travelling. Inbound and outbound are measured separately. |
| In person | The source does not address this. |
| Short cycle | The source does not address this. |
| Long cycle | Where buyers need several conversations, set a multi-call agenda at the start, use a pre-education asset at every step and send proof between calls, instead of forcing a single-call close. |

## Source timestamps

| Topic | Timestamp link |
| --- | --- |
| Silence after the ask, first figure | [38:38](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=2318s) |
| Setter ramp gates | [2:06:07](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=7567s) |
| Contact cadence | [2:07:24](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=7644s) |
| Setter targets | [2:41:41](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=9701s) |
| Diagnosis: dials made | [2:45:00](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=9900s) |
| Diagnosis: connect rate | [2:45:50](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=9950s) |
| Diagnosis: connect to conversation | [2:46:56](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=10016s) |
| Diagnosis: conversation to appointment | [2:47:30](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=10050s) |
| Diagnosis: show rate | [2:48:18](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=10098s) |
| Outbound block yields | [3:03:36](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=11016s) |
| Closer daily load | [3:06:09](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=11169s) |
| Three causes when qualified buyers do not buy | [3:06:48](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=11208s) |
| Closer diagnosis by script stage | [3:07:37](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=11257s) |
| Voice | [3:14:04](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=11644s) |
