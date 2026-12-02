# 08. Pay and career ladder

This chapter sets pay and keeps good people. At the end the reader has a pay philosophy, a spreadsheet calculator for closer and setter pay, a tier calculator, a one-page pay plan, and a career ladder with perks and milestones ready to fill in.

## Why paying above market lowers total cost

The source's central claim on pay is that it is cheaper to pay better. Cost per person rises, but the cost of acquiring a customer falls by more, because better people waste fewer of the leads the business has paid for. Wasted leads are, in the source's view, the largest cost in a sales operation.

The source frames this for an inbound process, where the business generates the leads and salespeople work them.

Effects the source lists:

- Lower customer acquisition cost
- Shorter ramp, so less time is lost before a rep is proficient
- Higher conversion
- Lower turnover in the team
- More applications
- Better applications
- Constant pressure on the team to perform
- Fewest leads wasted on weak salespeople

**Pressure from behind.** When pay is high, the team knows that other people would gladly take their seats. Without that, the sales team gains leverage over the owner. Chapter 07 covers the matching practice of recruiting continuously.

**The source team's practice.** It pays setters about what closers earn at most other companies, and its closers earn more still. This is what lets it recruit people who were closers elsewhere and start them as setters (chapter 07).

**Design aim.** Arrange the conditions (offer, brand, process, word of mouth) so that an average salesperson could sell competently, then put strong performers in those seats anyway.

## Pay everyone on closed sales

Setters and closers are paid the same way: per closed sale. The source team tested paying setters per appointment set, per attended appointment and per qualified attended appointment before settling on closed sales.

Reasons given:

- **One shared goal.** Setters, closers and the business all want the same outcome.
- **Better appointments.** A setter paid per appointment books as many as possible without qualifying. A setter paid per closed sale spends longer on each one, qualifies properly and deals with objections before the handover.
- **Preparation for promotion.** A setter paid on closes learns to think about what makes a sale happen, which prepares them to become a closer.

The source applies this to high-volume sales that close in two calls or fewer.

### The long-cycle exception

Where the sales cycle is very long and the setter carries much more of the development work, the source accepts paying setters on an earlier milestone.

**Unclear in the source.** The milestone is named inconsistently. At one point the source says to pay on qualified leads, and at another on qualified attended appointments. Treat it as a qualified stage before the close and define the trigger for your own cycle.

## Self-sourced teams versus inbound teams

The calculator in this chapter is built for inbound teams. The source treats self-sourced teams as a separate case.

| Team type | How pay is set | Cap |
| --- | --- | --- |
| Self-sourced (reps find their own buyers, for example by knocking on doors or travelling to win large accounts) | Work back from the acquisition cost the business can afford per sale | Typically none |
| Inbound (the business supplies leads) | On-target earnings, split into fixed and variable, converted to a rate per sale | None in the plan, but a practical limit exists because a rep can take only so many calls |

## The pay calculator

The source does not start from a commission percentage. It starts from the skill the seat requires and works down to a flat amount per sale.

1. Decide how much skill is needed to succeed in this role, selling this offer, with this brand and this process.
2. Find what must be paid in your market to attract that level of skill. That figure is on-target earnings: the expected annual earnings of a rep who hits target.
3. Split it into a fixed half and a variable half.
4. Convert the variable half into a weekly amount.
5. Work out how many sales a rep should close each week from the lead flow provided.
6. Divide the weekly variable amount by the weekly closes. The result is the rate per sale.

**Why half fixed and half variable.** The fixed half covers basic living costs, so the rep is not desperate on calls and buyers do not sense it. Anything beyond the basics has to be earned through the variable half. The source attributes the even split to a large private-equity study of inbound closers; the playbook has not verified that study.

The source recommends this flat rate per sale as a first pay structure, because it is the simplest. It makes that recommendation in its inbound worked example; self-sourced teams are priced differently (previous section).

### Closer: inputs

Enter the inputs in column B of a spreadsheet. The example values are the source's illustration, not benchmarks. Replace every one with your own figure.

| Cell | Input | Source's illustrative value |
| --- | --- | --- |
| B2 | On-target earnings per year | 100,000 |
| B3 | Fixed share of on-target earnings | 50% |
| B4 | Working weeks per year | 50 |
| B5 | Booked calls per day | 9 |
| B6 | Show rate | 6 of 9 (enter `=6/9`) |
| B7 | Close rate on attended calls | 2 of 6 (enter `=2/6`) |
| B8 | Working days per week | 6 |

The 6 in B8 is the source's illustrative input (chapter 10 records the source team's working week). Enter the working week that applies under your contracts and local labour law.

### Closer: formulas

