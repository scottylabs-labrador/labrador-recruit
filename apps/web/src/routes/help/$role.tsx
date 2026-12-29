import { createFileRoute, Link } from "@tanstack/react-router";

import { GUIDES } from "@/lib/guides.ts";

export const Route = createFileRoute("/help/$role")({ component: GuidePage });

const link = "font-medium text-primary underline underline-offset-4";

function GuidePage() {
  const { role } = Route.useParams();
  const guide = GUIDES.find((entry) => entry.slug === role);
  if (!guide) {
    return (
      <div className="mx-auto w-full max-w-[820px] px-6 py-10">
        <h1 className="text-2xl font-semibold">We don’t have that guide</h1>
        <p className="mt-3">
          <Link to="/help" className={link}>
            See all the guides
          </Link>
        </p>
      </div>
    );
  }
  return (
    <div className="mx-auto w-full max-w-[820px] px-6 py-10">
      <Link to="/help" className={link}>
        All guides
      </Link>
      <h1 className="mt-3 text-4xl tracking-tight">{guide.name} guide</h1>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">{guide.intro}</p>
      <nav aria-label="On this page" className="mt-5">
        <ul className="flex flex-wrap gap-2 text-sm">
          {[
            ["access", "What you can do"],
            ["steps", "Step by step"],
            ["questions", "Questions"],
          ].map(([id, name]) => (
            <li key={id}>
              <a
                href={"#" + id}
                className="inline-block rounded-full border bg-card px-3 py-1.5 font-medium hover:border-primary"
              >
                {name}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <section id="access" aria-label="What you can do" className="mt-8 scroll-mt-24">
        <div className="grid gap-4 sm:grid-cols-2">
          {[
            { title: "You can", items: guide.can },
            { title: "You can’t", items: guide.cannot },
          ].map(({ title, items }) => (
            <div key={title} className="rounded-2xl border bg-card p-5">
              <h2 className="font-semibold">{title}</h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 leading-7">
                {items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section id="steps" aria-labelledby="steps-title" className="mt-10 scroll-mt-24">
        <h2 id="steps-title" className="text-2xl font-semibold">
          Step by step
        </h2>
        <ol className="mt-4 grid gap-3">
          {guide.steps.map((step, index) => (
            <li key={step.title} className="flex gap-4 rounded-2xl border bg-card p-5">
              <span
                aria-hidden="true"
                className="grid size-8 shrink-0 place-items-center rounded-full bg-accent font-semibold text-primary"
              >
                {index + 1}
              </span>
              <div>
                <h3 className="pt-0.5 text-lg font-semibold">{step.title}</h3>
                <p className="mt-1 leading-7 text-muted-foreground">{step.text}</p>
                {step.link ? (
                  <Link to={step.link.to} className={`mt-2 inline-block ${link}`}>
                    {step.link.label}
                  </Link>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section id="questions" aria-labelledby="questions-title" className="mt-10 scroll-mt-24">
        <h2 id="questions-title" className="text-2xl font-semibold">
          Questions
        </h2>
        <div className="answers mt-4">
          {guide.faq.map((entry) => (
            <details key={entry.question}>
              <summary>{entry.question}</summary>
              <p className="mt-2 leading-7 text-muted-foreground">{entry.answer}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
