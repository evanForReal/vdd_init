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

Also added, per explicit request: `MAX_DAILY_DEFICIT` (1500 kcal/day,
symmetric — also caps a gain goal's suggested surplus) hard-clamps
`suggestedDeltaTargetForDate`'s output, so an aggressive goal makes its
own end date slip rather than ever producing an unreasonable daily
number. The Targets tab shows a goal's even-pace daily requirement
alongside a "reasonable" / "⚠ needs Xx/day, capped" label — both on
existing goals and live as you fill out the add-goal form, before you
commit to one.

**Still deferred, genuinely not built:**
- The habit-log (free-text noticed-pattern entries like "3 oat lattes").
- Any adaptive/learning system that uses logged habits to suggest *where*
  to concentrate a deficit, rather than spreading it evenly across days.
- Reconciling overlapping goals across timescales — e.g. if a week and a
  month goal disagree about how things are going, nothing currently
  surfaces that tension; each is just shown independently on the Targets
  tab.
- Gating `dailyDeficitForDate` on day-completeness (ISSUE-3) — deliberately
  left out for now, since most existing history predates the "day
  complete" checkbox and gating on it today would silently zero out real
  progress for anyone who hasn't adopted the habit yet. Revisit once
  day-completeness is actually in regular use.

None of the deferred pieces should be built speculatively — wait for a
concrete reason (the habit log in particular needs real example data from
actually living with the goal system before its shape is worth guessing at).

### ISSUE-3 — no analytics view yet consumes day completeness
**Status:** deferred (the flag exists; nothing reads it yet — see ISSUE-2's
note on why goal-progress tracking deliberately doesn't gate on it either)
**Area:** `src/nutrition/types.ts` (`CompletedDay`), `NutritionContext.tsx`
(`isDayComplete`, `setDayComplete`, `completeDatesIn`), Day page checkbox

A day can now be marked "complete" by hand, and `completeDatesIn(dates)`
exists specifically so a future multi-day statistic (average daily
calories, adherence rate, whatever gets built) can filter down to only
days that should count before computing anything. But there is currently
**no statistics/analytics view in this app at all** — the flag has no
consumer yet. Don't build a stats page speculatively; build one when
there's a concrete stat worth showing, and have it call `completeDatesIn`
rather than re-deriving "which days count" on its own.


