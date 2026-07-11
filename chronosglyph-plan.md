# Chronosglyph - Build Plan

Chronosglyph is the git-native prompt-management CLI for Chronos agent workflows.

Important: glyph has **no plotting/visualization**. "Render" means resolving prompt inheritance into a flat section list. The only drawing is an ASCII inheritance tree (`cg tree`).

## Application naming contract (normative)

- Binaries: `chronosglyph` and `cg` only.
- Store: `.glyph/`; config: `.glyph/config.yaml`.
- Environment prefix: `GLYPH_*`.
- Commands, JSON envelopes, schemas, IDs, docs, and emitted metadata use Glyph vocabulary.
- No alternate legacy commands, directories, environment variables, or package aliases.

---

## 0. What the product is (mental model)

- AI agent projects accumulate dozens of prompt `.md` files that share 60%+ identical content. Chronosglyph replaces loose `.md` files with structured, composed, versioned prompt records.
- A **prompt** is a JSONL record made of named **sections** (`role`, `constraints`, `workflow`, ...).
- Prompts compose via:
  - `extends` (single inheritance) - child inherits parent's sections
  - `mixins` (array, merged left-to-right)
  - Section merge rules: same name = **override**, new name = **append**, empty body = **remove** inherited section
  - Max depth 5, circular-reference detection with a descriptive error (`Circular inheritance: A -> B -> A`)
- Every update **appends** a new JSONL line with an incremented version (append-only store). Current state = highest version per id.
- Prompts are validated against **schemas** (required sections + regex rules) and **emitted** to plain `.md` files (or `.ts` modules when `emitAs` ends in `.ts`).
- Chronosglyph is an authoring tool, not a runtime dependency: agents consume the emitted files, never call `cg`.
- Explicitly out of scope (do NOT build): prompt execution against an LLM, `{{var}}` interpolation, A/B testing, daemon, binary DB, remote sync, custom git merge driver, JSONL compaction/GC, web UI.

### Typical lifecycle
```
cg init      -> creates .glyph/ (config.yaml, prompts.jsonl, schemas.jsonl, .gitignore)
cg create    -> prompt stored as versioned JSONL record
cg update    -> appends a new version line (never overwrites)
cg render    -> resolves inheritance/mixins, composes sections
cg emit      -> writes plain .md/.ts to target dir
cg sync      -> git add + commit of .glyph/ + emitted files
git push     -> teammates get the same prompts, diffable in PRs
```

### Renames from glyph
| Thing | Chronosglyph value |
|---|---|
| binary | `chronosglyph` / `cg` |
| store dir | `.glyph/` |
| package | `chronosglyph` |
| prompt ids | `{project}-XXXX` |

---

## Phase 1 - Repo scaffold and toolchain

**Step 1.1 - Init project.** `D:\project\chronos\chronosglyph`, `git init`, `bun init`. `package.json`: `"type": "module"`, `"bin": {"chronosglyph": "src/index.ts", "cg": "src/index.ts"}`, `engines.bun >= 1.0.0`. No build step - Bun runs `.ts` directly.

**Step 1.2 - Dependencies.** Runtime (only 3): `commander` (CLI framework), `chalk` (colors), `ajv` (JSON Schema validation, used only by `cg config set`). Dev: `typescript`, `@types/bun`, `@biomejs/biome`, `knip`.

**Step 1.3 - tsconfig.json.** Strict, ES2022, module ESNext, `moduleResolution: "bundler"`, `allowImportingTsExtensions`, `noEmit`, `noUncheckedIndexedAccess`, `noFallthroughCasesInSwitch`, `isolatedModules`. All relative imports end in `.ts`.

**Step 1.4 - biome.json.** Tabs, 100-char width. Errors on: `any`, unused variables/imports, non-const. Kebab-case filenames. Cognitive complexity max 15.

**Step 1.5 - package.json scripts (initial).** `lint`, `lint:fix`, `typecheck` (`tsc --noEmit`), `test` (`bun test`), `test:ci` (`bun test --coverage --reporter=junit --reporter-outfile=./junit.xml`). Quality-gate scripts come in Phase 8.

