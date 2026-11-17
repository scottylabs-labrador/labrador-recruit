/**
 * Migrations that change a table with rows already in it.
 *
 * `harness.ts` migrates an empty database, so it cannot catch the failure that
 * has already happened twice here: `drizzle-kit generate` emitted a `NOT NULL`
 * column with no backfill, which applies cleanly to an empty table and fails on
 * the first real one. This suite migrates to the state *before* a migration,
 * writes rows shaped like that schema, and then applies the rest.
 *
 * The applicant surface has shipped, so "a table with rows in it" is the
 * deployment, not an edge case.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const migrationsFolder = path.resolve(fileURLToPath(new URL("../drizzle", import.meta.url)));

/**
 * A copy of the migrations folder that stops before migration `index`.
 *
 * The drizzle migrator reads the journal to decide what exists, so a truncated
 * journal is a faithful "the database as it was deployed before this".
 */
function migrationsBefore(index: number): string {
  const folder = mkdtempSync(path.join(tmpdir(), "recruit-migrations-"));
  cpSync(migrationsFolder, folder, { recursive: true });
  const journalPath = path.join(folder, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: { idx: number }[];
  };
  journal.entries = journal.entries.filter((entry) => entry.idx < index);
  writeFileSync(journalPath, JSON.stringify(journal));
  return folder;
}

const LABRADOR = "00000000-0000-4000-8000-00000000000a";
const DESIGN = "00000000-0000-4000-8000-00000000000b";
const CYCLE = "00000000-0000-4000-8000-0000000000c1";
const LABRADOR_OPENING = "00000000-0000-4000-8000-0000000000a1";
const DESIGN_OPENING = "00000000-0000-4000-8000-0000000000b1";
const PROFILE = "00000000-0000-4000-8000-0000000000f1";
const LABRADOR_APPLICATION = "00000000-0000-4000-8000-0000000000a2";
const DESIGN_APPLICATION = "00000000-0000-4000-8000-0000000000b2";
const LABRADOR_RUBRIC = "00000000-0000-4000-8000-0000000000a3";
const DESIGN_RUBRIC = "00000000-0000-4000-8000-0000000000b3";
const LABRADOR_ASSIGNMENT = "00000000-0000-4000-8000-0000000000a4";
const DESIGN_ASSIGNMENT = "00000000-0000-4000-8000-0000000000b4";
const LABRADOR_REVIEW = "00000000-0000-4000-8000-0000000000a5";
const DESIGN_REVIEW = "00000000-0000-4000-8000-0000000000b5";

/*
 * 0002 puts ADR 0006's team scope on `rubric`, `review_assignment` and
 * `review`. Two committees' worth of rows, so a backfill that took the wrong
 * join — or took one team for everything — cannot pass.
 */
