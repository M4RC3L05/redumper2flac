import type { ITime } from "better-cue-parser/lib/types.js";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { Readable } from "node:stream";

/**
 Red Book CD-DA sectors are 2352 bytes, and 1 seconds is represented by 75 frames.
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

export const calculatePegapOffset = (time: ITime) =>
  ((time.min * 60 + time.sec) * 75 + time.frame) * 2352;

type FlacEncodeArgs = {
  signal: AbortSignal;
  outPath: string;
  binname: string;
  metadata?: {
    album?: string;
    albumArtist?: string;
    artist?: string;
    title?: string;
    trackNumber?: string;
    isrc?: string;
  };
};

export const flacEncode = ({ signal, metadata, outPath, binname }: FlacEncodeArgs) => {
  const flacname =
    metadata?.trackNumber && metadata?.title
      ? `${metadata.trackNumber}. ${metadata.title}`
      : binname;
  const spawned = spawn(
    "flac",
    [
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
      ...[
        ["ALBUM", metadata?.album],
        ["ALBUMARTIST", metadata?.albumArtist],
        ["ARTIST", metadata?.artist],
        ["TITLE", metadata?.title],
        ["TRACKNUMBER", metadata?.trackNumber],
        ["ISRC", metadata?.isrc],
      ]
        .filter(([, value]) => value && value.length > 0)
        .map(([key, value]) => `--tag=${key}=${value}`),
      `--output-name=${resolve(outPath, flacname)}.flac`,
      "-",
    ],
    { stdio: ["pipe", "ignore", "pipe"], shell: false, signal },
  );

  return spawned;
};

export const sequence = (...streams: Readable[]) =>
  Readable.from(
    (async function* () {
      for (const readable of streams) {
        yield* readable;
      }
    })(),
  );
