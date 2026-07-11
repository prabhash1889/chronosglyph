// Hand-rolled YAML for .glyph/config.yaml - no runtime YAML dependency.
// Limitations (documented, tested): no anchors/aliases, no tags, no multiline
// scalars, no block sequences of maps (frontmatter.ts owns that richer shape).

export type YamlValue = string | number | boolean | null | YamlValue[] | { [k: string]: YamlValue };

// --- Line preprocessing ----------------------------------------------------

interface Line {
	indent: number;
	content: string;
}

/** Strip a trailing `#` comment that is outside quotes and preceded by whitespace/start. */
function stripComment(line: string): string {
	let quote: string | null = null;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (quote) {
			if (ch === quote) {
				quote = null;
			}
		} else if (ch === '"' || ch === "'") {
			quote = ch;
		} else if (ch === "#" && (i === 0 || line[i - 1] === " " || line[i - 1] === "\t")) {
			return line.slice(0, i);
		}
	}
	return line;
}

function preprocess(text: string): Line[] {
	const out: Line[] = [];
	for (const raw of text.split("\n")) {
		const stripped = stripComment(raw);
		if (stripped.trim() === "" || stripped.trim() === "---" || stripped.trim() === "...") {
			continue;
		}
		const indent = stripped.length - stripped.trimStart().length;
		out.push({ indent, content: stripped.slice(indent).trimEnd() });
	}
	return out;
}

// --- Flow-aware scanning ---------------------------------------------------

interface ScanState {
	depth: number;
	quote: string | null;
}

/** Advance the scan state one char; return true if the char is structural (top level, unquoted). */
function classifyChar(state: ScanState, ch: string): boolean {
	if (state.quote) {
		if (ch === state.quote) state.quote = null;
		return false;
	}
	if (ch === '"' || ch === "'") {
		state.quote = ch;
		return false;
	}
	if (ch === "[" || ch === "{") {
		state.depth++;
		return false;
	}
	if (ch === "]" || ch === "}") {
		state.depth--;
		return false;
	}
	return state.depth === 0;
}

/** Mark indices that sit at bracket-depth 0 and outside quotes - the structural positions. */
function topLevelMask(s: string): boolean[] {
	const mask = new Array<boolean>(s.length).fill(false);
	const state: ScanState = { depth: 0, quote: null };
	for (let i = 0; i < s.length; i++) {
		mask[i] = classifyChar(state, s[i] ?? "");
	}
	return mask;
}

function colonSeparates(s: string, i: number, requireSpace: boolean): boolean {
	const next = s[i + 1];
	return !requireSpace || next === undefined || next === " " || next === "\t";
}

/** Index of the top-level `:` splitting key/value, or -1. `requireSpace` enforces `key: value`. */
export function findFlowKeyColon(s: string, requireSpace = false): number {
	const mask = topLevelMask(s);
	for (let i = 0; i < s.length; i++) {
		if (mask[i] && s[i] === ":" && colonSeparates(s, i, requireSpace)) {
			return i;
		}
	}
	return -1;
}

/** Split a flow body on top-level commas, respecting nested brackets and quotes. */
export function splitFlow(inner: string): string[] {
	const mask = topLevelMask(inner);
	const parts: string[] = [];
	let start = 0;
	for (let i = 0; i < inner.length; i++) {
		if (mask[i] && inner[i] === ",") {
			parts.push(inner.slice(start, i));
			start = i + 1;
		}
	}
	const tail = inner.slice(start);
	if (tail.trim() !== "" || parts.length > 0) {
		parts.push(tail);
	}
	return parts;
}

// --- Scalar / flow parsing -------------------------------------------------

const NUMBER = /^-?\d+(\.\d+)?$/;

