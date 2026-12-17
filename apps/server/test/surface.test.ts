import request from "supertest";
import { describe, expect, it } from "vitest";

import { app } from "../src/app.ts";
import { authHeader, seedApplicant, seedStaff } from "./fixtures.ts";

describe("GET /v1/me", () => {
  it("shows only applicant access to a CMU account without live staff grants", async () => {
    const applicant = await seedApplicant("surface-applicant");

    const response = await request(app).get("/v1/me").set(applicant.headers);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ applicant: true, staff: false, adminSetup: false });
    expect(response.body).not.toHaveProperty("role");
    expect(response.body).not.toHaveProperty("grants");
  });

  it("shows the staff surface only while a staff grant is live", async () => {
    const live = await seedStaff("surface-staff", {
      role: "org_admin",
    });

    const response = await request(app).get("/v1/me").set(live.headers);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ applicant: true, staff: true, adminSetup: false });
  });

  it("shows setup to bootstrap admins without implying staff data access", async () => {
    const admin = await seedApplicant("surface-admin");
    const headers = authHeader({
      sub: `${admin.andrewId}-sub`,
      groups: [process.env["ADMIN_GROUP"] as string],
    });

    const response = await request(app).get("/v1/me").set(headers);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ applicant: true, staff: false, adminSetup: true });
  });

  it("requires authentication", async () => {
    const response = await request(app).get("/v1/me");

    expect(response.status).toBe(401);
  });
});
