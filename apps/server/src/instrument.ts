import * as Sentry from "@sentry/bun";

// Reference: https://docs.sentry.io/platforms/javascript/guides/bun/
Sentry.init({ dsn: process.env["SENTRY_DSN"] });
