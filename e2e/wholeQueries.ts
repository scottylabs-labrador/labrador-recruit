import type { PGlite } from "@electric-sql/pglite";

/** Parse, Bind, Describe, Execute, Close and Flush: a query that has not reached its Sync. */
const UNFINISHED = new Set(["P", "B", "D", "E", "C", "H"].map((letter) => letter.charCodeAt(0)));

/**
 * Stops `pglite-socket` mixing two connections' queries together.
 *
 * An ordinary query is five protocol messages. The socket server puts every
 * connection's messages in one queue and runs them one at a time, but it only
 * keeps a connection's messages together inside a transaction. When two requests
 * overlap, one's Parse can land between another's Bind and Execute, and Postgres
 * answers `portal "" does not exist` or `bind message supplies 3 parameters`. A
 * real Postgres has a session per connection, so this only happens in tests.
 *
 * The queue asks `isInTransaction()` whether to hold its place for the
 * connection it last served. This makes the answer yes in the middle of a query
 * as well.
 */
export function keepQueriesWhole(pglite: PGlite): void {
  let unfinished = false;
  const inTransaction = pglite.isInTransaction.bind(pglite);
  const run = pglite.execProtocolRawStream.bind(pglite);
  pglite.isInTransaction = () => unfinished || inTransaction();
  pglite.execProtocolRawStream = (message, options) => {
    unfinished = UNFINISHED.has(message[0] ?? 0);
    return run(message, options);
  };
}
