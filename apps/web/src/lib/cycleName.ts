/** The hidden id the server stores for a cycle, made from its name. */
export function cycleSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * A name no existing cycle uses.
 *
 * Compared by slug, because that is what has to be unique: "Spring 2027 round 2"
 * and "Spring 2027 (round 2)" would clash even though they read differently.
 */
export function freeCycleName(base: string, existing: readonly { slug: string }[]): string {
  const taken = new Set(existing.map((cycle) => cycle.slug));
  let name = base;
  for (let round = 2; taken.has(cycleSlug(name)); round += 1) name = `${base} (round ${round})`;
  return name;
}
