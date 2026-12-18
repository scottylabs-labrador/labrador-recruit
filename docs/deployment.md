# Deployment

Railway, in the ScottyLabs project **Labrador Recruiting**, at
<https://labrador-recruit-production.up.railway.app>.

Three resources, defined in code in [`.railway/railway.ts`](../.railway/railway.ts):

| Resource                  | What it is                                                                      |
| ------------------------- | ------------------------------------------------------------------------------- |
| `labrador-recruit`        | The interface, on Caddy. The only public address.                               |
| `labrador-recruit-server` | The API. Private network only, port 8080.                                       |
| `Postgres`                | Railway Postgres, with `postgres-volume` mounted at `/var/lib/postgresql/data`. |

## One origin, not two

The API has no public address. `apps/web/Caddyfile` reverse-proxies the API's
own paths through the interface's origin, so the browser only ever talks to one
host.

This is a departure from ScottyStack, which publishes the interface and the API
on sibling hosts. That works there because both sit under `scottylabs.org`, so
a cookie set by one is same-site for the other. `up.railway.app` is on the
Public Suffix List, which makes two Railway subdomains different _sites_ — and a
session cookie between them is a third-party cookie, which Safari blocks
outright. Sign-in would return 200 and the application would behave as though
nobody had signed in.

One origin also means `SameSite=Lax` and no CORS at all. Moving to a real domain
such as `recruit.scottylabs.org` would make the two-service layout viable again,
but would not make it preferable.

## Migrations

`apps/server/docker-entrypoint.sh` applies them when the container starts, then
execs the server. `set -e` means a failed migration kills the container and
Railway keeps the previous deployment serving, so traffic never reaches a
half-migrated database.

Deliberately _not_ Railway's `preDeployCommand`, which the ScottyStack template
uses: the two together ran the same migration twice per deploy and gave it two
different places to fail.

## Changing the infrastructure

Edit `.railway/railway.ts`, then:

```bash
railway config plan     # read-only; shows exactly what would change
railway config apply    # asks before applying
```

`plan` should report "already up to date" against a clean checkout. If it wants
to change something you did not change, Railway drifted — reconcile before
applying anything else.

On Windows the IaC engine shells out to `$_` for its CLI version check, which
Git Bash sets to something else and PowerShell leaves unset. If `plan` claims
the CLI is too old, run it as:

```bash
RW="$APPDATA/npm/node_modules/@railway/cli/bin/railway.exe"
env _="$RW" "$RW" config plan
```

## The previous deployment

Vercel and Neon. `vercel.json`, `api/index.ts` and `apps/server/src/vercelEntry.ts`
still work and are still in the repository. Nothing reads them on Railway, which
builds from `apps/*/Dockerfile`. Delete them once Railway has carried a cycle.

One behavioural difference worth knowing: the in-process timers in `server.ts`
(sheet sync, GitHub refresh) never ran on Vercel, which has no long-running
process. On Railway they do, so `SHEET_SYNC_INTERVAL_MINUTES` now has an effect.

## Before you start

- Railway access to the ScottyLabs workspace, and `railway login`.
- Railway CLI **5.42.1 or newer** — `railway config` does not exist before that,
  and the IaC engine now ships in the CLI rather than the npm SDK.
- **Never paste a secret into a chat, an issue, or a commit.** Put it straight
  into Railway's variable editor. A secret that appears in a transcript has to be
  rotated.

## Environment

Everything below is set by `.railway/railway.ts` except the three noted, which
Railway holds and the file only preserves.

| Variable                | Value                                                     |
| ----------------------- | --------------------------------------------------------- |
| `DATABASE_URL`          | `${{Postgres.DATABASE_URL}}` — the Railway Postgres       |
| `SERVER_URL`            | the public origin; Better Auth builds callbacks from it   |
| `BETTER_AUTH_URL`       | the same origin                                           |
| `VITE_SERVER_URL`       | the same origin again, on the **web** service             |
| `API_ORIGIN`            | `http://labradorrecruitserver.railway.internal:8080`      |
| `SERVER_PORT`           | `8080`, pinned so `API_ORIGIN` can name it                |
| `ALLOWED_ORIGINS_REGEX` | anchored to the public origin                             |
| `ADMIN_GROUP`           | `labrador-recruit-admins`                                 |
| `AUTH_ISSUER`           | `https://idp.scottylabs.org/realms/labrador`              |
| `AUTH_JWKS_URI`         | the realm's JWKS endpoint                                 |
| `AUTH_CLIENT_ID`        | `not-yet-registered` until an OIDC client exists          |
| `AUTH_CLIENT_SECRET`    | `not-yet-registered` until an OIDC client exists          |
| `PASSWORD_SIGN_IN`      | `auto`                                                    |
| `GITHUB_ENRICHMENT`     | `off`                                                     |
| `BETTER_AUTH_SECRET`    | **held by Railway**, generated once; `preserve()` in code |
| `SENTRY_DSN`            | **held by Railway**, optional                             |
| `VITE_PUBLIC_POSTHOG_*` | **held by Railway**, optional                             |

