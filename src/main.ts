import { mkdir, readFile, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { availableParallelism } from "node:os";
import parser from "better-cue-parser";
import { work } from "./worker.ts";

type MainArgs = {
  args: string[];
  currentDir: string;
  signal: AbortSignal;
};

export const main = async ({ args, currentDir, signal }: MainArgs) => {
  let cueFile = args.at(0)?.trim();

  if (!cueFile || cueFile.length <= 0) {
    throw new Error("Cue path must be provided");
  }

  cueFile = resolve(cueFile);

  const cuetext = await readFile(cueFile, "utf8");
  const cueSheet = parser.parse(cuetext);
  const flacOut = resolve(currentDir, "flac");

  try {
    await rm(flacOut, { recursive: true });
  } catch {}

  await mkdir(flacOut);

  let works = cueSheet.files?.length ?? 0;
  const cueDir = dirname(cueFile);

  await Promise.allSettled(
    Array.from({ length: availableParallelism() }, async () => {
      while (works > 0 && !signal.aborted) {
        const index = --works;
        await work({
          cueDir,
          cueSheet,
          fileIndex: index,
          flacOut,
          signal: signal,
        });
      }
    }),
  );
};
