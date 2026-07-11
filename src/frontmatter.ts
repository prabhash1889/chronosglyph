// Richer YAML for .md frontmatter: nested maps, scalar sequences, and sequences
// of mappings (`- key: val` plus continuation fields) that config.yaml never needs.
// Shares the flow/scalar primitives with yaml.ts; adds block seq-of-maps parsing.
import { findFlowKeyColon, parseScalarOrFlow, type YamlValue } from "./yaml.ts";

export interface Frontmatter {
	metadata: Record<string, unknown>;
	body: string;
}

interface Line {
	indent: number;
	content: string;
}

function stripComment(line: string): string {
	let quote: string | null = null;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (quote) {
			if (ch === quote) quote = null;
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
		if (stripped.trim() === "") {
			continue;
		}
		const indent = stripped.length - stripped.trimStart().length;
		out.push({ indent, content: stripped.slice(indent).trimEnd() });
	}
	return out;
}

function unquoteKey(k: string): string {
	if ((k[0] === '"' && k.endsWith('"')) || (k[0] === "'" && k.endsWith("'"))) {
		return parseScalarOrFlow(k) as string;
	}
	return k;
}

function parseBlock(lines: Line[], i: number, indent: number): [YamlValue, number] {
	if (lines[i]?.content.startsWith("-")) {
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
				const [value, next] = parseBlock(lines, i + 1, child.indent);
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
		const dash = /^-\s*/.exec(line.content)?.[0].length ?? 1;
		const after = line.content.slice(dash);
		if (after === "") {
			i = pushNestedBlock(lines, i, indent, arr);
		} else if (findFlowKeyColon(after, true) !== -1) {
			i = pushSeqMap(lines, i, indent + dash, after, arr);
		} else {
			arr.push(parseScalarOrFlow(after));
			i++;
		}
	}
	return [arr, i];
}

function pushNestedBlock(lines: Line[], i: number, indent: number, arr: YamlValue[]): number {
	const child = lines[i + 1];
	if (child !== undefined && child.indent > indent) {
		const [value, next] = parseBlock(lines, i + 1, child.indent);
		arr.push(value);
		return next;
	}
	arr.push(null);
	return i + 1;
}

/** A `- key: val` element: first field on the dash line, continuation fields at `childIndent`. */
function pushSeqMap(
	lines: Line[],
	i: number,
	childIndent: number,
	after: string,
	arr: YamlValue[],
): number {
	const synthetic: Line[] = [{ indent: childIndent, content: after }, ...lines.slice(i + 1)];
	const [value, consumed] = parseMap(synthetic, 0, childIndent);
	arr.push(value);
	return i + consumed;
}

/** Split leading `---` fenced YAML from the markdown body. */
export function extractFrontmatter(content: string): Frontmatter {
	const lines = content.split("\n");
	if (lines[0]?.trim() !== "---") {
		return { metadata: {}, body: content };
	}
	let close = -1;
	for (let i = 1; i < lines.length; i++) {
		if (lines[i]?.trim() === "---") {
			close = i;
			break;
		}
	}
	if (close === -1) {
		return { metadata: {}, body: content };
	}
	const parsed = parseFrontmatterYaml(lines.slice(1, close).join("\n"));
	const body = lines
		.slice(close + 1)
		.join("\n")
		.replace(/^\n/, "");
	return { metadata: parsed, body };
}

function parseFrontmatterYaml(text: string): Record<string, unknown> {
	const prepared = preprocess(text);
	if (prepared.length === 0) {
		return {};
	}
	const value = parseBlock(prepared, 0, prepared[0]?.indent ?? 0)[0];
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

// --- Serialization ---------------------------------------------------------

const BARE_SCALAR = /^[A-Za-z0-9_./ -]*[A-Za-z0-9_./-]$/;
const NUMBERISH = /^-?\d+(\.\d+)?$/;

function needsQuoting(s: string): boolean {
	if (s === "") return true;
	if (s !== s.trim()) return true;
	if (s === "true" || s === "false" || s === "null" || s === "~") return true;
	if (NUMBERISH.test(s)) return true;
	if (/[:#[\]{}"'>|*&!%@`,]/.test(s)) return true;
	return !BARE_SCALAR.test(s);
}

function quote(s: string): string {
	return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t")}"`;
}

/** Quote a scalar only when leaving it bare would be ambiguous. */
export function maybeQuote(value: unknown): string {
	if (value === null || value === undefined) return "null";
	if (typeof value === "boolean" || typeof value === "number") return String(value);
	const s = String(value);
	return needsQuoting(s) ? quote(s) : s;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

function emitValue(key: string, value: unknown, indent: number, lines: string[]): void {
	const pad = "  ".repeat(indent);
	if (isPlainObject(value)) {
		if (Object.keys(value).length === 0) {
			lines.push(`${pad}${key}: {}`);
		} else {
			lines.push(`${pad}${key}:`);
			emitMap(value, indent + 1, lines);
		}
	} else if (Array.isArray(value)) {
		emitArray(key, value, indent, lines);
	} else {
		lines.push(`${pad}${key}: ${maybeQuote(value)}`);
	}
}

function emitArray(key: string, value: unknown[], indent: number, lines: string[]): void {
	const pad = "  ".repeat(indent);
	if (value.length === 0) {
		lines.push(`${pad}${key}: []`);
		return;
	}
	if (value.every((v) => !isPlainObject(v) && !Array.isArray(v))) {
		lines.push(`${pad}${key}: [${value.map((v) => maybeQuote(v)).join(", ")}]`);
		return;
	}
	lines.push(`${pad}${key}:`);
	for (const item of value) {
		emitSeqItem(item, indent + 1, lines);
	}
}

function emitSeqItem(item: unknown, indent: number, lines: string[]): void {
	const pad = "  ".repeat(indent);
	if (!isPlainObject(item)) {
		lines.push(`${pad}- ${maybeQuote(item)}`);
		return;
	}
	const entries = Object.entries(item);
	const [firstKey, firstVal] = entries[0] ?? ["", null];
	// First field rides the dash line; the rest indent to align under it.
	const first: string[] = [];
	emitValue(firstKey, firstVal, 0, first);
	lines.push(`${pad}- ${first[0]}`);
	for (const extra of first.slice(1)) {
		lines.push(`${pad}  ${extra}`);
	}
	for (const [k, v] of entries.slice(1)) {
		emitValue(k, v, indent + 1, lines);
	}
}

function emitMap(obj: Record<string, unknown>, indent: number, lines: string[]): void {
	for (const [rawKey, value] of Object.entries(obj)) {
		const key = needsQuoting(rawKey) ? quote(rawKey) : rawKey;
		emitValue(key, value, indent, lines);
	}
}

/** Serialize frontmatter metadata to YAML text (no `---` fences; caller wraps). */
export function renderFrontmatter(metadata: Record<string, unknown>): string {
	const lines: string[] = [];
	emitMap(metadata, 0, lines);
	return lines.length ? `${lines.join("\n")}\n` : "";
}
