# Asset coverage analysis

What a Claude Code user needs to reach in order to manage their setup — globally (`~/.claude`,
`~/.claude.json`, managed policy) and per repository (`.claude/`, repo root, worktrees) — measured
against what this extension currently discovers and acts on.

Verified against the Claude Code docs (settings, memory, hooks, MCP, output styles,
plugins-reference) and against the code in `src/` as of this branch.

---

## 1. What the extension covers today

| Asset | Global (`~/.claude`) | Per repo (`.claude/`) | Read | Create | Delete | Copy |
|---|---|---|---|---|---|---|
| Skills (`skills/<name>/SKILL.md`) | yes | yes | full dir tree | yes | yes | yes |
| Subagents (`agents/**/*.md`) | yes | yes | full dir tree | yes | yes | yes |
| Slash commands (`commands/**/*.md`) | yes | yes | recognized files only | yes | yes | yes |
| Workflows (`workflows/**/*.{js,mjs,cjs}`) | yes | yes | recognized files only | no (read-only by design) | yes | no |
| Auto memory (`~/.claude/projects/*/memory/*.md`) | yes | n/a | yes | no | yes | no |
| `CLAUDE.md` (root / inside `.claude/`) | yes | yes | yes | no | yes | no |
| `settings.json`, `settings.local.json`, `keybindings.json` | yes | yes | opens raw in editor | no | yes | no |
| Plugins + marketplaces | yes | yes (project/local scope) | yes | install/enable/disable/update/uninstall | uninstall | n/a |

Discovery is driven by `recognizeAssetType` (`src/core/assetFactory.ts:10`) — seven types, and
**every other file inside a `.claude/` directory is invisible to the tree**. That single fact
accounts for most of section 2.

---

## 2. Assets the user cannot reach at all

Ranked by how much of "what is Claude actually loading here?" each one hides.

### 2.1 `.claude/rules/` and `~/.claude/rules/` — **high**

Rules are a first-class instruction mechanism alongside `CLAUDE.md`: every `.md` under
`.claude/rules/` (recursively, including subdirectories and symlinks) loads into context at session
start, and rules carrying `paths:` frontmatter load on demand when Claude touches matching files.
User-level `~/.claude/rules/` applies to every project.

They are not in `recognizeAssetType`, so they do not appear anywhere — not in Global, not per
repo. A user reading this tree to answer "why is Claude doing that?" gets a materially incomplete
answer. This is the single largest content gap, and it is the same shape as the types already
supported (a directory of markdown with frontmatter), so it fits the existing model directly:
a `Rule` asset type, a `rules` type group, `paths` surfaced from frontmatter, token counts via the
existing `computeTokenUsage`.

### 2.2 MCP servers — **high**

Three separate locations, none reachable:

- `.mcp.json` at the **repo root** — project-scoped, checked into git, shared with the team.
  `recognizeAssetType` only classifies JSON whose immediate parent directory is `.claude`
  (`src/core/assetFactory.ts:16-26`), and `.mcp.json` sits one level up, so it is never matched.
- `~/.claude.json` — user- and local-scoped servers, stored per project path. Outside `~/.claude/`,
  so `buildScanRoots` (`src/core/scanRoots.ts:11`) never reaches it.
- Plugin-provided `.mcp.json` at a plugin root.

Approval state also lives out of view: `enabledMcpjsonServers` / `disabledMcpjsonServers` in
settings, and `enabledMcpServers` / `disabledMcpServers` per project in `~/.claude.json`. For a
repo whose Claude setup is mostly "these three MCP servers", the extension currently shows nothing.

### 2.3 Hooks — **high**

Hooks are configured as a `hooks` key inside `settings.json` / `settings.local.json` (and
`hooks/hooks.json` inside plugins). The extension can open the settings file raw, but never lists
which events are hooked or what they run. The conventional `.claude/hooks/` script directory
(`block-rm.sh`, `check-style.sh`, referenced as `${CLAUDE_PROJECT_DIR}/.claude/hooks/...`) is not
displayed either.

Hooks are the one part of a Claude setup that executes shell commands deterministically. Cloning an
unfamiliar repo and being able to see its hooks before starting a session is a genuine safety
affordance, not just convenience.

### 2.4 `CLAUDE.local.md` — **medium-high, cheap**

Personal per-project memory, loaded alongside `CLAUDE.md`. `recognizeAssetType` matches
`basename === 'CLAUDE.md'` exactly (`src/core/assetFactory.ts:29`), so `CLAUDE.local.md` is
skipped. It is one basename check plus the same `isRootClaudeMd` placement rule.