**Step 1.6 - Testing conventions (adopt from day one).** Tests colocated as `*.test.ts` next to source. No mocks - real filesystem via `mkdtemp`, cleanup in `afterEach`. `describe("<unit>")` + `test("verb-led ...")`, no `should`/`it`. Use `process.exitCode = 1` (or thrown `ExitError`), never `process.exit(1)`, so tests can call command functions directly.

---

## Phase 2 - Core types and constants (`src/types.ts`, ~80 lines)

**Step 2.1 - Section.** `{ name: string; body: string; required?: boolean }`. Empty `body` is the deletion signal in inheritance.

**Step 2.2 - Prompt.**
```ts
{
  id: string;                 // "{project}-{4hex}"
  name: string;               // unique across active prompts
  description?: string;
  version: number;            // starts at 1
  sections: Section[];
  extends?: string;
  mixins?: string[];
  tags?: string[];
  schema?: string;
  emitAs?: string;            // filename; ".ts" suffix switches emitter
  emitDir?: string;           // per-prompt override
  pinned?: number;
  frontmatter?: Record<string, unknown>;  // shallow-merged across chain
  memory?: MemoryBlock;
  extends_memory?: boolean;
  status: "draft" | "active" | "archived";
  createdAt: string;
  updatedAt: string;
}
```

**Step 2.3 - Schema and ValidationRule.** `Schema { id ("schema-{4hex}"), name, requiredSections: string[], optionalSections?, rules?: ValidationRule[], createdAt, updatedAt }`. `ValidationRule { section, pattern, message }`.

**Step 2.4 - MemoryBlock.** `{ prime?: { domains?: string[]; files?: string[] }; budget?: number; on_empty?: "skip" | "warn" | "error" }`. Metadata passthrough only - chronosglyph never shells out to the memory tool.

**Step 2.5 - Config and EmitTarget.** `Config { project, version, targets?: Record<string, EmitTarget> }`, `EmitTarget { dir, default?: boolean, tags?: string[] }`.

**Step 2.6 - ExitError.** `class ExitError extends Error { exitCode: number }` - thrown inside lock blocks so `finally` still releases the lock.

**Step 2.7 - Constants.** `LOCK_STALE_MS=30000`, `LOCK_RETRY_MS=50`, `LOCK_TIMEOUT_MS=5000`, `MAX_INHERIT_DEPTH=5`.

---

## Phase 3 - Foundation modules (build + test each before moving on)

**Step 3.1 - `src/output.ts` (~125 lines).** ALL user-facing output goes through here - handlers never `console.log`.
- `setQuiet/isQuiet`, `isJsonMode`
- `humanOut`, `jsonOut`, `errorOut`
- `redact()` scrubs sensitive keys before any output: `npmToken`, `apiKey`, `secret`, any `*.password/token/secret/apiKey`, and `key=value` patterns inside strings
- `palette` (chalk RGB), `c` color helpers, `icons`, `fmt` (success/error/warning/info/id)
- Respect `NO_COLOR` (chalk does this automatically)

**Step 3.2 - `src/id.ts` (~25 lines).** `generateId(prefix, existingIds)`: 4 random hex chars (`node:crypto` randomBytes), collision-checked against existing ids; after 100 collisions fall back to 8 hex.

**Step 3.3 - `src/store.ts` (~145 lines).** Persistence layer:
- `readJsonl<T>(path)` / `writeJsonl<T>` / `appendJsonl<T>` - one JSON record per line
- Atomic writes: write to `{path}.tmp.{random}` then rename over the original
- Advisory locks: `acquireLock(path)` creates `{path}.lock` with `O_CREAT|O_EXCL`; retry every 50ms, timeout 5s, delete locks older than 30s as stale; `releaseLock(path)`
- `dedupById` (highest `version` per `id` wins - the "current state" view), `dedupByIdLast` (for schemas, no version field), `getVersions(id)`
- Tests: concurrent lock contention, stale-lock cleanup, dedup ordering

**Step 3.4 - `src/yaml.ts` (~310 lines).** Hand-rolled YAML parser/serializer for `config.yaml` (no runtime YAML dependency):
- `parseYaml`: indentation-based maps, arrays, quoted scalars, inline `#` comments
- `serializeYaml`
- `parseScalarOrFlow`: flow syntax `[a,b]` / `{k:v}` for `cg config set` values - bracket-depth and quote-aware splitting (`splitFlow`, `findFlowKeyColon`)
- Documented limitations: no anchors, no tags, no multiline scalars
- This module is high logic density - write exhaustive tests

