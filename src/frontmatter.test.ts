import { describe, expect, test } from "bun:test";
import { extractFrontmatter, maybeQuote, renderFrontmatter } from "./frontmatter.ts";

describe("extractFrontmatter", () => {
	test("returns empty metadata when no fence", () => {
		expect(extractFrontmatter("# Title\n\nbody")).toEqual({
			metadata: {},
			body: "# Title\n\nbody",
		});
	});

	test("splits fenced metadata from body", () => {
		const md = `---
name: base-agent
description: A base agent
tags: [core, base]
---
# Heading

Body text.`;
		const { metadata, body } = extractFrontmatter(md);
		expect(metadata).toEqual({
			name: "base-agent",
			description: "A base agent",
			tags: ["core", "base"],
		});
		expect(body).toBe("# Heading\n\nBody text.");
	});

	test("parses nested maps", () => {
		const md = `---
memory:
  prime:
    domains: [a, b]
  budget: 1000
---
x`;
		expect(extractFrontmatter(md).metadata).toEqual({
			memory: { prime: { domains: ["a", "b"] }, budget: 1000 },
		});
	});

	test("parses sequences of mappings with continuation fields", () => {
		const md = `---
authors:
  - name: Ada
    role: lead
  - name: Bob
reviewers:
  - Carol
---
body`;
		expect(extractFrontmatter(md).metadata).toEqual({
			authors: [{ name: "Ada", role: "lead" }, { name: "Bob" }],
			reviewers: ["Carol"],
		});
	});

	test("unterminated fence is treated as no frontmatter", () => {
		const md = "---\nname: x\nno closing fence";
		expect(extractFrontmatter(md)).toEqual({ metadata: {}, body: md });
	});
});

describe("maybeQuote", () => {
	test("quotes ambiguous scalars only", () => {
		expect(maybeQuote("plain")).toBe("plain");
		expect(maybeQuote("has: colon")).toBe('"has: colon"');
		expect(maybeQuote("true")).toBe('"true"');
		expect(maybeQuote("123")).toBe('"123"');
		expect(maybeQuote(123)).toBe("123");
		expect(maybeQuote(true)).toBe("true");
		expect(maybeQuote(null)).toBe("null");
		expect(maybeQuote("Hello world")).toBe("Hello world");
	});
});

describe("renderFrontmatter round-trip", () => {
	test("re-extracts to the same metadata", () => {
		const metadata = {
			name: "base-agent",
			description: "Git-native prompt-management",
			tags: ["core", "base"],
			memory: { prime: { domains: ["eng"] }, budget: 500 },
			authors: [{ name: "Ada", role: "lead" }, { name: "Bob" }],
			flag: true,
			count: 3,
		};
		const rendered = renderFrontmatter(metadata);
		const wrapped = `---\n${rendered}---\nbody`;
		expect(extractFrontmatter(wrapped).metadata).toEqual(metadata);
	});
});
