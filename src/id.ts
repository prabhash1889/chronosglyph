import { randomBytes } from "node:crypto";

/**
 * Generate `{prefix}-{hex}` unique against `existingIds`. Uses 4 hex chars; after
 * 100 collisions falls back to 8 hex to widen the space.
 */
export function generateId(prefix: string, existingIds: Iterable<string>): string {
	const taken = new Set(existingIds);
	for (let attempt = 0; attempt < 100; attempt++) {
		const candidate = `${prefix}-${randomBytes(2).toString("hex")}`;
		if (!taken.has(candidate)) {
			return candidate;
		}
	}
	// ponytail: after 100 collisions the 4-hex space is crowded; widen once. No further loop needed.
	let candidate = `${prefix}-${randomBytes(4).toString("hex")}`;
	while (taken.has(candidate)) {
		candidate = `${prefix}-${randomBytes(4).toString("hex")}`;
	}
	return candidate;
}
