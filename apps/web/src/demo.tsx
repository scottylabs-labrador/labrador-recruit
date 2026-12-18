import { useState } from "react";
import { createRoot } from "react-dom/client";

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
    "Create the cycle, publish shared questions and appoint team directors.",
    "calendar",
  ],
  lead: [
    "Director of Labrador",
    "Miriam Okafor",
    "Labrador workspace",
    "Manage Labrador questions and applicants for this cycle only.",
    "makers",
  ],
  student: [
    "Student",
    "Alex Quinn",
    "My application",
    "Answer the shared questions once. Submit separately to each team you choose.",
    "workbench",
  ],
  reviewer: [
    "Reviewer",
    "Layla Haddad",
    "Your reviews",
    "Only assigned applications appear here. Peer reviews stay hidden until you submit.",
    "mail",
  ],
} as const;
type Role = keyof typeof profiles;
const stages = [
  "Set up the cycle",
  "Publish team questions",
  "Submit an application",
  "Assign a reviewer",
  "Score the application",
  "Review complete",
];
const order: Role[] = ["admin", "lead", "student", "lead", "reviewer", "reviewer"];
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
      "makers",
    ] as const,
  };
  const waiting = step === 1 && !directors.length;
  const [cycle, setCycle] = useState("Spring 2027");
  const [shared, setShared] = useState("What would you like to learn at ScottyLabs?");
  const [question, setQuestion] = useState("What campus tool would you build with Labrador?");
  const [intro, setIntro] = useState("I want to learn how to ship accessible apps with a team.");
  const [answer, setAnswer] = useState(
    "I would build a study room finder that shows quiet spaces near my next class.",
  );
  const [rubrics, setRubrics] = useState<Record<string, { name: string; weight: number }[]>>({});
  const defaultRows = [
    { name: "Team fit", weight: 1 },
    { name: "Project idea", weight: 1 },
  ];
  const rubric = rubrics[team] ?? defaultRows;
  const [fit, setFit] = useState("4");
  const [ideas, setIdeas] = useState("5");
  const [recommendation, setRec] = useState("Yes");
  const [confidence, setConfidence] = useState("High");
  const [notes, setNotes] = useState("Clear campus use case and a practical first version.");
  const [label, name, heading, description, art] = people[role];
  const done = step === 5;
  const score = Number(
    (
      rubric.reduce((sum, row, i) => sum + row.weight * Number(i === 0 ? fit : ideas), 0) /
      rubric.reduce((sum, row) => sum + row.weight, 0)
    ).toFixed(3),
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
          <img src="/scottylabs.webp" className="w-32 mix-blend-multiply" alt="ScottyLabs" />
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
              className="rounded-xl border bg-card p-3 text-left text-sm transition-colors aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-white sm:p-4"
            >
              <strong className="block">{people[id][0]}</strong>
              {people[id][1]}
            </button>
          ))}
        </nav>
        <div className="workspace-intro py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">
              {name} / {label}
            </p>
            <h1 className="my-3 text-4xl sm:text-5xl">{heading}</h1>
            <p className="max-w-[52ch] leading-6 text-muted-foreground">{description}</p>
          </div>
          <img
            src={"/" + art + ".webp"}
            width="800"
            height="600"
            alt=""
            className="max-h-40 rounded-xl object-contain"
          />
        </div>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-accent px-5 py-4">
          <div role="status">
            <span className="mr-3 font-mono text-xs text-primary">
              {done ? "Done" : step + 1 + " / 5"}
            </span>
            <strong>{waiting ? "Assign a team director" : stages[step]}</strong>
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
                  <h2 className={title}>Assign a team director</h2>
                  <p className="text-sm text-muted-foreground">
                    {step === 0 ? "Create the sample cycle to enable assignments. " : ""}The
                    walkthrough follows the first team you assign.
                  </p>
                  <fieldset disabled={step === 0} className="grid gap-3 sm:grid-cols-2">
                    <label className={field}>
                      Team
                      <Select
                        aria-label="Team"
                        value={pickedTeam}
                        onChange={(e) => setPickedTeam(e.target.value)}
                      >
                        <option value="">Choose a team</option>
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
                  <ul aria-label="Team directors" aria-live="polite" className="divide-y">
                    {directors.map((d) => (
                      <li key={d.team} className="flex flex-wrap justify-between gap-2 py-3">
                        <strong>{d.team}</strong>
                        <span>{d.person}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
            {role === "lead" && (
              <>
                <h2 className={title}>{team} &middot; Team form</h2>
                {step === 0 || waiting ? (
                  <p>Waiting for a director assignment.</p>
                ) : (
                  <>
                    <label className={field}>
                      Team question
                      <Textarea
                        value={question}
                        disabled={step !== 1}
                        onChange={(e) => setQuestion(e.target.value)}
                      />
                    </label>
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
                          <p>Layla Haddad &middot; {done ? "Review submitted" : "Assigned"}</p>
                        )}
                      </>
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
                      Review 01 &middot; {done ? "Submitted" : "Assigned"}
                    </h3>
                    {responses}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className={field}>
                        {rubric[0]?.name} (weight {rubric[0]?.weight})
                        <Select
                          disabled={done}
                          value={fit}
                          onChange={(e) => setFit(e.target.value)}
                        >
                          {[1, 2, 3, 4, 5].map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </Select>
                      </label>
                      <label className={field}>
                        {rubric[1]?.name} (weight {rubric[1]?.weight})
                        <Select
                          disabled={done}
                          value={ideas}
                          onChange={(e) => setIdeas(e.target.value)}
                        >
                          {[1, 2, 3, 4, 5].map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </Select>
                      </label>
                      <label className={field}>
                        Recommendation
                        <Select
                          disabled={done}
                          value={recommendation}
                          onChange={(e) => setRec(e.target.value)}
                        >
                          {["Strong yes", "Yes", "Unsure", "No", "Strong no"].map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </Select>
                      </label>
                      <label className={field}>
                        Confidence
                        <Select
                          disabled={done}
                          value={confidence}
                          onChange={(e) => setConfidence(e.target.value)}
                        >
                          {["High", "Medium", "Low"].map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </Select>
                      </label>
                    </div>
                    <label className={field}>
                      Reviewer comments
                      <Textarea
                        disabled={done}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                      />
                    </label>
                    {done ? (
                      <>
                        <h3 className={title}>Your rankings</h3>
                        <p>
                          Review 01 &middot; {score} / 5 &middot; Rank #{score >= 4 ? 1 : 2}
                        </p>
                        <p>Sample prior review &middot; 4 / 5 &middot; Rank #{score > 4 ? 2 : 1}</p>
                        <p className="text-sm">{team}, rubric v1. Tied scores share a rank.</p>
                      </>
                    ) : (
                      <Button onClick={advance}>Submit review</Button>
                    )}
                  </>
                )}
              </>
            )}

            {(role === "admin" || role === "lead") &&
              directors
                .filter((_, i) => role === "admin" || i === 0)
                .map((d) => (
                  <details key={d.team} className="border-t pt-4">
                    <summary className="font-semibold">{d.team} rubric</summary>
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
                          setRubrics({ ...rubrics, [d.team]: rows });
                      }}
                    >
                      {(rubrics[d.team] ?? defaultRows).map((row, i) => (
                        <div className="grid grid-cols-[1fr_6rem] gap-3" key={i}>
                          <label className={field}>
                            Criterion {i + 1}
                            <Input
                              required
                              name={"name" + i}
                              defaultValue={row.name}
                              disabled={step >= 4 && d.team === team}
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
                              disabled={step >= 4 && d.team === team}
                            />
                          </label>
                        </div>
                      ))}
                      <Button type="submit" disabled={step >= 4 && d.team === team}>
                        Apply rubric
                      </Button>
                      {rubrics[d.team] && (
                        <p role="status">
                          Applied to {d.team}: {rubrics[d.team]?.map((c) => c.name).join(", ")}
                        </p>
                      )}
                    </form>
                  </details>
                ))}
          </section>
          <aside className={panel}>
            <h2 className={title}>On the live site</h2>
            <p className="text-sm leading-6">
              {
                {
                  admin:
                    "Admin setup creates a draft cycle with dates, teams and openings. Find directors by full name or Andrew ID. Publish shared questions from Staff workspace. This demo combines those steps.",
                  lead: "Open your cycle in Staff workspace. Publish the team form and check that the cycle and opening are open. Use Applicants to assign each submission to a reviewer.",
                  student:
                    "Sign in with your Andrew ID. Choose committees, save drafts and review each submission. History shows your application status. Reviewer notes and scores are private.",
                  reviewer:
                    "Use Review queue to score your assigned responses. Your rankings compare your submitted reviews within one team and rubric version. A rank is not an admission decision.",
                }[role]
              }
            </p>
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
