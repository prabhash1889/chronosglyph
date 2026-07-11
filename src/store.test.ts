import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	acquireLock,
	appendJsonl,
	dedupById,
	dedupByIdLast,
	getVersions,
	readJsonl,
	releaseLock,
	writeJsonl,
} from "./store.ts";
import { ExitError, LOCK_STALE_MS } from "./types.ts";

let dir: string;
let path: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "glyph-store-"));
	path = join(dir, "prompts.jsonl");
});
afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe("jsonl io", () => {
	test("readJsonl returns empty for a missing file", () => {
		expect(readJsonl(path)).toEqual([]);
	});

	test("writeJsonl then readJsonl round-trips records", () => {
		const records = [{ a: 1 }, { a: 2 }];
		writeJsonl(path, records);
		expect(readJsonl(path)).toEqual(records);
	});

	test("appendJsonl adds a line without rewriting", () => {
		writeJsonl(path, [{ a: 1 }]);
		appendJsonl(path, { a: 2 });
		expect(readJsonl(path)).toEqual([{ a: 1 }, { a: 2 }]);
	});

	test("writeJsonl empties the file for no records", () => {
		writeJsonl(path, []);
		expect(readFileSync(path, "utf8")).toBe("");
	});
});

describe("dedup views", () => {
	test("dedupById keeps the highest version per id", () => {
		const records = [
			{ id: "a", version: 1 },
			{ id: "a", version: 3 },
			{ id: "a", version: 2 },
			{ id: "b", version: 1 },
		];
		expect(dedupById(records)).toEqual([
			{ id: "a", version: 3 },
			{ id: "b", version: 1 },
		]);
	});

	test("dedupByIdLast keeps the last occurrence per id", () => {
		const records = [
			{ id: "s", name: "old" },
			{ id: "s", name: "new" },
		];
		expect(dedupByIdLast(records)).toEqual([{ id: "s", name: "new" }]);
	});

	test("getVersions returns one id ascending by version", () => {
		const records = [
			{ id: "a", version: 2 },
			{ id: "b", version: 1 },
			{ id: "a", version: 1 },
		];
		expect(getVersions(records, "a")).toEqual([
			{ id: "a", version: 1 },
			{ id: "a", version: 2 },
		]);
	});
});

describe("advisory locks", () => {
	test("acquire then release lets a second acquire succeed", async () => {
		await acquireLock(path);
		expect(existsSync(`${path}.lock`)).toBe(true);
		releaseLock(path);
		expect(existsSync(`${path}.lock`)).toBe(false);
		await acquireLock(path);
		releaseLock(path);
	});

	test("held lock blocks a second acquire until timeout", async () => {
		await acquireLock(path);
		await expect(acquireLock(path)).rejects.toBeInstanceOf(ExitError);
		releaseLock(path);
	}, 8000);

	test("reclaims a stale lock", async () => {
		const lock = `${path}.lock`;
		writeFileSync(lock, "999999");
		const stale = Date.now() / 1000 - (LOCK_STALE_MS / 1000 + 5);
		const fs = await import("node:fs");
		fs.utimesSync(lock, stale, stale);
		await acquireLock(path); // stale lock reclaimed, acquire succeeds
		releaseLock(path);
	});
});