| Cell | Result | Formula | Value with the source's illustration |
| --- | --- | --- | --- |
| B11 | Fixed pay per year | `=B2*B3` | 50,000 |
| B12 | Variable pay per year at target | `=B2*(1-B3)` | 50,000 |
| B13 | Variable pay per week | `=B12/B4` | 1,000 |
| B14 | Attended calls per day | `=B5*B6` | 6 |
| B15 | Closes per day | `=B14*B7` | 2 |
| B16 | Expected closes per week | `=B15*B8` | 12 |
| B17 | Rate per sale | `=B13/B16` | 83.33 |
| B18 | Expected closes per year | `=B16*B4` | 600 |
| B19 | Annual check: variable pay at target | `=B17*B18` | 50,000 |
| B20 | Annual check: total equals on-target earnings | `=B11+B19=B2` | TRUE |

The source states the result as about 83 per sale and notes that the weekly and annual routes give the same answer. The annual figures in B18 to B20 are this playbook's arithmetic on the source's inputs.

The rate changes whenever on-target earnings or expected volume per closer changes. Recalculate when lead flow, show rate or close rate moves materially.

### Setter: inputs

Constructed, not from the source. The source says setter pay uses exactly the same method with different numbers, worked back from how many appointments a setter should be able to set, but it does not show the calculation. The layout below applies the closer method to a setter. Every input is the reader's own.

| Cell | Input | Value |
| --- | --- | --- |
| E2 | Setter on-target earnings per year | `[TARGET]` |
| E3 | Fixed share of on-target earnings | `[TARGET]` |
| E4 | Appointments set per month | `[TARGET]` |
| E5 | Show rate on those appointments | `[TARGET]` |
| E6 | Close rate on attended appointments | `[TARGET]` |

The source gives the even split for inbound closers and does not state a split for setters.

For reference, these are the source team's monthly targets for a fully ramped setter. They are not inputs to copy.

| Measure | Source team's figure |
| --- | --- |
| Appointments set per month | 50 |
| Show rate | 70% or higher |
| Closed sales per month from the setter's appointments | 10 or more |
| Appointments per closed sale | 5; the best setters reach 2.5 to 3 |

### Setter: formulas

Constructed, not from the source.

| Cell | Result | Formula |
| --- | --- | --- |
| E9 | Fixed pay per year | `=E2*E3` |
| E10 | Variable pay per year at target | `=E2*(1-E3)` |
| E11 | Variable pay per month | `=E10/12` |
| E12 | Attended appointments per month | `=E4*E5` |
| E13 | Expected closed sales per month | `=E12*E6` |
| E14 | Setter rate per closed sale | `=E11/E13` |
| E15 | Appointments per closed sale | `=E4/E13` |
| E16 | Annual check: variable pay at target | `=E14*E13*12` |
| E17 | Annual check: total equals on-target earnings | `=E9+E16=E2` |

Use E15 as a sense check against your own funnel data (chapter 11).

## The tier calculator

Tiers replace the flat rate with a schedule in which later sales in the pay period earn more per sale than earlier ones (the source calls these accelerators).

### What tiers are for

A flat rate lets a rep who has earned enough for the month ease off before the month ends. Tiers place the highest rates at the end of the period, so a rep pushes hardest as the period closes. After each payout the count resets and the rep works through the lowest tier again. In the source's illustration, the last deals of the period pay up to about double the first ones.

### Design constraint

At the volume the team is expected to reach, the blended average across the tiers should be about the same as the flat rate. The tiers move pay towards the later sales. They do not raise the cost of a rep who performs at the expected level.

### Calculator

Set up the tiers in rows 2 to 6. Put the number of sales in the period in H2 and the flat rate per sale from the pay calculator in H3. The tier values shown are the source's illustration for a rep expected to close 50 sales a month.

