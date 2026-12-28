import { describe, expect, it, vi } from "vitest";
import { work } from "./worker.ts";
import * as utils from "./utils.ts";
import type { Track } from "better-cue-parser/lib/cuesheet.js";
import { EventEmitter, PassThrough, Readable } from "node:stream";
import { stripVTControlCharacters } from "node:util";

const createReadStreamMock = vi.hoisted(() => vi.fn(() => Readable.from([])));
vi.mock("node:fs", () => ({ createReadStream: createReadStreamMock }));
vi.mock("node:path", () => ({ resolve: (...args: string[]) => args.join("/") }));

describe("work()", () => {
  it("should do nothing if no file at index", async () => {
    vi.spyOn(utils, "flacEncode");

    const ac = new AbortController();
    await work({ cueDir: "foo", cueSheet: {}, fileIndex: 10, flacOut: "bar", signal: ac.signal });

    expect(utils.flacEncode).not.toHaveBeenCalled();
  });

  it("should do nothing if no tracks", async () => {
    vi.spyOn(utils, "flacEncode");

    const ac = new AbortController();
    await work({
      cueDir: "foo",
      cueSheet: { files: [{ type: "BIN", tracks: [] }] },
      fileIndex: 0,
      flacOut: "bar",
      signal: ac.signal,
    });

    expect(utils.flacEncode).not.toHaveBeenCalled();
  });

  it("should do nothing if first track file is not AUDIO", async () => {
    vi.spyOn(utils, "flacEncode");

    const ac = new AbortController();
    await work({
      cueDir: "foo",
      cueSheet: { files: [{ type: "BIN", tracks: [{ type: "BIN" } as Track] }] },
      fileIndex: 0,
      flacOut: "bar",
      signal: ac.signal,
    });

    expect(utils.flacEncode).not.toHaveBeenCalled();
  });

  it("should flac encode without taking a pregap from the next", async () => {
    vi.spyOn(utils, "sequence");
    vi.spyOn(utils, "flacEncode").mockImplementation(() => {
      const res = new EventEmitter();
      process.nextTick(() => res.emit("close"));
      return Object.assign(res, {
        stderr: Readable.from(""),
        stdin: new PassThrough(),
      }) as any;
    });

    const ac = new AbortController();
    await work({
      cueDir: "foo",
      cueSheet: {
        files: [
          {
            name: "1.bin",
            type: "BIN",
            tracks: [
              {
                type: "AUDIO",
                indexes: [{ number: 1, time: { frame: 0, min: 0, sec: 0 } }],
              } as Track,
            ],
          },
          {
            name: "2.bin",
            type: "BIN",
            tracks: [
              {
                type: "AUDIO",
                indexes: [{ number: 1, time: { frame: 0, min: 0, sec: 0 } }],
              } as Track,
            ],
          },
        ],
      },
      fileIndex: 0,
      flacOut: "bar",
      signal: ac.signal,
    });

    expect(createReadStreamMock).toHaveBeenCalledOnce();
    expect(createReadStreamMock).toHaveBeenCalledWith("foo/1.bin", {
      flags: "r",
      highWaterMark: 1024 * 256,
      signal: ac.signal,
      start: 0,
    });
    expect(utils.sequence).toHaveBeenCalledOnce();
    expect((utils.sequence as any).mock.calls[0]).toHaveLength(1);
    expect(utils.flacEncode).toHaveBeenCalledOnce();
    expect(utils.flacEncode).toHaveBeenCalledWith({
      binname: "1.bin",
      metadata: {
        album: undefined,
        albumArtist: undefined,
        artist: undefined,
        isrc: undefined,
        title: undefined,
        trackNumber: undefined,
      },
      outPath: "bar",
      signal: ac.signal,
    });
  });

  it("should flac encode without taking a pregap from the next if next is not audio", async () => {
    vi.spyOn(utils, "sequence");
    vi.spyOn(utils, "flacEncode").mockImplementation(() => {
      const res = new EventEmitter();
      process.nextTick(() => res.emit("close"));
      return Object.assign(res, {
        stderr: Readable.from(""),
        stdin: new PassThrough(),
      }) as any;
    });

    const ac = new AbortController();
    await work({
      cueDir: "foo",
      cueSheet: {
        files: [
          {
            name: "1.bin",
            type: "BIN",
            tracks: [
              {
                type: "AUDIO",
                indexes: [{ number: 1, time: { frame: 0, min: 0, sec: 2 } }],
              } as Track,
            ],
          },
          {
            name: "2.bin",
            type: "BIN",
            tracks: [
              {
                type: "BIN",
                indexes: [{ number: 1, time: { frame: 0, min: 0, sec: 2 } }],
              } as Track,
            ],
          },
        ],
      },
      fileIndex: 0,
      flacOut: "bar",
      signal: ac.signal,
    });

    expect(createReadStreamMock).toHaveBeenCalledOnce();
    expect(createReadStreamMock).toHaveBeenCalledWith("foo/1.bin", {
      flags: "r",
      highWaterMark: 1024 * 256,
      signal: ac.signal,
      start: utils.calculatePegapOffset({ frame: 0, min: 0, sec: 2 }),
    });
    expect(utils.sequence).toHaveBeenCalledOnce();
    expect((utils.sequence as any).mock.calls[0]).toHaveLength(1);
    expect(utils.flacEncode).toHaveBeenCalledOnce();
    expect(utils.flacEncode).toHaveBeenCalledWith({
      binname: "1.bin",
      metadata: {
        album: undefined,
        albumArtist: undefined,
        artist: undefined,
        isrc: undefined,
        title: undefined,
        trackNumber: undefined,
      },
      outPath: "bar",
      signal: ac.signal,
    });
  });

  it("should flac encode taking a pregap from the next if next is audio", async () => {
    vi.spyOn(utils, "sequence");
    vi.spyOn(utils, "flacEncode").mockImplementation(() => {
      const res = new EventEmitter();
      process.nextTick(() => res.emit("close"));
      return Object.assign(res, {
        stderr: Readable.from(""),
        stdin: new PassThrough(),
      }) as any;
    });

    const ac = new AbortController();
    await work({
      cueDir: "foo",
      cueSheet: {
        files: [
          {
            name: "1.bin",
            type: "BIN",
            tracks: [
              {
                type: "AUDIO",
                indexes: [{ number: 1, time: { frame: 0, min: 0, sec: 0 } }],
              } as Track,
            ],
          },
          {
            name: "2.bin",
            type: "BIN",
            tracks: [
              {
                type: "AUDIO",
                indexes: [{ number: 1, time: { frame: 0, min: 0, sec: 2 } }],
              } as Track,
            ],
          },
        ],
      },
      fileIndex: 0,
      flacOut: "bar",
      signal: ac.signal,
    });

    expect(createReadStreamMock).toHaveBeenCalledTimes(2);
    expect(createReadStreamMock).toHaveBeenNthCalledWith(1, "foo/1.bin", {
      flags: "r",
      highWaterMark: 1024 * 256,
      signal: ac.signal,
      start: 0,
    });
    expect(createReadStreamMock).toHaveBeenNthCalledWith(2, "foo/2.bin", {
      flags: "r",
      highWaterMark: 1024 * 256,
      signal: ac.signal,
      end: utils.calculatePegapOffset({ frame: 0, min: 0, sec: 2 }) - 1,
    });
    expect(utils.sequence).toHaveBeenCalledOnce();
    expect((utils.sequence as any).mock.calls[0]).toHaveLength(2);
    expect(utils.flacEncode).toHaveBeenCalledOnce();
    expect(utils.flacEncode).toHaveBeenCalledWith({
      binname: "1.bin",
      metadata: {
        album: undefined,
        albumArtist: undefined,
        artist: undefined,
        isrc: undefined,
        title: undefined,
        trackNumber: undefined,
      },
      outPath: "bar",
      signal: ac.signal,
    });
  });

  it("should flac encode multiple steps", async () => {
    vi.spyOn(utils, "sequence");
    vi.spyOn(utils, "flacEncode").mockImplementation(() => {
      const res = new EventEmitter();
      process.nextTick(() => res.emit("close"));
      return Object.assign(res, {
        stderr: Readable.from(""),
        stdin: new PassThrough(),
      }) as any;
    });

    const ac = new AbortController();
    await work({
      cueDir: "foo",
      cueSheet: {
        files: [
          {
            name: "1.bin",
            type: "BIN",
            tracks: [
              {
                type: "AUDIO",
                indexes: [{ number: 1, time: { frame: 0, min: 0, sec: 0 } }],
              } as Track,
            ],
          },
          {
            name: "2.bin",
            type: "BIN",
            tracks: [
              {
                type: "AUDIO",
                indexes: [{ number: 1, time: { frame: 0, min: 0, sec: 2 } }],
              } as Track,
            ],
          },
        ],
      },
      fileIndex: 0,
      flacOut: "bar",
      signal: ac.signal,
    });

    expect(createReadStreamMock).toHaveBeenCalledTimes(2);
    expect(createReadStreamMock).toHaveBeenNthCalledWith(1, "foo/1.bin", {
      flags: "r",
      highWaterMark: 1024 * 256,
      signal: ac.signal,
      start: 0,
    });
    expect(createReadStreamMock).toHaveBeenNthCalledWith(2, "foo/2.bin", {
      flags: "r",
      highWaterMark: 1024 * 256,
      signal: ac.signal,
      end: utils.calculatePegapOffset({ frame: 0, min: 0, sec: 2 }) - 1,
    });
    expect(utils.sequence).toHaveBeenCalledOnce();
    expect((utils.sequence as any).mock.calls[0]).toHaveLength(2);
    expect(utils.flacEncode).toHaveBeenCalledOnce();
    expect(utils.flacEncode).toHaveBeenCalledWith({
      binname: "1.bin",
      metadata: {
        album: undefined,
        albumArtist: undefined,
        artist: undefined,
        isrc: undefined,
        title: undefined,
        trackNumber: undefined,
      },
      outPath: "bar",
      signal: ac.signal,
    });

    await work({
      cueDir: "foo",
      cueSheet: {
        files: [
          {
            name: "1.bin",
            type: "BIN",
            tracks: [
              {
                type: "AUDIO",
                indexes: [{ number: 1, time: { frame: 0, min: 0, sec: 0 } }],
              } as Track,
            ],
          },
          {
            name: "2.bin",
            type: "BIN",
            tracks: [
              {
                type: "AUDIO",
                indexes: [{ number: 1, time: { frame: 0, min: 0, sec: 2 } }],
              } as Track,
            ],
          },
        ],
      },
      fileIndex: 1,
      flacOut: "bar",
      signal: ac.signal,
    });

    expect(createReadStreamMock).toHaveBeenCalledTimes(3);
    expect(createReadStreamMock).toHaveBeenNthCalledWith(3, "foo/2.bin", {
      flags: "r",
      highWaterMark: 1024 * 256,
      signal: ac.signal,
      start: utils.calculatePegapOffset({ frame: 0, min: 0, sec: 2 }),
    });
    expect(utils.sequence).toHaveBeenCalledTimes(2);
    expect((utils.sequence as any).mock.calls[1]).toHaveLength(1);
    expect(utils.flacEncode).toHaveBeenCalledTimes(2);
    expect(utils.flacEncode).toHaveBeenNthCalledWith(2, {
      binname: "2.bin",
      metadata: {
        album: undefined,
        albumArtist: undefined,
        artist: undefined,
        isrc: undefined,
        title: undefined,
        trackNumber: undefined,
      },
      outPath: "bar",
      signal: ac.signal,
    });
  });

  it("should flac encode if no 1 track for current and next file", async () => {
    vi.spyOn(utils, "sequence");
    vi.spyOn(utils, "flacEncode").mockImplementation(() => {
      const res = new EventEmitter();
      process.nextTick(() => res.emit("close"));
      return Object.assign(res, {
        stderr: Readable.from(""),
        stdin: new PassThrough(),
      }) as any;
    });

    const ac = new AbortController();
    await work({
      cueDir: "foo",
      cueSheet: {
        files: [
          {
            name: "1.bin",
            type: "BIN",
            tracks: [
              {
                type: "AUDIO",
                indexes: [{ number: 0, time: { frame: 0, min: 0, sec: 0 } }],
              } as Track,
            ],
          },
          {
            name: "2.bin",
            type: "BIN",
            tracks: [
              {
                type: "AUDIO",
                indexes: [{ number: 0, time: { frame: 0, min: 0, sec: 0 } }],
              } as Track,
            ],
          },
        ],
      },
      fileIndex: 0,
      flacOut: "bar",
      signal: ac.signal,
    });

    expect(createReadStreamMock).toHaveBeenCalledTimes(1);
    expect(createReadStreamMock).toHaveBeenNthCalledWith(1, "foo/1.bin", {
      flags: "r",
      highWaterMark: 1024 * 256,
      signal: ac.signal,
      start: 0,
    });
    expect(utils.sequence).toHaveBeenCalledOnce();
    expect((utils.sequence as any).mock.calls[0]).toHaveLength(1);
    expect(utils.flacEncode).toHaveBeenCalledOnce();
    expect(utils.flacEncode).toHaveBeenCalledWith({
      binname: "1.bin",
      metadata: {
        album: undefined,
        albumArtist: undefined,
        artist: undefined,
        isrc: undefined,
        title: undefined,
        trackNumber: undefined,
      },
      outPath: "bar",
      signal: ac.signal,
    });
  });

  it("should flac encode with metadata", async () => {
    vi.spyOn(utils, "sequence");
    vi.spyOn(utils, "flacEncode").mockImplementation(() => {
      const res = new EventEmitter();
      process.nextTick(() => res.emit("close"));
      return Object.assign(res, {
        stderr: Readable.from(""),
        stdin: new PassThrough(),
      }) as any;
    });

    const ac = new AbortController();
    await work({
      cueDir: "foo",
      cueSheet: {
        catalog: "1",
        performer: "perf",
        title: "title",
        files: [
          {
            name: "1.bin",
            type: "BIN",
            tracks: [
              {
                performer: "perftrack",
                isrc: "111",
                title: "track_title",
                number: 1,
                type: "AUDIO",
                indexes: [{ number: 1, time: { frame: 0, min: 0, sec: 0 } }],
              } as Track,
            ],
          },
        ],
      },
      fileIndex: 0,
      flacOut: "bar",
      signal: ac.signal,
    });

    expect(createReadStreamMock).toHaveBeenCalledTimes(1);
    expect(createReadStreamMock).toHaveBeenNthCalledWith(1, "foo/1.bin", {
      flags: "r",
      highWaterMark: 1024 * 256,
      signal: ac.signal,
      start: 0,
    });
    expect(utils.sequence).toHaveBeenCalledOnce();
    expect((utils.sequence as any).mock.calls[0]).toHaveLength(1);
    expect(utils.flacEncode).toHaveBeenCalledOnce();
    expect(utils.flacEncode).toHaveBeenCalledWith({
      binname: "1.bin",
      metadata: {
        album: "title",
        albumArtist: "perf",
        artist: "perftrack",
        isrc: "111",
        title: "track_title",
        trackNumber: "01",
      },
      outPath: "bar",
      signal: ac.signal,
    });
  });

  it("should flac encode with metadata fallbacks", async () => {
    vi.spyOn(utils, "sequence");
    vi.spyOn(utils, "flacEncode").mockImplementation(() => {
      const res = new EventEmitter();
      process.nextTick(() => res.emit("close"));
      return Object.assign(res, {
        stderr: Readable.from(""),
        stdin: new PassThrough(),
      }) as any;
    });

    const ac = new AbortController();
    await work({
      cueDir: "foo",
      cueSheet: {
        catalog: "1",
        performer: "perf",
        title: "title",
        files: [
          {
            name: "1.bin",
            type: "BIN",
            tracks: [
              {
                isrc: "111",
                title: "track_title",
                number: 1,
                type: "AUDIO",
                indexes: [{ number: 1, time: { frame: 0, min: 0, sec: 0 } }],
              } as Track,
            ],
          },
        ],
      },
      fileIndex: 0,
      flacOut: "bar",
      signal: ac.signal,
    });

    expect(createReadStreamMock).toHaveBeenCalledTimes(1);
    expect(createReadStreamMock).toHaveBeenNthCalledWith(1, "foo/1.bin", {
      flags: "r",
      highWaterMark: 1024 * 256,
      signal: ac.signal,
      start: 0,
    });
    expect(utils.sequence).toHaveBeenCalledOnce();
    expect((utils.sequence as any).mock.calls[0]).toHaveLength(1);
    expect(utils.flacEncode).toHaveBeenCalledOnce();
    expect(utils.flacEncode).toHaveBeenCalledWith({
      binname: "1.bin",
      metadata: {
        album: "title",
        albumArtist: "perf",
        artist: "perf",
        isrc: "111",
        title: "track_title",
        trackNumber: "01",
      },
      outPath: "bar",
      signal: ac.signal,
    });
  });

  it("should flac encode and proper handle all settled multiline inspect result", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(utils, "sequence");
    vi.spyOn(utils, "flacEncode").mockImplementation(() => {
      const res = new EventEmitter();
      process.nextTick(() => res.emit("close", ["a".repeat(100)]));
      return Object.assign(res, {
        stderr: Readable.from("a".repeat(100)),
        stdin: new PassThrough(),
      }) as any;
    });

    const ac = new AbortController();
    await work({
      cueDir: "foo",
      cueSheet: {
        files: [
          {
            name: "1.bin",
            type: "BIN",
            tracks: [
              {
                type: "AUDIO",
                indexes: [{ number: 0, time: { frame: 0, min: 0, sec: 0 } }],
              } as Track,
            ],
          },
        ],
      },
      fileIndex: 0,
      flacOut: "bar",
      signal: ac.signal,
    });

    expect(createReadStreamMock).toHaveBeenCalledTimes(1);
    expect(createReadStreamMock).toHaveBeenNthCalledWith(1, "foo/1.bin", {
      flags: "r",
      highWaterMark: 1024 * 256,
      signal: ac.signal,
      start: 0,
    });
    expect(utils.sequence).toHaveBeenCalledOnce();
    expect((utils.sequence as any).mock.calls[0]).toHaveLength(1);
    expect(utils.flacEncode).toHaveBeenCalledOnce();
    expect(utils.flacEncode).toHaveBeenCalledWith({
      binname: "1.bin",
      metadata: {
        album: undefined,
        albumArtist: undefined,
        artist: undefined,
        isrc: undefined,
        title: undefined,
        trackNumber: undefined,
      },
      outPath: "bar",
      signal: ac.signal,
    });
    expect(console.log).toHaveBeenCalledTimes(5);
    expect((console.log as any).mock.calls).toMatchInlineSnapshot(`
      [
        [
          "             file:",
          "1.bin",
        ],
        [
          "      spawnResult:",
          "{
                           status: [32m'fulfilled'[39m,
                           value: [
                             [
                               [32m'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'[39m
                             ]
                           ]
                         }",
        ],
        [
          "stderrSpawnResult:",
          "{
                           status: [32m'fulfilled'[39m,
                           value: [32m'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'[39m
                         }",
        ],
        [
          "   pipelineResult:",
          "{ status: [32m'fulfilled'[39m, value: [90mundefined[39m }",
        ],
        [],
      ]
    `);
  });

  it("should abort flac encode", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(utils, "sequence");
    vi.spyOn(utils, "flacEncode").mockImplementation(() => {
      const res = new EventEmitter();
      process.nextTick(() => res.emit("close"));
      return Object.assign(res, {
        stderr: Readable.from(""),
        stdin: new PassThrough(),
      }) as any;
    });

    const ac = new AbortController();
    ac.abort();
    await work({
      cueDir: "foo",
      cueSheet: {
        files: [
          {
            name: "1.bin",
            type: "BIN",
            tracks: [
              {
                type: "AUDIO",
                indexes: [{ number: 1, time: { frame: 0, min: 0, sec: 0 } }],
              } as Track,
            ],
          },
          {
            name: "2.bin",
            type: "BIN",
            tracks: [
              {
                type: "AUDIO",
                indexes: [{ number: 1, time: { frame: 0, min: 0, sec: 2 } }],
              } as Track,
            ],
          },
        ],
      },
      fileIndex: 0,
      flacOut: "bar",
      signal: ac.signal,
    });

    expect(createReadStreamMock).toHaveBeenCalledTimes(2);
    expect(createReadStreamMock).toHaveBeenNthCalledWith(1, "foo/1.bin", {
      flags: "r",
      highWaterMark: 1024 * 256,
      signal: ac.signal,
      start: 0,
    });
    expect(createReadStreamMock).toHaveBeenNthCalledWith(2, "foo/2.bin", {
      flags: "r",
      highWaterMark: 1024 * 256,
      signal: ac.signal,
      end: utils.calculatePegapOffset({ frame: 0, min: 0, sec: 2 }) - 1,
    });
    expect(utils.sequence).toHaveBeenCalledOnce();
    expect((utils.sequence as any).mock.calls[0]).toHaveLength(2);
    expect(utils.flacEncode).toHaveBeenCalledOnce();
    expect(utils.flacEncode).toHaveBeenCalledWith({
      binname: "1.bin",
      metadata: {
        album: undefined,
        albumArtist: undefined,
        artist: undefined,
        isrc: undefined,
        title: undefined,
        trackNumber: undefined,
      },
      outPath: "bar",
      signal: ac.signal,
    });

    expect(console.log).toHaveBeenCalledTimes(5);
    expect((console.log as any).mock.calls[0]).toEqual(["             file:", "1.bin"]);
    expect((console.log as any).mock.calls[1][0]).toEqual("      spawnResult:");
    expect(stripVTControlCharacters((console.log as any).mock.calls[1][1])).includes(
      "status: 'rejected'",
    );
    expect(stripVTControlCharacters((console.log as any).mock.calls[1][1])).includes(
      "reason: AbortError: The operation was aborted",
    );
    expect((console.log as any).mock.calls[2][0]).toEqual("stderrSpawnResult:");
    expect(stripVTControlCharacters((console.log as any).mock.calls[2][1])).includes(
      "status: 'fulfilled'",
    );
    expect((console.log as any).mock.calls[3][0]).toEqual("   pipelineResult:");
    expect(stripVTControlCharacters((console.log as any).mock.calls[3][1])).includes(
      "status: 'rejected'",
    );
    expect(stripVTControlCharacters((console.log as any).mock.calls[3][1])).includes(
      "reason: AbortError: The operation was aborted",
    );
  });
});