### 2.5 Output styles — **medium**

`~/.claude/output-styles/*.md`, `.claude/output-styles/*.md`, and plugin `output-styles/`.
Markdown with frontmatter (`name`, `description`, `keep-coding-instructions`), directly analogous
to skills. Invisible today. The active selection lives in the `outputStyle` settings key, which is
also not surfaced.

### 2.6 Managed / enterprise policy — **medium (read-only)**

Highest-precedence layer, and it can contradict everything the tree shows:

- `/etc/claude-code/managed-settings.json` (Linux/WSL),
  `/Library/Application Support/ClaudeCode/managed-settings.json` (macOS),
  `C:\Program Files\ClaudeCode\managed-settings.json` (Windows), plus `managed-settings.d/` drop-ins
- `managed-mcp.json` and a managed `CLAUDE.md` at the same locations
- The `claudeMd` key, which embeds managed memory content directly in managed settings

Because managed settings can carry `permissions.deny`, `allowManagedHooksOnly`,
`blockedMarketplaces`, or `strictKnownMarketplaces`, the extension can currently show a plugin as
enabled when policy blocks it, with no indication why. Read-only surfacing (a "Policy" section,
clearly non-editable) is the right scope.

### 2.7 `~/.claude.json` — **medium**

Beyond MCP servers, it holds per-project trust decisions and allowed-tools state. It is arguably
the most consequential single file in a user's global Claude configuration and the tree cannot open
it.

### 2.8 Plugin internals — **medium**

The plugin cache is walked by the generic scanner, so a plugin's skills, agents, commands and
workflows do show. Everything else a plugin contributes does not: `hooks/hooks.json`, `.mcp.json`,
`output-styles/`, `.lsp.json`, `monitors/`, `themes/`, `bin/` (executables added to the Bash tool's
PATH), the plugin's own `settings.json`, and `.claude-plugin/plugin.json`. So "what does enabling
this plugin actually add to my session?" is only partly answerable — and the parts that are hidden
(hooks, MCP servers, PATH executables) are exactly the ones with side effects.

### 2.9 Subdirectory `CLAUDE.md` — **low-medium, deliberate**

`isRootClaudeMd` (`src/core/scanner.ts:208`) intentionally excludes nested `CLAUDE.md` files to
avoid app content noise. Claude Code does load them on demand when reading files in those
directories, so the tree under-reports. The exclusion is a reasonable default; an opt-in
`claudeAssets.showNestedClaudeMd` setting would close it without reintroducing the noise.

---

## 3. Assets that are visible but not manageable

### 3.1 No settings editing — **medium-high**

`settings.json` is a leaf that opens in the text editor. Every key that governs asset behavior is
hand-edited JSON: `permissions.allow` / `deny`, `hooks`, `env`, `model`, `outputStyle`,
`statusLine`, `autoMemoryEnabled`, `autoMemoryDirectory`, `claudeMdExcludes`,
`enabledMcpjsonServers`, `extraKnownMarketplaces`. The extension already parses `enabledPlugins`
out of the same files (`src/core/pluginMetadata.ts`) and writes it back
(`removeEnabledPluginEntry`), so the read/write plumbing exists; only plugins benefit from it.

At minimum, a per-scope settings summary (which keys are set, at which of the four layers, which
layer wins) would make the precedence chain legible. That precedence — managed > local > project >
user — is currently something the user has to reason about unaided.

### 3.2 Cannot create the files a new repo needs — **medium-high, cheap**

`assetTemplate` throws for anything other than Skill/Subagent/Command
(`src/core/assetCreation.ts:68`). So from a repo with no Claude setup, the tree can create a skill
but cannot create:

- `CLAUDE.md` (the first thing any repo needs — `/init` territory)
- `.claude/settings.json` or `.claude/settings.local.json`
- `.claude/rules/<topic>.md`
- `.mcp.json`

The type groups already render for a workspace with no `.claude` directory
(`ensureWorkingDirBase`, `src/extension.ts:404`), so the "empty repo" entry point exists; it just
has nothing to offer beyond three asset types.

### 3.3 No rename or move — **medium**

Listed as out of scope in `PROJECT_MAP.md`. Create, delete and drag-copy exist; rename does not.
Renaming a skill directory or a command file is a routine management action, and doing it outside
the extension is the current answer.

### 3.4 Namespaced commands cannot be created — **low-medium**

