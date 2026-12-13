import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type {
  AssignedTemplate,
  ConfidenceValue,
  DayComment,
  FoodEntry,
  GoalTimescale,
  MealTemplate,
  NutritionState,
  NutritionTargets,
  PlannedItem,
  ProgressPhotoMeta,
  WeightGoal,
} from "../types";
import {
  deletePhotoBlob,
  loadNutritionState,
  loadPhotoBlob,
  saveNutritionState,
  savePhotoBlob,
} from "../storage";
import { addDays, addMonths, daysBetween, monthStart, quarterStart, todayISO, weekStart, weekdayIndex } from "../../utils/date";

// The standard rule-of-thumb conversion (not a precise physiological
// constant) — lives in one place so weight <-> calorie-deficit math is
// never duplicated or allowed to drift between call sites.
export const CALORIES_PER_LB = 3500;

function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

// Object URLs are cached by photo id so switching between single/grid views
// (or revisiting the gallery) doesn't re-read the blob from IndexedDB and
// mint a new URL every time — only removePhoto revokes and evicts.
const photoUrlCache = new Map<string, string>();
const photoUrlLoads = new Map<string, Promise<string | undefined>>();

interface NutritionContextValue {
  state: NutritionState;
  setTargets: (targets: NutritionTargets) => void;
  entriesForDate: (date: string) => FoodEntry[];
  addFoodEntry: (
    date: string,
    label: string,
    protein: ConfidenceValue,
    calories: ConfidenceValue,
    templateTag?: { templateBlockId: string; bulletIndex: number },
    avoided?: boolean
  ) => void;
  removeFoodEntry: (id: string) => void;
  /** Derives a day's logging mode from what's already logged for it — null
   *  means unlocked (no entries yet, either mode is still available). */
  modeForDate: (date: string) => "absolute" | "delta" | null;
  addReplacementEntry: (date: string, delta: number) => void;
  deltaTargetForDate: (date: string) => number | undefined;
  suggestedCalorieTargetForDate: (date: string) => number | undefined;
  setDeltaTargetForDate: (date: string, target: number | undefined) => void;
  hasManualDeltaOverride: (date: string) => boolean;
  weightGoals: WeightGoal[];
  addWeightGoal: (timescale: GoalTimescale, weightLbs: number, startDate: string) => void;
  removeWeightGoal: (id: string) => void;
  activeGoalsForDate: (date: string) => WeightGoal[];
  goalProgress: (
    goal: WeightGoal,
    asOf: string
  ) => { target: number; achieved: number; daysTotal: number; daysRemaining: number; periodEndDate: string };
  /** Sum of calories.value across avoided-tagged entries since the start
   *  of the current calendar week/month/quarter (inclusive of today). */
  avoidedCaloriesForPeriod: (timescale: GoalTimescale) => number;
  commentsForDate: (date: string) => DayComment[];
  addComment: (date: string, title: string, description: string) => void;
  boostCountLast7Days: (fromDate: string) => number;
  extraCaloriesForDate: (date: string) => number;
  pressCalorieBoost: (date: string, amount?: number) => void;
  isFreeDay: (date: string) => boolean;
  markFreeDay: (date: string) => void;
  isDayComplete: (date: string) => boolean;
  setDayComplete: (date: string, complete: boolean) => void;
  /** Of the given dates, only the ones marked complete — the set any
   *  multi-day statistic (average daily calories, etc.) should be computed
   *  over, so an in-progress day never quietly drags down an average. */
  completeDatesIn: (dates: string[]) => string[];
  photos: ProgressPhotoMeta[];
  addPhoto: (date: string, blob: Blob) => Promise<void>;
  removePhoto: (id: string) => Promise<void>;
  updatePhotoDate: (id: string, date: string) => void;
  getPhotoUrl: (id: string) => Promise<string | undefined>;
  templates: MealTemplate[];
  createTemplate: (name: string, items: string[]) => void;
  deleteTemplate: (id: string) => void;
  assignedTemplatesForDate: (date: string) => AssignedTemplate[];
  removeAssignedTemplate: (id: string) => void;
  entriesForTemplateBullet: (
    date: string,
    templateBlockId: string,
    bulletIndex: number
  ) => FoodEntry[];
  templateBlockConsumedCalories: (templateBlockId: string) => number;
  plannedItemsForDate: (date: string) => PlannedItem[];
  upcomingPlannedDays: (fromDate: string, days: number) => { date: string; items: PlannedItem[] }[];
  addPlannedItem: (
    date: string,
    label: string,
    protein: ConfidenceValue,
    calories: ConfidenceValue
  ) => void;
  removePlannedItem: (date: string, itemId: string) => void;
  confirmPlannedItem: (date: string, itemId: string) => void;
  skipPlannedItem: (date: string, itemId: string) => void;
  assignTemplateToDate: (templateId: string, date: string) => void;
  assignTemplateToRange: (
    templateId: string,
    startDate: string,
    endDate: string,
    weekdays?: number[]
  ) => void;
}

