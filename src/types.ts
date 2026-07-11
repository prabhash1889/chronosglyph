// Core domain types and constants for chronosglyph.

/** A named block of prompt content. Empty `body` is the deletion signal during inheritance. */
export interface Section {
	name: string;
	body: string;
	required?: boolean;
}

/** Memory metadata passthrough - chronosglyph never shells out to the memory tool. */
export interface MemoryBlock {
	prime?: { domains?: string[]; files?: string[] };
	budget?: number;
	on_empty?: "skip" | "warn" | "error";
}

export type PromptStatus = "draft" | "active" | "archived";

/** A versioned prompt record. Each update appends a new line with an incremented version. */
export interface Prompt {
	id: string; // "{project}-{4hex}"
	name: string; // unique across active prompts
	description?: string;
	version: number; // starts at 1
	sections: Section[];
	extends?: string;
	mixins?: string[];
	tags?: string[];
	schema?: string;
	emitAs?: string; // filename; ".ts" suffix switches emitter
	emitDir?: string; // per-prompt override
	pinned?: number;
	frontmatter?: Record<string, unknown>; // shallow-merged across chain
	memory?: MemoryBlock;
	extends_memory?: boolean;
	status: PromptStatus;
	createdAt: string;
	updatedAt: string;
}

/** A single regex validation rule applied to one section. */
export interface ValidationRule {
	section: string;
	pattern: string;
	message: string;
}

/** A schema describing required sections and regex rules for prompts. */
export interface Schema {
	id: string; // "schema-{4hex}"
	name: string;
	requiredSections: string[];
	optionalSections?: string[];
	rules?: ValidationRule[];
	createdAt: string;
	updatedAt: string;
}

/** A single emit destination and its routing tags. */
export interface EmitTarget {
	dir: string;
	default?: boolean;
	tags?: string[];
}

/** The `.glyph/config.yaml` document. */
export interface Config {
	project: string;
	version: string;
	targets?: Record<string, EmitTarget>;
}

/**
 * Thrown to unwind the stack with a specific exit code. Used inside lock blocks
 * so `finally` still releases the lock. Handlers set `process.exitCode`, never `process.exit`.
 */
export class ExitError extends Error {
	exitCode: number;
	constructor(message: string, exitCode = 1) {
		super(message);
		this.name = "ExitError";
		this.exitCode = exitCode;
	}
}

export const LOCK_STALE_MS = 30_000;
export const LOCK_RETRY_MS = 50;
export const LOCK_TIMEOUT_MS = 5_000;
export const MAX_INHERIT_DEPTH = 5;
