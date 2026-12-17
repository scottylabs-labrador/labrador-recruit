import { describe, expect, it } from "vitest";

import { identityProfileToUser, isPasswordSignInEnabled } from "../src/lib/authConfig.ts";

describe("CMU identity profiles", () => {
  it("provisions a CMU account without requiring a Goldador group", () => {
    expect(
      identityProfileToUser({
        email: "student@cmu.edu",
        full_email: "student@andrew.cmu.edu",
        groups: [],
      }),
    ).toEqual({ email: "student@andrew.cmu.edu" });
  });

  it("keeps using the alias only when the Andrew address claim is absent", () => {
    expect(identityProfileToUser({ email: "student@cmu.edu" })).toEqual({
      email: "student@cmu.edu",
    });
  });
});

describe("local password sign-in", () => {
  it("is available in development only when OIDC is not configured", () => {
    expect(isPasswordSignInEnabled("auto", false, "development")).toBe(true);
    expect(isPasswordSignInEnabled("auto", true, "development")).toBe(false);
  });

  it("cannot be enabled in production or an unknown environment", () => {
    expect(isPasswordSignInEnabled("on", false, "production")).toBe(false);
    expect(isPasswordSignInEnabled("on", true, undefined)).toBe(false);
  });
});
