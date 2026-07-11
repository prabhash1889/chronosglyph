// HTML-comment markers delimiting the chronosglyph-managed section in CLAUDE.md/AGENTS.md.

export const ONBOARD_VERSION = 1;

const MARKER_END = "<!-- chronosglyph:managed:end -->";
const markerStart = (version: number): string => `<!-- chronosglyph:managed:start v${version} -->`;
const BLOCK_RE =
	/<!-- chronosglyph:managed:start v(\d+) -->[\s\S]*?<!-- chronosglyph:managed:end -->/;

export type OnboardStatus = "fresh" | "current" | "outdated";

/** Wrap body in versioned start/end markers. */
export function wrapInMarkers(body: string, version: number = ONBOARD_VERSION): string {
	return `${markerStart(version)}\n${body}\n${MARKER_END}`;
}

/** True if the document already contains a managed section. */
export function hasMarkerSection(doc: string): boolean {
	return BLOCK_RE.test(doc);
}

/** Classify the managed section: absent (fresh), matching (current), or stale (outdated). */
export function detectStatus(doc: string): OnboardStatus {
	const match = BLOCK_RE.exec(doc);
	if (match === null) {
		return "fresh";
	}
	return Number(match[1]) === ONBOARD_VERSION ? "current" : "outdated";
}

/** Replace an existing managed block with `section`, or append it if none exists. */
export function replaceMarkerSection(doc: string, section: string): string {
	if (hasMarkerSection(doc)) {
		return doc.replace(BLOCK_RE, section);
	}
	return doc.trim() === "" ? `${section}\n` : `${doc.trimEnd()}\n\n${section}\n`;
}
