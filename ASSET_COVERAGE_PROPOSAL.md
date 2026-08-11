# Proposal: close every gap in the coverage analysis

Companion to `ASSET_COVERAGE_ANALYSIS.md`. One proposed change per gap, in dependency order,
with the concrete design, the files touched, and the tests each needs.

Every change respects the standing conventions in `CLAUDE.md`: new discovery/parsing/classification
logic lands in `src/core/` with zero `vscode` imports and injected paths; every dynamic argument
passed to the `claude` CLI goes through `src/core/pluginValidation.ts`; each new core module gets a
temp-fixture test file under `test/core/`. `PROJECT_MAP.md` is updated as part of any change that
alters structure — it is the maintained map, not a changelog.

---

## Part 0 — Four cross-cutting design decisions

Everything downstream depends on these, so settle them first.

### D1. File-backed assets vs. derived entries

The current model assumes one asset equals one file. That holds for rules, output styles,
`CLAUDE.local.md`, and `.mcp.json`, but **not** for hooks and MCP servers, which are *entries inside*
a JSON file. Forcing them into `ClaudeAsset` would put a fake `filePath` on every hook.

Split them:

- **File-backed** → new `AssetType` members, discovered by `recognizeAssetType`, flowing through the
  existing scanner/tree path unchanged: `Rule`, `OutputStyle`, `McpConfig`.
- **Derived** → a new `NodeKind.Entry` descriptor built by parsing config files, carrying
  `sourcePath` (the settings file it came from), `scopeLabel` (user/project/local/managed), and a
  display label. Clicking one opens its source file. Used for hook entries and MCP server entries.

`ClaudeAsset` stays exactly as it is. Derived entries never enter the `assets` array, so token
counting, drag rules, and delete planning are untouched by them.

### D2. Scan targets that are single files, not directories

`buildScanRoots` returns directories walked by `scanDir`. Three needed targets are not directories
under an existing root: `~/.claude.json`, `<repo>/.mcp.json`, and the managed settings files.

Add to `src/core/scanRoots.ts`:

```ts
export interface ScanTargets {
  roots: ScanRoot[];
  files: { path: string; scope: AssetScope; rootPath: string }[];
}
export function buildScanTargets(
  homeClaudeDir: string, homeDir: string, registeredDirs: string[],
  workspaceDirs: string[], platform: NodeJS.Platform
): ScanTargets;
```

`buildScanRoots` stays as a thin wrapper returning `.roots` so existing tests keep passing.
`scan()` classifies each entry in `files` directly via `recognizeAssetType`, skipping the walker.
Platform is injected, never read from `process.platform` inside core.

### D3. A settings-layer model

Hooks, MCP approval state, policy overrides, and the settings summary all need the same thing: read
the four layers, know which one wins. One module, `src/core/settingsLayers.ts`:

```ts
export type SettingsScope = 'managed' | 'local' | 'project' | 'user';
export interface SettingsLayer { scope: SettingsScope; path: string; data: Record<string, unknown>; exists: boolean }
export function readSettingsLayers(paths: {...}): SettingsLayer[];      // ordered: managed → local → project → user
export function effectiveValue<T>(layers: SettingsLayer[], key: string): { value: T | undefined; from: SettingsScope | undefined };
export function contributorsFor(layers: SettingsLayer[], key: string): SettingsScope[];
```

Precedence is managed > local > project > user, matching the documented order. Permission rules and
`claudeMdExcludes` **merge** across layers rather than override, so `effectiveValue` needs a
per-key strategy (`override` default, `merge-array` for the documented merging keys). Getting this
wrong would misreport policy, so it is worth its own test table.

### D4. `listDirectory` currently hides dotfiles

`src/tree/assetTreeProvider.ts:60` skips any entry starting with `.`. That is right for `.DS_Store`
inside a skill folder, and wrong the moment a mirrored listing needs to show `.mcp.json` or
`.claude-plugin/`. Give `listDirectory` an options argument (`{ showDotfiles?: boolean }`), set only
for the new container mirrors. Default behavior is unchanged.

---

## Part 1 — Cheap, additive, no risk to existing behavior

### C1 — `CLAUDE.local.md` (analysis §2.4)

