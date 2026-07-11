import { afterEach, describe, expect, test } from "bun:test";
import { isJsonMode, isQuiet, redact, setJsonMode, setQuiet } from "./output.ts";

afterEach(() => {
	setQuiet(false);
	setJsonMode(false);
});

describe("output flags", () => {
	test("setQuiet/isQuiet round-trip", () => {
		expect(isQuiet()).toBe(false);
		setQuiet(true);
		expect(isQuiet()).toBe(true);
	});

	test("setJsonMode/isJsonMode round-trip", () => {
		setJsonMode(true);
		expect(isJsonMode()).toBe(true);
	});
});

describe("redact", () => {
	test("scrubs sensitive keys at any depth", () => {
		const input = {
			project: "demo",
			apiKey: "abc123",
			nested: { npmToken: "t", password: "p", safe: "keep" },
		};
		expect(redact(input)).toEqual({
			project: "demo",
			apiKey: "[redacted]",
			nested: { npmToken: "[redacted]", password: "[redacted]", safe: "keep" },
		});
	});

	test("scrubs inline key=value secrets in strings", () => {
		expect(redact("run --token=hunter2 now")).toBe("run --token=[redacted] now");
		expect(redact('api_secret="s3cr3t" ok')).toBe("api_secret=[redacted] ok");
	});

	test("recurses arrays and leaves plain values", () => {
		expect(redact([{ secret: "x" }, "clean", 42])).toEqual([{ secret: "[redacted]" }, "clean", 42]);
	});
});