| Row | A: Tier | B: First sale | C: Last sale | D: Rate per sale (source's illustration) | E: Sales in tier | F: Payout for tier |
| --- | --- | --- | --- | --- | --- | --- |
| 2 | 1 | 1 | 30 | 75 | `=MAX(0,MIN($H$2,C2)-B2+1)` | `=E2*D2` |
| 3 | 2 | 31 | 40 | 95 | `=MAX(0,MIN($H$2,C3)-B3+1)` | `=E3*D3` |
| 4 | 3 | 41 | 50 | 105 | `=MAX(0,MIN($H$2,C4)-B4+1)` | `=E4*D4` |
| 5 | 4 (above expected volume) | 51 | 60 | 125 | `=MAX(0,MIN($H$2,C5)-B5+1)` | `=E5*D5` |
| 6 | 5 (above expected volume) | 61 | 70 | Unclear, see below | `=MAX(0,MIN($H$2,C6)-B6+1)` | `=E6*D6` |

**Unclear in the source.** The rate for the fifth tier is given as roughly 130 to 150, and the source says the exact figure does not matter. The source also does not explain how 50 sales a month relates to the 12 closes a week used in the pay calculator; the two are roughly equal, but that link is this playbook's inference.

| Cell | Result | Formula | Value with the source's illustration at 50 sales |
| --- | --- | --- | --- |
| F7 | Total payout for the period | `=SUM(F2:F6)` | 4,250 |
| F8 | Blended average per sale | `=F7/H2` | 85 |
| H3 | Flat rate per sale (from B17) | Input | 83.33 |
| H4 | Tolerance allowed between blend and flat rate | Input | `[TARGET]` |
| H5 | Difference between blend and flat rate | `=ABS(F8-H3)/H3` | 2% |
| H6 | Check: design constraint met | `=H5<=H4` | Depends on H4 |

The totals, the blended average and the difference are this playbook's arithmetic on the source's tiers. Run the check with H2 set to expected volume. Then set H2 above and below expected volume to see what stronger and weaker months cost.

### When to introduce tiers

Tiers are an advanced step. Start with the flat rate and add tiers only when the team's numbers are already good. The source gives the rule without a reason.

### Setter tiers in the source team

The source team runs tiers for setters as well. Its figures are given here as an illustration only.

| Measure | Source team's figure |
| --- | --- |
| Threshold for the highest setter tier | More than 13 closed sales in a month |
| Setter earnings at that tier | About 10,000 to 12,000 a month, described as roughly 120,000 to 140,000 a year |
| Top setter earnings, as stated in another passage | About 130,000 to 140,000 a year, which the source says matches what many closers earn |

The source gives these two slightly different ranges for top setter earnings and does not reconcile them. Both are the source team's figures. The currency is not stated for the annual range; the monthly figure appears in the captions in dollars.

The source also says a 60% show rate is the level at which a setter "ungates". The term is not defined at that point. It appears to refer to a threshold defined elsewhere, most likely the ramp gate in chapter 09.

## Self-generated deals

Deals a closer books through their own outbound work are paid and monitored differently from deals fed by marketing.

### Double rate

The source team pays closers double the usual rate on deals that come from their own outbound work (source team's figure: twice the standard rate).

Two reasons are given. Self-generated deals take the closer more time. The business also spends nothing on marketing to produce those deals, so part of that saving is passed to the closer.

**Unclear in the source.** The caption at this point says the business does not have to pay "tax" on these deals. This is almost certainly a caption error for acquisition cost. It is not a statement about tax.

Chapter 06 covers the daily outbound block that produces these deals.

### A closer should cover their own cost

The source's standard is that a good closer covers their own pay from self-generated deals alone, so a closer should never be a net cost to the business. A falling count of self-generated appointments is also an early sign that a closer is easing off (chapter 10).

A simple monitoring check, constructed from that rule and not given in the source:

```
gross profit from the closer's self-generated deals in the period
    >= the closer's total pay in the period
```

## If a percentage is unavoidable

The source strongly prefers a flat amount per sale. Where a percentage has to be used, choose the base carefully.

| Base | Use | Reason |
| --- | --- | --- |
| Cash collected up front | Default | Pay follows money received |
| Gross margin collected up front | Physical goods with substantial cost of goods | Pay follows what the business keeps |
| Contract value | Never | Reps sell contracts that are never fulfilled, and are paid for them |

## Pay plan on one page

Constructed, not from the source.

```
PAY PLAN: [ROLE] at [COMPANY]
Effective from: [DATE]

1. On-target earnings
   [AMOUNT] per year for a rep who meets target.

2. Fixed pay
   [AMOUNT] per year, paid [FREQUENCY].

3. Variable pay
   [RATE] for each closed sale.
   Closed sale means: [DEFINITION, for example first payment received].
   Paid [FREQUENCY], for sales closed in the previous pay period.

4. Target volume
   The rate is based on [TARGET] closed sales per [PERIOD].

5. Self-generated deals (closers)
   [RATE] for each closed sale the rep sourced through their own outbound work.

6. Tiers (only once introduced)
   Sales 1 to [N1] in the period:    [RATE 1] each
   Sales [N1+1] to [N2]:             [RATE 2] each
   Sales above [N2]:                 [RATE 3] each
   The count resets at the start of each pay period.

7. Cancellations and refunds
   [RULE]

8. Review
   Rates are recalculated when lead flow, show rate or close rate changes
   materially. Next review: [DATE].

9. Cap
   There is no cap on variable pay.

Signed: [MANAGER NAME]                Rep: [REP NAME]
```

The source gives no rule on cancellations and refunds. Section 7 is included because a plan paid on closed sales needs one; write your own.

## Career ladder

Pay brings people in. A structured career ladder is what keeps them, and the source finds it matters most for the best performers.

### Design rules

Each step on the ladder has two parts: a title with a perk, and a pay level.

- **Many small steps.** Split every role into junior, standard and senior versions. The source prefers twelve milestones reached often to two reached rarely.
- **Divide the total rise.** Take the full increase in pay planned across the ladder and divide it into smaller pieces, so there are more moments of progress for the same cost.
- **Early wins close together.** Place the first promotions close together, then lengthen the interval between later ones.
- **Not every step needs a rise.** Pay does not have to increase at every promotion. Some steps carry a title and a perk only.
- **Something to report.** Every role should offer a promotion or rise that arrives soon enough for the person to feel progress and to tell others about it.
- **Volume, not tenure.** Tie steps to lifetime sales volume, not time served.
- **Eligibility, not guarantee.** Meeting the criteria makes a rep eligible for the next opening. It does not create the opening.

### The ladder

The six titles are the source's. The source does not state which threshold, perk or pay change belongs to each step, so those columns show the mechanism and a `[TARGET]` to set.

<!-- diagram:career-ladder -->

| Step | Title | How reached | Perk | Pay change |
| --- | --- | --- | --- | --- |
| 1 | Junior setter | Hired; in bootcamp and ramp (chapter 09) | Starts on the lowest lead tier | Starting pay plan |
| 2 | Setter | Passes the ramp gates (chapter 09) | Eligible for higher lead tiers by monthly performance | `[TARGET]` or none |
| 3 | Senior setter | Lifetime volume milestone: `[TARGET]` closed sales from own appointments | Title; lead tier by monthly performance | `[TARGET]` or none |
| 4 | Junior closer | Eligibility criteria held for a full quarter, and a closer seat opens (chapter 09) | Closer leads, starting at the lowest tier | Moves to the closer pay plan |
| 5 | Closer | Lifetime volume milestone: `[TARGET]` closed sales | Lead tier by monthly performance | `[TARGET]` or none |
| 6 | Senior closer | Lifetime volume milestone: `[TARGET]` closed sales | Access to the paths after the top step | `[TARGET]` or none |

**Unclear in the source.** The captions place the move to junior closer straight after the move from setter to senior setter. It is not clear whether a rep must be a senior setter first, as the ladder implies, or can move from setter.

### Milestones on lifetime volume

Set each milestone as a cumulative number of closed sales. The source team's milestones are 100, 300 and 500 closed deals (source team's figures). The source does not say which step each one unlocks.

The reasoning is that the business cares how good a rep is, not how long they have been employed, and skill comes from repetitions. The source estimates that mastery of selling takes about 10,000 conversations (source's estimate). A rep who reaches a milestone in one month instead of five moves up that much sooner, so the ladder rewards the behaviour that builds skill.

The aim the source states for any incentive plan is to make it as easy as possible for people to work as hard and become as good as they can, so that the rep and the business gain together.

## Perks

Perks are the non-cash benefits of a step. Almost every role with many people in it has some, such as better hours. In sales the perk that matters most is better leads.

### Better leads

Reps work their way up the lead list: the better the results, the better the leads. The source's reasoning is efficiency. Sending the best leads to the best closers gets the most value from those leads.

### Three lead tiers, rotated monthly

| Rule | Detail |
| --- | --- |
| Number of tiers | Three. Tier 1 is the best. |
| Starting point | New reps start on tier 3 |
| Movement | Tier 3 to tier 2 to tier 1 |
| Review | Monthly, at the manager's discretion, on current performance |
| Direction | A rep can move down as well as up |

Chapter 09 covers the closer ramp, which controls when a new closer first receives each kind of lead.

### Hourly speed-to-lead notice

Every hour, the source team posts an automatic notice in the team channel showing speed to lead for each tier group: reps on tier 3, tier 2 and tier 1 side by side. Making the comparison public keeps reps contacting leads quickly. Chapter 03 covers speed to lead.

## Paths after the top step

The ladder should connect to the rest of the business. The source describes three directions a rep can take after the top sales step, matched to what the person prefers.

| Path | For someone who | What it looks like |
| --- | --- | --- |
| Individual contributor | Loves selling | Sells progressively larger or more valuable offers |
| Leader | Loves leading people | Manages the setter team, then the closer team, then the sales function |
| Process owner | Likes process | Owns sales strategy and the sales process across the business; installs the process in new units |

**Unclear in the source.** The source lists what an individual contributor sells at each stage, but it is not clear whether that list is a strict sequence of steps or a range. One caption describing the process a process owner installs is also garbled.

A business with several units can offer varied paths, which many people value. A business without that can still offer a path to significantly higher earnings.

### A high, visible ceiling

The higher the top of the ladder, the stronger its pull, even if only one to three people ever reach it. People accept lower income in the short term for a much higher ceiling.

The reason is that people tend to believe they will be the exception, whether or not that is likely. Always provide a visible route by which an exceptional person can expect an exceptional outcome. It attracts more exceptional people.

## What eligibility unlocks

When a setter meets the promotion criteria, the source team grants four things.

1. **Eligibility for the next promotion.** This is not a guarantee.
2. **The right to book appointments for themselves** and to start closing some of them. The source team limits this to one self-set appointment a day (source team's figure).
3. **First consideration** when a closer seat opens.
4. **Team merchandise.**

Qualifying means being plainly ready, and staying that way until a seat opens. Chapter 09 sets out the promotion criteria, the requirement to hold them for a full quarter, and the process for moving a setter into a closer seat.

## Ladder design worksheet

Constructed, not from the source.

Complete one row per step, then answer the checks beneath.

| Step | Title | Lifetime volume threshold | Other conditions | Perk | Pay change | Expected time to reach |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `[TITLE]` | Entry | Hired | `[PERK]` | Starting pay plan | Day one |
| 2 | `[TITLE]` | `[TARGET]` | `[CONDITION]` | `[PERK]` | `[TARGET]` or none | `[TARGET]` |
| 3 | `[TITLE]` | `[TARGET]` | `[CONDITION]` | `[PERK]` | `[TARGET]` or none | `[TARGET]` |
| 4 | `[TITLE]` | `[TARGET]` | `[CONDITION]` | `[PERK]` | `[TARGET]` or none | `[TARGET]` |
| 5 | `[TITLE]` | `[TARGET]` | `[CONDITION]` | `[PERK]` | `[TARGET]` or none | `[TARGET]` |
| 6 | `[TITLE]` | `[TARGET]` | `[CONDITION]` | `[PERK]` | `[TARGET]` or none | `[TARGET]` |

| Check | Answer |
| --- | --- |
| Is every threshold a cumulative volume figure, not a length of service? | Yes / No |
| Are the first two promotions closer together than the later ones? | Yes / No |
| Does every step carry a title and a perk? | Yes / No |
| Does the sum of all pay changes equal the total rise planned for the ladder? | Yes / No |
| Is at least one step a title and perk with no pay change? | Yes / No |
| Is the top of the ladder visible to a new hire, and is it high? | Yes / No |
| Does the plan state that meeting a threshold gives eligibility, not a guaranteed seat? | Yes / No |
| Is the lead-tier review date fixed each month, and can a rep move down? | Yes / No |

## Scenario notes

| Scenario | What changes |
| --- | --- |
| Phone | The source does not address this separately. The calculator's capacity inputs (booked calls per day) come from an inbound call team. |
| In person | The source does not give a separate plan. It notes that self-sourced teams, including those who knock on doors or travel to win accounts, are paid by working back from the affordable acquisition cost and are typically uncapped. |
| Short cycle | Two calls or fewer: pay setters and closers on closed sales only. |
| Long cycle | Setters may be paid on a qualified milestone before the close. The source names the milestone inconsistently (qualified lead or qualified attended appointment). |

## Source timestamps

| Topic | Timestamp link |
| --- | --- |
| Why paying above market lowers cost | [1:28:34](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=5314s) |
| Pay everyone on closed sales | [1:29:48](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=5388s) |
| Self-sourced versus inbound; fixed and variable split | [1:31:07](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=5467s) |
| Worked pay calculation | [1:32:44](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=5564s) |
| Tiers | [1:33:53](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=5633s) |
| Setter pay method | [1:35:14](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=5714s) |
| Percentage fallback | [1:35:39](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=5739s) |
| Career ladder design | [2:11:19](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=7879s) |
| Perks and better leads | [2:12:45](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=7965s) |
| Paths after the top step; high ceiling | [2:13:12](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=7992s) |
| Lead tiers and hourly notice | [2:14:19](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=8059s) |
| Eligibility and what it unlocks | [2:16:26](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=8186s) |
| Double rate on self-generated deals | [2:24:22](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=8662s) |
| Setter targets and top tier | [2:41:41](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=9701s) |
| Milestones on lifetime volume | [3:20:27](https://www.youtube.com/watch?v=oVPXgRs0IdI&t=12027s) |
