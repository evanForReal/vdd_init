export interface ConfidenceValue {
  value: number;
  /** Optional plus-or-minus uncertainty range on `value`. */
  confidence?: number;
}

export interface FoodEntry {
  id: string;
  date: string; // ISO date
  label: string;
  protein: ConfidenceValue;
  calories: ConfidenceValue;
  createdAt: number;
  /** Set when this entry was logged under a bullet item of an assigned template block. */
  templateBlockId?: string;
  bulletIndex?: number;
  /**
   * Absent (the default) = an ordinary absolute-total entry. "delta" = a
   * replacement-mode entry: `calories.value` is a signed adjustment
   * relative to a usual/replacement meal, not a total, and can be negative.
   * A day's mode is derived from its entries (see modeForDate in
   * NutritionContext) rather than stored separately, so the two kinds never
   * silently get out of sync with what's actually logged.
   */
  kind?: "delta";
  /**
   * True for a food you decided NOT to eat — logged to the day's stream as
   * a record, but its calories/protein must never count toward any normal
   * sum (day totals, template-block consumed, targets). The only place its
   * numbers count is the "calories avoided" aggregate on the Targets tab.
   */
  avoided?: boolean;
}

export interface DayComment {
  id: string;
  date: string;
  title: string;
  description: string;
  createdAt: number;
}

export interface CalorieBoost {
  id: string;
  date: string; // date the button was pressed
  amount: number;
}

export interface FreeDay {
  date: string;
}

export interface NutritionTargets {
  /**
   * Your usual daily ceiling ("A") — what you eat on a normal day, and the
   * most a goal-driven suggestion is ever allowed to recommend. Stable; not
   * meant to be overwritten by the day's suggestion (see `minCalories`).
   */
  calories: number;
  proteinGrams: number;
  /**
   * A stable estimate of maintenance calories (the intake at which your
   * weight holds steady) — set once and rarely touched. This is the only
   * baseline goal-progress math is ever computed against: using the
   * frequently-edited `calories` field for that created a feedback loop
   * (editing today's target retroactively changed every past day's
   * recorded progress, which changed the suggestion, which prompted
   * editing the target again).
   */
  maintenanceCalories: number;
  /**
   * The floor a goal-driven suggestion can cut down to on a day it
   * recommends eating less than usual ("down to 2,000 on days recommended
   * by the algorithm") — a suggestion never goes below this, no matter how
   * far behind a goal's raw math says you are; the goal's end date slips
   * instead.
   */
  minCalories: number;
}

export interface ProgressPhotoMeta {
  id: string;
  date: string; // ISO date the photo represents
  createdAt: number;
}

// A template is just a plain-text bullet list — no macro data, no
// processing of the lines beyond splitting them. It exists to be assigned
// onto a day, where each bullet becomes its own loggable slot.
export interface MealTemplate {
  id: string;
  name: string;
  items: string[];
  createdAt: number;
}

// A snapshot of a template assigned to a specific date — copied at
// assignment time so later edits to the template don't retroactively
// change days it was already assigned to.
export interface AssignedTemplate {
  id: string;
  templateId: string;
  templateName: string;
  date: string;
  items: string[];
}

export interface PlannedItem {
  id: string;
  label: string;
  protein: ConfidenceValue;
  calories: ConfidenceValue;
  status: "pending" | "confirmed" | "skipped";
}

export interface PlannedDay {
  date: string; // ISO date
  items: PlannedItem[];
}

/** A manual override of a single day's replacement-mode goal — takes
 *  priority over whatever a weight goal (below) would otherwise suggest for
 *  that day. Set from the Day page itself, for "today specifically is
 *  different" cases; the real goal-setting surface is WeightGoal. */
export interface DayDeltaTarget {
  date: string;
  target: number;
}

export type GoalTimescale = "week" | "month" | "quarter";

/**
 * A weight-change goal over a rolling period starting at `startDate` —
 * settable from the Targets tab, independent of any particular day or mode.
 * `weightLbs` is signed (negative = loss, the routine case). The
 * equivalent calorie deficit is derived from it (see CALORIES_PER_LB in
 * NutritionContext) rather than stored, so the conversion lives in one
 * place. Multiple goals across different timescales (and even the same
 * timescale) can be active at once — each tracks its own progress
 * independently against the same underlying replacement-mode entries.
 */
export interface WeightGoal {
  id: string;
  timescale: GoalTimescale;
  weightLbs: number;
  startDate: string; // ISO date
  createdAt: number;
}

/**
 * Marks a day's logging as finished — set once, by hand, when you're done
 * entering food for that day, not automatically inferred. Days without
 * this flag should be excluded from any statistics computed across
 * multiple days (e.g. average daily calories): a day you haven't finished
 * logging yet isn't a real data point, it's a partial number that would
 * just quietly bias the average low.
 */
export interface CompletedDay {
  date: string;
}

export interface NutritionState {
  targets: NutritionTargets;
  entries: FoodEntry[];
  comments: DayComment[];
  boosts: CalorieBoost[];
  freeDays: FreeDay[];
  photos: ProgressPhotoMeta[];
  templates: MealTemplate[];
  plannedDays: PlannedDay[];
  assignedTemplates: AssignedTemplate[];
  dayDeltaTargets: DayDeltaTarget[];
  weightGoals: WeightGoal[];
  completedDays: CompletedDay[];
}
