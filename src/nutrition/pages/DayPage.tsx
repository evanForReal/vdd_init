import { useState } from "react";
import { useNutrition } from "../context/NutritionContext";
import { WeekStrip } from "../components/WeekStrip";
import { ActionFoldout } from "../components/ActionFoldout";
import { FoodEntrySheet } from "../components/FoodEntrySheet";
import { ChevronIcon } from "../components/Icons";
import { TemplateBlockCard } from "../components/TemplateBlockCard";
import { ArtworkPanel } from "../../components/ArtworkPanel";
import { formatDateLong, todayISO, weekStart, addDays } from "../../utils/date";
import { summarize } from "../format";

function sumConfidence(values: (number | undefined)[]): number {
  return values.reduce((sum: number, v) => sum + (v ?? 0), 0);
}

export function DayPage() {
  const {
    entriesForDate,
    removeFoodEntry,
    commentsForDate,
    isFreeDay,
    extraCaloriesForDate,
    state,
    setTargets,
    plannedItemsForDate,
    confirmPlannedItem,
    skipPlannedItem,
    assignedTemplatesForDate,
    modeForDate,
    deltaTargetForDate,
    setDeltaTargetForDate,
    hasManualDeltaOverride,
    suggestedCalorieTargetForDate,
    isDayComplete,
    setDayComplete,
  } = useNutrition();

  const today = todayISO();
  const [selectedDate, setSelectedDate] = useState(today);
  const [weekAnchor, setWeekAnchor] = useState(weekStart(today));
  const [addingFood, setAddingFood] = useState(false);
  const [foodOpen, setFoodOpen] = useState(true);
  // Only matters before a day has any entries yet — once modeForDate
  // resolves to something, that locked value always wins over this.
  const [pendingMode, setPendingMode] = useState<"absolute" | "delta">("absolute");
  // Stable for the life of this page visit so the backdrop art doesn't
  // change every time you flip days or toggle a foldout — only a real
  // navigation away and back (a fresh mount) picks a new piece.
  const [daySeed] = useState(() => `nutrition-day-${Math.random().toString(36).slice(2)}`);

  const entries = entriesForDate(selectedDate);
  const comments = commentsForDate(selectedDate);
  const freeDay = isFreeDay(selectedDate);
  const planned = plannedItemsForDate(selectedDate);
  const templateBlocks = assignedTemplatesForDate(selectedDate);
  const lockedMode = modeForDate(selectedDate);
  const mode = lockedMode ?? pendingMode;
  const deltaTarget = deltaTargetForDate(selectedDate);
  const isManualTarget = hasManualDeltaOverride(selectedDate);

  // Avoided-tagged entries stay in the day's stream (rendered below) but
  // must never contribute to any normal sum — only the Targets tab's
  // separate "calories avoided" aggregate counts their numbers.
  const countedEntries = entries.filter((e) => !e.avoided);
  const totalCalories = countedEntries.reduce((sum, e) => sum + e.calories.value, 0);
  const totalProtein = countedEntries.reduce((sum, e) => sum + e.protein.value, 0);
  const caloriesConfidence = sumConfidence(countedEntries.map((e) => e.calories.confidence));
  const proteinConfidence = sumConfidence(countedEntries.map((e) => e.protein.confidence));
  const calorieTarget = state.targets.calories + extraCaloriesForDate(selectedDate);
  const suggestedCalorieTarget = suggestedCalorieTargetForDate(selectedDate);

  function signed(n: number): string {
    return n > 0 ? `+${n}` : `${n}`;
  }

  function editDeltaTarget() {
    const input = window.prompt(
      "override today's goal (e.g. -200). leave blank to go back to the suggested goal from your active weight goals, if any.",
      deltaTarget !== undefined ? String(deltaTarget) : ""
    );
    if (input === null) return;
    if (input.trim() === "") {
      setDeltaTargetForDate(selectedDate, undefined);
      return;
    }
    const parsed = parseFloat(input);
    if (!Number.isNaN(parsed)) setDeltaTargetForDate(selectedDate, parsed);
  }

  function selectDate(date: string) {
    setSelectedDate(date);
    setWeekAnchor(weekStart(date));
  }

  return (
    <div className="page">
      <header className="today-header">
        <div className="today-date">{formatDateLong(selectedDate)}</div>
        <div className="meso-name">Nutrition</div>
      </header>

      <WeekStrip
        weekStartISO={weekAnchor}
        selectedDate={selectedDate}
        onSelectDate={selectDate}
        onPrevWeek={() => setWeekAnchor((w) => addDays(w, -7))}
        onNextWeek={() => setWeekAnchor((w) => addDays(w, 7))}
      />

      <label className="day-complete-toggle">
        <input
          type="checkbox"
          checked={isDayComplete(selectedDate)}
          onChange={(e) => setDayComplete(selectedDate, e.target.checked)}
        />
        <span>day complete</span>
      </label>

      <ActionFoldout date={selectedDate} />

      {freeDay ? (
        <div className="banner free-day-banner">free day</div>
      ) : mode === "delta" ? (
        <div className="nutrition-summary">
          <div className="nutrition-summary-stat">
            <span
              className={`nutrition-summary-value delta-value ${
                deltaTarget !== undefined
                  ? totalCalories <= deltaTarget
                    ? "delta-good"
                    : ""
                  : totalCalories <= 0
                  ? "delta-good"
                  : ""
              }`}
            >
              {signed(totalCalories)}
            </span>
            {deltaTarget !== undefined && (
              <span className="nutrition-summary-target">
                /{signed(deltaTarget)} {isManualTarget ? "goal" : "suggested"}
              </span>
            )}
          </div>
          <button className="text-btn" onClick={editDeltaTarget}>
            {deltaTarget !== undefined ? "override" : "set a goal"}
          </button>
        </div>
      ) : (
        <div className="nutrition-summary-block">
          <div className="nutrition-summary">
            <div className="nutrition-summary-stat">
              <span className="nutrition-summary-value">
                {summarize(totalCalories, caloriesConfidence || undefined)}
              </span>
              <span className="nutrition-summary-target">/{calorieTarget}</span>
            </div>
            <div className="nutrition-summary-stat">
              <span className="nutrition-summary-value">
                {summarize(totalProtein, proteinConfidence || undefined)}
              </span>
              <span className="nutrition-summary-target">/{state.targets.proteinGrams}g</span>
            </div>
          </div>
          {suggestedCalorieTarget !== undefined && suggestedCalorieTarget !== calorieTarget && (
            <div className="suggested-calorie-row">
              <span>
                goal suggests <strong>{suggestedCalorieTarget}</strong> today
              </span>
              <button
                className="text-btn"
                onClick={() => setTargets({ ...state.targets, calories: suggestedCalorieTarget })}
              >
                use this
              </button>
            </div>
          )}
        </div>
      )}

      {comments.length > 0 && (
        <div className="comment-list">
          {comments.map((c) => (
            <div className="comment-card" key={c.id}>
              <div className="comment-card-title">{c.title}</div>
              {c.description && (
                <div className="comment-card-desc">{c.description}</div>
              )}
            </div>
          ))}
        </div>
      )}

      {mode !== "delta" && planned.length > 0 && (
        <div className="planned-section">
          <div className="field-label">planned</div>
          <div className="exercise-list">
            {planned.map((item) => (
              <div className="food-card planned-card" key={item.id}>
                <div className="food-card-main">
                  <span className="food-card-label">{item.label}</span>
                  <span className="food-card-macros">
                    {summarize(item.calories.value, item.calories.confidence)} kcal ·{" "}
                    {summarize(item.protein.value, item.protein.confidence)}g protein
                  </span>
                </div>
                <div className="planned-card-actions">
                  <button
                    className="icon-btn subtle"
                    onClick={() => skipPlannedItem(selectedDate, item.id)}
                    aria-label="Skip planned item"
                  >
                    ✕
                  </button>
                  <button
                    className="icon-btn subtle confirm"
                    onClick={() => confirmPlannedItem(selectedDate, item.id)}
                    aria-label="Log planned item as eaten"
                  >
                    ✓
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {mode !== "delta" && templateBlocks.length > 0 && (
        <div className="template-block-list">
          {templateBlocks.map((block) => (
            <TemplateBlockCard
              key={block.id}
              block={block}
              date={selectedDate}
              dayTarget={calorieTarget}
            />
          ))}
        </div>
      )}

      <div className="action-foldout">
        <div className="food-section-header">
          <button
            className="action-foldout-toggle"
            onClick={() => setFoodOpen((o) => !o)}
          >
            <span>food</span>
            <ChevronIcon className={`foldout-chevron ${foodOpen ? "open" : ""}`} />
          </button>

          {!freeDay && (
            <div className="mode-toggle">
              <button
                className={`mode-toggle-btn ${mode === "absolute" ? "active" : ""}`}
                disabled={lockedMode !== null && lockedMode !== "absolute"}
                onClick={() => setPendingMode("absolute")}
              >
                total
              </button>
              <button
                className={`mode-toggle-btn ${mode === "delta" ? "active" : ""}`}
                disabled={lockedMode !== null && lockedMode !== "delta"}
                onClick={() => setPendingMode("delta")}
              >
                replacement
              </button>
            </div>
          )}
        </div>

        <button
          className="add-exercise-btn food-add-btn"
          onClick={() => setAddingFood(true)}
        >
          + add food
        </button>

        {foodOpen &&
          (entries.length === 0 ? (
            <>
              {!freeDay && (
                <div className="empty-state">
                  <p>nothing logged yet</p>
                </div>
              )}
              <ArtworkPanel seed={daySeed} />
            </>
          ) : (
            <div className="exercise-list">
              {entries.map((e) =>
                e.kind === "delta" ? (
                  <div className="food-card delta-card" key={e.id}>
                    <span
                      className={`delta-card-value ${
                        e.calories.value <= 0 ? "delta-good" : ""
                      }`}
                    >
                      {signed(e.calories.value)}
                    </span>
                    <button
                      className="icon-btn subtle"
                      onClick={() => removeFoodEntry(e.id)}
                      aria-label="Remove entry"
                    >
                      ✕
                    </button>
                  </div>
                ) : (
                  <div className={`food-card ${e.avoided ? "avoided-card" : ""}`} key={e.id}>
                    <div className="food-card-main">
                      <span className="food-card-label">
                        {e.label}
                        {e.avoided && <span className="avoided-badge">avoided</span>}
                      </span>
                      <span className="food-card-macros">
                        {summarize(e.calories.value, e.calories.confidence)} kcal ·{" "}
                        {summarize(e.protein.value, e.protein.confidence)}g protein
                        {e.avoided ? " · not counted" : ""}
                      </span>
                    </div>
                    <button
                      className="icon-btn subtle"
                      onClick={() => removeFoodEntry(e.id)}
                      aria-label="Remove entry"
                    >
                      ✕
                    </button>
                  </div>
                )
              )}
              <ArtworkPanel seed={daySeed} />
            </div>
          ))}
      </div>

      {addingFood && (
        <FoodEntrySheet date={selectedDate} onClose={() => setAddingFood(false)} mode={mode} />
      )}
    </div>
  );
}
