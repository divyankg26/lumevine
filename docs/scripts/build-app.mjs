import { readFile, writeFile } from "node:fs/promises";

// These fragments share the original async scope; preserve their order and concatenate unchanged.
const sourceParts = [
  "app-src/01-bootstrap-and-foundation.js",
  "app-src/02-account-and-profile.js",
  "app-src/03-social-and-quests.js",
  "app-src/04-routines-and-ai.js",
  "app-src/05-ai-companion.js",
  "app-src/06-reminders-and-trackers.js"
];

const contents = await Promise.all(
  sourceParts.map((part) => readFile(new URL(part, import.meta.url), "utf8"))
);
await writeFile(new URL("./app.js", import.meta.url), contents.join(""));
