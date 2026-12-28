import { describe, expect, it, vi } from "vitest";
import { calculatePegapOffset, flacEncode, sequence } from "./utils.ts";
import { Readable } from "node:stream";

const spawnMock = vi.hoisted(() => vi.fn(() => 1));
vi.mock("node:child_process", () => ({ spawn: spawnMock }));
vi.mock("node:path", () => ({ resolve: (...args: string[]) => args.join("/") }));

describe("calculatePegapOffset()", () => {
  it("should convert CUE timestamps into byte offsets", () => {
    expect(calculatePegapOffset({ frame: 12, min: 3, sec: 35 })).toEqual(37954224);
    expect(calculatePegapOffset({ frame: 0, min: 0, sec: 0 })).toEqual(0);
  });
});

describe("flacEncode()", () => {
  it("should spawn flac cli without metadata", async () => {
    const ac = new AbortController();
    flacEncode({ binname: "foo", outPath: "bar", signal: ac.signal });

    expect(spawnMock).toHaveBeenCalledOnce();
    expect(spawnMock).toHaveBeenCalledWith(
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
        "--output-name=bar/foo.flac",
        "-",
      ],
      { shell: false, signal: ac.signal, stdio: ["pipe", "ignore", "pipe"] },
    );
  });

  it("should spawn flac cli with some metadata", async () => {
    const ac = new AbortController();
    flacEncode({
      binname: "foo",
      outPath: "bar",
      signal: ac.signal,
      metadata: {
        albumArtist: "albumArtist",
      },
    });

    expect(spawnMock).toHaveBeenCalledOnce();
    expect(spawnMock).toHaveBeenCalledWith(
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
        "--tag=ALBUMARTIST=albumArtist",
        "--output-name=bar/foo.flac",
        "-",
      ],
      { shell: false, signal: ac.signal, stdio: ["pipe", "ignore", "pipe"] },
    );
  });

  it("should spawn flac cli with all metadata", async () => {
    const ac = new AbortController();
    flacEncode({
      binname: "foo",
      outPath: "bar",
      signal: ac.signal,
      metadata: {
        album: "album",
        albumArtist: "albumArtist",
        artist: "artist",
        isrc: "isrc",
        title: "title",
        trackNumber: "trackNumber",
      },
    });

    expect(spawnMock).toHaveBeenCalledOnce();
    expect(spawnMock).toHaveBeenCalledWith(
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
        "--tag=ALBUM=album",
        "--tag=ALBUMARTIST=albumArtist",
        "--tag=ARTIST=artist",
        "--tag=TITLE=title",
        "--tag=TRACKNUMBER=trackNumber",
        "--tag=ISRC=isrc",
        "--output-name=bar/trackNumber. title.flac",
        "-",
      ],
      { shell: false, signal: ac.signal, stdio: ["pipe", "ignore", "pipe"] },
    );
  });

  it("should spawn flac cli with all empty metadata", async () => {
    const ac = new AbortController();
    flacEncode({
      binname: "foo",
      outPath: "bar",
      signal: ac.signal,
      metadata: {
        album: "",
        albumArtist: "",
        artist: "",
        isrc: "",
        title: "",
        trackNumber: "",
      },
    });

    expect(spawnMock).toHaveBeenCalledOnce();
    expect(spawnMock).toHaveBeenCalledWith(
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
        "--output-name=bar/foo.flac",
        "-",
      ],
      { shell: false, signal: ac.signal, stdio: ["pipe", "ignore", "pipe"] },
    );
  });
});

describe("sequence()", () => {
  it("should sequence multiple readable streams into one", async () => {
    await expect(
      Array.fromAsync(sequence(Readable.from([1]), Readable.from([2, 3]))),
    ).resolves.toEqual([1, 2, 3]);
  });

  it("should sequence one readable streams into one", async () => {
    await expect(Array.fromAsync(sequence(Readable.from([1])))).resolves.toEqual([1]);
  });

  it("should sequence no readable streams into one", async () => {
    await expect(Array.fromAsync(sequence())).resolves.toEqual([]);
  });
});
