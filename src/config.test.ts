import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configPath, loadConfig, saveConfig } from "./config.ts";
import { type Config, ExitError } from "./types.ts";

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "glyph-config-"));
	mkdirSync(join(dir, ".glyph"));
});
afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe("loadConfig", () => {
	test("throws when config is absent", () => {
		expect(() => loadConfig(dir)).toThrow(ExitError);
	});

	test("parses project, version, and targets", () => {
		writeFileSync(
			configPath(dir),
			"project: demo\nversion: 1.0.0\ntargets:\n  agents:\n    dir: agents\n    default: true\n    tags: [core]\n",
		);
		expect(loadConfig(dir)).toEqual({
			project: "demo",
			version: "1.0.0",
			targets: { agents: { dir: "agents", default: true, tags: ["core"] } },
		});
	});

	test("coerces a numeric version to string", () => {
		writeFileSync(configPath(dir), "project: demo\nversion: 2\n");
		expect(loadConfig(dir).version).toBe("2");
	});

	test("rejects a config missing project", () => {
		writeFileSync(configPath(dir), "version: 1.0.0\n");
		expect(() => loadConfig(dir)).toThrow(ExitError);
	});
});

describe("saveConfig", () => {
	test("round-trips through loadConfig", () => {
		const config: Config = {
			project: "demo",
			version: "1.0.0",
			targets: { claude: { dir: ".claude/commands", tags: ["cmd"] } },
		};
		saveConfig(dir, config);
		expect(loadConfig(dir)).toEqual(config);
	});
});