function unquote(s: string): string {
	const q = s[0];
	const body = s.slice(1, -1);
	if (q === "'") {
		return body.replace(/''/g, "'");
	}
	return body
		.replace(/\\n/g, "\n")
		.replace(/\\t/g, "\t")
		.replace(/\\"/g, '"')
		.replace(/\\\\/g, "\\");
}

function isQuoted(s: string): boolean {
	return (s[0] === '"' && s.endsWith('"')) || (s[0] === "'" && s.endsWith("'"));
}

function parseFlowArray(s: string): YamlValue[] {
	const inner = s.slice(1, -1).trim();
	return inner === "" ? [] : splitFlow(inner).map((p) => parseScalarOrFlow(p));
}

function parsePrimitive(s: string): YamlValue {
	if (s === "true") return true;
	if (s === "false") return false;
	if (s === "null" || s === "~") return null;
	if (NUMBER.test(s)) return Number(s);
	return s;
}

/** Parse one scalar or flow collection - the value form used by `cg config set`. */
export function parseScalarOrFlow(raw: string): YamlValue {
	const s = raw.trim();
	if (s === "") return "";
	if (isQuoted(s)) return unquote(s);
	if (s[0] === "[" && s.endsWith("]")) return parseFlowArray(s);
	if (s[0] === "{" && s.endsWith("}")) return parseFlowMap(s.slice(1, -1));
	return parsePrimitive(s);
}

function parseFlowMap(inner: string): { [k: string]: YamlValue } {
	const map: { [k: string]: YamlValue } = {};
	if (inner.trim() === "") {
		return map;
	}
	for (const part of splitFlow(inner)) {
		const colon = findFlowKeyColon(part);
		if (colon === -1) {
			continue;
		}
		const key = unquoteKey(part.slice(0, colon).trim());
		map[key] = parseScalarOrFlow(part.slice(colon + 1));
	}
	return map;
}

function unquoteKey(k: string): string {
	if ((k[0] === '"' && k.endsWith('"')) || (k[0] === "'" && k.endsWith("'"))) {
		return unquote(k);
	}
	return k;
}

// --- Block parsing ---------------------------------------------------------

function parseNode(lines: Line[], i: number, indent: number): [YamlValue, number] {
	if (lines[i]?.content.startsWith("- ") || lines[i]?.content === "-") {
		return parseSeq(lines, i, indent);
	}
	return parseMap(lines, i, indent);
}

function parseMap(lines: Line[], start: number, indent: number): [YamlValue, number] {
	const map: { [k: string]: YamlValue } = {};
	let i = start;
	while (i < lines.length) {
		const line = lines[i];
		if (line === undefined || line.indent !== indent || line.content.startsWith("- ")) {
			break;
		}
		const colon = findFlowKeyColon(line.content, true);
		if (colon === -1) {
			break;
		}
		const key = unquoteKey(line.content.slice(0, colon).trim());
		const rest = line.content.slice(colon + 1).trim();
		if (rest === "") {
			const child = lines[i + 1];
			if (child !== undefined && child.indent > indent) {
				const [value, next] = parseNode(lines, i + 1, child.indent);
				map[key] = value;
				i = next;
			} else {
				map[key] = null;
				i++;
			}
		} else {
			map[key] = parseScalarOrFlow(rest);
			i++;
		}
	}
	return [map, i];
}

function parseSeq(lines: Line[], start: number, indent: number): [YamlValue, number] {
	const arr: YamlValue[] = [];
	let i = start;
	while (i < lines.length) {
		const line = lines[i];
		if (line === undefined || line.indent !== indent || !line.content.startsWith("-")) {
			break;
		}
		const item = line.content.replace(/^-\s*/, "");
		if (item === "") {
			const child = lines[i + 1];
			if (child !== undefined && child.indent > indent) {
				const [value, next] = parseNode(lines, i + 1, child.indent);
				arr.push(value);
				i = next;
			} else {
				arr.push(null);
				i++;
			}
		} else {
			arr.push(parseScalarOrFlow(item));
			i++;
		}
	}
	return [arr, i];
}

/** Parse a full YAML document. Empty input yields an empty map. */
export function parseYaml(text: string): YamlValue {
	const lines = preprocess(text);
	if (lines.length === 0) {
		return {};
	}
	return parseNode(lines, 0, lines[0]?.indent ?? 0)[0];
}

// --- Serialization ---------------------------------------------------------

const BARE_SCALAR = /^[A-Za-z0-9_./-]+$/;

function needsQuoting(s: string): boolean {
	if (s === "") return true;
	if (s !== s.trim()) return true;
	if (s === "true" || s === "false" || s === "null" || s === "~") return true;
	if (NUMBER.test(s)) return true;
	return !BARE_SCALAR.test(s);
}

function quote(s: string): string {
	return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t")}"`;
}

function serializeScalar(value: YamlValue): string {
	if (value === null || value === undefined) return "null";
	if (typeof value === "boolean" || typeof value === "number") return String(value);
	return needsQuoting(value as string) ? quote(value as string) : (value as string);
}

function isPlainObject(v: YamlValue): v is { [k: string]: YamlValue } {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

function serializeFlowArray(arr: YamlValue[]): string {
	return `[${arr.map((v) => serializeScalar(v)).join(", ")}]`;
}

function emitMap(obj: { [k: string]: YamlValue }, indent: number, lines: string[]): void {
	const pad = "  ".repeat(indent);
	for (const [rawKey, value] of Object.entries(obj)) {
		const key = needsQuoting(rawKey) ? quote(rawKey) : rawKey;
		if (isPlainObject(value)) {
			if (Object.keys(value).length === 0) {
				lines.push(`${pad}${key}: {}`);
			} else {
				lines.push(`${pad}${key}:`);
				emitMap(value, indent + 1, lines);
			}
		} else if (Array.isArray(value)) {
			if (value.length === 0 || value.every((v) => !isPlainObject(v) && !Array.isArray(v))) {
				lines.push(`${pad}${key}: ${serializeFlowArray(value)}`);
			} else {
				lines.push(`${pad}${key}:`);
				emitSeq(value, indent, lines);
			}
		} else {
			lines.push(`${pad}${key}: ${serializeScalar(value)}`);
		}
	}
}

function emitSeq(arr: YamlValue[], indent: number, lines: string[]): void {
	const pad = "  ".repeat(indent);
	for (const item of arr) {
		if (isPlainObject(item)) {
			lines.push(`${pad}-`);
			emitMap(item, indent + 1, lines);
		} else {
			lines.push(`${pad}- ${serializeScalar(item)}`);
		}
	}
}

/** Serialize a map document back to YAML text with a trailing newline. */
export function serializeYaml(value: { [k: string]: YamlValue }): string {
	const lines: string[] = [];
	emitMap(value, 0, lines);
	return lines.length ? `${lines.join("\n")}\n` : "";
}
