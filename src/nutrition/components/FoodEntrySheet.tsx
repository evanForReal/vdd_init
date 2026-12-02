import { useState } from "react";
import { useNutrition } from "../context/NutritionContext";
import { Sheet } from "../../components/Sheet";

export function FoodEntrySheet({
  date,
  onClose,
  title = "add food",
  templateBlockId,
  bulletIndex,
  mode = "absolute",
}: {
  date: string;
  onClose: () => void;
  title?: string;
  templateBlockId?: string;
  bulletIndex?: number;
  /** "delta" renders the frictionless replacement-mode form (a single
   *  signed number) instead of the full label/protein/calories form. */
  mode?: "absolute" | "delta";
}) {
  const { addFoodEntry, addReplacementEntry } = useNutrition();
  const [label, setLabel] = useState("");
  const [protein, setProtein] = useState("");
  const [proteinConfidence, setProteinConfidence] = useState("");
  const [calories, setCalories] = useState("");
  const [caloriesConfidence, setCaloriesConfidence] = useState("");
  const [delta, setDelta] = useState("");
  const [avoided, setAvoided] = useState(false);

  function submit() {
    if (mode === "delta") {
      const deltaValue = parseFloat(delta);
      if (!Number.isNaN(deltaValue)) {
        addReplacementEntry(date, deltaValue);
      }
      onClose();
      return;
    }
    const proteinValue = parseFloat(protein);
    const caloriesValue = parseFloat(calories);
    if (Number.isNaN(proteinValue) && Number.isNaN(caloriesValue)) {
      onClose();
      return;
    }
    addFoodEntry(
      date,
      label,
      {
        value: Number.isNaN(proteinValue) ? 0 : proteinValue,
        confidence: proteinConfidence ? parseFloat(proteinConfidence) : undefined,
      },
      {
        value: Number.isNaN(caloriesValue) ? 0 : caloriesValue,
        confidence: caloriesConfidence ? parseFloat(caloriesConfidence) : undefined,
      },
      templateBlockId !== undefined && bulletIndex !== undefined
        ? { templateBlockId, bulletIndex }
        : undefined,
      avoided
    );
    onClose();
  }

  return (
    <Sheet onClose={onClose}>
      <div className="sheet-header">
        <h2 className="sheet-title">{title}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>

      {mode === "delta" ? (
        <div className="form">
          <label className="field-label">
            calories added or subtracted vs. your usual
          </label>
          <input
            className="text-field delta-field"
            inputMode="decimal"
            placeholder="e.g. -100 or +50"
            autoFocus
            value={delta}
            onChange={(e) => setDelta(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
          />
          <button className="primary-btn" onClick={submit}>
            log
          </button>
        </div>
      ) : (
        <div className="form">
          <label className="field-label">name (optional)</label>
          <input
            className="text-field"
            placeholder="e.g. chicken bowl"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />

          <label className="field-label">protein (g)</label>
          <div className="value-confidence-row">
            <input
              className="text-field"
              inputMode="decimal"
              placeholder="0"
              value={protein}
              onChange={(e) => setProtein(e.target.value)}
            />
            <span className="pm-sign">±</span>
            <input
              className="text-field confidence-field"
              inputMode="decimal"
              placeholder="optional"
              value={proteinConfidence}
              onChange={(e) => setProteinConfidence(e.target.value)}
            />
          </div>

          <label className="field-label">calories</label>
          <div className="value-confidence-row">
            <input
              className="text-field"
              inputMode="decimal"
              placeholder="0"
              value={calories}
              onChange={(e) => setCalories(e.target.value)}
            />
            <span className="pm-sign">±</span>
            <input
              className="text-field confidence-field"
              inputMode="decimal"
              placeholder="optional"
              value={caloriesConfidence}
              onChange={(e) => setCaloriesConfidence(e.target.value)}
            />
          </div>

          <label className="day-complete-toggle avoided-toggle">
            <input
              type="checkbox"
              checked={avoided}
              onChange={(e) => setAvoided(e.target.checked)}
            />
            <span>avoided — didn't eat this; won't count toward any total</span>
          </label>

          <button className="primary-btn" onClick={submit}>
            add
          </button>
        </div>
      )}
    </Sheet>
  );
}
