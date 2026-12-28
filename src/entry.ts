import { cwd } from "node:process";
import { parseArgs } from "node:util";
import { main } from "./main.ts";

const ac = new AbortController();
const abortSignal = () => {
  ac.abort();
};

process.addListener("SIGTERM", abortSignal);
process.addListener("SIGINT", abortSignal);

const currentDir = cwd();
const args = parseArgs({ allowPositionals: true });

await main({ args: args.positionals, currentDir, signal: ac.signal });
