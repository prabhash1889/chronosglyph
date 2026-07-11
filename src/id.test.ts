import { describe, expect, test } from "bun:test";
import { generateId } from "./id.ts";

describe("generateId", () => {
	test("produces {prefix}-{4hex} shape", () => {
		expect(generateId("demo", [])).toMatch(/^demo-[0-9a-f]{4}$/);
	});

	test("never collides with existing ids", () => {
		const existing = new Set<string>();
		for (let i = 0; i < 200; i++) {
			const id = generateId("demo", existing);
			expect(existing.has(id)).toBe(false);
			existing.add(id);
		}
	});

	test("falls back to wider id when the 4-hex space is exhausted", () => {
		// All 65536 four-hex ids taken -> must widen.
		const all = new Set<string>();
		for (let i = 0; i < 0x10000; i++) {
			all.add(`demo-${i.toString(16).padStart(4, "0")}`);
		}
		expect(generateId("demo", all)).toMatch(/^demo-[0-9a-f]{8}$/);
	});
});
