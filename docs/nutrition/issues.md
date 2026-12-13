# issues — nutrition (n orb)

Tracked design questions and future directions for the nutrition module,
in the same spirit as `docs/canvas/issues.md`: things deliberately scoped
out of a shipped feature, recorded here so they don't just live in chat
history and get lost.

---

### ISSUE-1 — what "same type" means for a replacement entry
**Status:** deferred (shipped without it)
**Area:** replacement-mode logging (`src/nutrition/context/NutritionContext.tsx`,
`addReplacementEntry`)

Replacement-mode entries currently carry nothing beyond the signed calorie
number — no meal-type tag, no link to a specific meal template. That was
the explicit choice for v1 (minimum friction). Worth revisiting once the
mode has been lived with for a while; three real options surfaced during
design and none were ruled out permanently:

1. **No tagging at all** (current behavior) — "same type" stays a mental
   framing, never enforced or recorded as data.
2. **A meal-type tag** (breakfast/lunch/dinner/snack) on each delta entry —
   lightweight, enables things like "your lunch swaps average -80" later.
3. **Tie deltas to existing meal templates** (`MealTemplate` /
   `AssignedTemplate` in `src/nutrition/types.ts`) — reuse the
   already-built template system instead of inventing a parallel concept.

No decision needed until there's a concrete reason to want the data (e.g.
wanting to see swap patterns by meal). Don't add tagging speculatively.

### ISSUE-2 — goal-setting architecture, flexible by design
**Status:** partially built — weight/timescale goals shipped; habit-log and
adaptive learning still deferred
**Area:** `src/nutrition/types.ts` (`WeightGoal`), `NutritionContext.tsx`
(`addWeightGoal`, `activeGoalsForDate`, `goalProgress`,
`suggestedDeltaTargetForDate`), Targets tab

The long-term vision described during design, recorded here in full so it
isn't lost:

- Set a **monthly** goal (e.g. "8 lbs this month"), and have the app
  translate that into a **daily calorie deficit target** automatically.
- The system should **very heavily prioritize flexibility over
  compliance** — the daily target is a *nudge*, not a constraint. Missing
  it, overshooting on a weekend, or blowing past it on a particular meal
  should never feel like "falling off the horse." No streaks-reset framing,
  no guilt mechanics, no hard gating on past misses.
- A place to log **noticed personal habits** — e.g. "I like 3 oat lattes in
  the morning" — as raw, low-structure observations about yourself.
- Over time, those observations should feed a system that can **learn your
  habits and suggest where there's room to cut** — i.e. dynamically
  identify "fluff" in your own routine and nudge load toward it, rather
  than applying a flat, undifferentiated deficit across every meal.

**What's now built:** `WeightGoal` — set from the Targets tab, independent
of any day or mode. A signed lbs amount over a rolling week/month/quarter,
converted to a calorie-deficit target at `CALORIES_PER_LB` (3500).
Multiple goals across (and within) timescales can be active simultaneously,
each tracking its own progress against a shared, **mode-aware** ledger (see
below). The Day page's suggested daily nudge is derived from whichever
active goal is most granular (week beats month beats quarter) and adapts
to progress so far — `(target - achieved so far) / days remaining` — so a
rough day doesn't create an impossible target tomorrow, and an easy day
doesn't waste the slack. A manual per-day override (`dayDeltaTargets`,
the original v1 mechanism) still takes priority over the suggestion when
set, for "today specifically is different" cases.

Originally "achieved so far" only counted replacement-mode (delta) entries
— meaning absolute-mode logging (the more common mode in practice, e.g. a
plain "2600 calorie" daily target) never counted toward goal progress at
all, so the suggestion was permanently uninformed for anyone not using
replacement mode. Fixed: `dailyDeficitForDate` now computes a day's net
deficit regardless of which mode it was logged in — delta entries sum
directly; absolute-mode days compare that day's actual total against a
baseline (`actual - baseline`, same sign convention as a delta).
`suggestedCalorieTargetForDate` extends this to absolute mode directly:
`baseline + suggested delta`, shown next to the manual calorie field on
the Targets tab and the Day page's absolute-mode summary, with a "use
this" button to adopt it as the new baseline.

**Bug found and fixed immediately after shipping the above:** that first
version used `state.targets.calories` (the day-to-day target, edited
routinely, including by the new "use this" button itself) as the
baseline in `dailyDeficitForDate`. Because that baseline is applied
retroactively to every past day — not just the day it was changed on —
pressing "use this" shifted every historical day's recorded deficit,
which changed "achieved so far," which changed the suggestion, which you
could then "use" again: a feedback loop with no fixed point, observed in
practice running the suggestion off to -15,000 kcal after a few presses.

Fixed by introducing `maintenanceCalories` (`NutritionTargets`) — a
separate, stable number (your actual estimated maintenance intake, set
once and rarely touched) that `dailyDeficitForDate` and
`suggestedCalorieTargetForDate` use as the baseline instead. `calories`
(the day-to-day target "A") no longer feeds goal math at all, so editing
it — by hand or via "use this" — can never rewrite history. Verified with
Playwright: pressing "use this" repeatedly now converges and holds
(confirmed exactly, not just "looks stable") rather than drifting.

Also added, per explicit request: a fixed `MAX_DAILY_DEFICIT` (1500
kcal/day, symmetric) hard-clamped `suggestedDeltaTargetForDate`'s output,
so an aggressive goal makes its own end date slip rather than ever
producing an unreasonable daily number.

