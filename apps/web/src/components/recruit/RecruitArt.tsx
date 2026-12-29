type Scene = "welcome" | "signin" | "form" | "calendar" | "committees" | "review";

/**
 * A small decorative scene, drawn only from official ScottyLabs artwork.
 *
 * The Scotty is from the Core Assets Figma file. The code symbols, the team
 * mark and the three gradient colors are from scottylabs.org. The remaining
 * icons are Lucide, the icon set in the ScottyLabs UI Kit. Replace a scene with
 * something from those sources, not with a generated illustration.
 */
export function RecruitArt({
  scene,
  className = "mx-auto w-full max-w-md",
}: {
  scene: Scene;
  className?: string;
}) {
  return (
    <img src={`/art/${scene}.svg`} width="172" height="148" alt="" className={`art ${className}`} />
  );
}
