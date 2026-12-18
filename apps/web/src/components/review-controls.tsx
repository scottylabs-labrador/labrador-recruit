const levels = ["low", "medium", "high"] as const;
type Confidence = (typeof levels)[number];

export function ReviewScale({
  id,
  label,
  min = 1,
  max = 5,
  value,
  disabled,
  onPick,
  labels,
}: {
  id: string;
  label: string;
  min?: number;
  max?: number;
  value: number | undefined;
  disabled: boolean;
  onPick: (value: number) => void;
  labels?: readonly string[];
}) {
  const display = (n: number) => labels?.[n - min] ?? String(n);
  const choices =
    max - min <= 9 ? Array.from({ length: max - min + 1 }, (_, i) => min + i) : [min, max];
  return (
    <div className="mt-2 space-y-1 text-sm">
      <span className="font-medium capitalize text-primary">
        {value === undefined ? "Not rated" : display(value)}
      </span>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={1}
        aria-label={label}
        aria-valuetext={value === undefined ? "Not rated" : display(value)}
        value={value ?? min}
        disabled={disabled}
        className="block h-7 w-full accent-primary"
        onChange={(e) => onPick(e.currentTarget.valueAsNumber)}
        onClick={(e) => {
          if (value === undefined && e.currentTarget.valueAsNumber === min) onPick(min);
        }}
      />
      <div className="flex flex-wrap justify-between">
        {choices.map((n) => (
          <button
            key={n}
            type="button"
            disabled={disabled}
            aria-pressed={value === n}
            aria-label={label + " " + display(n)}
            onClick={() => onPick(n)}
            className="min-h-9 min-w-8 rounded-lg px-2 capitalize hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          >
            {display(n)}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ReviewDecision({
  recommendation,
  confidence,
  disabled,
  onRecommend,
  onConfidence,
}: {
  recommendation: string | null;
  confidence: Confidence | null;
  disabled: boolean;
  onRecommend: (choice: "yes" | "no") => void;
  onConfidence: (choice: Confidence) => void;
}) {
  return (
    <>
      <fieldset disabled={disabled}>
        <legend className="text-sm font-semibold">Recommendation</legend>
        <div className="mt-2 flex gap-2">
          {(["yes", "no"] as const).map((choice) => (
            <label
              key={choice}
              className="flex items-center gap-2 rounded-lg border px-4 py-2 has-checked:border-primary"
            >
              <input
                type="radio"
                name="recommendation"
                className="accent-primary"
                checked={recommendation === choice}
                onChange={() => onRecommend(choice)}
              />
              {choice === "yes" ? "Yes" : "No"}
            </label>
          ))}
        </div>
        {recommendation && recommendation !== "yes" && recommendation !== "no" && (
          <p>Saved recommendation: {recommendation.replaceAll("_", " ")}</p>
        )}
      </fieldset>
      <div>
        <label htmlFor="confidence" className="text-sm font-semibold">
          Confidence
        </label>
        <ReviewScale
          id="confidence"
          label="Confidence"
          max={3}
          labels={levels}
          value={confidence ? levels.indexOf(confidence) + 1 : undefined}
          disabled={disabled}
          onPick={(n) => onConfidence(levels[n - 1] ?? "low")}
        />
      </div>
    </>
  );
}
