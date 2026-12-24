import { spawn } from "node:child_process";
import { once } from "node:events";
import { createReadStream } from "node:fs";
import {
	mkdir,
	readFile,
	rm,
} from "node:fs/promises";
import { dirname, resolve } from "node:path";
import process, { cwd } from "node:process";
import { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { inspect, parseArgs } from "node:util";
import { availableParallelism } from "node:os";
import type { ICueSheet, ITime } from "better-cue-parser/lib/types.js";
import type { Track } from "better-cue-parser/lib/cuesheet.js";
import parser from "better-cue-parser";

/**
 Red Book CD-DA sectors are 2352 bytes, and 1 seconds is represented by 74 frames.
 Which means if we want to convert a CUE sheet `MM:SS:FF` (Minutes:Seconds:Frames) timestamp,
 into a byte offset to where to start reading bin files or to strip the pregap to be appended on previous track,
 we need to determine the amount of bytes up to where the index is, so, if an index is `03:35:12` we do:
 - Convert timestamp to frames:
  - 03 (MM) * 60 (seconds in one minute) + 35 (SS)
    = 215 seconds * 75 frames
    = 16125 frames + 12 frames (FF)
    = 16137 frames
 - Convert total frames into bytes:
    - 16137 frames * 2352 bytes per sector
      = 37954224 bytes

 So the final formula ((MM * 60 + SS) * 75 + FF) * 2352

 @see {@link https://en.wikipedia.org/w/index.php?title=Compact_Disc_Digital_Audio#Technical_specifications}
 */

const calculatePegapOffset = (time: ITime) => ((((time.min * 60) + time.sec) * 75) + time.frame) * 2352;

const work = async (fileIndex: number, cueSheet: ICueSheet, cueDir: string, flacOut: string, signal: AbortSignal) => {
	const file = cueSheet.files?.at(fileIndex);
	const nextFile = cueSheet.files?.at(fileIndex + 1);
	if (!file && !nextFile) {
		return;
	}

	const fileTrack = file?.tracks?.at(0);
	if (!fileTrack || (fileTrack as Track)?.type !== "AUDIO") {
		return;
	}

	const nextFileTrack = nextFile?.tracks?.at(0);
	const fileIndex1 = fileTrack.indexes?.find(i => i.number === 1);
	const nextFileIndex1 = nextFileTrack?.indexes?.find(i => i.number === 1);
	const currPregap = fileIndex1 ? calculatePegapOffset(fileIndex1.time) : 0;
	const nextPregap = nextFileIndex1 && (nextFileTrack as Track)?.type === "AUDIO" ? calculatePegapOffset(nextFileIndex1.time) : 0;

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
			["ISRC", fileTrack.isrc ?? ""]].filter(([, value]) => value.length > 0)
			.map(([key, value]) => `--tag=${key}=${value}`),
		`--output-name=${resolve(flacOut, `${String(fileTrack.number).padStart(2, "0")}. ${fileTrack.title ?? file?.name}`)}.flac`,
		"-",
	], { stdio: ["pipe", "ignore", "pipe"], shell: false, signal });
	const stderrPromise = text(run.stderr);

	// Tack N = Tack N[currPregap:end] + Track N+1[start..nextPregap] so gaps are added to the end of the current track like EAC does.
	const merged = Readable.from(
		(async function * () {
			yield * createReadStream(resolve(cueDir, file!.name!), {
				flags: "r", start: currPregap, signal, highWaterMark: 1024 * 256,
			});

			if (nextFile && nextPregap > 0) {
				yield * createReadStream(resolve(cueDir, nextFile.name!), {
					flags: "r", end: nextPregap - 1, signal, highWaterMark: 1024 * 256,
				});
			}
		})(),
	);

	const [spawnResult, stderrSpawnResult, pipelineResult] = await Promise.allSettled([
		once(run, "close", { signal }),
		stderrPromise,
		pipeline(merged, run.stdin, { signal }),
	]);

	console.log("             file:", file?.name);
	console.log("      spawnResult:", inspect(spawnResult, false, 1000, true).split("\n").map((l, i) => i === 0 ? l : `${" ".repeat(19)}${l}`).join("\n"));
	console.log("stderrSpawnResult:", inspect(stderrSpawnResult, false, 1000, true).split("\n").map((l, i) => i === 0 ? l : `${" ".repeat(19)}${l}`).join("\n"));
	console.log("   pipelineResult:", inspect(pipelineResult, false, 1000, true).split("\n").map((l, i) => i === 0 ? l : `${" ".repeat(19)}${l}`).join("\n"));
	console.log();
};

const main = async () => {
	const ac = new AbortController();
	process.addListener("SIGTERM", () => {
		ac.abort();
	});
	process.addListener("SIGINT", () => {
		ac.abort();
	});

	const currDir = cwd();
	const args = parseArgs({ allowPositionals: true });
	let cueFile = args.positionals.at(0)?.trim();

	if (cueFile === undefined || cueFile.length === 0) {
		throw new Error("Cue path must be provided");
	}

	cueFile = resolve(cueFile);

	const cuetext = await readFile(cueFile, "utf8");
	const cueSheet = parser.parse(cuetext);

	const flacOut = resolve(currDir, "flac");

	try {
		await rm(flacOut, { recursive: true });
	} catch {}

	await mkdir(flacOut);

	let works = cueSheet.files?.length ?? 0;
	const cueDir = dirname(cueFile);

	await Promise.allSettled(
		Array.from(
			{ length: availableParallelism() },
			async () => {
				while (works > 0 && !ac.signal.aborted) {
					const index = --works;
					await work(index, cueSheet, cueDir, flacOut, ac.signal); // eslint-disable-line no-await-in-loop
				}
			},
		),
	);
};

await main();
