import parser from "better-cue-parser"
import type { Track } from "better-cue-parser/lib/cuesheet.js"
import type { ICueSheet, ITime } from "better-cue-parser/lib/types.js"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { createReadStream } from "node:fs"
import { mkdir, readFile, rm, stat } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { cwd } from "node:process"
import { Readable } from "node:stream"
import { text } from "node:stream/consumers"
import { pipeline } from "node:stream/promises"
import { parseArgs } from "node:util"

/**
 * Converts a CUE sheet `MM:SS:FF` (Minutes:Seconds:Frames) timestamp into an exact
 * byte offset within a raw Red Book CD-DA `.bin` audio file.
 *
 * ### Formula Breakdown
 * 1. **Time to Sectors (Frames):**
 *    - 1 minute = `60` seconds
 *    - 1 second = `75` CD-DA sectors/frames (`0`–`74` per second)
 *    - `totalFrames = (time.min * 60 + time.sec) * 75 + time.frame`
 *
 * 2. **Sectors (Frames) to Bytes:**
 *    - Red Book CD-DA audio is uncompressed 16-bit (`2` bytes) stereo (`2` channels) PCM at `44,100` Hz.
 *    - Samples per frame: `44,100 samples/sec ÷ 75 frames/sec = 588 stereo sample pairs/frame`.
 *    - Bytes per frame (sector): `588 samples × 2 channels × 2 bytes/sample = 2,352 bytes`.
 *    - `byteOffset = totalFrames * 2352`
 *
 * @see {@link https://wikipedia.org Red Book CD-DA Bit Rate & 2,352-Byte Sector Math (Wikipedia)}
 * @see {@link https://wikipedia.org CUE Sheet MSF Timecode Specification (Wikipedia)}
 */

const calculatePegapOffset = (time: ITime) => ((time.min * 60 + time.sec) * 75 + time.frame) * 2352

const work = async (fileIndex: number, cueSheet: ICueSheet, cuePath: string, flacOut: string) => {
  const file = cueSheet.files?.at(fileIndex)
  const nextFile = cueSheet.files?.at(fileIndex + 1)
  if (!file && !nextFile) return

  const fileTrack = file?.tracks?.at(0)
  const nextTrack = nextFile?.tracks?.at(0)
  if (!fileTrack || (fileTrack as Track)?.type !== "AUDIO") return

  const fileIndex1 = file?.tracks?.at(0)?.indexes?.find(i => i.number === 1)
  const nextFileIndex1 = nextFile?.tracks?.at(0)?.indexes?.find(i => i.number === 1)
  const currPregap = fileIndex1 ? calculatePegapOffset(fileIndex1.time) : 0
  const nextPregap = nextFileIndex1 && (nextTrack as Track)?.type === "AUDIO" ? calculatePegapOffset(nextFileIndex1.time) : 0

  console.log("f", file?.name, nextFile?.name, "currPregap", currPregap, "nextPregap", nextPregap)

  const run = spawn("flac", [
    "--silent",
    "--warnings-as-errors",
    "--verify",
    "--no-lax",
    "--force-raw-format",
    "--endian=little",
    "--channels=2",
    "--bps=16",
    "--sample-rate=44100",
    "--sign=signed",
    "--compression-level-8",
    ...[["ALBUM", cueSheet.title ?? ""],
    ["ALBUMARTIST", cueSheet.performer ?? ""],
    ["ARTIST", fileTrack.performer ?? cueSheet.performer ?? ""],
    ["TITLE", fileTrack.title ?? ""],
    ["TRACKNUMBER", String(fileTrack.number).padStart(2, "0")],
    ["ISRC", fileTrack.isrc ?? ""]
    ].filter(([, val]) => val.length > 0)
      .map(([key, val]) => `--tag=${key}=${val}`),
    `--output-name=${resolve(flacOut, `${String(fileTrack.number).padStart(2, "0")}. ${fileTrack.title ?? file?.name}`)}.flac`,
    "-"
  ], { stdio: ["pipe", "pipe", "pipe"] })
  const stdoutPromise = text(run.stdout);
  const stderrPromise = text(run.stderr);

  // Tack N = Tack N[currPregap:end] + Track N+1[start..nextPregap] so gaps ad added to the end of the current track like EAC does.
  const merged = Readable.from(
    (async function* () {
      yield* createReadStream(resolve(dirname(cuePath), file!.name!), { flags: "r", start: currPregap });

      if (nextFile && nextPregap > 0) {
        yield* createReadStream(resolve(dirname(cuePath), nextFile!.name!), { flags: "r", end: nextPregap - 1 });
      }
    })()
  );

  await Promise.all([
    pipeline(merged, run.stdin),
    once(run, "close").then(async ([code]) => {
      const [stdout, stderr] = await Promise.all([stdoutPromise, stderrPromise])
      console.log("x", file?.name)
      console.log("stdout", stdout)
      console.log("stderr", stderr)
      if (code !== 0) throw new Error(`flac exited with code ${code}`);
    }),
  ]);
}

const main = async () => {
  const currDir = cwd();
  const args = parseArgs({ allowPositionals: true });
  let cueFile = args.positionals.at(0)

  if (!cueFile) {
    throw new Error("Cue path must be provided")
  }

  cueFile = resolve(cueFile)

  if (!(await stat(cueFile).catch(() => { }))?.isFile()) {
    throw new Error("Path is not a file or does not exists")
  }

  const cuetext = await readFile(cueFile, "utf-8")
  const cueSheet = parser.parse(cuetext)

  const flacOut = resolve(currDir, "flac")
  try { await rm(flacOut, { recursive: true }) } catch { }
  await mkdir(flacOut)

  console.log(
    await Promise.allSettled(
      Array.from({ length: cueSheet.files?.length ?? 0 }).map((_, i) => work(i, cueSheet, cueFile, flacOut))
    )
  )
}

await main()