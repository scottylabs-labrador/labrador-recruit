import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { env } from "../env.ts";
import type { FileStorage } from "./fileStorage.ts";
import { LocalFileStorage } from "./fileStorage.ts";
import { R2FileStorage } from "./r2Storage.ts";

/** Use a private Railway bucket or R2. Local storage requires explicit opt-in. */
function build(): FileStorage {
  const endpoint =
    env.S3_ENDPOINT ??
    (env.R2_ACCOUNT_ID ? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : undefined);
  if (
    endpoint &&
    env.R2_ACCESS_KEY_ID !== undefined &&
    env.R2_SECRET_ACCESS_KEY !== undefined &&
    env.R2_BUCKET !== undefined
  ) {
    return new R2FileStorage({
      endpoint,
      region: env.S3_REGION,
      forcePathStyle: Boolean(env.S3_ENDPOINT),
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      bucket: env.R2_BUCKET,
    });
  }

  /*
   * Fail closed: the local adapter needs an explicit opt-in.
   *
   * The first version of this guard threw only when `NODE_ENV === "production"`,
   * which is backwards. An unset or misspelled `NODE_ENV` is an ordinary
   * deployment mistake - `#11` records two variables that have already gone
   * wrong exactly that way on Railway - and inferring "not production" from
   * its absence means a real deployment silently stores applicant resumes on a
   * container disk, signed with whatever secret was lying around, and loses
   * them on the next deploy. Nobody notices until somebody asks for a file
   * back.
   *
   * So the question is no longer "is this production" but "did somebody say
   * this is allowed".
   */
  if (env.ALLOW_LOCAL_FILE_STORAGE !== "on") {
    throw new Error(
      "No object storage is configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET — or set ALLOW_LOCAL_FILE_STORAGE=on to use the filesystem adapter, which is for development only and loses every upload on redeploy.",
    );
  }

  return new LocalFileStorage({
    root: env.FILE_STORAGE_ROOT ?? join(tmpdir(), "recruit-uploads"),
    // The adapter's URLs point at this API, because in development it serves
    // the bytes itself. R2 is the whole reason that is temporary.
    publicBaseUrl: env.SERVER_URL,
    /*
     * A random secret per boot when none is configured.
     *
     * Better than a published default in every respect that matters: nothing
     * in the repository can forge a signature, and the only cost is that URLs
     * issued before a restart stop working - which for a fifteen-minute upload
     * window in development is not a cost at all.
     */
    secret: env.FILE_STORAGE_SECRET ?? randomBytes(32).toString("base64url"),
  });
}

export const storage: FileStorage = build();

/** The local adapter, when that is what is in use. Null under R2. */
export const localStorage: LocalFileStorage | null =
  storage instanceof LocalFileStorage ? storage : null;