`src/core/assetFactory.ts:29` matches `basename === 'CLAUDE.md'` exactly. Widen to
`basename === 'CLAUDE.md' || basename === 'CLAUDE.local.md'`, keep `AssetType.ClaudeMd`, and derive
the name from the basename instead of the hardcoded `'CLAUDE.md'` at line 103. `isRootClaudeMd`
(`src/core/scanner.ts:208`) already gates placement correctly and needs no change — the local file
sits beside `CLAUDE.md` at exactly the same locations.

Token counting treats it as always-loaded, which is correct: it loads alongside `CLAUDE.md`.

*Tests*: `assetFactory.test.ts` — recognition and name derivation; `scanner.test.ts` — a
`CLAUDE.local.md` at a project root is picked up, one nested under `src/` is not.

### C2 — `claude` CLI preflight (analysis §4.4)

New `src/services/claudeCli.ts`: `detectClaudeCli(): Promise<boolean>` runs `claude --version` once
during `activate`, caches the result, and sets the context key `claudeAssets.cliAvailable`. Every
plugin command's `when` clause in `package.json` gains `&& claudeAssets.cliAvailable`; a sibling
`when: !claudeAssets.cliAvailable` menu entry surfaces one command,
`claudeAssets.cliMissing`, whose handler explains that plugin management needs the Claude Code CLI
on PATH and offers **Open Docs**.

`runClaude` (`src/extension.ts:165`) additionally re-checks on failure so a CLI installed
mid-session is picked up on the next refresh.

*Tests*: the detection helper is thin and IO-bound; cover the context-key wiring in
`test/integration/extension.test.ts` with the existing `vscode` mock.

### C3 — Creation templates for the files a repo actually needs (analysis §3.2)

Two shapes, because some assets are named by the user and some have fixed filenames.

Extend `src/core/assetCreation.ts`:

```ts
// named: Skill, Subagent, Command, Rule, OutputStyle  (existing createAsset path)
// fixed: CLAUDE.md, CLAUDE.local.md, settings.json, settings.local.json, .mcp.json
export type FixedAsset = 'claudeMd' | 'claudeLocalMd' | 'settings' | 'settingsLocal' | 'mcpConfig';
export function fixedAssetTemplate(kind: FixedAsset): string;
export function fixedAssetPath(kind: FixedAsset, baseDir: string): string;
export function createFixedAsset(kind: FixedAsset, baseDir: string): string;
```

`createFixedAsset` reuses the existing guards verbatim: refuse an existing target, `mkdir -p` the
parent, return the absolute path. `assetTemplate` gains `Rule` (frontmatter with a commented-out
`paths:` block) and `OutputStyle` (`name` / `description` / `keep-coding-instructions`) and keeps
throwing for everything else.

Templates are deliberately minimal — a `settings.json` template is `{}` plus a comment-free skeleton,
not an opinionated starter, because settings files are merged across layers and a fat template
creates conflicts the user did not ask for.

New commands `claudeAssets.createClaudeMd`, `createSettings`, `createMcpConfig`, wired to the
container node (Global root, a project folder, an added-directory folder) via `dirPath`, shown only
when the target does not already exist. The `.mcp.json` target is the **repo root**, not `.claude/`.

*Tests*: `assetCreation.test.ts` — each template parses (YAML frontmatter via the existing
`parseFrontmatter`, JSON via `JSON.parse`), each path resolves to the documented location, existing
targets are refused.

### C4 — Generic `.claude/` listing (analysis §5)

The structural fix. A new node under each container, built by
`src/core/claudeDirContents.ts`:

```ts
export const KNOWN_SEGMENTS = ['skills','agents','commands','workflows','rules','output-styles','hooks','plugins','projects','worktrees'];
export function otherClaudeEntries(claudeDir: string, knownSegments: string[]): { name: string; isDir: boolean }[];
```

Everything in `.claude/` that is neither an already-grouped segment nor an already-rendered flat
leaf (`CLAUDE.md`, `settings*.json`, `keybindings.json`) appears under an **`other`** container with
`dirPath = claudeDir` and `showDotfiles: true` (per D4), lazily listed by the existing
`listDirectory` path. That single node surfaces statusline scripts, ad-hoc `.claude/` files, and
whatever convention Claude Code adds next, with no per-concept code.

