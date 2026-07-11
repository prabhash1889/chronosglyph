import { describe, expect, test } from "bun:test";
import {
	detectStatus,
	hasMarkerSection,
	ONBOARD_VERSION,
	replaceMarkerSection,
	wrapInMarkers,
} from "./markers.ts";

describe("markers", () => {
	test("wrapInMarkers round-trips through hasMarkerSection", () => {
		const section = wrapInMarkers("managed body");
		expect(hasMarkerSection(section)).toBe(true);
		expect(hasMarkerSection("# plain doc")).toBe(false);
	});

	test("detectStatus classifies fresh/current/outdated", () => {
		expect(detectStatus("# plain")).toBe("fresh");
		expect(detectStatus(wrapInMarkers("x"))).toBe("current");
		expect(detectStatus(wrapInMarkers("x", ONBOARD_VERSION + 1))).toBe("outdated");
	});

	test("replaceMarkerSection appends when absent", () => {
		const out = replaceMarkerSection("# Doc\n", wrapInMarkers("body"));
		expect(out).toBe(`# Doc\n\n${wrapInMarkers("body")}\n`);
	});

	test("replaceMarkerSection swaps an existing block in place", () => {
		const doc = `# Doc\n\n${wrapInMarkers("old")}\n\n## After`;
		const out = replaceMarkerSection(doc, wrapInMarkers("new"));
		expect(out).toContain("new");
		expect(out).not.toContain("old");
		expect(out).toContain("## After");
	});
});
