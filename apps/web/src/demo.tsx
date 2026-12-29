import { useState } from "react";
import { createRoot } from "react-dom/client";

import { RecruitArt } from "@/components/recruit/RecruitArt.tsx";
import { ReviewDecision, ReviewScale } from "@/components/review-controls";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Select } from "@/components/ui/field";

import "./styles.css";

// Presentation only. No router, session, server client, analytics or persistence.
const demoTeams = ["Labrador", "Design", "Tech", "Events", "Outreach", "Finance", "Foundry"];
const candidates = ["Miriam Okafor", "Jun Tanaka", "Priya Varma", "Sam Lee"];
const profiles = {
  admin: [
    "Director of ScottyLabs",
    "Dana Chen",
    "Recruitment setup",
    "Create the cycle, publish shared questions and appoint committee directors.",
    "calendar",
  ],
  lead: [
    "Director of Labrador",
    "Miriam Okafor",
    "Labrador workspace",
    "Manage Labrador questions and applicants for this cycle only.",
    "committees",
  ],
  student: [
    "Student",
    "Alex Quinn",
    "My application",
    "Answer the shared questions once. Submit separately to each committee you choose.",
    "welcome",
  ],
  reviewer: [
    "Reviewer",
    "Layla Haddad",
    "Your reviews",
    "Only assigned applications appear here. Peer reviews stay private after submission.",
    "review",
  ],
} as const;
type Role = keyof typeof profiles;
const stages = [
  "Set up the cycle",
  "Publish committee questions",
  "Submit an application",
  "Assign a reviewer",
  "Score the application",
  "Rank and decide",
  "Decisions recorded",
];
const order: Role[] = ["admin", "lead", "student", "lead", "reviewer", "lead", "lead"];
/** Fictional applicants reviewed alongside Alex, so the ranking has something to order. */
const otherApplicants = [
  { name: "Riley Chen", score: 4.6, reads: 2 },
  { name: "Jordan Park", score: 3.8, reads: 2 },
  { name: "Casey Wu", score: 3.1, reads: 1 },
];
/** The same outcomes, in the same words, as the live decisions list. */
const outcomes = {
  pending: "Undecided",
  offered: "Accept",
  waitlisted: "Waitlist",
  rejected: "Reject",
} as const;
type Outcome = keyof typeof outcomes;
const panel = "space-y-4 rounded-2xl border bg-card p-5 sm:p-7";
const title = "font-serif text-2xl tracking-tight";
const field = "grid gap-2 text-sm font-medium";
function Demo() {
  const [round, setRound] = useState(0);
  return <Tour key={round} reset={() => setRound(round + 1)} />;
}
function Tour({ reset }: { reset: () => void }) {
  const [role, setRole] = useState<Role>("admin");
  const [step, setStep] = useState(0);
  const [directors, setDirectors] = useState<{ team: string; person: string }[]>([]);
  const [pickedTeam, setPickedTeam] = useState("Labrador");
  const [pickedPerson, setPickedPerson] = useState("");
  const team = directors[0]?.team ?? "Labrador";
  const people = {
    ...profiles,
    lead: [
      "Director of " + team,
      directors[0]?.person ?? "Unassigned",
      team + " workspace",
      "Manage " + team + " questions and applicants for this cycle only.",
      "committees",
    ] as const,
  };
  const waiting = step === 1 && !directors.length;
  const [cycle, setCycle] = useState("Spring 2027");
  const [shared, setShared] = useState("What would you like to learn at ScottyLabs?");
  const [question, setQuestion] = useState("What campus tool would you build with Labrador?");
  const [intro, setIntro] = useState(
    "I want to learn how to ship accessible apps with a committee.",
  );
  const [answer, setAnswer] = useState(
    "I would build a study room finder that shows quiet spaces near my next class.",
  );
  const [rubrics, setRubrics] = useState<Record<string, { name: string; weight: number }[]>>({});
  const defaultRows = [
    { name: "Committee fit", weight: 1 },
    { name: "Project idea", weight: 1 },
  ];
  const rubric = rubrics[team] ?? defaultRows;
  const [fit, setFit] = useState("4");
  const [ideas, setIdeas] = useState("5");
  const [recommendation, setRec] = useState("yes");
  const [confidence, setConfidence] = useState<"high" | "medium" | "low">("high");
  const [notes, setNotes] = useState("Clear campus use case and a practical first version.");
  const [decisions, setDecisions] = useState<Record<string, Outcome>>({});
  const [label, name, heading, description, art] = people[role];
  const reviewed = step >= 5;
  const done = step === 6;
  const score = Number(
    (
      rubric.reduce((sum, row, i) => sum + row.weight * Number(i === 0 ? fit : ideas), 0) /
      rubric.reduce((sum, row) => sum + row.weight, 0)
    ).toFixed(3),
  );
  /** The sample rubric for one committee: two criteria, each with a weight. */
  const rubricEditor = (teamName: string) => (
    <details>
      <summary className="font-semibold">{teamName} rubric</summary>
      <p className="my-3 text-sm">
        Two sample criteria, each scored from 1 to 5. Higher weights count more.
      </p>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const rows = [0, 1].map((i) => {
            const value = form.get("name" + i);
            return {
              name: typeof value === "string" ? value.trim() : "",
              weight: Number(form.get("weight" + i)),
            };
          });
          if (rows.every((row) => row.name) && rows[0]?.name !== rows[1]?.name)
            setRubrics({ ...rubrics, [teamName]: rows });
        }}
      >
        {(rubrics[teamName] ?? defaultRows).map((row, i) => (
          <div className="grid grid-cols-[1fr_6rem] gap-3" key={i}>
            <label className={field}>
              Criterion {i + 1}
              <Input
                required
                name={"name" + i}
                defaultValue={row.name}
                disabled={step >= 4 && teamName === team}
              />
            </label>
            <label className={field}>
              Weight {i + 1}
              <Input
                required
                type="number"
                min="1"
                max="100"
                name={"weight" + i}
                defaultValue={row.weight}
                disabled={step >= 4 && teamName === team}
              />
            </label>
          </div>
        ))}
        <Button type="submit" disabled={step >= 4 && teamName === team}>
          Apply rubric
        </Button>
        {rubrics[teamName] && (
          <p role="status">
            Applied to {teamName}: {rubrics[teamName]?.map((c) => c.name).join(", ")}
          </p>
        )}
      </form>
    </details>
  );
  const ranked = [{ name: "Alex Quinn", score, reads: 1 }, ...otherApplicants].sort(
    // As on the live rankings: the higher average first, then the applicant with more reviews.
    (a, b) => b.score - a.score || b.reads - a.reads,
  );
  const next = waiting ? "admin" : (order[step] ?? "admin");
  const go = (to: Role) => {
    setRole(to);
    window.scrollTo(0, 0);
  };
  const advance = () => {
    setStep(step + 1);
    window.scrollTo(0, 0);
  };
  const responses = (
    <div className="space-y-4 rounded-xl bg-background p-4 text-sm leading-6">
      <p>
        <strong className="block">{shared}</strong>
        {intro}
      </p>
      <p>
        <strong className="block">{question}</strong>
        {answer}
      </p>
    </div>
  );
  return (
    <div className="mx-auto max-w-6xl px-4 pb-12 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b py-4">
        <div className="flex items-center gap-3">
          <img src="/scottylabs.svg" width="177" height="37" className="w-32" alt="ScottyLabs" />
          <strong className="text-xs tracking-widest text-primary uppercase">Recruit demo</strong>
        </div>
        <div className="flex items-center gap-5 text-sm">
          <Button variant="outline" onClick={reset}>
            Reset demo
          </Button>
          <a href="/recruit" className="underline underline-offset-4">
            Exit demo
          </a>
        </div>
      </header>
      <main>
        <p className="my-4 text-sm text-muted-foreground">
          Practice with fictional accounts. Changes stay in this tab and disappear on refresh. Use
          sample answers only.
        </p>
        <nav aria-label="Demo accounts" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(Object.keys(people) as Role[]).map((id) => (
            <button
              type="button"
              key={id}
              aria-pressed={id === role}
              onClick={() => go(id)}
              className="rounded-xl border bg-card p-3 text-left text-sm transition-colors aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground sm:p-4"
            >
              <strong className="block">{people[id][0]}</strong>
              {people[id][1]}
            </button>
          ))}
        </nav>
        <div className="workspace-intro mt-4 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">
              {name} / {label}
            </p>
            <h1 className="my-3 text-4xl sm:text-5xl">{heading}</h1>
            <p className="max-w-[52ch] leading-6 text-muted-foreground">{description}</p>
          </div>
          <RecruitArt scene={art} className="staff-art" />
        </div>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-accent px-5 py-4">
          <div role="status">
            <span className="mr-3 font-mono text-xs text-primary">
              {done ? "Done" : step + 1 + " / 6"}
            </span>
            <strong>{waiting ? "Assign a committee director" : stages[step]}</strong>
          </div>
          {done ? (
            <Button onClick={reset}>Run again</Button>
          ) : role !== next ? (
            <Button onClick={() => go(next)}>Switch to {people[next][1]}</Button>
          ) : null}
        </div>
        <div className="grid items-start gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <section className={panel}>
            {role === "admin" && (
              <>
                <h2 className={title}>Cycle and shared form</h2>
                <label className={field}>
                  Cycle name
                  <Input
                    value={cycle}
                    disabled={step > 0}
                    onChange={(e) => setCycle(e.target.value)}
                  />
                </label>
                <label className={field}>
                  Shared question
                  <Input
                    value={shared}
                    disabled={step > 0}
                    onChange={(e) => setShared(e.target.value)}
                  />
                </label>

                {step === 0 ? (
                  <Button disabled={!cycle.trim() || !shared.trim()} onClick={() => setStep(1)}>
                    Create sample cycle
                  </Button>
                ) : (
                  <p role="status">Shared form published.</p>
                )}
                <div className="space-y-3 border-t pt-5">
                  <h2 className={title}>Assign a committee director</h2>
                  <p className="text-sm text-muted-foreground">
                    {step === 0 ? "Create the sample cycle to enable assignments. " : ""}The
                    walkthrough follows the first committee you assign.
                  </p>
                  <fieldset disabled={step === 0} className="grid gap-3 sm:grid-cols-2">
                    <label className={field}>
                      Committee
                      <Select
                        aria-label="Committee"
                        value={pickedTeam}
                        onChange={(e) => setPickedTeam(e.target.value)}
                      >
                        <option value="">Choose a committee</option>
                        {demoTeams
                          .filter((t) => !directors.some((d) => d.team === t))
                          .map((t) => (
                            <option key={t}>{t}</option>
                          ))}
                      </Select>
                    </label>
                    <label className={field}>
                      Person
                      <Select
                        aria-label="Person"
                        value={pickedPerson}
                        onChange={(e) => setPickedPerson(e.target.value)}
                      >
                        <option value="">Choose a person</option>
                        {candidates.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </Select>
                    </label>
                  </fieldset>
                  <Button
                    disabled={!step || !pickedPerson || !pickedTeam}
                    onClick={() => {
                      if (!directors.length)
                        setQuestion("What campus tool would you build with " + pickedTeam + "?");
                      setDirectors([...directors, { team: pickedTeam, person: pickedPerson }]);
                      setPickedTeam("");
                      setPickedPerson("");
                    }}
                  >
                    Assign director
                  </Button>
                  <ul aria-label="Committee directors" aria-live="polite" className="space-y-3">
                    {directors.map((d) => (
                      <li key={d.team} className="space-y-3 rounded-xl border p-4">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <strong>{d.team}</strong>
                          <span className="text-sm">Director: {d.person}</span>
                        </div>
                        {rubricEditor(d.team)}
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
            {role === "lead" && (
              <>
                <h2 className={title}>{team} &middot; Committee form</h2>
                {step === 0 || waiting ? (
                  <p>Waiting for a director assignment.</p>
                ) : (
                  <>
                    <label className={field}>
                      Committee question
                      <Textarea
                        value={question}
                        disabled={step !== 1}
                        onChange={(e) => setQuestion(e.target.value)}
                      />
                    </label>
                    <p className="text-sm text-muted-foreground">
                      The demo has one question. The live question editor adds as many as you need,
                      in ten types such as long answer, multiple choice, checkboxes and file upload.
                    </p>
                    {step === 1 ? (
                      <Button disabled={!question.trim()} onClick={advance}>
                        Publish this version
                      </Button>
                    ) : (
                      <p>Published &middot; {step < 3 ? "No submissions yet" : "1 submission"}</p>
                    )}
                    {step >= 3 && (
                      <>
                        <h3 className="font-semibold">Alex Quinn</h3>
                        {responses}
                        {step === 3 ? (
                          <>
                            <p>
                              Assign Layla Haddad to this application. Criteria:{" "}
                              {rubric.map((c) => c.name).join(", ")}.
                            </p>
                            <Button onClick={advance}>Assign reviewer</Button>
                          </>
                        ) : (
                          <p>Layla Haddad &middot; {reviewed ? "Review submitted" : "Assigned"}</p>
                        )}
                      </>
                    )}
                    {reviewed && (
                      <section aria-labelledby="demo-rankings" className="space-y-3 border-t pt-5">
                        <h3 id="demo-rankings" className="font-semibold">
                          Overall rankings
                        </h3>
                        <p className="text-sm text-muted-foreground">
                          Ordered by average review score, then by number of reviews. You decide
                          each outcome; a score never decides for you.
                        </p>
                        <ol aria-label="Overall rankings" className="divide-y">
                          {ranked.map((row, i) => (
                            <li
                              key={row.name}
                              className="flex flex-wrap items-center justify-between gap-3 py-3"
                            >
                              <span>
                                <span className="mr-2 font-mono text-xs text-primary">{i + 1}</span>
                                <strong>{row.name}</strong>
                                <span className="block text-sm text-muted-foreground">
                                  Score {row.score.toFixed(2)} &middot; {row.reads}{" "}
                                  {row.reads === 1 ? "review" : "reviews"}
                                </span>
                              </span>
                              <Select
                                aria-label={"Decision for " + row.name}
                                className="w-auto"
                                value={decisions[row.name] ?? "pending"}
                                disabled={done}
                                onChange={(e) =>
                                  setDecisions({
                                    ...decisions,
                                    [row.name]: e.target.value as Outcome,
                                  })
                                }
                              >
                                {(Object.keys(outcomes) as Outcome[]).map((o) => (
                                  <option key={o} value={o}>
                                    {outcomes[o]}
                                  </option>
                                ))}
                              </Select>
                            </li>
                          ))}
                        </ol>
                        {done ? (
                          <p role="status">
                            Decisions saved. Applicants see them only when results are released.
                          </p>
                        ) : (
                          <Button onClick={advance}>Save decisions</Button>
                        )}
                      </section>
                    )}
                  </>
                )}
              </>
            )}

            {role === "student" && (
              <>
                <h2 className={title}>{team} application</h2>
                {step < 2 ? (
                  <p>Applications are not open yet.</p>
                ) : step === 2 ? (
                  <>
                    <label className={field}>
                      {shared}
                      <Textarea value={intro} onChange={(e) => setIntro(e.target.value)} />
                    </label>
                    <label className={field}>
                      {question}
                      <Textarea value={answer} onChange={(e) => setAnswer(e.target.value)} />
                    </label>
                    <Button disabled={!intro.trim() || !answer.trim()} onClick={advance}>
                      Submit my application
                    </Button>
                  </>
                ) : (
                  <>
                    <p role="status">Submitted to {team}</p>
                    {responses}
                  </>
                )}
              </>
            )}
            {role === "reviewer" && (
              <>
                <h2 className={title}>{team} review queue</h2>
                {step < 4 ? (
                  <p>No applications assigned yet.</p>
                ) : (
                  <>
                    <h3 className="font-semibold">
                      Review 01 &middot; {reviewed ? "Submitted" : "Assigned"}
                    </h3>
                    {responses}
                    <div className="grid gap-4 sm:grid-cols-2">
                      {rubric.slice(0, 2).map((row, i) => (
                        <div key={i === 0 ? "fit" : "ideas"} className={field}>
                          <label htmlFor={"demo-score-" + i}>
                            {row.name} (weight {row.weight})
                          </label>
                          <ReviewScale
                            id={"demo-score-" + i}
                            label={"Score " + row.name}
                            value={Number(i === 0 ? fit : ideas)}
                            disabled={reviewed}
                            onPick={(n) => (i === 0 ? setFit : setIdeas)(String(n))}
                          />
                        </div>
                      ))}
                      <ReviewDecision
                        recommendation={recommendation}
                        confidence={confidence}
                        disabled={reviewed}
                        onRecommend={setRec}
                        onConfidence={setConfidence}
                      />
                    </div>
                    <label className={field}>
                      Reviewer comments
                      <Textarea
                        disabled={reviewed}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                      />
                    </label>
                    {reviewed ? (
                      <>
                        <h3 className={title}>Review submitted</h3>
                        <p>
                          {team} &middot; Your score: {score} / 5
                        </p>
                        {done ? (
                          <p>The director has recorded a decision, so this review is final.</p>
                        ) : (
                          <Button onClick={() => setStep(4)}>Edit review</Button>
                        )}
                      </>
                    ) : (
                      <Button onClick={advance}>Submit review</Button>
                    )}
                  </>
                )}
              </>
            )}

            {role === "lead" && directors[0] !== undefined && (
              <div className="border-t pt-4">{rubricEditor(directors[0].team)}</div>
            )}
          </section>
          <aside className={panel}>
            <h2 className={title}>On the live site</h2>
            <p className="text-sm leading-6">
              {
                {
                  admin:
                    "You do this on the Setup page, in four numbered steps: committees, directors, questions, then opening applications. This demo puts them together.",
                  lead: "Everything for your committee is on one card under Committees: its questions, its rubric, and its applications. Open the applications to choose reviewers, see the ranking and make decisions.",
                  student:
                    "Sign in with your Andrew ID. Your answers save as you type, and nobody reads them until you submit. Results show up on your dashboard.",
                  reviewer:
                    "Applications you’ve been given are under My reviews, with what’s left at the top. You never see other reviewers’ scores.",
                }[role]
              }
            </p>
            <a
              href="/help"
              className="inline-block text-sm font-medium text-primary underline underline-offset-4"
            >
              Read the guide for each role
            </a>
            <p className="border-t pt-4 text-sm font-semibold wrap-anywhere">
              {step === 0 ? "No cycle yet" : cycle}
            </p>
          </aside>
        </div>
      </main>
    </div>
  );
}
const root = document.getElementById("demo");
if (root) createRoot(root).render(<Demo />);
