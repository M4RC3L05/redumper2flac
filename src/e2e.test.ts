import { spawnSync } from "node:child_process";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { cwd } from "node:process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("e2e", () => {
  describe("audio cd", () => {
    let tempD = resolve(tmpdir(), "e2e-audiocd-redumper2flac");

    beforeEach(async () => {
      await mkdir(tempD, { recursive: true });
      await Promise.all([
        writeFile(
          resolve(tempD, "cd.cue"),
          `PERFORMER "Test Artist"
TITLE "Test Album"
FILE "track01.bin" BINARY
  TRACK 01 AUDIO
    TITLE "First Track"
    ISRC USRC17607839
    INDEX 01 00:00:00
FILE "track02.bin" BINARY
  TRACK 02 AUDIO
    TITLE "Second Track"
    INDEX 00 00:00:00
    INDEX 01 00:00:01`.trim(),
        ),
        writeFile(resolve(tempD, "track01.bin"), Buffer.alloc(2352 * 2)),
        writeFile(resolve(tempD, "track02.bin"), Buffer.alloc(2352 * 3)),
      ]);
    });

    afterEach(async () => {
      await rm(tempD, { recursive: true });
    });

    it("should correctly decode to flac", async () => {
      const res = spawnSync("node", [resolve(cwd(), "src/entry.ts"), `${tempD}/cd.cue`], {
        env: { ...process.env, NO_COLOR: "true" },
        cwd: tempD,
        shell: false,
      });

      expect(res.status).toEqual(0);
      expect(res.stdout.toString("utf8")).toContain("file: track01.bin");
      expect(res.stdout.toString("utf8")).toContain("file: track02.bin");
      expect(res.stdout.toString("utf8")).not.toContain("rejected");
      expect(res.stderr.toString("utf8")).toEqual("");

      const track1stat = await stat(resolve(tempD, "flac", "01. First Track.flac"));
      const track1tags = spawnSync("metaflac", [
        "--export-tags-to=-",
        resolve(tempD, "flac", "01. First Track.flac"),
      ]).stdout.toString("utf8");
      const track1samples = spawnSync("metaflac", [
        "--show-total-samples",
        resolve(tempD, "flac", "01. First Track.flac"),
      ]).stdout.toString("utf8");
      expect(track1stat.size).not.toBe(0);
      expect(track1tags.trim()).toMatchInlineSnapshot(`
      "ALBUM=Test Album
      ALBUMARTIST=Test Artist
      ARTIST=Test Artist
      TITLE=First Track
      TRACKNUMBER=01
      ISRC=USRC17607839"
    `);
      // 1764 * 4 (16b 2bytes + stereo 2bytes) = 7056 = 2352 * 2 (track1.bin) + 2352 (track2.bin index 1 [1 frame])
      expect(track1samples.trim()).toEqual("1764");

      const track2stat = await stat(resolve(tempD, "flac", "02. Second Track.flac"));
      const track2tags = spawnSync("metaflac", [
        "--export-tags-to=-",
        resolve(tempD, "flac", "02. Second Track.flac"),
      ]).stdout.toString("utf8");
      const track2samples = spawnSync("metaflac", [
        "--show-total-samples",
        resolve(tempD, "flac", "02. Second Track.flac"),
      ]).stdout.toString("utf8");
      expect(track2stat.size).not.toBe(0);
      expect(track2tags.trim()).toMatchInlineSnapshot(`
      "ALBUM=Test Album
      ALBUMARTIST=Test Artist
      ARTIST=Test Artist
      TITLE=Second Track
      TRACKNUMBER=02"
    `);
      // 1176 * 4 (16b 2bytes + stereo 2bytes) = 4704 = 2352 * 3 (track2.bin) - 2352 (track2.bin index 1 [1 frame])
      expect(track2samples.trim()).toEqual("1176");
    });
  });

  describe("mix mode cd", () => {
    let tempD = resolve(tmpdir(), "e2e-mix-mode-cd-redumper2flac");

    beforeEach(async () => {
      await mkdir(tempD, { recursive: true });
      await Promise.all([
        writeFile(
          resolve(tempD, "cd.cue"),
          `PERFORMER "PS1 Game Studio"
TITLE "Mixed Mode Game Disc"
FILE "track01.bin" BINARY
  TRACK 01 MODE2/2352
    INDEX 01 00:00:00
FILE "track02.bin" BINARY
  TRACK 02 AUDIO
    TITLE "Stage 1 Theme"
    INDEX 00 00:00:00
    INDEX 01 00:02:00
FILE "track03.bin" BINARY
  TRACK 03 AUDIO
    TITLE "Boss Battle"
    INDEX 00 00:00:00
    INDEX 01 00:00:01`.trim(),
        ),
        writeFile(resolve(tempD, "track01.bin"), Buffer.alloc(2352 * 1)),
        writeFile(resolve(tempD, "track02.bin"), Buffer.alloc(2352 * (150 + 2))),
        writeFile(resolve(tempD, "track03.bin"), Buffer.alloc(2352 * 3)),
      ]);
    });

    afterEach(async () => {
      await rm(tempD, { recursive: true });
    });

    it("should correctly decode to flac", async () => {
      const res = spawnSync("node", [resolve(cwd(), "src/entry.ts"), `${tempD}/cd.cue`], {
        env: { ...process.env, NO_COLOR: "true" },
        cwd: tempD,
        shell: false,
      });

      expect(res.status).toEqual(0);
      expect(res.stdout.toString("utf8")).not.toContain("file: track01.bin");
      expect(res.stdout.toString("utf8")).toContain("file: track02.bin");
      expect(res.stdout.toString("utf8")).toContain("file: track03.bin");
      expect(res.stdout.toString("utf8")).not.toContain("rejected");
      expect(res.stderr.toString("utf8")).toEqual("");

      const track1stat = await stat(resolve(tempD, "flac", "02. Stage 1 Theme.flac"));
      const track1tags = spawnSync("metaflac", [
        "--export-tags-to=-",
        resolve(tempD, "flac", "02. Stage 1 Theme.flac"),
      ]).stdout.toString("utf8");
      const track1samples = spawnSync("metaflac", [
        "--show-total-samples",
        resolve(tempD, "flac", "02. Stage 1 Theme.flac"),
      ]).stdout.toString("utf8");
      expect(track1stat.size).not.toBe(0);
      expect(track1tags.trim()).toMatchInlineSnapshot(`
        "ALBUM=Mixed Mode Game Disc
        ALBUMARTIST=PS1 Game Studio
        ARTIST=PS1 Game Studio
        TITLE=Stage 1 Theme
        TRACKNUMBER=02"
      `);
      // 1764 * 4 (16b 2bytes + stereo 2bytes) = 7056 = 2352 * 2 (track2.bin) + 2352 (track3.bin index 1 [1 frame])
      expect(track1samples.trim()).toEqual("1764");

      const track2stat = await stat(resolve(tempD, "flac", "03. Boss Battle.flac"));
      const track2tags = spawnSync("metaflac", [
        "--export-tags-to=-",
        resolve(tempD, "flac", "03. Boss Battle.flac"),
      ]).stdout.toString("utf8");
      const track2samples = spawnSync("metaflac", [
        "--show-total-samples",
        resolve(tempD, "flac", "03. Boss Battle.flac"),
      ]).stdout.toString("utf8");
      expect(track2stat.size).not.toBe(0);
      expect(track2tags.trim()).toMatchInlineSnapshot(`
        "ALBUM=Mixed Mode Game Disc
        ALBUMARTIST=PS1 Game Studio
        ARTIST=PS1 Game Studio
        TITLE=Boss Battle
        TRACKNUMBER=03"
      `);
      // 1176 * 4 (16b 2bytes + stereo 2bytes) = 4704 = 2352 * 3 (track3.bin) - 2352 (track3.bin index 1 [1 frame])
      expect(track2samples.trim()).toEqual("1176");
    });
  });
});