**Step 3.5 - `src/frontmatter.ts` (~350 lines).** Separate, richer YAML parser for `.md` frontmatter:
- `extractFrontmatter(content) -> { metadata, body }` - handles nested mappings, sequences of scalars, sequences of mappings (`- key: val` plus continuation fields)
- `renderFrontmatter(metadata) -> string` - serializer with `needsQuoting`/`maybeQuote` ambiguity guards
- Same limitations as yaml.ts; exhaustive tests

**Step 3.6 - `src/config.ts` (~110 lines).** `loadConfig(dir)` / `saveConfig(dir, config)` for `.glyph/config.yaml`. Validate and use the `targets` map directly; do not accept alternate config keys.

**Step 3.7 - `src/config-schema.ts` (~80 lines).** `configSchema()` returns the JSON Schema (draft-07, `additionalProperties: false`) describing config.yaml. Consumed by `cg config schema` (wire contract for external UIs) and by ajv in `cg config set`.

**Step 3.8 - `src/markers.ts` (~30 lines).** HTML-comment marker helpers for `cg onboard` (injecting a managed section into CLAUDE.md/AGENTS.md): `wrapInMarkers`, `hasMarkerSection`, `detectStatus`, `replaceMarkerSection`, marker constants + `ONBOARD_VERSION`.

---

## Phase 4 - The composition engine (the heart)

**Step 4.1 - `src/render.ts` (~210 lines).** Public API: `resolvePrompt(name, prompts, version?) -> RenderResult` where `RenderResult = { sections, frontmatter, resolvedFrom: string[], version, memory? }`.

**Step 4.2 - `findPrompt`.** Exact version if requested, else highest `version` among same-name records (reduce). Respect `pinned` at the call sites that pass a version.

**Step 4.3 - `resolveInner` (recursive) algorithm:**
1. Cycle guard: if name is already in `visited`, throw `Circular inheritance: a -> b -> ...`; if `visited.length >= MAX_INHERIT_DEPTH (5)`, throw depth error.
2. Base case (no extends, no mixins): return own sections with empty-body sections filtered out.
3. Recursive case, precedence `extends < mixin1 < ... < mixinN < focal`:
   - Resolve `extends` parent first (shared `visited`)
   - Apply each mixin left-to-right; each mixin resolves on a COPIED `[...visited]` branch so diamonds (same ancestor via extends and mixin) are allowed, but cycles through the focal node still throw
   - Apply the focal prompt's own sections last
4. Frontmatter merges by spread `{...base, ...own}` (shallow, last wins).
5. `resolvedFrom` accumulates the provenance chain.

**Step 4.4 - `mergeSections(parent, child)` - the core merge primitive.** Start from a copy of the parent list; for each child section:
- empty body -> splice out the matching parent section (deletion)
- name matches -> replace in place (preserves position)
- new name -> append

**Step 4.5 - Memory resolution (`mergeMemory`, `unionPreserveOrder`).** Gated by `extends_memory`: default (false/absent) = focal `memory` wholesale overrides, no inheritance. `true` = union parent+mixins+focal: domains/files unioned preserving parent order first, budget/on_empty last-wins. When the result is undefined, OMIT the `memory` key entirely (absent is semantically distinct from empty).

**Step 4.6 - `src/validate.ts` (~200 lines).** `validatePrompt(prompt, schema, allPrompts) -> ValidationResult { valid, errors, warnings }`: check required sections present after resolution, run regex `rules` per section. `validateMemory(prompt)` checks memory block shape. `ValidationError { section, rule, message }`.

**Step 4.7 - Tests.** This phase deserves the densest tests: override/append/remove, ordering, depth limit, cycles (direct, indirect, via mixin), diamonds, frontmatter merge, memory override vs merge, pinned versions. Add a `render.smoke.test.ts`.

---

## Phase 5 - CLI shell (`src/index.ts`, ~210 lines)

**Step 5.1 - Bootstrap.** Shebang `#!/usr/bin/env bun`. Timing start via `performance.now()`. Early `--quiet/-q` detection before Commander -> `setQuiet(true)`. Special case: `--version --json` prints rich metadata and exits before Commander. `export const VERSION = "0.1.0"` here (must stay in sync with package.json - CI-enforced later).

