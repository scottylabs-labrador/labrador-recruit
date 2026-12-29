import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { setAvailableSurfaces, setSession } from "./msw/handlers.ts";
import { renderApp } from "./render.tsx";

describe("role-aware navigation", () => {
  it("does not expose authenticated surfaces to a guest", async () => {
    setSession(null);
    await renderApp("/recruit");

    expect(await screen.findByRole("link", { name: "Home" })).toBeDefined();
    expect(screen.queryByRole("link", { name: "My application" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Committees" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Setup" })).toBeNull();
  });

  it("shows the student link without staff links for an applicant", async () => {
    setSession({
      user: { id: "student", name: "Student", email: "student@andrew.cmu.edu", role: "user" },
    });
    setAvailableSurfaces({ applicant: true, staff: false, adminSetup: false, staffCycles: [] });
    await renderApp("/recruit");

    expect(await screen.findByRole("link", { name: "My application" })).toBeDefined();
    expect(screen.queryByRole("link", { name: "Committees" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Setup" })).toBeNull();
  });

  it("shows staff and bootstrap setup links only when the server exposes them", async () => {
    setSession({
      user: { id: "admin", name: "Admin", email: "admin@andrew.cmu.edu", role: "admin" },
    });
    setAvailableSurfaces({ applicant: true, staff: true, adminSetup: true, staffCycles: [] });
    await renderApp("/recruit");

    expect(await screen.findByRole("link", { name: "Committees" })).toBeDefined();
    expect(screen.getByRole("link", { name: "Setup" })).toBeDefined();
  });

  it("sends somebody who only reviews to their reviews, and nowhere they can do nothing", async () => {
    setSession({
      user: { id: "lhaddad", name: "Layla", email: "lhaddad@andrew.cmu.edu", role: "user" },
    });
    setAvailableSurfaces({
      applicant: true,
      staff: true,
      reviewerOnly: true,
      adminSetup: false,
      staffCycles: [{ id: "cycle-1", name: "Spring 2027" }],
    });
    await renderApp("/recruit");

    expect(await screen.findByRole("link", { name: "My reviews" })).toBeDefined();
    expect(screen.queryByRole("link", { name: "Committees" })).toBeNull();
  });

  it("marks only Setup as the current page while setting up", async () => {
    setSession({
      user: { id: "admin", name: "Admin", email: "admin@andrew.cmu.edu", role: "admin" },
    });
    setAvailableSurfaces({ applicant: true, staff: true, adminSetup: true, staffCycles: [] });
    await renderApp("/admin/setup");

    const setup = await screen.findByRole("link", { name: "Setup" });
    expect(setup.getAttribute("aria-current")).toBe("page");
    expect(
      screen.getByRole("link", { name: "Committees" }).getAttribute("aria-current"),
    ).toBeNull();
  });
});
