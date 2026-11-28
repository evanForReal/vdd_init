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

### ISSUE-2 — monthly goal-setting architecture, flexible by design
**Status:** deferred, explicitly out of scope for the v1 shipped
**Area:** future nutrition work, builds on `dayDeltaTargets` in
`src/nutrition/types.ts`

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

**Why this is deferred, not built:** this is a genuinely different system
from day-to-day logging — it needs goal math (monthly target → daily
target translation), a habit-log data model, and eventually some kind of
pattern-learning logic. None of that should be built speculatively ahead
of the core logging feature actually being lived with.

**What v1 already does to stay compatible with this later:** the
`dayDeltaTargets` field added for the optional per-day goal
(`deltaTargetForDate` / `setDeltaTargetForDate` in `NutritionContext.tsx`)
is intentionally just `{date, target}` — it doesn't care whether a target
was typed in by hand or computed by a future monthly-goal translator. When
this system gets built, it can populate the same field programmatically
instead of needing a new one.