**Step 5.2 - Commander program.** `new Command("cg")`; help and examples use Chronosglyph naming.

**Step 5.3 - Lazy command registration.** Dynamically `await import("./commands/x.ts")` each command module and call its `register<Cmd>Command(program)`. Lazy imports keep cold start fast.

**Step 5.4 - Unknown-command handler.** `program.on("command:*")` -> Levenshtein `editDistance` (DP), threshold <= 2, print "Did you mean ...".

**Step 5.5 - Error handling.** `program.parseAsync().then(print [timing] if --timing).catch(...)`: `ExitError` -> its exit code; other errors via `errorOut`/`jsonOut`. Set `process.exitCode`, never `process.exit`.

**Step 5.6 - The uniform command pattern (used by every command file).** Each `src/commands/<cmd>.ts` exports:
- `export default async function <cmd>(args: string[], json: boolean)` - the logic, parses `args` manually, callable directly in tests without Commander
- `export function register<Cmd>Command(program)` - Commander wiring whose `.action(opts)` re-serializes opts back into `string[]` and calls the default function

**Read-command skeleton:** `join(cwd, ".glyph", "prompts.jsonl")` -> `readJsonl<Prompt>` -> `dedupById` -> compute -> `jsonOut`/`humanOut`.

**Write-command skeleton:** `acquireLock` -> `readJsonl` -> `dedupById` -> validate -> build new record -> `appendJsonl` (never rewrite) -> `releaseLock` in `finally`; errors thrown as `ExitError`.

---

## Phase 6 - Commands, wave 1: the core loop (init -> create -> show -> render -> emit)

Build one command end-to-end first (create), confirm the pattern, then batch the rest. Every command: `--json` support, colocated `*.test.ts`.

**Step 6.1 - `init.ts` (~80 lines).** Scaffold `.glyph/`: `config.yaml` (project name from dir or flag, version), empty `prompts.jsonl` + `schemas.jsonl`, `.gitignore` ignoring `*.lock`. Append `merge=union` gitattributes for the two JSONL files to the project root `.gitattributes`.

**Step 6.2 - `create.ts` (~250 lines).** Flags for name, description, sections (repeatable `--section name=body` or stdin), extends, mixins, tags, schema, emitAs/emitDir, frontmatter, memory. Generate id via `generateId(project, existing)`, version 1, status draft or active, timestamps. Reject duplicate active names. Lock/append pattern.

**Step 6.3 - `show.ts` (~115 lines).** Show one prompt record; support `name@version` addressing.

**Step 6.4 - `list.ts` (~105 lines).** List prompts (filter by status/tag), table in human mode, array in `--json`.

**Step 6.5 - `render.ts` command (~120 lines).** Resolve via `resolvePrompt`, print composed markdown or the JSON render envelope (sections, frontmatter, resolvedFrom, version, memory when present).