The node is suppressed when empty, so nothing changes for a tidy `.claude/`.

*Tests*: `claudeDirContents.test.ts` with a temp `.claude` fixture — known segments excluded,
unknown files and dirs included, empty result when nothing is left over.

---

## Part 2 — The real content gaps

### C5 — Rules, global and per repo (analysis §2.1)

The largest content gap, and it fits the existing model almost exactly.

- `AssetType.Rule` in `src/core/types.ts`.
- `recognizeAssetType`: `*.md` under a `rules/` directory, recursively — mirroring the existing
  `agents/` and `commands/` rules at `src/core/assetFactory.ts:44-51`.
- `deriveAssetName`: subpath under `rules/` without the extension, so `rules/frontend/style.md`
  reads as `frontend/style`, matching how commands are namespaced today.
- `TYPE_LABELS` / `TYPE_SEGMENTS` / `GROUPED_TYPE_ORDER` / `ALWAYS_SHOWN_WHEN_EMPTY` in
  `src/tree/nodeDescriptors.ts:249-365` gain `Rule` → `rules`.
- The group carries `dirPath` so it mirrors the real directory (like skills and agents), which
  covers rule subdirectories and symlinked shared rule sets for free.
- `DRAGGABLE_SEGMENTS` in `src/core/dragRules.ts:10` gains `rules`, so a rule can be copied between
  a repo and `~/.claude/rules/`.
- `sectionInfo.ts` gains a `RULES` entry pointing at the memory docs page, with the
  `assetGroupRules` contextValue.

**Token accounting matters here.** `computeTokenUsage` must treat a rule without `paths:`
frontmatter as *upfront* (it loads every session, like `CLAUDE.md`) and a rule *with* `paths:` as
*rest* (it loads only when Claude touches a matching file). That distinction is the main reason a
user would look at rules in this extension at all, so it should be right on day one. Surface the
`paths` globs in the node description.

*Tests*: `assetFactory.test.ts` (recognition, nested naming), `tokenCount.test.ts` (the
paths/no-paths upfront-vs-rest split), `containerTree.test.ts` (group placement and ordering),
`dragRules.test.ts` (rules category round-trip).

### C6 — MCP servers (analysis §2.2)

Two halves: the files, then the entries.

**Files.** `AssetType.McpConfig` for `.mcp.json`, recognized by basename with a placement guard
mirroring `isRootClaudeMd` — accepted at a scan root, at a project root (a directory containing a
`.claude/`), or at a plugin root; rejected deep inside application code where an unrelated
`.mcp.json` could live. `~/.claude.json` arrives via the D2 file-target path with Global scope.

**Entries.** New `src/core/mcpServers.ts`:

```ts
export interface McpServerEntry {
  name: string;
  transport: 'stdio' | 'http' | 'sse' | 'websocket' | 'unknown';
  scope: 'project' | 'user' | 'local' | 'plugin';
  sourcePath: string;
  approval?: 'approved' | 'rejected' | 'pending';
}
export function readMcpConfig(filePath: string): McpServerEntry[];               // .mcp.json / plugin .mcp.json
export function readUserMcpServers(claudeJsonPath: string, projectDir?: string): McpServerEntry[]; // ~/.claude.json, user + per-project local
export function resolveApproval(entry, layers: SettingsLayer[], claudeJson): 'approved'|'rejected'|'pending';
```

Approval resolution reads `enableAllProjectMcpServers`, `enabledMcpjsonServers` and
`disabledMcpjsonServers` from the settings layers (D3), and the per-project
`enabledMcpServers`/`disabledMcpServers` lists from `~/.claude.json`. These two pairs govern
disjoint sets and are easy to conflate — the module doc should say so explicitly, and the test table
should cover both.

Rendered as an **`mcp`** container per section, children being `NodeKind.Entry` nodes (D1) labeled
`name`, described `transport · scope · approval`, opening the defining file on click. Read-only in
this change; see C14 for why writes are deferred.

