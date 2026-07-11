// JSONL persistence: atomic writes, advisory file locks, and current-state dedup views.

import { randomBytes } from "node:crypto";
import {
	appendFileSync,
	closeSync,
	existsSync,
	openSync,
	readFileSync,
	renameSync,
	statSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { ExitError, LOCK_RETRY_MS, LOCK_STALE_MS, LOCK_TIMEOUT_MS } from "./types.ts";

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// --- JSONL read/write ------------------------------------------------------

/** Read a JSONL file into records. Missing file yields an empty list. */
export function readJsonl<T>(path: string): T[] {
	if (!existsSync(path)) {
		return [];
	}
	const text = readFileSync(path, "utf8");
	const out: T[] = [];
	for (const line of text.split("\n")) {
		const trimmed = line.trim();
		if (trimmed) {
			out.push(JSON.parse(trimmed) as T);
		}
	}
	return out;
}

/** Atomically overwrite a JSONL file (write temp, then rename over the original). */
export function writeJsonl<T>(path: string, records: T[]): void {
	const body = records.map((r) => JSON.stringify(r)).join("\n");
	atomicWrite(path, records.length ? `${body}\n` : "");
}

/** Append one record as a new JSONL line. Callers hold the lock to serialize appends. */
export function appendJsonl<T>(path: string, record: T): void {
	appendFileSync(path, `${JSON.stringify(record)}\n`);
}

/** Write to a temp sibling then rename over the target - never a torn file. */
export function atomicWrite(path: string, content: string): void {
	const tmp = `${path}.tmp.${randomBytes(6).toString("hex")}`;
	writeFileSync(tmp, content);
	renameSync(tmp, path);
}

// --- Advisory locks --------------------------------------------------------

const lockPath = (path: string): string => `${path}.lock`;

/**
 * Acquire an advisory lock via O_CREAT|O_EXCL on `{path}.lock`. Retries every
 * LOCK_RETRY_MS up to LOCK_TIMEOUT_MS; reclaims locks older than LOCK_STALE_MS.
 */
export async function acquireLock(path: string): Promise<void> {
	const lock = lockPath(path);
	const deadline = Date.now() + LOCK_TIMEOUT_MS;
	for (;;) {
		try {
			const fd = openSync(lock, "wx");
			writeFileSync(fd, String(process.pid));
			closeSync(fd);
			return;
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
				throw err;
			}
			reclaimIfStale(lock);
			if (Date.now() >= deadline) {
				throw new ExitError(`Timed out acquiring lock: ${lock}`);
			}
			await sleep(LOCK_RETRY_MS);
		}
	}
}

function reclaimIfStale(lock: string): void {
	try {
		if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) {
			unlinkSync(lock);
		}
	} catch {
		// Lock vanished between check and stat; the next acquire attempt will settle it.
	}
}

/** Release a previously acquired lock. No-op if already gone. */
export function releaseLock(path: string): void {
	try {
		unlinkSync(lockPath(path));
	} catch {
		// Already released or reclaimed as stale.
	}
}

// --- Current-state views ---------------------------------------------------

/** Highest `version` per `id` wins - the "current state" of an append-only store. */
export function dedupById<T extends { id: string; version: number }>(records: T[]): T[] {
	const current = new Map<string, T>();
	for (const record of records) {
		const existing = current.get(record.id);
		if (!existing || record.version > existing.version) {
			current.set(record.id, record);
		}
	}
	return [...current.values()];
}

/** Last occurrence per `id` wins - for records without a version field (schemas). */
export function dedupByIdLast<T extends { id: string }>(records: T[]): T[] {
	const current = new Map<string, T>();
	for (const record of records) {
		current.set(record.id, record);
	}
	return [...current.values()];
}

/** All versions of one id, ascending by `version`. */
export function getVersions<T extends { id: string; version: number }>(
	records: T[],
	id: string,
): T[] {
	return records.filter((r) => r.id === id).sort((a, b) => a.version - b.version);
}