The scanner names commands by their subpath (`commands/git/commit.md` → `git/commit`,
`src/core/assetFactory.ts:86`), so namespaced commands display correctly. But `isValidAssetName`
rejects any `/` (`src/core/assetCreation.ts:17`) and the `newFolder` / `newFile` commands are gated
to skill directories only, so there is no path to creating one from the tree.

### 3.5 Commands and workflows groups show only recognized files — **low**

Skills and agents mirror their real directory via `dirPath`, so every file shows. Commands and
workflows build a static list of matched assets (`src/tree/nodeDescriptors.ts:456`), so a
`commands/README.md` or a workflow's helper file is invisible even though the directory is right
there.

---

## 4. Scope and correctness gaps

### 4.1 Multi-root workspaces bind to one folder — **medium**

`findProjectClaudeDir` returns the **first** workspace folder containing a `.claude` directory
(`src/core/findProjectClaudeDir.ts:15`). That single result drives `currentProjectDir`, which is
the cwd for every project- and local-scoped plugin operation, the source of
`projectTeamEnabled` / `projectLocalEnabled`, and the basis of the Working Directory Plugins
folder. In a multi-root workspace where two folders both have `.claude` directories, the second
folder's project-scoped plugins are neither shown nor manageable, and a scoped enable/disable
silently writes to the first folder's settings.

The fix is structural rather than cosmetic: `currentProjectDir` needs to become per-container
rather than a single activate-scoped variable.

### 4.2 Added Directories cannot use scoped plugin operations — **medium**

`deriveScope` pins everything under a registered root to `Registered`
(`src/core/scanner.ts:170`), and scoped plugin operations require `currentProjectDir`, which only
ever comes from workspace folders. So a repo added via **Add Directory** can be browsed but its
project-scoped plugins cannot be enabled, disabled, or installed. Given that registered directories
persist across workspaces and are pitched as a way to manage repos you do not have open, this is a
visible ceiling.

### 4.3 Worktrees — **low**

Recognized only at `<project>/.claude/worktrees/<name>/` (`src/core/containerDerivations.ts:113`),
which is where Claude Code puts the ones it creates. Worktrees created manually with
`git worktree add` elsewhere carry their own `.claude` and will not be grouped. They are also
hidden by default (`claudeAssets.showWorktrees` defaults to false), so per-worktree assets are
off by default.

### 4.4 No preflight for the `claude` CLI — **low-medium**

Every plugin mutation shells out via `runClaude` (`src/extension.ts:165`). If `claude` is not on
PATH, the user gets the raw `execFile` error inside a "Failed to …" message. A single startup check
that sets a context key — gating the plugin commands and showing "Claude Code CLI not found on
PATH" — turns a confusing failure into an actionable one.

---

## 5. The one change that closes most of section 2

Sections 2.1, 2.3, 2.5, and any `.claude/` convention Claude Code adds next are all the same
problem: the tree lists seven recognized types and drops everything else in a `.claude` directory.

Skills and agents already solve this — their group carries a `dirPath` and the tree renders the
real directory contents, recognized or not. Extending that to the `.claude` container itself gives
a generic **"Other files in `.claude/`"** node (or a full mirrored listing behind a setting) that
surfaces `rules/`, `hooks/`, `output-styles/`, statusline scripts, and anything future — for a
fraction of the cost of a bespoke type per concept.

Then add first-class types on top, where the richer treatment earns itself: `Rule` (frontmatter
`paths`, token counts), `OutputStyle` (frontmatter `name`/`description`), `McpServer` (parsed
server list with transport and approval state), `Hook` (event, matcher, command).

---

## 6. Suggested sequencing

**First — cheap, high return**
1. `CLAUDE.local.md` recognition (§2.4)
2. `CLAUDE.md` / `settings.json` creation templates (§3.2)
3. `claude` CLI preflight check (§4.4)
4. Generic `.claude/` directory listing (§5)

**Second — the real content gaps**
5. `Rule` asset type, global and per repo (§2.1)
6. MCP: `.mcp.json` + `~/.claude.json`, with approval state (§2.2)
7. Hooks view derived from settings, plus `.claude/hooks/` scripts (§2.3)
8. Output styles (§2.5)

**Third — depth**
9. Settings summary with precedence across the four layers (§3.1)
10. Managed policy section, read-only (§2.6)
11. Multi-root `currentProjectDir` (§4.1)
12. Rename/move (§3.3)
13. Plugin internals: hooks, MCP, output styles, `bin/` per plugin (§2.8)

Items 1–4 are additive and carry no risk to existing behavior. Item 11 is the one that touches
established structure and deserves its own change.