*Tests*: `mcpServers.test.ts` — each transport shape parses, malformed JSON yields `[]` (matching
the defensive style of every reader in `pluginMetadata.ts`), the approval matrix across both
enable/disable pairs.

### C7 — Hooks (analysis §2.3)

New `src/core/hooks.ts`:

```ts
export interface HookEntry {
  event: string;            // PreToolUse, PostToolUse, SessionStart, ...
  matcher?: string;         // e.g. "Write|Edit"
  type: 'command' | 'http' | string;
  command?: string;         // or url for http hooks
  scope: SettingsScope | 'plugin';
  sourcePath: string;
}
export function readHooksFromSettings(layer: SettingsLayer): HookEntry[];
export function readPluginHooks(hooksJsonPath: string, pluginName: string): HookEntry[];
export function mergeHooks(...sets: HookEntry[][]): HookEntry[];   // all layers accumulate; none override
```

Hooks from every layer **accumulate** — a project hook does not replace a user hook — so `mergeHooks`
concatenates and sorts by event, and the tree shows the scope on each row rather than picking a
winner. `disableAllHooks` and `allowManagedHooksOnly` from the layers set a banner on the container
(`all hooks disabled by policy`), because otherwise the tree would show hooks that never run.

Rendered as a **`hooks`** container, grouped by event, each entry described
`matcher · type · scope` with the command in the tooltip. Scripts in `.claude/hooks/` are already
reachable through C4; this change additionally links an entry to its script when the command
resolves to a path under the project.

Read-only. Editing a hook means editing JSON with shell commands in it, and a GUI that writes
executable configuration deserves its own design pass rather than being tacked on here.

*Tests*: `hooks.test.ts` — settings-shaped and plugin-shaped configs, accumulation across layers,
the policy-disabled flag, malformed input yielding `[]`.

### C8 — Output styles (analysis §2.5)

Mechanically the smallest of the content gaps.

- `AssetType.OutputStyle`; recognized as `*.md` under an `output-styles/` directory.
- Name from frontmatter `name`, falling back to the filename, per the documented rule.
- Group `output-styles` with `dirPath` mirroring, `createTargetDir` set, a template in C3, and a
  `sectionInfo` entry.
- The active selection comes from the `outputStyle` settings key via D3; mark the matching node
  `· active` and note the layer it was set at.

Token treatment: an output style modifies the system prompt, so the selected one is `upfront` and
the rest are `rest`. That mirrors how the extension already reasons about skills.

*Tests*: `assetFactory.test.ts` (recognition, frontmatter-name precedence),
`containerTree.test.ts` (active marking driven by a fake settings layer).

### C9 — Nested `CLAUDE.md`, opt-in (analysis §2.9)

`ScanOptions` gains `includeNestedClaudeMd?: boolean` (default false). `isRootClaudeMd`
(`src/core/scanner.ts:208`) short-circuits to `true` when set. Backed by a new
`claudeAssets.showNestedClaudeMd` setting, off by default so no existing tree changes shape.

Nested files render inside the existing project container, described with their path relative to
the project root so `src/api/CLAUDE.md` is distinguishable from the root one.

*Tests*: `scanner.test.ts` — the same fixture with the flag on and off.

---

## Part 3 — Depth, scope, and the structural fix

### C10 — Settings summary with precedence (analysis §3.1)

Built entirely on D3. A **`settings`** container per section listing the keys that govern asset
behavior — `permissions`, `hooks`, `env`, `model`, `outputStyle`, `statusLine`, `autoMemoryEnabled`,
`autoMemoryDirectory`, `claudeMdExcludes`, `enabledPlugins`, `enabledMcpjsonServers`,
`extraKnownMarketplaces` — each row showing the effective value, the layer that won, and the layers
that also set it (`user, project → project wins`). Clicking a row opens the winning file.

This is the highest-value read-only view in the proposal: settings precedence across four layers is
the single thing users most reliably get wrong, and the extension already reads three of the four
files for other reasons.

*Tests*: `settingsLayers.test.ts` — a precedence table across all four layers, including the
merge-not-override keys and absent-file handling.

### C11 — Managed policy, read-only (analysis §2.6)

`src/core/managedSettings.ts`:

```ts
export function managedSettingsPaths(platform: NodeJS.Platform): {
  settings: string; mcp: string; claudeMd: string; dropInDir: string;
};
```

Paths per the documented locations for darwin / linux / win32, with the platform injected so tests
cover all three on any host. Drop-ins in `managed-settings.d/` are read in sorted order and merged
before the base file.

Surfaced as a **`policy`** container in the Global section, present only when at least one managed
file exists, with every node non-editable (no delete, no create, no rename — the existing
plugins-tree guard pattern in `planDelete` generalizes to a `readOnlyRoots` list). Where a managed
key overrides something shown elsewhere in the tree, that node gains a `· set by policy` suffix.

Windows registry and macOS MDM plist sources are **out of scope**: reading them needs native access
the extension does not have, and a partial policy view is worse than an honest one. The container's
tooltip says so.

*Tests*: `managedSettings.test.ts` — path derivation per platform, drop-in merge order, absent-file
handling.

### C12 — Multi-root workspaces (analysis §4.1)

The one change that touches established structure.

Today `currentProjectDir` is a single `activate`-scoped variable (`src/extension.ts:98`) feeding
every scoped plugin operation. Replace it:

```ts
// src/core/findProjectClaudeDir.ts
export function findProjectClaudeDirs(workspaceDirs: string[]): ProjectClaudeDirResult[];
export function findProjectClaudeDir(workspaceDirs: string[]): ProjectClaudeDirResult | undefined; // kept, = [0]
```

`PluginMetadataOptions` carries a `projects: ProjectClaudeDirResult[]` array, and
`buildProjectPluginsFolder` is called once per project, each folder tagged with its own
`projectDir`. `PluginFolderNodeDescriptor` and the plugins-root container gain `projectDir`, and
every scoped command reads it off the node instead of the ambient variable. When a command is
invoked without node context (the command palette) and more than one project exists, prompt with a
`showQuickPick` of project directories rather than silently picking the first.

The single-project case must render **identically** to today — that is the regression test.