**Second bug, found immediately after that fix shipped:** a mild or
on-pace goal (small `rawDelta`) still centered the suggestion on
`maintenanceCalories` (e.g. 3400) rather than on `calories` (your actual
stated max, e.g. 2600) — so on an ordinary day the app would suggest
eating *up near or above maintenance*, well above your usual target, for
no good reason. Reported directly: "my goal is to have 2,600 at max
pretty much most days and down to 2,000 on days that are recommended by
the algorithm." The fixed `MAX_DAILY_DEFICIT` constant was centered on
the wrong anchor (maintenance) instead of the user's own range.

Fixed by replacing the fixed constant with `minCalories`
(`NutritionTargets`) — your own floor, alongside `calories` as the
ceiling. `suggestedCalorieTargetForDate` now computes the raw
maintenance-anchored delta exactly as before (that part of the math was
correct — it's the real, physiologically-grounded "how much deficit is
needed"), then clamps the *displayed* number into `[minCalories,
calories]` — your own comfort range — rather than onto an abstract
±1500-from-maintenance band. `maintenanceCalories` never appears as a
target itself anymore, only as the internal anchor for measuring true
progress. `suggestedDeltaTargetForDate` (used by replacement-mode) is
now derived from the same clamped absolute number, so both modes are
governed by the identical range.

Also removed the "use this" button on both the Day page and Targets tab:
it existed to let you manually adopt a suggestion as your new `calories`,
but that's the wrong mental model once `calories`/`minCalories` are
stable settings you set once — the suggestion is now auto-applied as the
day's effective target directly (clamped, no action needed), with a
plain informational note when it differs from your usual max. The Targets
tab's goal-reasonableness check was updated to match: "too aggressive" now
means a goal needs a deeper cut than `maintenanceCalories - minCalories`
can deliver, not a fixed constant.

Verified with Playwright against the user's actual settings (calories
2600, maintenance 3400): a mild goal with no history now shows 2600 for
today and the next three days (previously ~3400+); an aggressive goal
correctly clamps to the 2000 floor; a scenario with 10 days of real
history well under maintenance (meaning the goal is already far ahead of
pace) still clamps at 2600 and never balloons upward past it.

`dailyDeficitForDate` now gates on day-completeness after all (ISSUE-3's
deferral was explicitly revisited and overridden by request — see there
for the full history of how this landed). **Current, final rule:** a day
not marked complete is excluded entirely (0 contribution, as if it
doesn't exist for this ledger) — never counted at its logged-so-far
total, and no penalty either. This went through two intermediate designs
before settling here (both tried, both superseded by further requests,
kept below for the record rather than silently erased):

1. First pass gated on completeness with a flat `+1000` penalty for any
   incomplete day (reasoning: logged entries on an unfinished day are a
   lower bound, not the real total, so crediting them at face value would
   let goal progress quietly ride on incomplete data — better to assume
   the worst than the best).
2. Then: the penalty check ran before checking whether the day had *any*
   entries at all, so a day with zero tracking information got the same
   +1000 as a partially-logged one — fixed by excluding zero-entry days
   from the penalty specifically (0, not +1000), while keeping the
   penalty for days with some real entries that still weren't marked
   complete.
3. **Final:** the penalty mechanism was dropped entirely by request — no
   day not marked complete counts for anything, full stop, regardless of
   whether it has entries, some entries, or none. This also means a free
   day (never marked complete under normal use) is now excluded by the
   exact same mechanism as everything else, with no special case needed
   for it.

Applies retroactively to all existing history, as every version of this
rule has. Verified with Playwright against a 5-day mixed scenario
(zero-entry incomplete, logged-but-incomplete, logged-and-complete, free,
and today/zero-entries) — only the one complete logged day contributed
to "achieved so far," matching the hand-derived sum exactly.

**Still deferred, genuinely not built:**
- The habit-log (free-text noticed-pattern entries like "3 oat lattes").
- Any adaptive/learning system that uses logged habits to suggest *where*
  to concentrate a deficit, rather than spreading it evenly across days.
- Reconciling overlapping goals across timescales — e.g. if a week and a
  month goal disagree about how things are going, nothing currently
  surfaces that tension; each is just shown independently on the Targets
  tab.

None of the deferred pieces should be built speculatively — wait for a
concrete reason (the habit log in particular needs real example data from
actually living with the goal system before its shape is worth guessing at).

### ISSUE-3 — day completeness now gates goal-progress math
**Status:** built — `dailyDeficitForDate` gates on it (see ISSUE-2 for the
full history of how the rule evolved); no analytics/statistics view
exists yet beyond that
**Area:** `src/nutrition/types.ts` (`CompletedDay`), `NutritionContext.tsx`
(`isDayComplete`, `setDayComplete`, `completeDatesIn`, `dailyDeficitForDate`),
Day page checkbox

A day can be marked "complete" by hand. Originally this flag had no
consumer at all — goal-progress math deliberately did not gate on it
(see the old reasoning this entry used to carry: most history predates
the checkbox, so gating would've silently zeroed out real progress for
anyone who hadn't adopted the habit yet). That deferral was explicitly
revisited by request, went through a couple of intermediate designs
(a flat penalty for incomplete days; then exempting zero-entry days from
that penalty specifically), and landed on the simplest possible final
rule: a day not marked complete is excluded from `dailyDeficitForDate`
entirely — no penalty, no partial credit, just not counted, same as if
the day didn't exist for this ledger. See ISSUE-2 for the full
blow-by-blow and the Playwright verification of the final behavior.

`completeDatesIn(dates)` still exists for a *future* multi-day statistic
(average daily calories, adherence rate, whatever gets built) to filter
down to only complete days before computing anything — that's a separate
consumer from the goal-progress gating above, and there is still **no
statistics/analytics view in this app at all**. Don't build a stats page
speculatively; build one when there's a concrete stat worth showing, and
have it call `completeDatesIn` rather than re-deriving "which days count"
on its own.