**Step 6.6 - `emit.ts` (~365 lines).** The hot path:
- `loadConfig` -> read+dedup prompts -> for each requested (or `--all` active) prompt: `resolvePrompt` -> render to file content -> compare with existing file (idempotent skip unless `--force`) -> `mkdirSync` + write
- `resolveEmitDir(prompt, config)` order: (1) per-prompt `emitDir` -> (2) first target whose `tags` match a prompt tag -> (3) target with `default: true` -> (4) fallback `agents/`
- `formatSections`: single section = raw body; multiple = `## <name>\n\n<body>` joined by blank lines
- `promptToMarkdown`: frontmatter block (`---`) from `{name, description?, ...frontmatter}` via `renderFrontmatter` + sections
- `promptToTypeScript` (when `emitAs` ends `.ts`): `export const NAME_UPPER_SNAKE = \`...\`;` with `escapeTemplateLiteral` guarding backticks, `${`, `\`
- `--check` mode: report stale files, exit 1
- Export `resolveEmitDir`, `toExportName`, `escapeTemplateLiteral` (doctor reuses them)

**Milestone check:** at this point `cg init && cg create && cg render && cg emit` works end to end. Test it manually as a user would.

---

## Phase 7 - Commands, wave 2: lifecycle, schemas, everything else

**Step 7.1 - `update.ts` (~330 lines).** Mutate any prompt field or sections -> append new version (increment). Section edits: add/replace/remove by name.

**Step 7.2 - `history.ts` (~85 lines).** Version timeline for one prompt (all JSONL lines for the id).

**Step 7.3 - `diff.ts` (~150 lines).** `cg diff <name> <v1> <v2>`: section-aware, not text diff. Export pure `diffSections(from, to)`: name->body maps, union of names, classify each as added/removed/modified/unchanged.

**Step 7.4 - `pin.ts` (~170 lines).** `pin`/`unpin` a prompt to a version (stored as `pinned` metadata on a new version line); render/emit respect it.

**Step 7.5 - `archive.ts` (~90 lines).** Set `status: "archived"` via a new version. Archived prompts excluded from `emit --all` and name-uniqueness.

**Step 7.6 - `schema.ts` (~355 lines).** Subcommands `schema create/show/list/rule add`. Store in `schemas.jsonl` (dedupByIdLast).

**Step 7.7 - `validate.ts` command (~165 lines).** `validate [name]` / `--all`: resolve each prompt, run `validatePrompt` + `validateMemory`, report errors/warnings, nonzero exit on invalid.

**Step 7.8 - `import.ts` (~200 lines).** Import existing `.md`: extract YAML frontmatter; `--split` (default) splits on `##` headings into sections (names lowercased, spaces to hyphens), pre-heading content becomes an `intro` section; `--no-split` produces a single `body` section.

**Step 7.9 - `tree.ts` (~125 lines).** ASCII inheritance tree:
- Ancestors: walk `extends` upward (cycle-guarded), reverse so root prints first, indented `"  ".repeat(i)`, dimmed
- Focal node: bold-cyan, `(vN)`, ` + mixin1, mixin2` label
- Descendants: children = prompts whose `extends` matches; also list mixin users; recursive with `├── ` connectors
- `--json`: nested `{name, children[], mixinUsers[]}`

**Step 7.10 - `stats.ts` (~65 lines).** Aggregate counts (prompts by status, versions, schemas, tags).

**Step 7.11 - `sync.ts` (~110 lines).** `git add` + `commit` of `.glyph/` + emitted files via `Bun.spawnSync`.

**Step 7.12 - `config.ts` command (~380 lines).** `config schema` (print JSON Schema), `show`, `set`, `unset`. `set` parses values via `parseScalarOrFlow`, validates the FULL post-write document with ajv (draft-07, `$schema` URI stripped before compile) before persisting, holds the lock, and writes atomically.

**Step 7.13 - `prime.ts` (~195 lines).** Print agent workflow context (custom prompt named `prime` if present, else a built-in default).

**Step 7.14 - `onboard.ts` (~155 lines).** Inject/refresh a marker-wrapped chronosglyph section into CLAUDE.md/AGENTS.md using `markers.ts`; detect fresh/current/outdated status.

**Step 7.15 - `upgrade.ts` (~95 lines).** Self-upgrade: `fetch` npm registry, compare versions, run the install. (Skip until published; stub with a clear message initially.)

**Step 7.16 - `completions.ts` (~610 lines).** Generate bash/zsh/fish completion scripts. Leaf feature, build late.

**Step 7.17 - `doctor.ts` (~795 lines).** 8 health checks, each returning a `DoctorCheck`: `checkConfig`, `checkPromptsIntegrity`, `checkSchemasIntegrity`, `checkSchemaValidation`, `checkMemoryShape`, `checkMemoryDomains` (cross-check against `.memory/memory.config.yaml` if present), `checkInheritance` (broken parents/cycles), `checkEmitStaleness`. Also cleans stale `.lock` files. Reuses `resolveEmitDir` from emit.ts (the one intentional command-to-command import).

**Full command surface (24):** archive, completions, config, create, diff, doctor, emit, history, import, init, list, onboard, pin, prime, render, schema, show, stats, sync, tree, unpin, update, upgrade, validate.

---

## Phase 8 - Quality gates and dev workflow

**Step 8.1 - `scripts/check-all.ts`.** Canonical quiet gate runner (`bun run check:all`, alias `verify`). Ordered manifest: `lint -> typecheck -> check:agents -> check:dups -> check:deps -> check:size -> check:debt -> [gen:docs:check] -> check:coverage -> check:ci-parity`. Conditional gates run only if the script exists in package.json. `CHECK_ALL_VERBOSE=1` streams output; `--bail` stops at first failure. Tally at the end.