Two of these are load-bearing in ways that are easy to get wrong.

**Both `AUTH_CLIENT_*` must be strings, always.** `env.ts` requires them, so
`preserve()` on a variable that has never been set leaves it `undefined` and the
server dies on its own environment validation _after_ migrating the database —
which looks like a database problem and is not one.

**`VITE_SERVER_URL` is read at build time**, not run time. Vite bakes it into the
bundle, so changing it needs a rebuild of the web service, not a restart.

## Accounts

Production accounts are created on first CMU SAML sign-in. Their Andrew ID
comes from the verified `full_email` claim, and every new account starts with
no recruitment grants. Local password accounts are available only in explicit
development mode; they are not an authentication fallback for deployments.

The first account has to come from outside the application, because the admin
endpoint needs an administrator to call it:

```bash
railway service labrador-recruit-server
railway run bun run apps/server/scripts/createAccount.ts <andrewId> "Full Name" --admin
```

`railway run` injects the service's production variables into a local process,
so `DATABASE_URL` points at the Railway Postgres. Run it in a terminal you are
willing to have the temporary password printed into — not one whose output is
being recorded.

It prints a temporary password once; it is not recoverable. After that, an
administrator can create accounts over the API:

```text
POST /admin/users                      { andrewId, name, role }
POST /admin/users/{andrewId}/reset-password
```

A temporary password blocks every screen until the person replaces it. Whoever
issued it knows it, and it probably travelled through a chat message to get
there.

## Moving to the ScottyLabs identity provider

Nothing in the application changes. Register the client in
[Goldador](https://scottylabs-labrador.github.io/goldador/), which puts its id
and secret in OpenBao, then set `AUTH_CLIENT_ID` and `AUTH_CLIENT_SECRET` on the
deployment. Register this redirect URI in Keycloak, or sign-in fails after the
user has already authenticated, which is the most confusing possible moment:

```text
https://<domain>/api/auth/oauth2/callback/keycloak
```

That path comes from the `genericOAuth` provider id in
`apps/server/src/lib/auth.ts`. Changing `providerId` changes the callback URL.

### Who can sign in

Any CMU account can sign in through Keycloak. A successful sign-in creates an
account with no recruitment permissions. Access to staff and applicant data is
decided by live `permission_grant` rows and, for reviewers, assignments. The
`labrador-recruit-admins` Goldador group grants only the global bootstrap role;
it does not grant access to applicant data.

### Password sign-in is local only

`PASSWORD_SIGN_IN` defaults to `auto`, but the server honors it only when
`NODE_ENV=development`. Production disables password sign-in even if the OIDC
client is unregistered or `PASSWORD_SIGN_IN=on`; a deployment with a missing
OIDC client must be fixed rather than opened to password login. Local password
accounts remain a development convenience and do not grant staff permissions.

### Configure the staging client and OpenBao secret

Goldador uses the final segment of the client ID as the environment and the
preceding segments as the team slug. Read the staging credentials from
`labrador-recruit/generated/staging` in OpenBao for `labrador-recruit-staging`.
See [Goldador's Keycloak outputs](https://github.com/scottylabs-labrador/goldador/blob/main/infra/keycloak/outputs.tf).

Add this exact callback to the staging client's allowed redirects in Keycloak
through Goldador before enabling sign-in:

```text
https://recruit-web-v2-recruit-v2-staging.up.railway.app/api/auth/oauth2/callback/keycloak
```

Set `AUTH_CLIENT_ID` and `AUTH_CLIENT_SECRET` on the staging API using the
matching OpenBao entry. Enter the secret in Railway and keep it out of Git.
Keep `SERVER_URL` and `BETTER_AUTH_URL` on the public preview origin.
Test with an applicant, director, reviewer, and organization admin. Verify
that staff permissions apply only to the assigned teams and cycles.

## Deploys

Both services build from `main` on push, each with its own `watchPatterns`, so a
change under `apps/web` does not rebuild the API and vice versa. Both watch
`packages/**`, because either can be affected by a change there.

Infrastructure changes are separate and manual — `.railway/railway.ts` is applied
with `railway config apply`, not by pushing. To pin that to CI instead, produce
the plan on the pull request and apply the reviewed file on merge:

```bash
railway config plan --out railway-plan.json
railway config apply --plan railway-plan.json --yes --confirm-destructive
```

CI (`.github/workflows/check.yml`) runs the full gate on every push and does not
deploy.
