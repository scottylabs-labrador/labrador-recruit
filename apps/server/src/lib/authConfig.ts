/**
 * What `AUTH_CLIENT_ID` is set to before the OIDC client exists.
 *
 * A deployment needs a value for the variable to satisfy validation at boot,
 * but registering the client requires access to the identity provider that a
 * development or preview deployment may not have yet. This sentinel is what
 * gets written in the meantime, and it is the only local signal that sign-in
 * cannot possibly succeed.
 */
export const UNREGISTERED_CLIENT_ID = "not-yet-registered";

/**
 * Whether a client id names a client that could actually exist.
 *
 * Deliberately takes the id rather than reading the environment, so it stays a
 * pure function that the fast unit tests can exercise without booting config.
 *
 * Better Auth builds the authorize URL from the issuer's discovery document
 * without checking that the client exists, so an unregistered deployment still
 * returns a perfectly well-formed redirect. The user then lands on the identity
 * provider's own "Client not found" page, having left the application
 * entirely, with nothing on screen to say what is wrong or who can fix it.
 * Reporting this before the redirect is the difference between a dead end and
 * an explanation.
 */
export function isClientIdRegistered(clientId: string): boolean {
  const trimmed = clientId.trim();
  return trimmed !== "" && trimmed !== UNREGISTERED_CLIENT_ID;
}

/**
 * The address to identify somebody by, given an identity provider's claims.
 *
 * CMU lets people set an alias, and Keycloak's `email` claim is that alias
 * when one exists: Yuxiang Huang arrives as `yh4@cmu.edu`, not
 * `yh4@andrew.cmu.edu`. Goldador therefore maps a second claim, `full_email`,
 * straight from LDAP, and that one is always the Andrew address.
 *
 * Which matters because the Andrew ID is the primary key. Every membership,
 * assignment and review is keyed by it, and it is derived from the local part
 * of whichever address we store. Taking the alias produced two different
 * failures depending on the person: somebody whose alias local part differs
 * from their Andrew ID was provisioned under the wrong id and saw an empty
 * application; somebody whose alias local part matched - `yh4@cmu.edu` against
 * a row already holding `yh4@andrew.cmu.edu` - collided with the existing
 * primary key and could not sign in at all.
 *
 * Falls back to the alias when the claim is absent, which is what a
 * deployment without Goldador's mapper gets. That is the old behaviour, so a
 * missing mapper degrades rather than locks everybody out.
 */
export function signInEmail(fullEmailClaim: unknown, fallback: string): string {
  return typeof fullEmailClaim === "string" && fullEmailClaim.includes("@")
    ? fullEmailClaim
    : fallback;
}

/** The user fields derived from a CMU identity-provider profile. */
export function identityProfileToUser(profile: Record<string, unknown>): { email: string } | {} {
  const email = signInEmail(
    profile["full_email"],
    typeof profile["email"] === "string" ? profile["email"] : "",
  );
  return email === "" ? {} : { email };
}

/**
 * Whether password sign-in should be available.
 *
 * Local password accounts are a development convenience for the period before
 * the OIDC client is registered. They are disabled outside NODE_ENV=development.
 */
export function isPasswordSignInEnabled(
  setting: "auto" | "on" | "off",
  identityProviderConfigured: boolean,
  nodeEnv: string | undefined = process.env["NODE_ENV"],
): boolean {
  // Password accounts are a local-development convenience only. Missing or
  // unexpected NODE_ENV values fail closed, so deployments cannot enable this
  // fallback by setting PASSWORD_SIGN_IN=on.
  if (nodeEnv !== "development") {
    return false;
  }
  if (setting === "auto") {
    return !identityProviderConfigured;
  }
  return setting === "on";
}
