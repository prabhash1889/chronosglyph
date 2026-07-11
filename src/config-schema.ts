// JSON Schema (draft-07) for .glyph/config.yaml - the wire contract for external
// UIs (`cg config schema`) and the validator ajv runs in `cg config set`.

/** Return the draft-07 JSON Schema describing config.yaml. */
export function configSchema(): Record<string, unknown> {
	return {
		$schema: "http://json-schema.org/draft-07/schema#",
		$id: "https://chronosglyph.dev/schemas/config.json",
		title: "Chronosglyph config",
		type: "object",
		additionalProperties: false,
		required: ["project", "version"],
		properties: {
			project: { type: "string", minLength: 1 },
			version: { type: "string", minLength: 1 },
			targets: {
				type: "object",
				additionalProperties: {
					type: "object",
					additionalProperties: false,
					required: ["dir"],
					properties: {
						dir: { type: "string", minLength: 1 },
						default: { type: "boolean" },
						tags: { type: "array", items: { type: "string" } },
					},
				},
			},
		},
	};
}
