/**
 * The negative-case matrix of `docs/authorization.md` section 9, over HTTP.
 *
 * Every adversary against every staff route that exists, through the real
 * stack: a signed token, the real controllers, the real resolver, the real
 * migrations. The SQL-level suites prove the predicates; this proves nothing
 * between the request and the predicate lets anybody round them.
 *
 * The staff routes today are form authoring (#17). As #24, #26 and #27 add
 * routes, each gets a row in `ROUTES` — that is the whole cost of putting a new
 * route under the matrix, and a route not in it is a route nobody proved.
 *
 * **404, not 403, for every adversary here.** Section 9 says "403 on write",
 * but every adversary below is somebody the form is *invisible* to, and an
 * invisible row is 404 on any verb (section 3) — a 403 would confirm the form
 * exists. 403 is for a caller who can see a row and may not change it.
 */
import {
  form,
  permissionGrant,
  recruitmentCycle,
  recruitmentOpening,
  team,
  user,
} from "@recruit/db/schema";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";

import { app } from "../src/app.ts";
import { type Adversary, seedAdversaries, seedStaff } from "./fixtures.ts";
import { testDb } from "./harness.ts";

const now = new Date();
const past = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

let cycleId: string;
let otherCycleId: string;
let labradorForm: string;
let labradorOpeningId: string;
let designOpeningId: string;
let otherCycleOpeningId: string;
let headers: Record<Adversary, Record<string, string>>;
let orgAdminHeaders: Record<string, string>;

beforeEach(async () => {
  await testDb.insert(user).values({
    id: "dchen",
    name: "Dana Chen",
    email: "dchen@andrew.cmu.edu",
    createdAt: now,
    updatedAt: now,
  });

  const cycles = await testDb
    .insert(recruitmentCycle)
    .values([
      {
        slug: "spring-2027",
        name: "Spring 2027",
        status: "open" as const,
        opensAt: past,
        closesAt: future,
        createdBy: "dchen",
        createdAt: now,
        updatedAt: now,
      },
      {
        slug: "fall-2026",
        name: "Fall 2026",
        status: "archived" as const,
        createdBy: "dchen",
        createdAt: now,
        updatedAt: now,
      },
    ])
    .returning({ id: recruitmentCycle.id, slug: recruitmentCycle.slug });
  cycleId = cycles.find((row) => row.slug === "spring-2027")!.id;
  otherCycleId = cycles.find((row) => row.slug === "fall-2026")!.id;

  const teams = await testDb
    .insert(team)
    .values([
      { slug: "labrador", name: "Labrador", createdAt: now, updatedAt: now },
      { slug: "design", name: "Design", createdAt: now, updatedAt: now },
    ])
    .returning({ id: team.id, slug: team.slug });
  const labradorId = teams.find((row) => row.slug === "labrador")!.id;
  const designId = teams.find((row) => row.slug === "design")!.id;

  const [opening] = await testDb
    .insert(recruitmentOpening)
    .values({
      cycleId,
      teamId: labradorId,
      status: "open",
      opensAt: past,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: recruitmentOpening.id });
  labradorOpeningId = opening!.id;
  const [designOpening] = await testDb
    .insert(recruitmentOpening)
    .values({
      cycleId,
      teamId: designId,
      status: "open",
      opensAt: past,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: recruitmentOpening.id });
  designOpeningId = designOpening!.id;
  const [otherCycleOpening] = await testDb
    .insert(recruitmentOpening)
    .values({
      cycleId: otherCycleId,
      teamId: labradorId,
      status: "closed",
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: recruitmentOpening.id });
  otherCycleOpeningId = otherCycleOpening!.id;
  const [committee] = await testDb
    .insert(form)
    .values({
      cycleId,
      teamId: labradorId,
      openingId: opening!.id,
      kind: "committee",
      title: "Labrador application",
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: form.id });
  labradorForm = committee!.id;

  headers = await seedAdversaries({
    teamId: labradorId,
    otherTeamId: designId,
    cycleId,
    otherCycleId,
  });
  orgAdminHeaders = (await seedStaff("adv-orgadmin", { role: "org_admin", cycleId })).headers;
});

const QUESTION = { questionKey: "major", type: "short_text", label: "Your major", required: true };

/** Every staff route on a Labrador row, as one request each. */
const ROUTES: Record<string, (h: Record<string, string>) => request.Test> = {
  "create a committee form": (h) =>
    request(app).post(`/v1/cycles/${cycleId}/forms`).set(h).send({ openingId: labradorOpeningId }),
  "read the draft": (h) => request(app).get(`/v1/forms/${labradorForm}/draft`).set(h),
  "rename the form": (h) =>
    request(app).patch(`/v1/forms/${labradorForm}/draft`).set(h).send({ title: "Renamed" }),
  "add a question": (h) =>
    request(app).post(`/v1/forms/${labradorForm}/questions`).set(h).send(QUESTION),
  "reorder questions": (h) =>
    request(app).post(`/v1/forms/${labradorForm}/reorder`).set(h).send({ questionIds: [] }),
  publish: (h) => request(app).post(`/v1/forms/${labradorForm}/publish`).set(h).send({}),
};

