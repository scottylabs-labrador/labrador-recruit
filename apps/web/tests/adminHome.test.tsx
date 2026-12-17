import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { setAvailableSurfaces, setSession } from "./msw/handlers.ts";
import { renderApp } from "./render.tsx";

describe("staff workspace landing", () => {
  it("shows each cycle the server says the caller can access", async () => {
    setSession({
      user: { id: "lead", name: "Lead", email: "lead@andrew.cmu.edu", role: "user" },
    });
    setAvailableSurfaces({
      applicant: true,
      staff: true,
      adminSetup: false,
      staffCycles: [
        { id: "cycle-spring", name: "Spring 2027" },
        { id: "cycle-fall", name: "Fall 2027" },
      ],
    });

    await renderApp("/admin");

    expect(await screen.findByRole("heading", { name: "Staff workspace" })).toBeDefined();
    expect(screen.getByRole("link", { name: /Spring 2027/ }).getAttribute("href")).toBe(
      "/admin/cycles/cycle-spring/forms",
    );
    expect(screen.getByRole("link", { name: /Fall 2027/ }).getAttribute("href")).toBe(
      "/admin/cycles/cycle-fall/forms",
    );
  });

  it("shows a helpful empty state and keeps bootstrap setup separate", async () => {
    setSession({
      user: { id: "admin", name: "Admin", email: "admin@andrew.cmu.edu", role: "admin" },
    });
    setAvailableSurfaces({ applicant: true, staff: false, adminSetup: true, staffCycles: [] });

    await renderApp("/admin");

    expect(await screen.findByText(/No staff cycles are available yet/)).toBeDefined();
    expect(screen.getByRole("link", { name: "Open recruitment setup" })).toBeDefined();
  });
});