const NutritionContext = createContext<NutritionContextValue | null>(null);

export function NutritionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<NutritionState>(() => loadNutritionState());

  useEffect(() => {
    saveNutritionState(state);
  }, [state]);

  function setTargets(targets: NutritionTargets) {
    setState((s) => ({ ...s, targets }));
  }

  function entriesForDate(date: string) {
    return state.entries.filter((e) => e.date === date);
  }

  function addFoodEntry(
    date: string,
    label: string,
    protein: ConfidenceValue,
    calories: ConfidenceValue,
    templateTag?: { templateBlockId: string; bulletIndex: number },
    avoided?: boolean
  ) {
    const entry: FoodEntry = {
      id: uid(),
      date,
      label: label.trim() || "Food",
      protein,
      calories,
      createdAt: Date.now(),
      ...templateTag,
      ...(avoided ? { avoided: true } : {}),
    };
    setState((s) => ({ ...s, entries: [...s.entries, entry] }));
  }

  function removeFoodEntry(id: string) {
    setState((s) => ({ ...s, entries: s.entries.filter((e) => e.id !== id) }));
  }

  // One day can only be logged one way at a time — "replacement mode" is a
  // genuinely different mental model (signed deltas, not totals) and mixing
  // the two within a day would make the day's summary meaningless. Rather
  // than store the lock separately (and risk it drifting from what's
  // actually logged), it's derived live from the entries themselves: no
  // entries yet means unlocked, otherwise whichever kind is already there
  // wins.
  function modeForDate(date: string): "absolute" | "delta" | null {
    const dayEntries = entriesForDate(date);
    if (dayEntries.length === 0) return null;
    return dayEntries.some((e) => e.kind === "delta") ? "delta" : "absolute";
  }

  // Replacement-mode entries skip the label/protein/confidence machinery
  // entirely — just a signed calorie delta, by design, to keep logging as
  // frictionless as the feature's whole point requires.
  function addReplacementEntry(date: string, delta: number) {
    const entry: FoodEntry = {
      id: uid(),
      date,
      label: "",
      protein: { value: 0 },
      calories: { value: delta },
      createdAt: Date.now(),
      kind: "delta",
    };
    setState((s) => ({ ...s, entries: [...s.entries, entry] }));
  }

  function manualDeltaTargetForDate(date: string): number | undefined {
    return state.dayDeltaTargets.find((d) => d.date === date)?.target;
  }

  function setDeltaTargetForDate(date: string, target: number | undefined) {
    setState((s) => ({
      ...s,
      dayDeltaTargets:
        target === undefined
          ? s.dayDeltaTargets.filter((d) => d.date !== date)
          : s.dayDeltaTargets.some((d) => d.date === date)
          ? s.dayDeltaTargets.map((d) => (d.date === date ? { ...d, target } : d))
          : [...s.dayDeltaTargets, { date, target }],
    }));
  }

  function hasManualDeltaOverride(date: string): boolean {
    return manualDeltaTargetForDate(date) !== undefined;
  }

  // ---------- Weight goals ----------
  // A goal is set once, on its own (Targets tab, not any particular day),
  // over a rolling period starting at `startDate` — a "week" goal set today
  // runs for the next 7 days, not to the nearest calendar-week boundary.
  // Multiple goals, even overlapping ones across different timescales, can
  // be active at once; each tracks its own progress independently.

  function goalPeriodEndDate(goal: WeightGoal): string {
    if (goal.timescale === "week") return addDays(goal.startDate, 7);
    if (goal.timescale === "month") return addMonths(goal.startDate, 1);
    return addMonths(goal.startDate, 3);
  }

  function addWeightGoal(timescale: GoalTimescale, weightLbs: number, startDate: string) {
    const goal: WeightGoal = {
      id: uid(),
      timescale,
      weightLbs,
      startDate,
      createdAt: Date.now(),
    };
    setState((s) => ({ ...s, weightGoals: [...s.weightGoals, goal] }));
  }

  function removeWeightGoal(id: string) {
    setState((s) => ({ ...s, weightGoals: s.weightGoals.filter((g) => g.id !== id) }));
  }

  function activeGoalsForDate(date: string): WeightGoal[] {
    return state.weightGoals.filter(
      (g) => date >= g.startDate && date < goalPeriodEndDate(g)
    );
  }

  // A day you haven't marked complete can't be trusted as "this is
  // everything I ate" — logged entries on an in-progress or abandoned day
  // are a lower bound, not the real total, so counting them at face value
  // would let goal progress quietly ride on incomplete data. Instead such a
  // day counts as a flat penalty: assume the worst (that you went over)
  // rather than the best (that logging stopped because there was nothing
  // more to log). Marking a day complete is what makes it count for real.
  const INCOMPLETE_DAY_PENALTY = 1000;

  // A day's net deficit contribution toward a weight goal, regardless of
  // which mode it was logged in — negative is good (ate less than
  // baseline), the same sign convention replacement-mode deltas already
  // use.
  //
  // The baseline here is deliberately `maintenanceCalories`, NOT
  // `state.targets.calories` — `calories` is the day-to-day target you
  // adjust routinely, and using it as the baseline meant every edit
  // retroactively rewrote every past day's recorded progress, which
  // changed the suggestion, which prompted another edit: a feedback loop
  // that ran the suggestion off to +-tens of thousands. `maintenanceCalories`
  // is a stable physiological estimate you set once, so past days' progress
  // stays fixed history.
  function dailyDeficitForDate(date: string): number {
    // A free day is deliberately not logged at all — that's the whole
    // point of marking one — so it's excluded, same as a day with zero
    // tracking info, never the incomplete-day penalty below.
    if (isFreeDay(date)) return 0;
    const dayEntries = entriesForDate(date);
    // Zero tracking info isn't a lower-bound estimate of anything — it's
    // not a data point at all, so it's excluded (0 contribution), not
    // penalized. The penalty below is specifically for a day with SOME
    // logged entries that was never marked complete: that data exists but
    // can't be trusted as the full picture, which is a different problem
    // than no data existing at all.
    if (dayEntries.length === 0) return 0;
    if (!isDayComplete(date)) return INCOMPLETE_DAY_PENALTY;
    if (modeForDate(date) === "delta") {
      return dayEntries.reduce((sum, e) => sum + e.calories.value, 0);
    }
    const baseline = state.targets.maintenanceCalories + extraCaloriesForDate(date);
    const actual = dayEntries
      .filter((e) => !e.avoided)
      .reduce((sum, e) => sum + e.calories.value, 0);
    return actual - baseline;
  }

  // Sum of each day's net deficit across [start, endExclusive) — the
  // shared ledger every goal reads progress from, regardless of which
  // mode any given day within it was logged in. Goals never store their
  // own copy of "how much has been achieved."
  function deficitSumInRange(start: string, endExclusive: string): number {
    let sum = 0;
    for (let d = start; d < endExclusive; d = addDays(d, 1)) {
      sum += dailyDeficitForDate(d);
    }
    return sum;
  }

  function goalProgress(goal: WeightGoal, asOf: string) {
    const periodEnd = goalPeriodEndDate(goal);
    const target = goal.weightLbs * CALORIES_PER_LB;
    const achieved = deficitSumInRange(goal.startDate, addDays(asOf, 1) < periodEnd ? addDays(asOf, 1) : periodEnd);
    const daysTotal = daysBetween(goal.startDate, periodEnd);
    const daysRemaining = Math.max(0, daysBetween(asOf, periodEnd));
    return { target, achieved, daysTotal, daysRemaining, periodEndDate: periodEnd };
  }

  // The most granular active goal's raw, UNCLAMPED daily nudge — the most
  // immediate timescale is the most actionable, and it adapts to how the
  // period has actually gone so far: if you're behind, what's left gets a
  // little harder; if you're ahead, it relaxes. This is measured against
  // `maintenanceCalories` (the physiological truth), so on its own it can
  // land anywhere — `suggestedCalorieTargetForDate` below is what actually
  // bounds it into your stated comfort range before it's ever shown.
  function rawGoalDeltaForDate(date: string): number | undefined {
    const active = activeGoalsForDate(date);
    if (active.length === 0) return undefined;
    const order: GoalTimescale[] = ["week", "month", "quarter"];
    const goal = active.sort((a, b) => order.indexOf(a.timescale) - order.indexOf(b.timescale))[0];
    const { target, achieved, periodEndDate } = goalProgress(goal, addDays(date, -1));
    const daysRemainingFromToday = Math.max(1, daysBetween(date, periodEndDate));
    return (target - achieved) / daysRemainingFromToday;
  }

  // The actual number to eat today, if a weight goal is active — always
  // within [minCalories, calories], your own stated comfort range ("2,600
  // at max most days, down to 2,000 on days the algorithm recommends"), no
  // matter how far behind or ahead of pace the raw goal math says. A goal
  // that would need a deeper cut than minCalories allows just takes longer
  // than planned — the range never stretches to accommodate it. undefined
  // when no weight goal is active (nothing to suggest).
  function suggestedCalorieTargetForDate(date: string): number | undefined {
    const rawDelta = rawGoalDeltaForDate(date);
    if (rawDelta === undefined) return undefined;
    const extra = extraCaloriesForDate(date);
    const floor = state.targets.minCalories + extra;
    const ceiling = state.targets.calories + extra;
    const raw = state.targets.maintenanceCalories + extra + rawDelta;
    return Math.round(Math.min(ceiling, Math.max(floor, raw)));
  }

  // The delta-mode (replacement-logging) equivalent — derived from the
  // same bounded absolute number above, relative to your usual ceiling, so
  // it's always <= 0 (never suggests eating more than usual) and never
  // cuts deeper than minCalories - calories.
  function suggestedDeltaTargetForDate(date: string): number | undefined {
    const absolute = suggestedCalorieTargetForDate(date);
    if (absolute === undefined) return undefined;
    return absolute - (state.targets.calories + extraCaloriesForDate(date));
  }

  function deltaTargetForDate(date: string): number | undefined {
    return manualDeltaTargetForDate(date) ?? suggestedDeltaTargetForDate(date);
  }

  // Calendar-aligned (not goal-anchored, unlike WeightGoal's rolling
  // periods) — "this week/month/quarter" the way a person would normally
  // mean it, since there's no user-chosen start date for this aggregate.
  function avoidedCaloriesForPeriod(timescale: GoalTimescale): number {
    const today = todayISO();
    const start =
      timescale === "week"
        ? weekStart(today)
        : timescale === "month"
        ? monthStart(today)
        : quarterStart(today);
    return state.entries
      .filter((e) => e.avoided && e.date >= start && e.date <= today)
      .reduce((sum, e) => sum + e.calories.value, 0);
  }

  function commentsForDate(date: string) {
    return state.comments.filter((c) => c.date === date);
  }

  function addComment(date: string, title: string, description: string) {
    const comment: DayComment = {
      id: uid(),
      date,
      title: title.trim(),
      description: description.trim(),
      createdAt: Date.now(),
    };
    setState((s) => ({ ...s, comments: [...s.comments, comment] }));
  }

  function boostCountLast7Days(fromDate: string) {
    const start = addDays(fromDate, -6);
    return state.boosts.filter(
      (b) => daysBetween(start, b.date) >= 0 && daysBetween(b.date, fromDate) >= 0
    ).length;
  }

  function extraCaloriesForDate(date: string) {
    return state.boosts
      .filter((b) => b.date === date)
      .reduce((sum, b) => sum + b.amount, 0);
  }

  function pressCalorieBoost(date: string, amount = 500) {
    setState((s) => ({
      ...s,
      boosts: [...s.boosts, { id: uid(), date, amount }],
    }));
  }

  function isFreeDay(date: string) {
    return state.freeDays.some((f) => f.date === date);
  }

  function markFreeDay(date: string) {
    setState((s) => ({
      ...s,
      entries: s.entries.filter((e) => e.date !== date),
      comments: s.comments.filter((c) => c.date !== date),
      boosts: s.boosts.filter((b) => b.date !== date),
      freeDays: s.freeDays.some((f) => f.date === date)
        ? s.freeDays
        : [...s.freeDays, { date }],
    }));
  }

  function isDayComplete(date: string): boolean {
    return state.completedDays.some((d) => d.date === date);
  }

  // A plain toggle, not derived from anything else — completeness is a
  // judgment call only you can make ("I'm done logging today"), so unlike
  // modeForDate it's never inferred from what's already logged.
  function setDayComplete(date: string, complete: boolean) {
    setState((s) => ({
      ...s,
      completedDays: complete
        ? s.completedDays.some((d) => d.date === date)
          ? s.completedDays
          : [...s.completedDays, { date }]
        : s.completedDays.filter((d) => d.date !== date),
    }));
  }

  function completeDatesIn(dates: string[]): string[] {
    return dates.filter((date) => isDayComplete(date));
  }

  function createTemplate(name: string, items: string[]) {
    const template: MealTemplate = {
      id: uid(),
      name: name.trim() || "template",
      items,
      createdAt: Date.now(),
    };
    setState((s) => ({ ...s, templates: [...s.templates, template] }));
  }

  function deleteTemplate(id: string) {
    setState((s) => ({ ...s, templates: s.templates.filter((t) => t.id !== id) }));
  }

  function assignedTemplatesForDate(date: string): AssignedTemplate[] {
    return state.assignedTemplates.filter((a) => a.date === date);
  }

  function removeAssignedTemplate(id: string) {
    setState((s) => ({
      ...s,
      assignedTemplates: s.assignedTemplates.filter((a) => a.id !== id),
    }));
  }

  function entriesForTemplateBullet(
    date: string,
    templateBlockId: string,
    bulletIndex: number
  ): FoodEntry[] {
    return state.entries.filter(
      (e) =>
        e.date === date &&
        e.templateBlockId === templateBlockId &&
        e.bulletIndex === bulletIndex
    );
  }

  function templateBlockConsumedCalories(templateBlockId: string): number {
    return state.entries
      .filter((e) => e.templateBlockId === templateBlockId && !e.avoided)
      .reduce((sum, e) => sum + e.calories.value, 0);
  }

  function plannedItemsForDate(date: string): PlannedItem[] {
    return (
      state.plannedDays.find((p) => p.date === date)?.items.filter((i) => i.status === "pending") ?? []
    );
  }

  function upcomingPlannedDays(fromDate: string, days: number) {
    const cutoff = addDays(fromDate, days);
    return state.plannedDays
      .map((p) => ({ date: p.date, items: p.items.filter((i) => i.status === "pending") }))
      .filter(
        (p) =>
          p.items.length > 0 &&
          daysBetween(fromDate, p.date) >= 0 &&
          daysBetween(p.date, cutoff) >= 0
      )
      .sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  // Adds `newItems` to the plan for `date`, creating the plan if it doesn't
  // exist yet. Used by both freehand adds and template assignment.
  function appendPlannedItems(date: string, newItems: PlannedItem[]) {
    setState((s) => {
      const existing = s.plannedDays.find((p) => p.date === date);
      const plannedDays = existing
        ? s.plannedDays.map((p) => (p.date === date ? { ...p, items: [...p.items, ...newItems] } : p))
        : [...s.plannedDays, { date, items: newItems }];
      return { ...s, plannedDays };
    });
  }

  function addPlannedItem(
    date: string,
    label: string,
    protein: ConfidenceValue,
    calories: ConfidenceValue
  ) {
    appendPlannedItems(date, [
      { id: uid(), label: label.trim() || "food", protein, calories, status: "pending" },
    ]);
  }

  function removePlannedItem(date: string, itemId: string) {
    setState((s) => ({
      ...s,
      plannedDays: s.plannedDays.map((p) =>
        p.date === date ? { ...p, items: p.items.filter((i) => i.id !== itemId) } : p
      ),
    }));
  }

  function setPlannedItemStatus(date: string, itemId: string, status: PlannedItem["status"]) {
    setState((s) => ({
      ...s,
      plannedDays: s.plannedDays.map((p) =>
        p.date === date
          ? { ...p, items: p.items.map((i) => (i.id === itemId ? { ...i, status } : i)) }
          : p
      ),
    }));
  }

  function confirmPlannedItem(date: string, itemId: string) {
    const item = state.plannedDays.find((p) => p.date === date)?.items.find((i) => i.id === itemId);
    if (!item) return;
    addFoodEntry(date, item.label, item.protein, item.calories);
    setPlannedItemStatus(date, itemId, "confirmed");
  }

  function skipPlannedItem(date: string, itemId: string) {
    setPlannedItemStatus(date, itemId, "skipped");
  }

  function assignTemplateToDate(templateId: string, date: string) {
    const template = state.templates.find((t) => t.id === templateId);
    if (!template) return;
    const block: AssignedTemplate = {
      id: uid(),
      templateId: template.id,
      templateName: template.name,
      date,
      items: [...template.items],
    };
    setState((s) => ({ ...s, assignedTemplates: [...s.assignedTemplates, block] }));
  }

  function assignTemplateToRange(
    templateId: string,
    startDate: string,
    endDate: string,
    weekdays?: number[]
  ) {
    const span = daysBetween(startDate, endDate);
    if (span < 0) return;
    for (let i = 0; i <= span; i++) {
      const date = addDays(startDate, i);
      if (weekdays && weekdays.length > 0 && !weekdays.includes(weekdayIndex(date))) continue;
      assignTemplateToDate(templateId, date);
    }
  }

  async function addPhoto(date: string, blob: Blob) {
    const id = uid();
    await savePhotoBlob(id, blob);
    setState((s) => ({
      ...s,
      photos: [...s.photos, { id, date, createdAt: Date.now() }],
    }));
  }

  async function removePhoto(id: string) {
    await deletePhotoBlob(id);
    const cached = photoUrlCache.get(id);
    if (cached) {
      URL.revokeObjectURL(cached);
      photoUrlCache.delete(id);
    }
    photoUrlLoads.delete(id);
    setState((s) => ({ ...s, photos: s.photos.filter((p) => p.id !== id) }));
  }

  function updatePhotoDate(id: string, date: string) {
    setState((s) => ({
      ...s,
      photos: s.photos.map((p) => (p.id === id ? { ...p, date } : p)),
    }));
  }

  function getPhotoUrl(id: string): Promise<string | undefined> {
    const cached = photoUrlCache.get(id);
    if (cached) return Promise.resolve(cached);
    const inFlight = photoUrlLoads.get(id);
    if (inFlight) return inFlight;
    const promise = loadPhotoBlob(id).then((blob) => {
      photoUrlLoads.delete(id);
      if (!blob) return undefined;
      const url = URL.createObjectURL(blob);
      photoUrlCache.set(id, url);
      return url;
    });
    photoUrlLoads.set(id, promise);
    return promise;
  }

  const photos = useMemo(
    () => [...state.photos].sort((a, b) => (a.date < b.date ? -1 : 1)),
    [state.photos]
  );

  const value: NutritionContextValue = {
    state,
    setTargets,
    entriesForDate,
    addFoodEntry,
    removeFoodEntry,
    modeForDate,
    addReplacementEntry,
    deltaTargetForDate,
    suggestedCalorieTargetForDate,
    setDeltaTargetForDate,
    hasManualDeltaOverride,
    weightGoals: state.weightGoals,
    addWeightGoal,
    removeWeightGoal,
    activeGoalsForDate,
    goalProgress,
    avoidedCaloriesForPeriod,
    commentsForDate,
    addComment,
    boostCountLast7Days,
    extraCaloriesForDate,
    pressCalorieBoost,
    isFreeDay,
    markFreeDay,
    isDayComplete,
    setDayComplete,
    completeDatesIn,
    photos,
    addPhoto,
    removePhoto,
    updatePhotoDate,
    getPhotoUrl,
    templates: state.templates,
    createTemplate,
    deleteTemplate,
    assignedTemplatesForDate,
    removeAssignedTemplate,
    entriesForTemplateBullet,
    templateBlockConsumedCalories,
    plannedItemsForDate,
    upcomingPlannedDays,
    addPlannedItem,
    removePlannedItem,
    confirmPlannedItem,
    skipPlannedItem,
    assignTemplateToDate,
    assignTemplateToRange,
  };

  return (
    <NutritionContext.Provider value={value}>
      {children}
    </NutritionContext.Provider>
  );
}

export function useNutrition(): NutritionContextValue {
  const ctx = useContext(NutritionContext);
  if (!ctx) throw new Error("useNutrition must be used within NutritionProvider");
  return ctx;
}