*Tests*: `findProjectClaudeDir.test.ts` (plural, ordering, none); `containerTree.test.ts` (one
plugins folder per project, and byte-identical output for a single-project workspace);
`extension.test.ts` (a scoped enable uses the node's `projectDir` as cwd).

### C13 — Scoped operations for Added Directories (analysis §4.2)

Falls out of C12 almost for free. Once scoped operations read `projectDir` off the node, a
registered directory containing a `.claude` is just another project context. `deriveScope` stays
untouched — `Registered` remains the section identity, which is what keeps the three sections
separate — and the Added Directories container gains the same per-project plugins folder the
Working Directory has.

*Tests*: `containerTree.test.ts` — a registered dir with a `.claude` gets a plugins folder;
`extension.test.ts` — a scoped enable from an added directory runs with that directory as cwd.

### C14 — Rename and move (analysis §3.3)

New `src/core/renamePlan.ts`, deliberately shaped like the existing `deletePlan.ts`:

```ts
export type RenameRefusal = 'no-path' | 'plugins-managed' | 'policy-managed' | 'not-found' | 'invalid-name' | 'exists';
export function planRename(targetPath: string | undefined, newName: string, readOnlyRoots: string[]): RenamePlan;
```

Name validation reuses `isValidAssetName`. The command releases the watcher before renaming and
re-establishes it after, exactly as `deleteFile` does for the Windows `EBUSY` case
(`src/extension.ts:876`) — the same fs-handle problem applies, and `deleteWithRetry` is worth
generalizing to `fsOpWithRetry` so both share the retry policy that CI already exercises on three
platforms.

Renaming a skill directory renames the folder; renaming a command or agent renames the `.md` file.
Renaming a `CLAUDE.md` or a settings file is refused — those are fixed names.

*Tests*: `renamePlan.test.ts` (the full refusal matrix), `deleteWithRetry.test.ts` extended for the
shared retry helper.

### C15 — Namespaced commands and rules (analysis §3.4)

`isValidAssetName` stays as the strict single-segment rule. Add a sibling for the types that are
legitimately namespaced:

```ts
export function isValidAssetPath(name: string): boolean;  // splits on '/', each segment must pass isValidAssetName
```

Used for `Command` and `Rule` creation only. `createAsset` already calls `mkdir -p` on the parent
(`src/core/assetCreation.ts:153`), so `git/commit` works with no further change. `..` is rejected
segment-wise, which is what keeps the traversal guarantee intact — worth an explicit test rather
than relying on the segment rule implying it.

The `newFolder` command is additionally enabled on the commands, rules, and output-styles groups,
not just skill directories.

*Tests*: `assetCreation.test.ts` — nested creation, traversal attempts (`../x`, `a/../../b`),
absolute paths, empty segments.

### C16 — Commands and workflows mirror their directory (analysis §3.5)

`buildTypeGroups` (`src/tree/nodeDescriptors.ts:456`) builds a static child list for Command,
Workflow and Memory. Give Command and Workflow the same `dirPath` treatment skills and agents get
at line 437, so their real directories render. Memory keeps its static list — it has no single
backing directory.

Workflows stay read-only: `dirPath` drives listing, `createTargetDir` remains unset.

*Tests*: `containerTree.test.ts` — a `commands/README.md` appears; the workflows group still offers
no create target.

### C17 — Plugin contributions (analysis §2.8)

New `src/core/pluginComponents.ts`, reading an installed plugin's directory:

```ts
export interface PluginContributions {
  skills: number; agents: number; commands: number; workflows: number;
  hooks: HookEntry[]; mcpServers: McpServerEntry[];
  outputStyles: string[]; binExecutables: string[];
  lsp: boolean; monitors: boolean; themes: boolean;
}
export function readPluginContributions(installPath: string, pluginName: string): PluginContributions;
```

Reuses `readHooksFromSettings`/`readPluginHooks` (C7) and `readMcpConfig` (C6) rather than
reimplementing either. Surfaced as a summary on the plugin node's tooltip
(`3 skills · 2 hooks · 1 MCP server · 2 executables`) and as child nodes under the plugin folder,
alongside the directory listing it already shows.

The components worth flagging visually are the ones with side effects — hooks, MCP servers, and
`bin/` executables that become bare commands in the Bash tool. Those get an icon; the rest are
plain counts.

*Tests*: `pluginComponents.test.ts` — a fixture plugin with every component directory, and one with
none.

### C18 — `~/.claude.json` (analysis §2.7)

Reached via the D2 file-target path, shown as a Global-section config leaf. Because it holds OAuth
session data alongside configuration, it opens in the editor like any other config file but is
**never parsed into the tree beyond MCP servers and per-project trust flags**, and its contents are
never included in tooltips. That restraint is deliberate: it is the one file in scope that contains
credentials.

*Tests*: `scanRoots.test.ts` — the file target is emitted with Global scope; `scanner.test.ts` — it
classifies as Config without the walker.

---

## Sequencing and risk

| Phase | Changes | Risk | Why grouped |
|---|---|---|---|
| 1 | C1, C2, C3, C4 | none — purely additive | No existing node changes shape; C4 alone closes most of the "invisible files" complaint |
| 2 | D1, D2, D3, C5, C6, C7, C8, C9, C18 | low | New types and containers; existing types untouched. D1–D3 land first as plumbing with their own tests |
| 3 | C10, C11, C16, C17, C15 | low-medium | Read-heavy views on top of phase 2 plumbing |
| 4 | C12, C13, C14 | medium | C12 rewires an ambient variable used by every scoped command; C14 touches the fs-retry path CI exercises per-OS |

Phase 4 should not be bundled with anything else. `currentProjectDir` reaches into ten command
handlers, and the regression that matters — a single-root workspace rendering exactly as it does
today — is easier to prove when nothing else moved in the same change.

## Deliberately not proposed

- **Writing hooks or MCP servers from the GUI.** Both are executable configuration. A read-only view
  delivers most of the value at none of the risk; a write path deserves its own design pass.
- **Windows registry / macOS MDM policy sources.** Not reachable from an extension host. A partial
  policy view that silently omits sources is worse than one that states its boundary.
- **Parsing `~/.claude.json` beyond MCP servers and trust flags.** It holds credentials.
- **A settings editor.** C10 makes precedence legible; editing four merged JSON layers through a GUI
  is a much larger product question than an asset browser should answer.
