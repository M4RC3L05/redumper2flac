import { resolve } from "node:path";
import { text } from "node:stream/consumers";
import { createReadStream } from "node:fs";
import { once } from "node:events";
import { pipeline } from "node:stream/promises";
import { inspect } from "node:util";
import type { Track } from "better-cue-parser/lib/cuesheet.js";
import type { ICueSheet } from "better-cue-parser/lib/types.js";
import { calculatePegapOffset, flacEncode, sequence } from "./utils.ts";

type WorkArgs = {
  fileIndex: number;
  cueSheet: ICueSheet;
  cueDir: string;
  flacOut: string;
  signal: AbortSignal;
};

const normalizeReport = (data: any, indent: number) =>
  inspect(data, false, 1000, process.stdout.hasColors?.() ?? false)
    .split("\n")
    .map((l, i) => (i === 0 ? l : `${" ".repeat(indent)}${l}`))
    .join("\n");

export const work = async ({ cueDir, cueSheet, fileIndex, flacOut, signal }: WorkArgs) => {
  const file = cueSheet.files?.at(fileIndex);
  if (!file) {
    return;
  }

  const fileTrack = file?.tracks?.at(0);
  if (!fileTrack || (fileTrack as Track).type !== "AUDIO") {
    return;
  }

  const nextFile = cueSheet.files?.at(fileIndex + 1);
  const nextFileTrack = nextFile?.tracks?.at(0);
  const fileIndex1 = fileTrack.indexes?.find((i) => i.number === 1);
  const nextFileIndex1 = nextFileTrack?.indexes?.find((i) => i.number === 1);
  const currPregap = fileIndex1 ? calculatePegapOffset(fileIndex1.time) : 0;
  const nextPregap =
    nextFileIndex1 && (nextFileTrack as Track)?.type === "AUDIO"
      ? calculatePegapOffset(nextFileIndex1.time)
      : 0;

  const run = flacEncode({
    signal,
    binname: file.name!,
    outPath: flacOut,
    metadata: {
      album: cueSheet.title,
      albumArtist: cueSheet.performer,
      artist: fileTrack.performer ?? cueSheet.performer,
      title: fileTrack.title,
      trackNumber: !Number.isNaN(Number(fileTrack.number))
        ? String(fileTrack.number).padStart(2, "0")
        : undefined,
      isrc: fileTrack.isrc,
    },
  });
  const stderrPromise = text(run.stderr);

  // Tack N = Tack N[currPregap:end] + Track N+1[start:nextPregap] so gaps are added to the end of the current track like EAC does.
  const streams = [
    createReadStream(resolve(cueDir, file.name!), {
      flags: "r",
      start: currPregap,
      signal,
      highWaterMark: 1024 * 256,
    }),
  ];

  if (nextFile && nextPregap > 0) {
    streams.push(
      createReadStream(resolve(cueDir, nextFile.name!), {
        flags: "r",
        end: nextPregap - 1,
        signal,
        highWaterMark: 1024 * 256,
      }),
    );
  }

  const merged = sequence(...streams);
  const [spawnResult, stderrSpawnResult, pipelineResult] = await Promise.allSettled([
    once(run, "close", { signal }),
    stderrPromise,
    pipeline(merged, run.stdin, { signal }),
  ]);

  console.log("             file:", file.name);
  console.log("      spawnResult:", normalizeReport(spawnResult, 19));
  console.log("stderrSpawnResult:", normalizeReport(stderrSpawnResult, 19));
  console.log("   pipelineResult:", normalizeReport(pipelineResult, 19));
  console.log();
};
