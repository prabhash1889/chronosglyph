// Central output layer. ALL user-facing output goes through here - handlers never console.log.
import chalk from "chalk";

let quiet = false;
let jsonMode = false;

export function setQuiet(value: boolean): void {
	quiet = value;
}
export function isQuiet(): boolean {
	return quiet;
}
export function setJsonMode(value: boolean): void {
	jsonMode = value;
}
export function isJsonMode(): boolean {
	return jsonMode;
}

// --- Redaction -------------------------------------------------------------

const SENSITIVE_KEY = /(password|token|secret|apikey|npmtoken)/i;
// key=value inside free strings, quote-aware value capture.
const INLINE_SECRET =
	/\b([\w.]*(?:password|token|secret|apikey)[\w.]*)\s*=\s*("[^"]*"|'[^']*'|\S+)/gi;

const REDACTED = "[redacted]";

/** Deep-scrub sensitive keys and inline `key=value` secrets before any output. */
export function redact<T>(value: T): T {
	if (typeof value === "string") {
		return value.replace(INLINE_SECRET, (_m, key) => `${key}=${REDACTED}`) as T;
	}
	if (Array.isArray(value)) {
		return value.map((item) => redact(item)) as T;
	}
	if (value && typeof value === "object") {
		const out: Record<string, unknown> = {};
		for (const [key, val] of Object.entries(value)) {
			out[key] = SENSITIVE_KEY.test(key) ? REDACTED : redact(val);
		}
		return out as T;
	}
	return value;
}

// --- Palette and formatting ------------------------------------------------

export const palette = {
	primary: chalk.rgb(122, 162, 247),
	success: chalk.rgb(158, 206, 106),
	warning: chalk.rgb(224, 175, 104),
	error: chalk.rgb(247, 118, 142),
	muted: chalk.rgb(86, 95, 137),
	id: chalk.rgb(187, 154, 247),
};

export const c = {
	primary: (s: string) => palette.primary(s),
	success: (s: string) => palette.success(s),
	warning: (s: string) => palette.warning(s),
	error: (s: string) => palette.error(s),
	muted: (s: string) => palette.muted(s),
	bold: (s: string) => chalk.bold(s),
	dim: (s: string) => chalk.dim(s),
};

export const icons = {
	success: "✔",
	error: "✖",
	warning: "!",
	info: "i",
	arrow: "→",
	bullet: "•",
};

export const fmt = {
	success: (s: string) => `${palette.success(icons.success)} ${s}`,
	error: (s: string) => `${palette.error(icons.error)} ${s}`,
	warning: (s: string) => `${palette.warning(icons.warning)} ${s}`,
	info: (s: string) => `${palette.primary(icons.info)} ${s}`,
	id: (s: string) => palette.id(s),
};

// --- Emitters --------------------------------------------------------------

/** Print a line to stdout unless quiet. Suppressed entirely in JSON mode. */
export function humanOut(message: string): void {
	if (quiet || jsonMode) {
		return;
	}
	process.stdout.write(`${message}\n`);
}

/** Print a redacted JSON envelope to stdout. */
export function jsonOut(payload: unknown): void {
	process.stdout.write(`${JSON.stringify(redact(payload), null, 2)}\n`);
}

/** Report an error. In JSON mode emits a redacted `{ error }` envelope, else a formatted line. */
export function errorOut(message: string): void {
	if (jsonMode) {
		process.stderr.write(`${JSON.stringify(redact({ error: message }))}\n`);
		return;
	}
	process.stderr.write(`${fmt.error(message)}\n`);
}
