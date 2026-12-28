import { describe, expect, it, vi } from "vitest";
import { main } from "./main.ts";
import * as worker from "./worker.ts";
import parser from "better-cue-parser";

const mkdirMock = vi.hoisted(() => vi.fn());
const rmMock = vi.hoisted(() => vi.fn());
const readFileMock = vi.hoisted(() => vi.fn(() => "CUE"));
const availableParallelismMock = vi.hoisted(() => vi.fn(() => 2));

vi.mock("node:path", () => ({
  resolve: (...args: string[]) => args.join("/"),
  dirname: (path: string) => path.split("/").at(-1),
}));
vi.mock("node:os", () => ({ availableParallelism: availableParallelismMock }));
vi.mock("node:fs/promises", () => ({ mkdir: mkdirMock, rm: rmMock, readFile: readFileMock }));

describe("main()", () => {
  it("should throw error if no cue path provided", async () => {
    await expect(
      main({ args: [], currentDir: "foo", signal: new AbortController().signal }),
    ).rejects.toThrowErrorMatchingInlineSnapshot(`[Error: Cue path must be provided]`);
    await expect(
      main({ args: [""], currentDir: "foo", signal: new AbortController().signal }),
    ).rejects.toThrowErrorMatchingInlineSnapshot(`[Error: Cue path must be provided]`);
  });

  it("should parse CUE file and not start any work as no files exists", async () => {
    vi.spyOn(worker, "work").mockResolvedValue();
    vi.spyOn(parser, "parse").mockImplementation(() => ({ files: [] }));

    await main({ args: ["foo.cue"], currentDir: "bar", signal: new AbortController().signal });

    expect(parser.parse).toHaveBeenCalledOnce();
    expect(parser.parse).toHaveBeenCalledWith("CUE");
    expect(worker.work).not.toHaveBeenCalled();
  });

  it("should parse CUE file and not start any work as parse is undefined", async () => {
    vi.spyOn(worker, "work").mockResolvedValue();
    vi.spyOn(parser, "parse").mockImplementation(() => ({}));

    await main({ args: ["foo.cue"], currentDir: "bar", signal: new AbortController().signal });

    expect(parser.parse).toHaveBeenCalledOnce();
    expect(parser.parse).toHaveBeenCalledWith("CUE");
    expect(worker.work).not.toHaveBeenCalled();
  });

  it("should ignore rm errors", async () => {
    vi.spyOn(worker, "work").mockResolvedValue();
    vi.spyOn(parser, "parse").mockImplementation(() => ({ files: [] }));
    rmMock.mockImplementation(() => {
      throw new Error("foo");
    });

    await expect(
      main({ args: ["foo.cue"], currentDir: "bar", signal: new AbortController().signal }),
    ).resolves.not.toThrow();
    expect(mkdirMock).toHaveBeenCalledOnce();
    expect(worker.work).not.toHaveBeenCalled();
  });

  it("should not start any work if it was aborted", async () => {
    vi.spyOn(worker, "work").mockResolvedValue();
    vi.spyOn(parser, "parse").mockImplementation(() => ({ files: [{}, {}, {}] }));

    const ac = new AbortController();
    const p = main({ args: ["foo.cue"], currentDir: "bar", signal: ac.signal });

    ac.abort();

    await p;

    expect(worker.work).not.toHaveBeenCalled();
  });

  it("should spread work on all `availableParallelism`", async () => {
    const resolvers: ((value: void | PromiseLike<void>) => void)[] = [];
    const signal = new AbortController().signal;
    vi.spyOn(worker, "work").mockImplementation(() => {
      const { promise, resolve } = Promise.withResolvers<void>();
      resolvers.push(resolve);
      return promise;
    });
    vi.spyOn(parser, "parse").mockImplementation(() => ({ files: [{}, {}, {}] }));

    const mainP = main({
      args: ["foo.cue"],
      currentDir: "bar",
      signal,
    });

    await new Promise((r) => setImmediate(r));
    expect(rmMock).toHaveBeenCalledOnce();
    expect(rmMock).toHaveBeenCalledWith("bar/flac", { recursive: true });
    expect(mkdirMock).toHaveBeenCalledOnce();
    expect(mkdirMock).toHaveBeenCalledWith("bar/flac");
    expect(worker.work).toHaveBeenCalledTimes(2);
    expect(worker.work).toHaveBeenNthCalledWith(1, {
      cueDir: "foo.cue",
      cueSheet: {
        files: [{}, {}, {}],
      },
      fileIndex: 2,
      flacOut: "bar/flac",
      signal: signal,
    });
    expect(worker.work).toHaveBeenNthCalledWith(2, {
      cueDir: "foo.cue",
      cueSheet: {
        files: [{}, {}, {}],
      },
      fileIndex: 1,
      flacOut: "bar/flac",
      signal: signal,
    });
    expect(resolvers).toHaveLength(2);

    for (const r of resolvers) {
      r();
    }

    resolvers.length = 0;

    await new Promise((r) => setImmediate(r));

    expect(worker.work).toHaveBeenCalledTimes(3);
    expect(worker.work).toHaveBeenNthCalledWith(3, {
      cueDir: "foo.cue",
      cueSheet: {
        files: [{}, {}, {}],
      },
      fileIndex: 0,
      flacOut: "bar/flac",
      signal: signal,
    });
    expect(resolvers).toHaveLength(1);
    for (const r of resolvers) {
      r();
    }

    await mainP;
  });

  it("should spread work on all `availableParallelism` and abort mid way", async () => {
    const resolvers: ((value: void | PromiseLike<void>) => void)[] = [];
    const ac = new AbortController();
    const signal = ac.signal;
    vi.spyOn(worker, "work").mockImplementation(() => {
      const { promise, resolve } = Promise.withResolvers<void>();
      resolvers.push(resolve);
      return promise;
    });
    vi.spyOn(parser, "parse").mockImplementation(() => ({ files: [{}, {}, {}] }));

    const mainP = main({
      args: ["foo.cue"],
      currentDir: "bar",
      signal,
    });

    await new Promise((r) => setImmediate(r));
    expect(rmMock).toHaveBeenCalledOnce();
    expect(rmMock).toHaveBeenCalledWith("bar/flac", { recursive: true });
    expect(mkdirMock).toHaveBeenCalledOnce();
    expect(mkdirMock).toHaveBeenCalledWith("bar/flac");
    expect(worker.work).toHaveBeenCalledTimes(2);
    expect(worker.work).toHaveBeenNthCalledWith(1, {
      cueDir: "foo.cue",
      cueSheet: {
        files: [{}, {}, {}],
      },
      fileIndex: 2,
      flacOut: "bar/flac",
      signal: signal,
    });
    expect(worker.work).toHaveBeenNthCalledWith(2, {
      cueDir: "foo.cue",
      cueSheet: {
        files: [{}, {}, {}],
      },
      fileIndex: 1,
      flacOut: "bar/flac",
      signal: signal,
    });
    expect(resolvers).toHaveLength(2);

    for (const r of resolvers) {
      r();
    }

    resolvers.length = 0;
    ac.abort();

    await new Promise((r) => setImmediate(r));

    expect(worker.work).toHaveBeenCalledTimes(2);
    expect(resolvers).toHaveLength(0);

    await mainP;
  });
});
