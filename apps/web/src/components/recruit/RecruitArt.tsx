// Crop the six Higgsfield illustrations from one shared, cacheable sheet.
// Positions are measured on a 600 x 400 reference grid, with a 166 x 132 viewport.
const scenes = {
  campus: [43, 57],
  signin: [217, 57],
  form: [391, 57],
  calendar: [43, 214],
  committees: [217, 214],
  review: [391, 214],
} as const;

export function RecruitArt({
  scene,
  className = "mx-auto w-full max-w-md",
}: {
  scene: keyof typeof scenes;
  className?: string;
}) {
  const [x, y] = scenes[scene];
  return (
    <span
      aria-hidden="true"
      className={className}
      style={{
        display: "block",
        aspectRatio: "166 / 132",
        backgroundImage: "url('/recruit-spots.png')",
        backgroundSize: `${60000 / 166}% ${40000 / 132}%`,
        backgroundPosition: `${(100 * x) / (600 - 166)}% ${(100 * y) / (400 - 132)}%`,
        backgroundRepeat: "no-repeat",
        mixBlendMode: "multiply",
        pointerEvents: "none",
      }}
    />
  );
}