const INVISIBLE: Adversary[] = [
  "applicant",
  "keycloakAdmin",
  "otherTeam",
  "otherCycle",
  "reviewer",
  "revoked",
  "expired",
];

describe.each(Object.entries(ROUTES))("%s", (_name, send) => {
  it("is 401 to an unauthenticated caller", async () => {
    expect((await send(headers.unauthenticated)).status).toBe(401);
  });

  it.each(INVISIBLE)("is 404 to %s", async (who) => {
    expect((await send(headers[who])).status).toBe(404);
  });
});

describe("listing a cycle's forms", () => {
  async function list(who: Adversary) {
    return await request(app).get(`/v1/cycles/${cycleId}/forms`).set(headers[who]);
  }

  it("is 401 to an unauthenticated caller", async () => {
    expect((await list("unauthenticated")).status).toBe(401);
  });

  it.each(INVISIBLE)("never lists the Labrador form to %s", async (who) => {
    const res = await list(who);

    // A list is filtered rather than refused, so the signal is absence.
    expect(res.status).toBe(200);
    expect(res.body.map((row: { formId: string }) => row.formId)).not.toContain(labradorForm);
  });

  it("lists it to the director", async () => {
    const res = await list("director");

    expect(res.body.map((row: { formId: string }) => row.formId)).toContain(labradorForm);
  });
});

describe("creating forms", () => {
  it("refuses form creation even for the assigned director of an archived cycle", async () => {
    await request(app)
      .post(`/v1/cycles/${otherCycleId}/forms`)
      .set(headers.otherCycle)
      .send({ openingId: otherCycleOpeningId })
      .expect(422);
  });
  it("derives the team from an opening and allows its director to create a form", async () => {
    await testDb
      .update(recruitmentCycle)
      .set({ status: "draft" })
      .where(eq(recruitmentCycle.id, otherCycleId));
    const res = await request(app)
      .post(`/v1/cycles/${otherCycleId}/forms`)
      .set(headers.otherCycle)
      .send({ openingId: otherCycleOpeningId });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      kind: "committee",
      teamId: expect.any(String),
      openingId: otherCycleOpeningId,
    });
  });

  it("does not let a director create a form for another team's opening", async () => {
    await request(app)
      .post(`/v1/cycles/${cycleId}/forms`)
      .set(headers.director)
      .send({ openingId: designOpeningId, teamId: "forged-team-id" })
      .expect(422);
    const res = await request(app)
      .post(`/v1/cycles/${cycleId}/forms`)
      .set(headers.director)
      .send({ openingId: designOpeningId });

    expect(res.status).toBe(404);
  });

  it("rejects an opening that belongs to a different cycle", async () => {
    const res = await request(app)
      .post(`/v1/cycles/${cycleId}/forms`)
      .set(headers.director)
      .send({ openingId: otherCycleOpeningId });

    expect(res.status).toBe(404);
  });

  it("prevents creating shared questions once recruitment is open", async () => {
    await request(app)
      .post(`/v1/cycles/${cycleId}/forms`)
      .set(orgAdminHeaders)
      .send({ useTemplate: true })
      .expect(409);
  });

  it("lets only an org admin create the common form before opening", async () => {
    await testDb
      .update(recruitmentCycle)
      .set({ status: "draft" })
      .where(eq(recruitmentCycle.id, cycleId));
    const forbidden = await request(app)
      .post(`/v1/cycles/${cycleId}/forms`)
      .set(headers.director)
      .send({});
    const created = await request(app)
      .post(`/v1/cycles/${cycleId}/forms`)
      .set(orgAdminHeaders)
      .send({});

    expect(forbidden.status).toBe(404);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ kind: "common", teamId: null, openingId: null });
  });
});

describe("the correct grant", () => {
  it("reads, edits, and publishes", async () => {
    // The one row that should succeed — without it every 404 above could be
    // a route that 404s for everybody.
    expect((await ROUTES["read the draft"]!(headers.director)).status).toBe(200);
    expect((await ROUTES["rename the form"]!(headers.director)).status).toBe(200);
    expect((await ROUTES["add a question"]!(headers.director)).status).toBe(201);
    expect((await ROUTES["publish"]!(headers.director)).status).toBe(200);
  });

  it("stops working on the very next request after revocation", async () => {
    expect((await ROUTES["read the draft"]!(headers.director)).status).toBe(200);

    await testDb
      .update(permissionGrant)
      .set({ revokedAt: new Date(Date.now() - 1000) })
      .where(eq(permissionGrant.userId, "adv-director"));

    // No cache, no session-embedded role list: there is no window.
    expect((await ROUTES["read the draft"]!(headers.director)).status).toBe(404);
  });
});
