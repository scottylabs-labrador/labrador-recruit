/**
 * Invented people and questions, shared by the development seed and the test
 * cycle (ADR 0014).
 *
 * **Never put real applicant data in this file** — `docs/product-rules.md`
 * section 6.
 */

/**
 * The applicant personas.
 *
 * Twelve, so the statuses below spread across them without two screens
 * fighting over one row. They are otherwise interchangeable by design — an
 * applicant's *situation* comes from `APPLICATION_STATUSES`, not from who they
 * are, which is the whole point of a platform that does not treat applicants
 * differently.
 *
 * The ones worth knowing by name:
 *
 * - `aquinn` — first in the list, so the first status in
 *   `APPLICATION_STATUSES` is theirs: a **draft**. Use them for anything about
 *   an unfinished application.
 * - `bmorales` — the second, and therefore **submitted**. The applicant to use
 *   when you need somebody whose answers are locked.
 * - `gadeyemi` — lands on **withdrawn**, which is the state most code forgets.
 *
 * Every name and every essay here is invented. **Never put real applicant data
 * in this file** — `docs/product-rules.md` section 6.
 */
export const APPLICANTS = [
  { id: "aquinn", name: "Avery Quinn", major: "Computer Science", year: 2029 },
  { id: "bmorales", name: "Blair Morales", major: "Design", year: 2028 },
  { id: "cokonkwo", name: "Chidi Okonkwo", major: "Information Systems", year: 2029 },
  { id: "dlindqvist", name: "Dag Lindqvist", major: "Statistics", year: 2027 },
  { id: "efitzgerald", name: "Eilish Fitzgerald", major: "Computer Science", year: 2030 },
  { id: "fnakamura", name: "Fumiko Nakamura", major: "Human-Computer Interaction", year: 2028 },
  { id: "gadeyemi", name: "Gbemi Adeyemi", major: "Electrical Engineering", year: 2029 },
  { id: "hpetrov", name: "Hana Petrov", major: "Mathematics", year: 2027 },
  { id: "ireyes", name: "Ines Reyes", major: "Design", year: 2030 },
  { id: "jsvensson", name: "Johan Svensson", major: "Computer Science", year: 2028 },
  { id: "kbanerjee", name: "Kiran Banerjee", major: "Business Administration", year: 2029 },
  { id: "lmwangi", name: "Lydia Mwangi", major: "Computer Science", year: 2028 },
];

export const COMMON_QUESTIONS = [
  {
    questionKey: "full-name",
    type: "short_text" as const,
    label: "Full name",
    required: true,
  },
  {
    questionKey: "major",
    type: "short_text" as const,
    label: "What is your major?",
    required: true,
  },
  {
    questionKey: "graduation-year",
    type: "number" as const,
    label: "Expected graduation year",
    required: true,
  },
  {
    questionKey: "interest-area",
    type: "single_select" as const,
    label: "Which area interests you most?",
    required: true,
    configJson: {
      choices: ["Software", "Design", "AI / Machine Learning", "Operations"],
    },
  },
  {
    questionKey: "ai-project",
    type: "long_text" as const,
    label: "Describe an AI-related project you have worked on.",
    required: true,
    /**
     * The conditional question the renderer and the evaluator develop against.
     *
     * Structured data, never code. It references `interest-area`, which sits
     * earlier in position order — a forward reference could not be resolved in
     * the single pass the evaluator makes, and is refused at publish time.
     */
    visibilityRuleJson: {
      equals: { questionKey: "interest-area", value: "AI / Machine Learning" },
    },
  },
  {
    questionKey: "motivation",
    type: "long_text" as const,
    label: "Why do you want to join ScottyLabs?",
    required: true,
  },
  {
    questionKey: "github",
    type: "url" as const,
    label: "GitHub profile, if you have one",
    required: false,
  },
];

export const CRITERIA = [
  { name: "Motivation", position: 1 },
  { name: "Relevant Experience", position: 2 },
  { name: "Interest in Committee", position: 3 },
  { name: "Collaboration", position: 4 },
];
