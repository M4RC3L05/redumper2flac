import { cwd, exit } from "node:process";
import { parseArgs } from "node:util";
import { main } from "./main.ts";

declare const __VERSION__: string | undefined;

const ac = new AbortController();
const abortSignal = () => {
  ac.abort();
};

process.addListener("SIGTERM", abortSignal);
process.addListener("SIGINT", abortSignal);

const currentDir = cwd();
const args = parseArgs({
  allowPositionals: true,
  options: {
    version: { type: "boolean", short: "v" },
    help: { type: "boolean", short: "h" },
  },
});

if (args.values.help) {
  console.log("Usage: redumper2flac <path/to/file.cue>");
  exit(0);
}

if (args.values.version) {
  console.log(typeof __VERSION__ !== "undefined" ? __VERSION__ : "unknown");
  exit(0);
}

try {
  await main({ args: args.positionals, currentDir, signal: ac.signal });
} finally {
  console.log("Usage: redumper2flac <path/to/file.cue>");
}