describe("0002: team scope on the review tables, over existing rows", () => {
  const pglite = new PGlite();
  const db = drizzle({ client: pglite });
  let before: string;

  beforeAll(async () => {
    before = migrationsBefore(2);
    await migrate(db, { migrationsFolder: before });

    // Raw SQL in the 0001 shape: the TypeScript schema already describes the
    // columns this migration adds, so it cannot write a row that lacks them.
    await pglite.exec(`
      INSERT INTO "user" (id, name, email, created_at, updated_at) VALUES
        ('rjones', 'rjones', 'rjones@andrew.cmu.edu', now(), now()),
        ('lhaddad', 'lhaddad', 'lhaddad@andrew.cmu.edu', now(), now()),
        ('rmbeki', 'rmbeki', 'rmbeki@andrew.cmu.edu', now(), now());
      INSERT INTO team (id, slug, name, created_at, updated_at) VALUES
        ('${LABRADOR}', 'labrador', 'Labrador', now(), now()),
        ('${DESIGN}', 'design', 'Design', now(), now());
      INSERT INTO recruitment_cycle (id, slug, name, created_by, created_at, updated_at) VALUES
        ('${CYCLE}', 'spring-2027', 'Spring 2027', 'rjones', now(), now());
      INSERT INTO recruitment_opening (id, cycle_id, team_id, created_at, updated_at) VALUES
        ('${LABRADOR_OPENING}', '${CYCLE}', '${LABRADOR}', now(), now()),
        ('${DESIGN_OPENING}', '${CYCLE}', '${DESIGN}', now(), now());
      INSERT INTO candidate_profile (id, user_id, cycle_id, created_at, updated_at) VALUES
        ('${PROFILE}', 'rjones', '${CYCLE}', now(), now());
      INSERT INTO application (id, candidate_profile_id, opening_id, team_id, created_at, updated_at) VALUES
        ('${LABRADOR_APPLICATION}', '${PROFILE}', '${LABRADOR_OPENING}', '${LABRADOR}', now(), now()),
        ('${DESIGN_APPLICATION}', '${PROFILE}', '${DESIGN_OPENING}', '${DESIGN}', now(), now());
      INSERT INTO rubric (id, opening_id, version, status, created_by, created_at, updated_at) VALUES
        ('${LABRADOR_RUBRIC}', '${LABRADOR_OPENING}', 1, 'active', 'rjones', now(), now()),
        ('${DESIGN_RUBRIC}', '${DESIGN_OPENING}', 1, 'active', 'rjones', now(), now());
      INSERT INTO review_assignment (id, application_id, reviewer_id, assigned_by, assigned_at) VALUES
        ('${LABRADOR_ASSIGNMENT}', '${LABRADOR_APPLICATION}', 'lhaddad', 'rjones', now()),
        ('${DESIGN_ASSIGNMENT}', '${DESIGN_APPLICATION}', 'rmbeki', 'rjones', now());
      INSERT INTO review (id, assignment_id, rubric_id, status, submitted_at, created_at, updated_at) VALUES
        ('${LABRADOR_REVIEW}', '${LABRADOR_ASSIGNMENT}', '${LABRADOR_RUBRIC}', 'submitted', now(), now(), now()),
        ('${DESIGN_REVIEW}', '${DESIGN_ASSIGNMENT}', '${DESIGN_RUBRIC}', 'draft', NULL, now(), now());
    `);

    await migrate(db, { migrationsFolder });
  });

  afterAll(async () => {
    rmSync(before, { recursive: true, force: true });
    await pglite.close();
  });

  it("backfills each rubric's team from its opening", async () => {
    const { rows } = await pglite.query<{ id: string; team_id: string }>(
      "SELECT id, team_id FROM rubric ORDER BY id",
    );
    expect(rows).toEqual([
      { id: LABRADOR_RUBRIC, team_id: LABRADOR },
      { id: DESIGN_RUBRIC, team_id: DESIGN },
    ]);
  });

  it("backfills each assignment's team from its application", async () => {
    const { rows } = await pglite.query<{ id: string; team_id: string }>(
      "SELECT id, team_id FROM review_assignment ORDER BY id",
    );
    expect(rows).toEqual([
      { id: LABRADOR_ASSIGNMENT, team_id: LABRADOR },
      { id: DESIGN_ASSIGNMENT, team_id: DESIGN },
    ]);
  });

  it("backfills each review's application, reviewer and team from its assignment", async () => {
    const { rows } = await pglite.query<{
      id: string;
      application_id: string;
      reviewer_id: string;
      team_id: string;
    }>("SELECT id, application_id, reviewer_id, team_id FROM review ORDER BY id");
    expect(rows).toEqual([
      {
        id: LABRADOR_REVIEW,
        application_id: LABRADOR_APPLICATION,
        reviewer_id: "lhaddad",
        team_id: LABRADOR,
      },
      {
        id: DESIGN_REVIEW,
        application_id: DESIGN_APPLICATION,
        reviewer_id: "rmbeki",
        team_id: DESIGN,
      },
    ]);
  });

  it("leaves every added column NOT NULL", async () => {
    // Nullable would let a row without a team through, and a rule of the form
    // `team_id IN (...)` simply never matches it — invisible rather than leaked,
    // but invisible review work is its own incident.
    const { rows } = await pglite.query<{ table_name: string; column_name: string }>(`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND is_nullable = 'YES'
        AND (table_name, column_name) IN (
          ('rubric', 'team_id'),
          ('review_assignment', 'team_id'),
          ('review', 'application_id'),
          ('review', 'reviewer_id'),
          ('review', 'team_id')
        )
    `);
    expect(rows).toEqual([]);
  });

  it("enforces the composite keys on rows written after it", async () => {
    // A Labrador assignment claiming Design is the row the whole migration
    // exists to make impossible.
    await expect(
      pglite.query(
        `INSERT INTO review_assignment (application_id, team_id, reviewer_id, assigned_by, assigned_at)
          VALUES ($1, $2, 'rmbeki', 'rjones', now())`,
        [LABRADOR_APPLICATION, DESIGN],
      ),
    ).rejects.toMatchObject({ code: "23503" });
  });
});
