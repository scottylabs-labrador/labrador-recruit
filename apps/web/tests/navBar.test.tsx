import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { setAvailableSurfaces, setSession } from "./msw/handlers.ts";
import { renderApp } from "./render.tsx";

describe("role-aware navigation", () => {
  it("does not expose authenticated surfaces to a guest", async () => {
    setSession(null);
    await renderApp("/recruit");

    expect(await screen.findByRole("link", { name: "Explore" })).toBeDefined();
    expect(screen.queryByRole("link", { name: "My application" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Staff workspace" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Admin setup" })).toBeNull();
  });

  it("shows the student link without staff links for an applicant", async () => {
    setSession({
      user: { id: "student", name: "Student", email: "student@andrew.cmu.edu", role: "user" },
    });
    setAvailableSurfaces({ applicant: true, staff: false, adminSetup: false, staffCycles: [] });
    await renderApp("/recruit");

    expect(await screen.findByRole("link", { name: "My application" })).toBeDefined();
    expect(screen.queryByRole("link", { name: "Staff workspace" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Admin setup" })).toBeNull();
  });

  it("shows staff and bootstrap setup links only when the server exposes them", async () => {
    setSession({
      user: { id: "admin", name: "Admin", email: "admin@andrew.cmu.edu", role: "admin" },
    });
    setAvailableSurfaces({ applicant: true, staff: true, adminSetup: true, staffCycles: [] });
    await renderApp("/recruit");

    expect(await screen.findByRole("link", { name: "Staff workspace" })).toBeDefined();
    expect(screen.getByRole("link", { name: "Admin setup" })).toBeDefined();
  });
});
