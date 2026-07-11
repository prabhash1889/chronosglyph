import { describe, expect, test } from "bun:test";
import { Ajv } from "ajv";
import { configSchema } from "./config-schema.ts";

// Strip the $schema URI before compile, mirroring `cg config set`.
function compile() {
	const { $schema, ...schema } = configSchema();
	void $schema;
	return new Ajv({ allErrors: true }).compile(schema);
}

describe("configSchema", () => {
	test("accepts a valid config", () => {
		const validate = compile();
		expect(
			validate({
				project: "demo",
				version: "1.0.0",
				targets: { agents: { dir: "agents", default: true, tags: ["core"] } },
			}),
		).toBe(true);
	});

	test("rejects unknown top-level keys", () => {
		expect(compile()({ project: "demo", version: "1", extra: 1 })).toBe(false);
	});

	test("rejects a target missing dir", () => {
		expect(compile()({ project: "demo", version: "1", targets: { a: { default: true } } })).toBe(
			false,
		);
	});

	test("requires project and version", () => {
		expect(compile()({ project: "demo" })).toBe(false);
	});
});
