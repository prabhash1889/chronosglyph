// Load and save .glyph/config.yaml as a validated Config.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { atomicWrite } from "./store.ts";
import { type Config, type EmitTarget, ExitError } from "./types.ts";
import { parseYaml, serializeYaml, type YamlValue } from "./yaml.ts";

/** Path to the config file for a project root. */
export function configPath(dir: string): string {
	return join(dir, ".glyph", "config.yaml");
}

/** Load and validate `.glyph/config.yaml`. Throws if absent or malformed. */
export function loadConfig(dir: string): Config {
	const path = configPath(dir);
	if (!existsSync(path)) {
		throw new ExitError("No .glyph/config.yaml found. Run `cg init` first.");
	}
	return toConfig(parseYaml(readFileSync(path, "utf8")));
}

/** Serialize and atomically write a Config to `.glyph/config.yaml`. */
export function saveConfig(dir: string, config: Config): void {
	atomicWrite(configPath(dir), serializeYaml(toYaml(config)));
}

function toConfig(raw: YamlValue): Config {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		throw new ExitError("config.yaml must be a mapping.");
	}
	const project = raw.project;
	const version = raw.version;
	if (typeof project !== "string" || project === "") {
		throw new ExitError("config.yaml is missing a `project` name.");
	}
	if (version === undefined || version === null) {
		throw new ExitError("config.yaml is missing a `version`.");
	}
	const config: Config = { project, version: String(version) };
	if (raw.targets !== undefined) {
		config.targets = toTargets(raw.targets);
	}
	return config;
}

function toTargets(raw: YamlValue): Record<string, EmitTarget> {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		throw new ExitError("config.yaml `targets` must be a mapping.");
	}
	const targets: Record<string, EmitTarget> = {};
	for (const [name, value] of Object.entries(raw)) {
		targets[name] = toTarget(name, value);
	}
	return targets;
}

function toTarget(name: string, raw: YamlValue): EmitTarget {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		throw new ExitError(`config.yaml target \`${name}\` must be a mapping.`);
	}
	if (typeof raw.dir !== "string" || raw.dir === "") {
		throw new ExitError(`config.yaml target \`${name}\` needs a \`dir\`.`);
	}
	const target: EmitTarget = { dir: raw.dir };
	if (typeof raw.default === "boolean") {
		target.default = raw.default;
	}
	if (Array.isArray(raw.tags)) {
		target.tags = raw.tags.map((t) => String(t));
	}
	return target;
}

function toYaml(config: Config): { [k: string]: YamlValue } {
	const out: { [k: string]: YamlValue } = { project: config.project, version: config.version };
	if (config.targets) {
		const targets: { [k: string]: YamlValue } = {};
		for (const [name, target] of Object.entries(config.targets)) {
			const entry: { [k: string]: YamlValue } = { dir: target.dir };
			if (target.default !== undefined) entry.default = target.default;
			if (target.tags) entry.tags = target.tags;
			targets[name] = entry;
		}
		out.targets = targets;
	}
	return out;
}
