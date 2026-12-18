import http from "node:http";
import process from "node:process";

import { app } from "./app.ts";
import { env } from "./env.ts";
import { storage } from "./lib/storage.ts";

if (env.VERIFY_UPLOAD_STORAGE === "on") {
  const key = `healthcheck/${crypto.randomUUID()}`;
  const copy = key + "-copy";
  const contentType = "application/pdf";
  const body = "%PDF-1.4";
  let step = "presign";
  try {
    const upload = await storage.presignPut(key, { contentType, expiresInSeconds: 60 });
    step = "upload";
    const put = await fetch(upload.url, {
      method: "PUT",
      headers: { "Content-Type": contentType },
      body,
    });
    if (!put.ok) throw new Error();
    step = "copy";
    await storage.copy(key, copy);
    step = "metadata";
    if ((await storage.head(copy))?.sizeBytes !== body.length) throw new Error();
    step = "range";
    if (
      new TextDecoder().decode((await storage.readPrefix(copy, 4)) ?? new Uint8Array()) !== "%PDF"
    )
      throw new Error();
    step = "download";
    const download = await storage.presignGet(copy, {
      downloadFilename: "probe.pdf",
      expiresInSeconds: 60,
    });
    if ((await (await fetch(download.url)).text()) !== body) throw new Error();
    step = "privacy";
    const unsigned = await fetch(download.url.split("?")[0]!);
    if (![401, 403, 404].includes(unsigned.status)) throw new Error();
  } catch {
    throw new Error(`Upload storage check failed at ${step}`);
  } finally {
    await Promise.all([storage.delete(key), storage.delete(copy)]);
  }
  console.log("Private upload storage verified");
}

const server = http.createServer(app);

const port = env.SERVER_PORT;
server.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});

process.on("SIGINT", () => {
  process.exit();
});
