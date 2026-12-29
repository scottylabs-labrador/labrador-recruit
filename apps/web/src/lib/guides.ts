/**
 * The help pages: one guide for each role, in the words the site itself uses.
 *
 * This is the only copy. `docs/running-a-cycle.md` points here and keeps just
 * what somebody running the servers needs. When a button or a rule changes,
 * change its sentence here too. `tests/help.test.tsx` checks that every place a
 * guide sends somebody exists.
 */

export type GuideLink =
  | "/recruit"
  | "/app/dashboard"
  | "/app/submissions"
  | "/review"
  | "/admin"
  | "/admin/setup"
  | "/admin/test-cycle";

export interface Guide {
  slug: string;
  name: string;
  /** Finishes "This is you if…". */
  you: string;
  intro: string;
  can: string[];
  cannot: string[];
  steps: { title: string; text: string; link?: { to: GuideLink; label: string } }[];
  faq: { question: string; answer: string }[];
}

export const GUIDES: Guide[] = [
  {
    slug: "applicant",
    name: "Applicant",
    you: "you want to join ScottyLabs.",
    intro:
      "You fill in one application and send it to as many committees as the cycle allows. It saves as you type, so you don’t have to finish in one sitting.",
    can: [
      "Apply, and change your answers until the deadline",
      "Withdraw from a committee until results are out",
      "See your results as soon as they’re released",
    ],
    cannot: ["See your scores, or who read your application"],
    steps: [
      {
        title: "Sign in",
        text: "Use your Andrew ID. There’s no account to make.",
        link: { to: "/recruit", label: "See who’s recruiting" },
      },
      {
        title: "Answer the shared questions",
        text: "You answer these once, and every committee you pick gets them.",
      },
      {
        title: "Pick your committees",
        text: "Each one has a few questions of its own. If you’re asked to, put them in order with your favorite first. Directors can see that order.",
      },
      {
        title: "Check it and submit",
        text: "Open “Review & submit”, read it all through, then send everything together. A draft you don’t submit is never read.",
      },
      {
        title: "Come back for your results",
        text: "Every committee’s results come out at the same time, on your dashboard. We don’t send emails yet, so check back.",
        link: { to: "/app/dashboard", label: "Open your dashboard" },
      },
    ],
    faq: [
      {
        question: "Can I change my answers after I submit?",
        answer:
          "Yes, until the deadline, or until a committee starts reviewing it if that’s sooner. Open “History”, choose the application and edit it. If you change the shared answers, every committee you applied to gets the new ones.",
      },
      {
        question: "Can I change my mind about a committee?",
        answer:
          "Yes. Choose “Withdraw” beside it on your dashboard. You can’t undo that, and your other applications aren’t affected.",
      },
      {
        question: "Who reads my application?",
        answer:
          "The directors of the committees you applied to, the reviewers they choose, and the Director of ScottyLabs. Reviewers don’t see your name unless you write it in an answer.",
      },
      {
        question: "Does AI read or score it?",
        answer:
          "No. People read every application and people make every decision. No score accepts or rejects anyone by itself.",
      },
      {
        question: "What files can I upload?",
        answer: "A PDF, PNG or JPEG, up to 10 MB each.",
      },
      {
        question: "What if I miss the deadline?",
        answer:
          "Nobody sees a draft you didn’t send. If something went wrong, email hello@scottylabs.org and tell us what happened.",
      },
    ],
  },
  {
    slug: "reviewer",
    name: "Reviewer",
    you: "a committee director asked you to read applications.",
    intro:
      "You read the applications you’ve been given and score each one on your own. The committee’s director compares everyone’s scores and makes the decision.",
    can: [
      "Read and score the applications you’ve been given",
      "Stop partway through and finish later",
    ],
    cannot: [
      "See any other applications",
      "See applicants’ names, unless they wrote them in an answer",
      "See what other reviewers thought",
    ],
    steps: [
      {
        title: "Sign in to Recruit once",
        text: "A director can’t add you until you have.",
      },
      {
        title: "Open “My reviews”",
        text: "Everything you’ve been given is there, with what’s left at the top.",
        link: { to: "/review", label: "Open your reviews" },
      },
      {
        title: "Read the whole application first",
        text: "Their answers are on the page, and your scores go beside them.",
      },
      {
        title: "Score each part",
        text: "Every part has a note on what to look for. Then give a recommendation, say how sure you are, and add comments if they’d help the director.",
      },
      {
        title: "Submit it",
        text: "Your work saves as you go, but the director only counts reviews you’ve submitted.",
      },
    ],
    faq: [
      {
        question: "Why is my list empty?",
        answer:
          "Nobody has given you an application yet, or you’re looking at another cycle. Check the cycle at the top of the page, then ask the director who invited you.",
      },
      {
        question: "Why can’t I score yet?",
        answer:
          "You can read early, but scoring starts when the Director of ScottyLabs starts reviews for the whole cycle.",
      },
      {
        question: "Can I change a review after submitting it?",
        answer:
          "Only if the cycle has a review deadline, and only until then. If it does, you’ll see “Edit review” and the date. If not, submitting is final.",
      },
      {
        question: "Who can read my comments?",
        answer:
          "That committee’s director and the Director of ScottyLabs. Applicants and other reviewers never can.",
      },
      {
        question: "What if I know the applicant?",
        answer:
          "Don’t score it. Tell the committee’s director, so they can ask someone else to read it.",
      },
      {
        question: "Can I use ChatGPT or another AI tool to help?",
        answer:
          "No. We promise applicants that people read and score their work. Please don’t paste an application into anything else either, because it’s private.",
      },
      {
        question: "I’m on the Senior Advisory Board. What’s different?",
        answer:
          "You choose what to read. “My reviews” lists the applications for the committees the board reads, and we keep a record of each one you open.",
      },
    ],
  },
  {
    slug: "committee-director",
    name: "Committee director",
    you: "you lead a committee and choose who joins it.",
    intro:
      "You write your committee’s questions, choose who reads the applications, and decide who gets in. Everything for your committee is on one card under “Committees”.",
    can: [
      "Write and publish your committee’s questions and rubric",
      "Read every application to your committee, with names",
      "Choose reviewers and see every score",
      "Accept, waitlist or reject anyone who applied to you",
    ],
    cannot: [
      "Read another committee’s applications",
      "Send out results, which happens for every committee at once",
      "Choose another director",
    ],
    steps: [
      {
        title: "Write your questions",
        text: "Choose “Write questions” on your committee’s card. Add as many as you like, of any type, and use “Preview” to see what applicants will. Then choose “Publish this version”.",
        link: { to: "/admin", label: "Open Committees" },
      },
      {
        title: "Make your rubric",
        text: "List what reviewers should score, such as “Curiosity” or “Teamwork”, with a note on what a good answer looks like. Publish it before applications open. After that it can’t change.",
      },
      {
        title: "Choose who reads",
        text: "Once people have applied, choose “Open applications”, then “Assign reviewers”. Say how many people should read each one and enter their Andrew IDs. You’ll see the plan before anything is given out.",
      },
      {
        title: "Watch the reviews come in",
        text: "The table shows how many reviews each application has. The ranking puts the highest average score first.",
      },
      {
        title: "Make your decisions",
        text: "During reviews, choose Accept, Waitlist or Reject for each person. Applicants see nothing until the Director of ScottyLabs sends out everyone’s results.",
      },
    ],
    faq: [
      {
        question: "Can I accept someone with a low score, or with no reviews?",
        answer:
          "Yes, anyone who applied to you. The ranking is only there to help you compare. It never accepts or rejects anyone.",
      },
      {
        question: "Can I change a decision?",
        answer: "Yes, as often as you like until results go out. “Undo” clears it.",
      },
      {
        question: "What does “Accepted by Design” beside a name mean?",
        answer:
          "Another committee has accepted that person too. You only ever see acceptances, never that someone was turned down.",
      },
      {
        question: "Why can’t I add a reviewer?",
        answer:
          "They have to sign in to Recruit once first, and your rubric has to be published. Check the spelling of their Andrew ID too.",
      },
      {
        question: "Can two people review separately without seeing each other’s scores?",
        answer:
          "Yes, that’s how it always works. Set “People who read each application” to 2. You can also mix groups, such as one returning member and one new one, or keep two people off the same application.",
      },
      {
        question: "Can I change my questions after publishing them?",
        answer:
          "Yes, by publishing a new version. Anyone who already answered keeps the questions they saw, so try to finish before applications open.",
      },
      {
        question: "Can I change the shared questions?",
        answer:
          "You can edit the draft, and the Director of ScottyLabs publishes it. They lock when applications open.",
      },
    ],
  },
  {
    slug: "director-of-scottylabs",
    name: "Director of ScottyLabs",
    you: "you run recruiting for all of ScottyLabs.",
    intro:
      "You start each cycle, choose its directors, open and close applications, and send out the results. The Setup page walks you through it in order.",
    can: [
      "Set up cycles, committees and directors",
      "Publish the shared questions",
      "Read every committee’s applications, reviews and decisions",
      "Send out results",
      "Give and end developer access",
    ],
    cannot: [
      "Change someone else’s review or an applicant’s answers",
      "Make a committee’s decisions, unless you’re also its director",
    ],
    steps: [
      {
        title: "Start a cycle",
        text: "On the Setup page, choose “Start a new cycle” and give it a semester and dates. Students can’t see it yet.",
        link: { to: "/admin/setup", label: "Open Setup" },
      },
      {
        title: "Choose committees and directors",
        text: "Tick the committees taking part, then choose who directs each one. Each director has to sign in to Recruit once before you can choose them.",
      },
      {
        title: "Publish the shared questions",
        text: "Every applicant answers these. You’ll start with two examples to edit. They lock when applications open.",
        link: { to: "/admin", label: "Open Committees" },
      },
      {
        title: "Check every committee is ready",
        text: "Each one needs published questions and a rubric. The site won’t let you go on without the rubrics.",
      },
      {
        title: "Schedule it, then open applications",
        text: "Choose “Schedule it” on the Setup page. On the day, open each committee, then choose “Open applications”.",
      },
      {
        title: "Close applications, then start reviews",
        text: "Applications stop by themselves at the closing date, but you still press both buttons. Directors can make decisions once reviews have started.",
      },
      {
        title: "Send out results",
        text: "When every committee has decided, open the cycle under “Committees” and choose “Send out results”. Every applicant sees theirs at once, and you can’t take it back.",
      },
    ],
    faq: [
      {
        question: "Can a cycle start on a date that’s already passed?",
        answer:
          "Yes. Nothing opens until you press the button. Only the closing date has to be in the future.",
      },
      {
        question: "Can I delete a cycle?",
        answer:
          "Yes, if no student has started applying. The button is at the bottom of the Setup page and shows what goes with it. Otherwise you can archive the cycle once results are out.",
      },
      {
        question: "Why can’t I open or schedule something?",
        answer:
          "The message says what’s missing. It’s usually a rubric or questions that aren’t published, or a date that hasn’t come yet.",
      },
      {
        question: "Can I reopen applications after closing them?",
        answer: "No, so check with the committees first.",
      },
      {
        question: "How do I add or remove a developer?",
        answer:
          "Under “Developer access” on the Setup page. They have to have signed in once. Access ends by itself on the date you pick, six months away at most, and you can end it sooner.",
      },
      {
        question: "Can a developer help with a real committee’s applications?",
        answer:
          "Only if you let them. Under “Developer access” you can make a developer a director of one committee for up to three days. We keep a record of it, and it ends by itself.",
      },
      {
        question: "How does the next Director take over?",
        answer:
          "Add them to the Exec section under “Leadership and saved directors” on the Setup page, then choose them there. There’s only ever one, so your own access ends when theirs starts.",
      },
    ],
  },
  {
    slug: "developer",
    name: "Developer",
    you: "you work on this site.",
    intro:
      "You can change the settings of any cycle and try the whole site in a test cycle full of made-up people. You can’t see real applications, and your access ends on a set date.",
    can: [
      "Change cycles, committees, questions, rubrics and how reviews are matched",
      "Use the test cycle as any role, on any date",
    ],
    cannot: [
      "Read real applications, reviews or decisions",
      "Publish questions in a real cycle",
      "Give anyone access",
    ],
    steps: [
      {
        title: "Get access",
        text: "Sign in to Recruit once, then ask the Director of ScottyLabs to add you.",
      },
      {
        title: "Make the test cycle",
        text: "Pick where it should start: before applications open, while they’re open, or during reviews. It fills itself with committees, reviewers and applicants.",
        link: { to: "/admin/test-cycle", label: "Open the test cycle" },
      },
      {
        title: "See it as someone else",
        text: "Pick a role and the site shows you exactly what they’d see. A yellow bar at the top reminds you, and “Stop” takes you back.",
      },
      {
        title: "Change the date",
        text: "Jump to just before the deadline, or past it, to see what opens and closes. Real cycles always use the real date.",
      },
      {
        title: "Start over whenever you like",
        text: "This throws away everything in the test cycle and makes a fresh one. Every developer shares it, so check nobody else is using it.",
      },
    ],
    faq: [
      {
        question: "Can I break anything real from the test cycle?",
        answer:
          "No. Its people, answers and committees are all separate, and nothing in it can reach a real applicant.",
      },
      {
        question: "I changed the date, but applications are still open. Why?",
        answer:
          "A person still moves a cycle to its next step, just as in a real one. Use the button under “Move it along”.",
      },
      {
        question: "Why have my own committees disappeared?",
        answer:
          "You’re seeing the test cycle as someone else, which pauses your own access. Choose “Stop” in the yellow bar.",
      },
      {
        question: "Why can’t I publish questions?",
        answer:
          "Applicants answer whatever is published, and that can’t be taken back, so a director does it. You can publish in the test cycle.",
      },
      {
        question: "Something is broken in a real application. What can I do?",
        answer:
          "Ask the Director of ScottyLabs. They can make you a director of that one committee for up to three days.",
      },
      {
        question: "My access ended. What now?",
        answer: "It ends by itself on its date. The Director of ScottyLabs can add you again.",
      },
    ],
  },
];

/** The guide to suggest first. A guess to save a click, and every guide stays open to everyone. */
export function guideFor(
  me:
    | {
        staff: boolean;
        adminSetup: boolean;
        boardReviewer?: boolean;
        reviewerOnly?: boolean;
        scottyLabsDirector?: boolean;
        developerUntil?: string;
        canAssignDirectors: boolean;
      }
    | undefined,
): string {
  if (!me) return "applicant";
  if (me.scottyLabsDirector) return "director-of-scottylabs";
  if (me.developerUntil) return "developer";
  if (me.canAssignDirectors) return "director-of-scottylabs";
  if (me.reviewerOnly || (me.boardReviewer && !me.staff)) return "reviewer";
  if (me.staff) return "committee-director";
  return "applicant";
}
