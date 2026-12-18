// Crop the six Higgsfield illustrations from one shared, cacheable sheet.
// Positions are measured on a 600 x 400 reference grid, with a 172 x 148 viewport.
const scenes = {
  welcome: [20, 35],
  signin: [214, 35],
  form: [406, 35],
  calendar: [22, 221],
  committees: [214, 221],
  review: [406, 221],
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
        aspectRatio: "172 / 148",
        backgroundImage: "url('/recruit-color.webp')",
        backgroundSize: `${60000 / 172}% ${40000 / 148}%`,
        backgroundPosition: `${(100 * x) / (600 - 172)}% ${(100 * y) / (400 - 148)}%`,
        backgroundRepeat: "no-repeat",
        mixBlendMode: "multiply",
        pointerEvents: "none",
      }}
    />
  );
}
