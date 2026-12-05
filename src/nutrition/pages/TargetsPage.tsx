import { useState } from "react";
import { CALORIES_PER_LB, MAX_DAILY_DEFICIT, useNutrition } from "../context/NutritionContext";
import { ArtworkPanel } from "../../components/ArtworkPanel";
import { addMonths, daysBetween, todayISO } from "../../utils/date";
import type { GoalTimescale } from "../types";

const TIMESCALE_LABELS: Record<GoalTimescale, string> = {
  week: "week",
  month: "month",
  quarter: "quarter",
};

const TIMESCALES: GoalTimescale[] = ["week", "month", "quarter"];

function signed(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

export function TargetsPage() {
  const {
    state,
    setTargets,
    addWeightGoal,
    removeWeightGoal,
    goalProgress,
    avoidedCaloriesForPeriod,
    suggestedCalorieTargetForDate,
  } = useNutrition();
  const [calories, setCalories] = useState(String(state.targets.calories));
  const [protein, setProtein] = useState(String(state.targets.proteinGrams));
  const [maintenance, setMaintenance] = useState(String(state.targets.maintenanceCalories));
  const [newTimescale, setNewTimescale] = useState<GoalTimescale>("week");
  // Phone number keypads often have no minus key, so the field below only
  // ever takes a magnitude — sign is this separate toggle instead, default
  // "lose" since that's the routine case the whole feature is built around.
  const [goalSign, setGoalSign] = useState<"lose" | "gain">("lose");
  const [newWeightLbs, setNewWeightLbs] = useState("");

  function save() {
    const caloriesValue = parseFloat(calories);
    const proteinValue = parseFloat(protein);
    const maintenanceValue = parseFloat(maintenance);
    setTargets({
      calories: Number.isNaN(caloriesValue) ? state.targets.calories : caloriesValue,
      proteinGrams: Number.isNaN(proteinValue)
        ? state.targets.proteinGrams
        : proteinValue,
      maintenanceCalories: Number.isNaN(maintenanceValue)
        ? state.targets.maintenanceCalories
        : maintenanceValue,
    });
  }

  function submitGoal() {
    const magnitude = Math.abs(parseFloat(newWeightLbs));
    if (Number.isNaN(magnitude)) return;
    const lbs = goalSign === "lose" ? -magnitude : magnitude;
    addWeightGoal(newTimescale, lbs, todayISO());
    setNewWeightLbs("");
  }

  const today = todayISO();
  const goals = [...state.weightGoals].sort((a, b) => b.createdAt - a.createdAt);
  const suggestedCalories = suggestedCalorieTargetForDate(today);

  // Live preview of the daily deficit a not-yet-created goal would imply,
  // so the reasonableness of a goal is visible before you commit to it, not
  // just after. Mirrors goalPeriodEndDate's rolling-period math exactly.
  const previewMagnitude = parseFloat(newWeightLbs);
  const previewDays =
    newTimescale === "week" ? 7 : daysBetween(today, addMonths(today, newTimescale === "month" ? 1 : 3));
  const previewDailyNeeded = Number.isNaN(previewMagnitude)
    ? undefined
    : ((goalSign === "lose" ? -previewMagnitude : previewMagnitude) * CALORIES_PER_LB) / previewDays;
  const previewTooAggressive =
    previewDailyNeeded !== undefined && Math.abs(previewDailyNeeded) > MAX_DAILY_DEFICIT;

  return (
    <div className="page">
      <header className="program-header">
        <h1>targets</h1>
      </header>

      <div className="form">
        <label className="field-label">maintenance calories</label>
        <input
          className="text-field"
          inputMode="decimal"
          value={maintenance}
          onChange={(e) => setMaintenance(e.target.value)}
          onBlur={save}
        />
        <p className="goals-hint">
          the intake where your weight holds steady — set this once, rarely
          touch it again. every goal's suggested deficit below is measured
          against this number, capped at {MAX_DAILY_DEFICIT} kcal/day under
          it, so the suggestion stays stable even as you adjust "calories"
          below day to day.
        </p>

        <label className="field-label">calories</label>
        <input
          className="text-field"
          inputMode="decimal"
          value={calories}
          onChange={(e) => setCalories(e.target.value)}
          onBlur={save}
        />
        <p className="goals-hint">
          "A" — the number you generally set. once you have an active
          weight goal below, "B" (a suggested number informed by that goal,
          never more than {MAX_DAILY_DEFICIT} kcal under maintenance) shows
          up here too.
        </p>
        {suggestedCalories !== undefined && suggestedCalories !== state.targets.calories && (
          <div className="suggested-calorie-row">
            <span>
              goal suggests <strong>{suggestedCalories}</strong> today
            </span>
            <button
              className="text-btn"
              onClick={() => {
                setCalories(String(suggestedCalories));
                setTargets({ ...state.targets, calories: suggestedCalories });
              }}
            >
              use this
            </button>
          </div>
        )}

        <label className="field-label">protein (g)</label>
        <input
          className="text-field"
          inputMode="decimal"
          value={protein}
          onChange={(e) => setProtein(e.target.value)}
          onBlur={save}
        />

        <button className="primary-btn" onClick={save}>
          save
        </button>
      </div>

      <div className="goals-section">
        <div className="field-label">weight goals</div>
        <p className="goals-hint">
          a weight change (losing is the routine case) over a rolling period
          starting today — converted to a calorie deficit at ~{CALORIES_PER_LB}{" "}
          kcal/lb. drives the suggested daily goal shown on the day page
          while it's active; you can still override any specific day from
          there.
        </p>

        <div className="goal-form">
          <div className="mode-toggle goal-timescale-toggle">
            {TIMESCALES.map((ts) => (
              <button
                key={ts}
                className={`mode-toggle-btn ${newTimescale === ts ? "active" : ""}`}
                onClick={() => setNewTimescale(ts)}
              >
                {TIMESCALE_LABELS[ts]}
              </button>
            ))}
          </div>
          <div className="mode-toggle goal-sign-toggle">
            <button
              className={`mode-toggle-btn ${goalSign === "lose" ? "active" : ""}`}
              onClick={() => setGoalSign("lose")}
            >
              lose
            </button>
            <button
              className={`mode-toggle-btn ${goalSign === "gain" ? "active" : ""}`}
              onClick={() => setGoalSign("gain")}
            >
              gain
            </button>
          </div>
          <div className="value-confidence-row">
            <input
              className="text-field"
              inputMode="decimal"
              placeholder="e.g. 2 (lbs)"
              value={newWeightLbs}
              onChange={(e) => setNewWeightLbs(e.target.value)}
            />
            <button className="primary-btn" onClick={submitGoal}>
              add goal
            </button>
          </div>
          {previewDailyNeeded !== undefined && (
            <p className={`goals-hint ${previewTooAggressive ? "goal-warning" : ""}`}>
              {previewTooAggressive
                ? `⚠ needs ${signed(Math.round(previewDailyNeeded))}/day evenly — steeper than the ${MAX_DAILY_DEFICIT} kcal/day cap, so suggestions will fall behind this pace`
                : `${signed(Math.round(previewDailyNeeded))}/day evenly · reasonable`}
            </p>
          )}
        </div>

        {goals.length === 0 ? (
          <p className="goals-hint">no weight goals set yet.</p>
        ) : (
          <div className="goal-list">
            {goals.map((g) => {
              const { target, achieved, daysTotal, daysRemaining, periodEndDate } = goalProgress(
                g,
                today
              );
              const active = today >= g.startDate && today < periodEndDate;
              // What an even daily pace would require, before any capping —
              // purely informational, so a goal that's actually too
              // aggressive for its own timescale is visible as such, rather
              // than silently reinterpreted via the cap with no explanation.
              const dailyNeeded = daysTotal > 0 ? target / daysTotal : target;
              const tooAggressive = Math.abs(dailyNeeded) > MAX_DAILY_DEFICIT;
              const cap = dailyNeeded < 0 ? -MAX_DAILY_DEFICIT : MAX_DAILY_DEFICIT;
              return (
                <div className={`goal-card ${active ? "" : "goal-card-inactive"}`} key={g.id}>
                  <div className="goal-card-main">
                    <span className="goal-card-title">
                      {signed(g.weightLbs)} lb / {TIMESCALE_LABELS[g.timescale]}
                    </span>
                    <span className="goal-card-sub">
                      {signed(target)} kcal goal · {signed(achieved)} so far
                      {active ? ` · ${daysRemaining}d left` : " · ended"}
                    </span>
                    <span className={`goal-card-sub ${tooAggressive ? "goal-warning" : ""}`}>
                      {tooAggressive
                        ? `⚠ needs ${signed(Math.round(dailyNeeded))}/day evenly — capped at ${signed(
                            cap
                          )}/day in suggestions, so this will run past ${periodEndDate}`
                        : `${signed(Math.round(dailyNeeded))}/day evenly · reasonable`}
                    </span>
                  </div>
                  <button
                    className="icon-btn subtle"
                    onClick={() => removeWeightGoal(g.id)}
                    aria-label="Remove goal"
                  >
                    ✕
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="goals-section">
        <div className="field-label">calories avoided</div>
        <p className="goals-hint">
          foods you tagged "avoided" when adding them — logged to the day's
          stream for the record, but excluded from every normal total. this
          is the only place their numbers count.
        </p>
        <div className="nutrition-summary avoided-summary">
          {TIMESCALES.map((ts) => (
            <div className="nutrition-summary-stat" key={ts}>
              <span className="nutrition-summary-value delta-value delta-good">
                {signed(avoidedCaloriesForPeriod(ts))}
              </span>
              <span className="nutrition-summary-target">this {TIMESCALE_LABELS[ts]}</span>
            </div>
          ))}
        </div>
      </div>

      <ArtworkPanel seed="nutrition-targets" categories={["abstract"]} />
    </div>
  );
}
