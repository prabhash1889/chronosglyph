import { describe, expect, test } from "bun:test";
import {
	findFlowKeyColon,
	parseScalarOrFlow,
	parseYaml,
	serializeYaml,
	splitFlow,
	type YamlValue,
} from "./yaml.ts";

describe("parseScalarOrFlow", () => {
	test("coerces primitives", () => {
		expect(parseScalarOrFlow("true")).toBe(true);
		expect(parseScalarOrFlow("false")).toBe(false);
		expect(parseScalarOrFlow("null")).toBe(null);
		expect(parseScalarOrFlow("~")).toBe(null);
		expect(parseScalarOrFlow("42")).toBe(42);
		expect(parseScalarOrFlow("-3.5")).toBe(-3.5);
		expect(parseScalarOrFlow("1.0.0")).toBe("1.0.0");
		expect(parseScalarOrFlow("agents")).toBe("agents");
	});

	test("unquotes strings", () => {
		expect(parseScalarOrFlow('"a: b"')).toBe("a: b");
		expect(parseScalarOrFlow("'it''s'")).toBe("it's");
		expect(parseScalarOrFlow('"tab\\tend"')).toBe("tab\tend");
	});

	test("parses flow arrays and maps", () => {
		expect(parseScalarOrFlow("[a, b, c]")).toEqual(["a", "b", "c"]);
		expect(parseScalarOrFlow("[]")).toEqual([]);
		expect(parseScalarOrFlow("{dir: agents, default: true}")).toEqual({
			dir: "agents",
			default: true,
		});
		expect(parseScalarOrFlow("[[1, 2], [3]]")).toEqual([[1, 2], [3]]);
	});
});

describe("flow helpers", () => {
	test("splitFlow respects nesting and quotes", () => {
		expect(splitFlow("a, b, c")).toEqual(["a", " b", " c"]);
		expect(splitFlow("[1, 2], 3")).toEqual(["[1, 2]", " 3"]);
		expect(splitFlow('"a, b", c')).toEqual(['"a, b"', " c"]);
	});

	test("findFlowKeyColon honours requireSpace and quotes", () => {
		expect(findFlowKeyColon("url: http://x", true)).toBe(3);
		expect(findFlowKeyColon("dir:agents", true)).toBe(-1);
		expect(findFlowKeyColon("k:v")).toBe(1);
	});
});

describe("parseYaml", () => {
	test("parses nested config with comments and flow tags", () => {
		const text = `# top comment
project: demo
version: 1.0.0
targets:
  agents:
    dir: agents   # inline comment
    default: true
    tags: [core, base]
  claude:
    dir: .claude/commands
`;
		expect(parseYaml(text)).toEqual({
			project: "demo",
			version: "1.0.0",
			targets: {
				agents: { dir: "agents", default: true, tags: ["core", "base"] },
				claude: { dir: ".claude/commands" },
			},
		});
	});

	test("parses block scalar sequences", () => {
		expect(parseYaml("items:\n  - one\n  - two\n")).toEqual({ items: ["one", "two"] });
	});

	test("empty document is an empty map", () => {
		expect(parseYaml("")).toEqual({});
		expect(parseYaml("# only a comment\n")).toEqual({});
	});
});

describe("serializeYaml round-trip", () => {
	test("re-parses to the same structure", () => {
		const value: { [k: string]: YamlValue } = {
			project: "demo",
			version: "1.0.0",
			targets: {
				agents: { dir: "agents", default: true, tags: ["core", "base"] },
				empty: {},
			},
			notes: "has: colon",
		};
		const text = serializeYaml(value);
		expect(parseYaml(text)).toEqual(value);
	});

	test("quotes ambiguous scalars", () => {
		const text = serializeYaml({ a: "true", b: "123", c: "plain" });
		expect(text).toBe('a: "true"\nb: "123"\nc: plain\n');
		expect(parseYaml(text)).toEqual({ a: "true", b: "123", c: "plain" });
	});
});