**Step 8.2 - Budgets (`budgets/*.json`) + gate scripts (`scripts/`).** Ratchets only tighten:
- `check:size` - per-file line-count budgets, hard cap 500
- `check:debt` - every TODO/FIXME/HACK/XXX must carry a tracker ref
- `check:dups` - jscpd, minTokens 100, threshold 3% (`.jscpd.json`)
- `check:deps` - knip unused/undeclared deps (`knip.json`)
- `check:coverage` - per-file floors (start ~functions 75% / lines 72%)
- `check:agents` - AGENTS.md file references must resolve
- `check:ci-parity` - proves CI manifest and check:all stay equivalent (`scripts/ci-parity-config.json` aliases `test:ci` -> `check:coverage`)

**Step 8.3 - Docs generator.** `gen:docs` regenerates `docs/cli-reference.md` from the live Commander tree; `gen:docs:check` fails if stale. Regenerate whenever the CLI surface changes.

**Step 8.4 - Git hooks.** `scripts/hooks/pre-commit` runs `bun run lint` + `bun run typecheck`; wire via `prepare` script: `git config core.hooksPath scripts/hooks`.

**Step 8.5 - Version bump script.** `bun run version:bump <major|minor|patch>` updates BOTH `package.json` version and `src/index.ts` `VERSION` (they must stay in sync).

---

## Phase 9 - Docs, CI, dogfooding

**Step 9.1 - Docs.** README.md (what/why/quickstart), SPEC.md (data model + invariants from Phase 0/2/4), AGENTS.md + CLAUDE.md (repo conventions: no mocks, ExitError, output.ts only, kebab-case, gate list), RUNBOOK.md, CHANGELOG.md (Keep-a-Changelog), `docs/architecture.mmd` (emit hot-path diagram), `docs/cli-reference.md` (generated).

**Step 9.2 - CI (`.github/workflows/ci.yml`).** On push/PR: setup-bun -> `bun install` -> `bun run check:all` -> `bun run test:ci` -> upload junit.xml + lcov artifacts.

**Step 9.3 - Publish workflow (optional, later).** Compare package.json version vs registry, verify `VERSION` const matches, `npm publish`, tag `vX.Y.Z`, GitHub release from CHANGELOG section.

**Step 9.4 - Dogfood.** Run `cg init` inside the chronosglyph repo itself; manage chronosglyph's own agent prompts (`base-agent`, `code-review`, `release`, ...) with `cg`, emit to `agents/` and `.claude/commands/` via tag routing.

---

## Definition of Done (v1)

- All 24 commands implemented and tested; `--json` on every command; global flags work; NO_COLOR respected
- Core invariants verified by tests: append-only versioning, dedup-on-read, override/append/remove merge, depth-5 + cycle detection, mixin left-to-right precedence, diamond allowed, memory override-vs-merge, section-aware diff, emit idempotency + target resolution order, config validate-before-write, lock/atomic-write behavior, redaction
- `bun run check:all` exits 0 (all gates green), strict typecheck clean, lint clean, CI green
- `docs/cli-reference.md` generated and current; version synced in both places
- End-to-end smoke: init -> create (with extends + mixin) -> update -> render -> validate -> emit -> diff -> tree -> sync in a scratch repo

## Suggested build order recap (dependency-driven)

`types -> output -> id -> store -> yaml -> frontmatter -> config -> config-schema -> markers -> render -> validate -> index.ts + create (prove the pattern) -> init/show/list/render/emit (core loop works) -> update/history/diff/pin/archive -> schema/validate/import -> tree/stats/sync/config/prime/onboard -> upgrade/completions/doctor -> gates -> docs/CI -> dogfood`

Reference files to read while building: `glyph/src/types.ts`, `glyph/src/render.ts`, `glyph/src/store.ts`, `glyph/src/index.ts`, `glyph/src/commands/emit.ts`, `glyph/SPEC.md`, `glyph/V1_DONE.md`, `glyph/docs/cli-reference.md` (note: SPEC.md describes an older 17-command V1; trust AGENTS.md/V1_DONE.md/cli-reference.md where they disagree).
