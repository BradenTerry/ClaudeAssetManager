import * as path from 'path';
import { AssetType, AssetScope, ClaudeAsset, TokenUsage } from '../core/types';
import { sumTokenUsage } from '../core/tokenCount';
import { InstalledPluginInfo, MarketplaceInfo } from '../core/pluginMetadata';
import { derivePluginName, deriveProjectInfo, deriveMemoryProject, deriveMemoryProjectDir, isRootLevelAsset } from '../core/containerDerivations';

export enum NodeKind {
  Container = 'Container',
  PluginFolder = 'PluginFolder',
  Group = 'Group',
  Asset = 'Asset',
  WorktreesFolder = 'WorktreesFolder',
  WorktreeNameFolder = 'WorktreeNameFolder',
  FsDir = 'FsDir',
  FsFile = 'FsFile',
  TokenSummary = 'TokenSummary'
}

// ---------------------------------------------------------------------------
// Descriptor types
// ---------------------------------------------------------------------------

export interface ContainerNodeDescriptor {
  kind: NodeKind.Container;
  /** 'global' | 'plugins' | 'marketplace' | 'project' | 'working-directory' | 'added-directories' | 'projects' */
  containerKind: 'global' | 'plugins' | 'marketplace' | 'project' | 'working-directory' | 'added-directories' | 'projects';
  label: string;
  /**
   * For global: flat leaves (ClaudeMd/Config), then type groups (Skills/Subagents/Commands/Memory),
   * then optionally a nested plugins ContainerNodeDescriptor as the last child.
   * For plugins: PluginFolderNodeDescriptor children.
   * For project: type groups + optional WorktreesFolder.
   */
  children: (ContainerNodeDescriptor | PluginFolderNodeDescriptor | AssetNodeDescriptor | GroupNodeDescriptor | WorktreesFolderNodeDescriptor)[];
  /** Optional right-aligned text (e.g. the Plugins folder's "N Updates available" summary) */
  description?: string;
  /** Optional override for the TreeItem contextValue, used to gate context-menu commands */
  contextValue?: string;
  /** Backing real directory, when this container maps to one (plugins/, projects/) -- enables Reveal. */
  dirPath?: string;
  /** Summed token usage of enabled plugins under this container (plugins root / marketplace). */
  tokenTotals?: TokenUsage;
}

export interface WorktreesFolderNodeDescriptor {
  kind: NodeKind.WorktreesFolder;
  label: 'worktrees';
  children: WorktreeNameFolderNodeDescriptor[];
}

export interface WorktreeNameFolderNodeDescriptor {
  kind: NodeKind.WorktreeNameFolder;
  /** The worktree name, e.g. 'agent-ac745f103f192bf4f' */
  label: string;
  children: (GroupNodeDescriptor | AssetNodeDescriptor)[];
}

export interface PluginFolderNodeDescriptor {
  kind: NodeKind.PluginFolder;
  pluginName: string;
  /** Full "name@marketplace" identifier passed to `claude plugin update` (present only for installed plugins) */
  pluginId?: string;
  label: string;
  children: GroupNodeDescriptor[];
  /** When set, the folder renders this install directory's files lazily (metadata-driven view). */
  dirPath?: string;
  /** Installed version display string (present only for installed plugins) */
  description?: string;
  /** True when the plugin has a newer version available in the catalog cache */
  outdated?: boolean;
  /** Enabled state; undefined when unknown (no enabled map was provided). */
  enabled?: boolean;
  /** Scope of the plugin enablement entry (project-scoped plugins only). */
  scope?: 'project' | 'local';
  /** When set, the node uses this contextValue verbatim (overrides the default derived contextValue). */
  contextValue?: string;
  /** Multi-line tooltip (plain \n). Set on WD plugin nodes; includes team/local/effective breakdown. */
  tooltip?: string;
  /** Summed token usage of this plugin's assets, set only when the plugin is enabled. */
  tokenTotals?: TokenUsage;
}

/**
 * Options for augmenting the Plugins tree section with installed-plugin metadata.
 * When provided, buildTreeNodes sets the version description and outdated flag on each
 * plugin folder node whose name matches an entry in the installedPlugins map.
 */
export interface PluginMetadataOptions {
  installedPlugins: Map<string, InstalledPluginInfo>;
  outdated: Set<string>;
  /** Plugin id -> enabled boolean from settings.json enabledPlugins. When omitted, enabled state is unknown. */
  enabled?: Map<string, boolean>;
  /** name -> info, from known_marketplaces.json. When provided, empty marketplaces also show in the tree. */
  marketplaces?: Map<string, MarketplaceInfo>;
  /** Plugin id -> enabled from <proj>/.claude/settings.json (team/project scope). */
  projectTeamEnabled?: Map<string, boolean>;
  /** Plugin id -> enabled from <proj>/.claude/settings.local.json (local/personal scope). */
  projectLocalEnabled?: Map<string, boolean>;
  /** Absolute path to the working-directory's .claude folder, used as dirPath for the project plugins root. */
  projectClaudeDir?: string;
  /** Absolute path to the global ~/.claude folder; when set, always-visible Skill/Subagent/Command groups are injected. */
  globalClaudeDir?: string;
  /** Absolute path to the open workspace's .claude folder used to inject the always-visible
   *  Working Directory type groups, even when that .claude does not exist yet (so a fresh project
   *  shows the folders to create or drop assets into). */
  ensureWorkingDirBase?: string;
  /** User-registered directory paths (claudeAssets.directories). When set, the Added Directories
   *  section shows a folder for every one -- even those with no Claude assets yet. */
  registeredDirs?: string[];
}

export interface GroupNodeDescriptor {
  kind: NodeKind.Group;
  assetType: AssetType;
  label: string;
  children: AssetNodeDescriptor[];
  /**
   * When set, the group mirrors this real directory's full contents lazily
   * (every file and subdirectory), instead of using `children`. Used for
   * Skills (the skills/ root) and Agents (the agents/ root).
   */
  dirPath?: string;
  /**
   * The segment directory where new assets of this type should be created
   * (e.g. ~/.claude/skills). Set on Skill/Subagent/Command groups.
   */
  createTargetDir?: string;
  /**
   * The group's backing directory on disk (e.g. ~/.claude/skills, ~/.claude/agents).
   * Set for every grouped type so the folder's path can be copied/revealed. Unlike
   * `dirPath`, this does NOT switch the group to lazy fs listing -- it is metadata only.
   */
  folderPath?: string;
  /** Summed token usage across this group's assets (for the group's right-aligned total). */
  tokenTotals?: TokenUsage;
}

export interface AssetNodeDescriptor {
  kind: NodeKind.Asset;
  asset: ClaudeAsset;
  label: string;
  tooltip: string;
  /** Absolute file path for resourceUri and command args */
  filePath: string;
  /** Context value for menus: "asset-md-global", "asset-config-plugin", etc. */
  contextValue: string;
  /** Command id for the default single-click action */
  commandId: string;
  /** Arguments to pass to the default command */
  commandArgs: [string];
  /** Estimated upfront/rest token usage for this asset (for the right-aligned description). */
  tokenUsage?: TokenUsage;
}

export type TopLevelNode = ContainerNodeDescriptor;

type AnyDescriptor =
  | ContainerNodeDescriptor
  | PluginFolderNodeDescriptor
  | AssetNodeDescriptor
  | GroupNodeDescriptor
  | WorktreesFolderNodeDescriptor
  | WorktreeNameFolderNodeDescriptor;

/** Recursively clear token-usage fields so the section renders without token text. */
function stripTokenUsage(node: AnyDescriptor): void {
  if (node.kind === NodeKind.Asset) {
    node.tokenUsage = undefined;
    return;
  }
  if (node.kind === NodeKind.Group || node.kind === NodeKind.PluginFolder || node.kind === NodeKind.Container) {
    (node as { tokenTotals?: TokenUsage }).tokenTotals = undefined;
  }
  const children = (node as { children?: AnyDescriptor[] }).children;
  if (children) {
    for (const child of children) stripTokenUsage(child);
  }
}

/** Sum usages, returning undefined when the total is zero (so nothing renders). */
function nonZeroSum(usages: (TokenUsage | undefined)[]): TokenUsage | undefined {
  const total = sumTokenUsage(usages);
  return total.total > 0 ? total : undefined;
}

/** Sum token usage of the assets that live under a plugin's install directory. */
function sumPluginTokens(installPath: string | undefined, pluginAssets: ClaudeAsset[]): TokenUsage | undefined {
  if (!installPath) return undefined;
  const root = installPath.replace(/\\/g, '/');
  const total = sumTokenUsage(
    pluginAssets
      .filter(a => {
        const p = a.filePath.replace(/\\/g, '/');
        return p === root || p.startsWith(root + '/');
      })
      .map(a => a.tokenUsage)
  );
  return total.total > 0 ? total : undefined;
}

// ---------------------------------------------------------------------------
// Project children builder (handles main vs. worktree split)
// ---------------------------------------------------------------------------

function buildProjectChildren(
  assets: ClaudeAsset[],
  ensureBaseDir?: string
): (AssetNodeDescriptor | GroupNodeDescriptor | WorktreesFolderNodeDescriptor)[] {
  const mainAssets: ClaudeAsset[] = [];
  const worktreeMap = new Map<string, ClaudeAsset[]>();

  for (const asset of assets) {
    const info = deriveProjectInfo(asset);
    if (info.worktree === null) {
      mainAssets.push(asset);
    } else {
      const bucket = worktreeMap.get(info.worktree);
      if (bucket) {
        bucket.push(asset);
      } else {
        worktreeMap.set(info.worktree, [asset]);
      }
    }
  }

  const children: (AssetNodeDescriptor | GroupNodeDescriptor | WorktreesFolderNodeDescriptor)[] = [];

  // Main type groups (and flat leaves) first; forward ensureBaseDir only to the main call.
  children.push(...buildTypeGroups(mainAssets, ensureBaseDir));

  // Worktrees folder last (only when any worktree assets exist)
  if (worktreeMap.size > 0) {
    const sortedWorktreeNames = [...worktreeMap.keys()].sort((a, b) => a.localeCompare(b));
    const worktreeNameFolders: WorktreeNameFolderNodeDescriptor[] = sortedWorktreeNames.map(name => ({
      kind: NodeKind.WorktreeNameFolder as NodeKind.WorktreeNameFolder,
      label: name,
      children: buildTypeGroups(worktreeMap.get(name)!)
    }));
    children.push({
      kind: NodeKind.WorktreesFolder as NodeKind.WorktreesFolder,
      label: 'worktrees',
      children: worktreeNameFolders
    });
  }

  return children;
}

/** Display labels for grouped asset types */
// Labels match the on-disk directory names (skills/, agents/, commands/, memory/).
const TYPE_LABELS: Partial<Record<AssetType, string>> = {
  [AssetType.Skill]: 'skills',
  [AssetType.Subagent]: 'agents',
  [AssetType.Command]: 'commands',
  [AssetType.Workflow]: 'workflows',
  [AssetType.Memory]: 'memory'
};

/**
 * Given an asset file path and a directory-segment name ("skills" or "agents"),
 * return the absolute path of that segment directory (e.g. ".../skills"), or
 * undefined when the segment is not present in the path. Uses the deepest match.
 */
/**
 * The project/worktree root directory for an asset: the path up to (but excluding) the
 * first `/.claude/` segment, else the file's own directory. Used as a drop destination
 * so dragged assets route under `<root>/.claude/<category>/`.
 */
function projectRootDir(asset: ClaudeAsset): string | undefined {
  const norm = asset.filePath.replace(/\\/g, '/');
  const idx = norm.indexOf('/.claude/');
  if (idx !== -1) return asset.filePath.slice(0, idx);
  return path.dirname(asset.filePath);
}

function deriveSegmentRoot(filePath: string, segment: string): string | undefined {
  const norm = filePath.replace(/\\/g, '/');
  const marker = `/${segment}/`;
  const idx = norm.lastIndexOf(marker);
  if (idx === -1) return undefined;
  // Keep through the segment name itself; slice off the trailing slash.
  return filePath.slice(0, idx + marker.length - 1);
}

// ---------------------------------------------------------------------------
// Asset node helpers
// ---------------------------------------------------------------------------

/**
 * Determine the context value for an asset node.
 * Format: "asset-<format>-<scope>"
 * format = "md" for markdown files, "config" for JSON config
 */
function buildContextValue(asset: ClaudeAsset): string {
  // format gates context-menu commands: "md" enables the Markdown preview, "config"
  // and "workflow" are non-markdown files opened in the plain editor.
  let format: string;
  if (asset.type === AssetType.Config) {
    format = 'config';
  } else if (asset.type === AssetType.Workflow) {
    format = 'workflow';
  } else {
    format = 'md';
  }
  return `asset-${format}-${asset.scope}`;
}

function buildAssetNode(asset: ClaudeAsset): AssetNodeDescriptor {
  // Markdown assets open via the Markdown handler (honoring the preview setting);
  // everything else (config JSON, workflow JS) opens in the plain editor.
  const isMarkdown = asset.filePath.toLowerCase().endsWith('.md');
  const commandId = isMarkdown ? 'claudeAssets.openMarkdown' : 'claudeAssets.openFile';
  return {
    kind: NodeKind.Asset,
    asset,
    label: asset.name,
    tooltip: asset.filePath,
    filePath: asset.filePath,
    contextValue: buildContextValue(asset),
    commandId,
    commandArgs: [asset.filePath],
    tokenUsage: asset.tokenUsage
  };
}

// ---------------------------------------------------------------------------
// Type-group builder
// ---------------------------------------------------------------------------

/**
 * Canonical order for grouped type folders.
 * ClaudeMd and Config are omitted -- they are emitted as direct flat leaves, not Groups.
 */
const GROUPED_TYPE_ORDER: AssetType[] = [
  AssetType.Skill,
  AssetType.Subagent,
  AssetType.Command,
  AssetType.Workflow,
  AssetType.Memory
];

/**
 * Maps asset types to their on-disk segment directory name. Used both to inject
 * always-visible empty groups (when ensureBaseDir is set) and to derive create
 * targets. Workflows are listed here so the group is always shown, but they are
 * read-only: buildTypeGroups never sets a createTargetDir for them.
 */
const TYPE_SEGMENTS: Partial<Record<AssetType, string>> = {
  [AssetType.Skill]: 'skills',
  [AssetType.Subagent]: 'agents',
  [AssetType.Command]: 'commands',
  [AssetType.Workflow]: 'workflows'
};

/**
 * Asset types whose group stays visible even when empty, so the section is always
 * available as a create and drag-copy target. Memory is never injected empty (it lives
 * under per-project folders, not a flat group).
 */
const ALWAYS_SHOWN_WHEN_EMPTY: Set<AssetType> = new Set([
  AssetType.Skill,
  AssetType.Subagent,
  AssetType.Command,
  AssetType.Workflow
]);

/**
 * Build type-group descriptors from a flat list of assets.
 *
 * When `ensureBaseDir` is set, Skill/Subagent/Command groups are always emitted
 * (even when empty) with `createTargetDir = path.join(ensureBaseDir, segment)`.
 * Memory is never injected as an empty group.
 */
function buildTypeGroups(
  assets: ClaudeAsset[],
  ensureBaseDir?: string
): (AssetNodeDescriptor | GroupNodeDescriptor)[] {
  const byType = new Map<AssetType, ClaudeAsset[]>();
  for (const asset of assets) {
    const bucket = byType.get(asset.type);
    if (bucket) {
      bucket.push(asset);
    } else {
      byType.set(asset.type, [asset]);
    }
  }

  const result: (AssetNodeDescriptor | GroupNodeDescriptor)[] = [];

  // 1. Flat leaves: ClaudeMd (sorted alpha), then Config (sorted alpha)
  const flatOrder: AssetType[] = [AssetType.ClaudeMd, AssetType.Config];
  for (const type of flatOrder) {
    const typeAssets = byType.get(type);
    if (!typeAssets || typeAssets.length === 0) continue;
    const sorted = [...typeAssets].sort((a, b) => a.name.localeCompare(b.name));
    for (const asset of sorted) {
      result.push(buildAssetNode(asset));
    }
  }

  // 2. Grouped types: Skill, Subagent, Command, Memory
  for (const type of GROUPED_TYPE_ORDER) {
    const segment = TYPE_SEGMENTS[type];
    const typeAssets = byType.get(type);
    const hasAssets = typeAssets && typeAssets.length > 0;

    if (!hasAssets) {
      // Inject an empty group only for the always-shown types (Skill/Subagent/Workflow)
      // when ensureBaseDir is provided. Commands and Memory are not injected when empty.
      if (ensureBaseDir && segment && ALWAYS_SHOWN_WHEN_EMPTY.has(type)) {
        const targetDir = path.join(ensureBaseDir, segment);
        const desc: GroupNodeDescriptor = {
          kind: NodeKind.Group,
          assetType: type,
          label: TYPE_LABELS[type]!,
          children: [],
          // The group's real (intended) directory, for Copy Path / Reveal.
          folderPath: targetDir
        };
        // Workflows are read-only: shown even when empty, but never given a create target.
        if (type !== AssetType.Workflow) {
          desc.createTargetDir = targetDir;
          // Skill/Subagent: also set dirPath so the lazy fs listing works if the dir exists.
          if (type === AssetType.Skill || type === AssetType.Subagent) {
            desc.dirPath = targetDir;
          }
        }
        result.push(desc);
      }
      continue;
    }

    const sorted = [...typeAssets!].sort((a, b) => a.name.localeCompare(b.name));

    // Skills and Agents mirror their backing directory (skills/ or agents/) so
    // every file and subdirectory shows, not just the recognized asset files.
    if (type === AssetType.Skill || type === AssetType.Subagent) {
      // When the container's base dir is known, the group mirrors <base>/<segment>. Deriving
      // it from sorted[0] is only a fallback: it can latch onto an unrelated nested folder
      // (e.g. a skill's own agents/ dir) and hide the real top-level one.
      const dirPath = ensureBaseDir
        ? path.join(ensureBaseDir, segment!)
        : deriveSegmentRoot(sorted[0].filePath, segment!);
      if (dirPath) {
        const underDir = ensureBaseDir
          ? sorted.filter(a => a.filePath.startsWith(dirPath + path.sep) || a.filePath.startsWith(dirPath + '/'))
          : sorted;
        result.push({
          kind: NodeKind.Group,
          assetType: type,
          label: TYPE_LABELS[type]!,
          children: [],
          dirPath,
          createTargetDir: dirPath,
          folderPath: dirPath,
          tokenTotals: sumTokenUsage(underDir.map(a => a.tokenUsage))
        });
        continue;
      }
    }

    // Command and Memory (with assets): static children list.
    // For Command, also set createTargetDir from the asset path.
    const desc: GroupNodeDescriptor = {
      kind: NodeKind.Group,
      assetType: type,
      label: TYPE_LABELS[type]!,
      children: sorted.map(buildAssetNode),
      tokenTotals: sumTokenUsage(sorted.map(a => a.tokenUsage))
    };
    // The group's real backing segment directory (commands/, workflows/), for Copy Path.
    // Only types with a single backing dir appear in TYPE_SEGMENTS -- Memory has none
    // (CLAUDE.md lives per-project, not in a flat dir), so its group gets no folderPath.
    const segName = TYPE_SEGMENTS[type];
    if (segName) {
      const folderPath = deriveSegmentRoot(sorted[0].filePath, segName);
      if (folderPath) {
        desc.folderPath = folderPath;
      }
    }
    // Workflows are read-only -- no create target even though they have a segment dir.
    if (segment && type !== AssetType.Workflow) {
      const targetDir = deriveSegmentRoot(sorted[0].filePath, segment);
      if (targetDir) {
        desc.createTargetDir = targetDir;
      }
    }
    result.push(desc);
  }

  return result;
}

/**
 * Build a "Projects" folder for memory assets, grouped by originating project.
 * Each memory asset lives at ~/.claude/projects/<encoded>/memory/...; we group by the
 * readable project name and render the memory files as direct leaves under that folder.
 * Returns undefined when there are no memory assets.
 */
function buildMemoryProjectsFolder(memoryAssets: ClaudeAsset[]): ContainerNodeDescriptor | undefined {
  if (memoryAssets.length === 0) {
    return undefined;
  }

  const byProject = new Map<string, ClaudeAsset[]>();
  for (const asset of memoryAssets) {
    const proj = deriveMemoryProject(asset.filePath);
    const group = byProject.get(proj);
    if (group) {
      group.push(asset);
    } else {
      byProject.set(proj, [asset]);
    }
  }

  const projectFolders: ContainerNodeDescriptor[] = [...byProject.keys()]
    .sort((a, b) => a.localeCompare(b))
    .map(proj => {
      const pAssets = byProject.get(proj)!.slice().sort((a, b) => a.name.localeCompare(b.name));
      return {
        kind: NodeKind.Container as NodeKind.Container,
        containerKind: 'project' as const,
        label: proj,
        children: pAssets.map(buildAssetNode),
        contextValue: 'assetProjectFolder',
        dirPath: deriveMemoryProjectDir(pAssets[0].filePath)
      };
    });

  return {
    kind: NodeKind.Container,
    containerKind: 'projects',
    label: 'projects',
    children: projectFolders,
    contextValue: 'assetProjectsRoot',
    dirPath: deriveSegmentRoot(memoryAssets[0].filePath, 'projects')
  };
}

// ---------------------------------------------------------------------------
// Enabled-count summary helpers
// ---------------------------------------------------------------------------

/** Returns "X/Y enabled" for a set of installed plugins, or undefined when state unknown or no plugins. */
function enabledSummary(infos: InstalledPluginInfo[], enabledMap?: Map<string, boolean>): string | undefined {
  if (!enabledMap || infos.length === 0) return undefined;
  const enabled = infos.filter(i => enabledMap.get(i.id) !== false).length;
  return `${enabled}/${infos.length} enabled`;
}

/** Joins non-empty parts with " · "; returns undefined when all parts are empty. */
function joinDesc(parts: (string | undefined)[]): string | undefined {
  const kept = parts.filter((p): p is string => !!p);
  return kept.length ? kept.join(' · ') : undefined;
}

/**
 * Build the "plugins" folder that appears under the Working Directory container.
 * MEMBERSHIP: installs whose scope is 'project' or 'local' (mirrors the Global
 * folder which shows 'user' installs). Plugins are grouped under marketplace
 * containers (contextValue assetProjectMarketplace), mirroring the Global block.
 *
 * Effective enabled rule: local ?? team ?? true (local overrides team; default enabled).
 *
 * Returns undefined only when projectInstalls.size===0 && !claudeDir.
 * When claudeDir is set but no project/local installs exist, returns an empty-state
 * folder with description '(no plugins installed)'.
 */
function buildProjectPluginsFolder(
  installedPlugins: Map<string, InstalledPluginInfo>,
  teamEnabled: Map<string, boolean>,
  localEnabled: Map<string, boolean>,
  outdated: Set<string>,
  claudeDir: string | undefined,
  pluginAssets: ClaudeAsset[]
): ContainerNodeDescriptor | undefined {
  // Filter to project/local installs only -- these are the WD-owned installs
  const projectInstalls = new Map(
    [...installedPlugins].filter(([, i]) => i.scope === 'project' || i.scope === 'local')
  );

  // Suppress the folder entirely when no installs AND no claudeDir
  if (projectInstalls.size === 0 && !claudeDir) return undefined;

  // Empty state: no project/local installs but claudeDir is set
  if (projectInstalls.size === 0) {
    return {
      kind: NodeKind.Container,
      containerKind: 'plugins',
      label: 'plugins',
      children: [],
      contextValue: 'assetProjectPluginsRoot',
      dirPath: claudeDir,
      description: '(no plugins installed)'
    };
  }

  const statusLabel = (v: boolean | undefined): string =>
    v === undefined ? 'not set' : (v ? 'enabled' : 'disabled');

  // Build a plugin folder for a single install record
  const buildPluginFolder = (info: InstalledPluginInfo): PluginFolderNodeDescriptor => {
    const team = teamEnabled.get(info.id);
    const local = localEnabled.get(info.id);
    // effective = local ?? team ?? true
    const effective = local !== undefined ? local : (team !== undefined ? team : true);
    const isOut = outdated.has(info.name);

    // Inline description: version + update indicator + effective status
    let descStr = info.version ?? '';
    if (isOut) descStr += descStr ? ' - update available ↓' : 'update available ↓';
    const statusStr = effective ? 'enabled' : 'disabled';
    descStr += descStr ? ` · ${statusStr}` : statusStr;

    // Tooltip breakdown
    const tooltip = [
      info.id,
      `Team (project): ${statusLabel(team)}`,
      `Just me (local): ${statusLabel(local)}`,
      `Effective: ${statusStr}`
    ].join('\n');

    const teamTok = team === true ? 'On' : 'Off';
    const personalTok = local === true ? 'On' : 'Off';
    return {
      kind: NodeKind.PluginFolder as NodeKind.PluginFolder,
      pluginName: info.name,
      pluginId: info.id,
      label: info.name,
      children: [],
      description: descStr,
      outdated: isOut || undefined,
      enabled: effective,
      scope: info.scope as 'project' | 'local',
      contextValue: `assetProjectPluginFolderTeam${teamTok}Personal${personalTok}`,
      dirPath: info.installPath || undefined,
      tooltip,
      tokenTotals: effective ? sumPluginTokens(info.installPath, pluginAssets) : undefined
    };
  };

  // Build an effective map for all project/local installs (used by enabledSummary)
  const allProjectInstalls = [...projectInstalls.values()];
  const effectiveMap = new Map(
    allProjectInstalls.map(i => {
      const local = localEnabled.get(i.id);
      const team = teamEnabled.get(i.id);
      const effective = local !== undefined ? local : (team !== undefined ? team : true);
      return [i.id, effective];
    })
  );

  // Group by marketplace
  const byMarketplace = new Map<string, InstalledPluginInfo[]>();
  for (const info of projectInstalls.values()) {
    const mk = info.marketplace || '(local)';
    const group = byMarketplace.get(mk);
    if (group) {
      group.push(info);
    } else {
      byMarketplace.set(mk, [info]);
    }
  }

  const marketplaceFolders: ContainerNodeDescriptor[] = [...byMarketplace.keys()]
    .sort((a, b) => a.localeCompare(b))
    .map(mk => {
      const infos = (byMarketplace.get(mk) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name));
      const sample = infos.find(i => i.installPath);
      const mkDir = sample ? path.dirname(path.dirname(sample.installPath)) : undefined;
      const mkOutdated = infos.filter(i => outdated.has(i.name)).length;
      const updatesText = mkOutdated > 0
        ? `${mkOutdated} update${mkOutdated === 1 ? '' : 's'} available ↓`
        : undefined;
      const mkDescription = joinDesc([enabledSummary(infos, effectiveMap), updatesText]);
      const folders = infos.map(buildPluginFolder);
      return {
        kind: NodeKind.Container as NodeKind.Container,
        containerKind: 'marketplace' as const,
        label: mk,
        children: folders,
        description: mkDescription,
        contextValue: 'assetProjectMarketplace',
        dirPath: mkDir,
        tokenTotals: nonZeroSum(folders.map(f => f.tokenTotals))
      };
    });

  const rootOutdatedCount = allProjectInstalls.filter(i => outdated.has(i.name)).length;
  const rootUpdatesText = rootOutdatedCount > 0
    ? `${rootOutdatedCount} update${rootOutdatedCount === 1 ? '' : 's'} available ↓`
    : undefined;

  return {
    kind: NodeKind.Container,
    containerKind: 'plugins',
    label: 'plugins',
    children: marketplaceFolders,
    contextValue: 'assetProjectPluginsRoot',
    dirPath: claudeDir,
    description: joinDesc([enabledSummary(allProjectInstalls, effectiveMap), rootUpdatesText]),
    tokenTotals: nonZeroSum(marketplaceFolders.map(m => m.tokenTotals))
  };
}

// ---------------------------------------------------------------------------
// Main builder
// ---------------------------------------------------------------------------

/**
 * Pure function: given a list of assets, return the container-based tree node
 * descriptors. No vscode import here -- callers map these to TreeItems.
 *
 * Top-level order:
 *   1. Global (if any global-scoped OR plugin-scoped assets exist).
 *      Global children: flat leaves (ClaudeMd, then Config sorted alpha), then type groups
 *      (Skills, Subagents, Commands), then a "Projects" folder holding per-project memory,
 *      then optionally a Plugins folder as the LAST child (only when plugin assets exist).
 *   2. Working Directory container holding project containers, sorted alpha (when any exist)
 *
 * When pluginMeta is provided, each PluginFolder node gets a version description and,
 * when in the outdated set, the "update available" text + outdated flag.
 * When pluginMeta is omitted, the flat folder list is returned with no descriptions.
 */
export function buildTreeNodes(assets: ClaudeAsset[], pluginMeta?: PluginMetadataOptions, showTokenUsage = true): TopLevelNode[] {
  const nodes: TopLevelNode[] = [];

  // Normalize pluginMeta: treat missing, undefined, or partial object as empty maps/sets
  const installedPlugins: Map<string, InstalledPluginInfo> =
    (pluginMeta && (pluginMeta as Partial<PluginMetadataOptions>).installedPlugins) ? pluginMeta.installedPlugins : new Map();
  const outdatedPlugins: Set<string> =
    (pluginMeta && (pluginMeta as Partial<PluginMetadataOptions>).outdated) ? pluginMeta.outdated : new Set();
  const enabledMap: Map<string, boolean> | undefined =
    (pluginMeta && (pluginMeta as Partial<PluginMetadataOptions>).enabled) ? pluginMeta.enabled : undefined;
  const knownMarketplaces: Map<string, MarketplaceInfo> | undefined =
    (pluginMeta && (pluginMeta as Partial<PluginMetadataOptions>).marketplaces) ? pluginMeta.marketplaces : undefined;
  const projectTeamEnabled: Map<string, boolean> =
    (pluginMeta && (pluginMeta as Partial<PluginMetadataOptions>).projectTeamEnabled) ? pluginMeta.projectTeamEnabled! : new Map();
  const projectLocalEnabled: Map<string, boolean> =
    (pluginMeta && (pluginMeta as Partial<PluginMetadataOptions>).projectLocalEnabled) ? pluginMeta.projectLocalEnabled! : new Map();
  const projectClaudeDir: string | undefined =
    (pluginMeta && (pluginMeta as Partial<PluginMetadataOptions>).projectClaudeDir) ? pluginMeta.projectClaudeDir : undefined;
  const globalClaudeDir: string | undefined =
    (pluginMeta && (pluginMeta as Partial<PluginMetadataOptions>).globalClaudeDir) ? pluginMeta.globalClaudeDir : undefined;
  const registeredDirs: string[] =
    (pluginMeta && (pluginMeta as Partial<PluginMetadataOptions>).registeredDirs) ? pluginMeta.registeredDirs! : [];
  const ensureWorkingDirBase: string | undefined =
    (pluginMeta && (pluginMeta as Partial<PluginMetadataOptions>).ensureWorkingDirBase) ? pluginMeta.ensureWorkingDirBase : undefined;

  // Partition by scope
  const globalAssets: ClaudeAsset[] = [];
  const pluginAssets: ClaudeAsset[] = [];
  const workingRootAssets: ClaudeAsset[] = [];
  const projectAssetsByName = new Map<string, ClaudeAsset[]>();
  // Registered (user-added) directories live in their own section below Working Directory.
  const registeredAssets: ClaudeAsset[] = [];

  for (const asset of assets) {
    if (asset.scope === AssetScope.Global) {
      globalAssets.push(asset);
    } else if (asset.scope === AssetScope.Plugin) {
      pluginAssets.push(asset);
    } else if (asset.scope === AssetScope.Registered) {
      registeredAssets.push(asset);
    } else if (isRootLevelAsset(asset)) {
      // Belongs to the working-directory root itself -- render flat at the WD root,
      // not inside a folder named after the root.
      workingRootAssets.push(asset);
    } else {
      // A sub-project beneath the root -- key by derived project name
      const info = deriveProjectInfo(asset);
      const name = info.project;
      const group = projectAssetsByName.get(name);
      if (group) {
        group.push(asset);
      } else {
        projectAssetsByName.set(name, [asset]);
      }
    }
  }

  // Build the Plugins folder (nested inside Global).
  //
  // With plugin metadata we drive the list from installed_plugins.json: every
  // installed plugin shows (even asset-less ones like LSP plugins), uninstalled
  // leftovers on disk are hidden, plugins are nested under their source marketplace
  // folder (mirroring plugins/cache/<marketplace>/<plugin>), and each plugin folder
  // renders its install directory's files lazily.
  //
  // Without metadata (unit tests) we fall back to the asset-derived view: a flat list
  // of plugin folders whose children are the scanned assets grouped by type.
  let pluginsFolderNode: ContainerNodeDescriptor | undefined;

  // Filter to user-scope installs only for the Global plugins folder.
  // The full installedPlugins map is kept unfiltered for the WD by-id cross-reference.
  const userInstalls = new Map(
    [...installedPlugins].filter(([, info]) => (info.scope ?? 'user') === 'user')
  );

  if (userInstalls.size > 0 || (knownMarketplaces && knownMarketplaces.size > 0)) {
    const updatableCount = [...userInstalls.keys()].filter(n => outdatedPlugins.has(n)).length;

    const buildPluginFolder = (info: InstalledPluginInfo): PluginFolderNodeDescriptor => {
      const isOut = outdatedPlugins.has(info.name);
      const enabled = enabledMap ? (enabledMap.get(info.id) !== false) : undefined;
      // version is null for plugins whose plugin.json declares none; render
      // nothing rather than a placeholder.
      let descStr = info.version ?? '';
      if (isOut) descStr += descStr ? ' - update available ↓' : 'update available ↓';
      if (enabled === false) descStr += descStr ? ' (disabled)' : '(disabled)';
      return {
        kind: NodeKind.PluginFolder as NodeKind.PluginFolder,
        pluginName: info.name,
        pluginId: info.id,
        label: info.name,
        children: [],
        description: descStr,
        outdated: isOut || undefined,
        enabled,
        dirPath: info.installPath || undefined,
        // Only enabled plugins load into context; show their token total then.
        tokenTotals: enabled === false ? undefined : sumPluginTokens(info.installPath, pluginAssets)
      };
    };

    // Group user-scope installed plugins by their source marketplace.
    const byMarketplace = new Map<string, InstalledPluginInfo[]>();
    for (const info of userInstalls.values()) {
      const mk = info.marketplace || '(local)';
      const group = byMarketplace.get(mk);
      if (group) {
        group.push(info);
      } else {
        byMarketplace.set(mk, [info]);
      }
    }

    // Build the union of installed-derived names and known marketplace names.
    const allNames = new Set<string>([...byMarketplace.keys()]);
    if (knownMarketplaces) {
      for (const n of knownMarketplaces.keys()) allNames.add(n);
    }

    const marketplaceFolders: ContainerNodeDescriptor[] = [...allNames]
      .sort((a, b) => a.localeCompare(b))
      .map(mk => {
        const infos = (byMarketplace.get(mk) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name));
        // Marketplace dir on disk is the parent of <plugin>/<version>: .../plugins/cache/<marketplace>.
        // Prefer a user-install sample; fall back to any install for the dir path.
        const sample = infos.find(i => i.installPath) ??
          [...installedPlugins.values()].find(i => (i.marketplace || '(local)') === mk && i.installPath);
        const mkDir = sample
          ? path.dirname(path.dirname(sample.installPath))
          : (knownMarketplaces?.get(mk)?.installLocation || undefined);
        const mkOutdated = infos.filter(i => outdatedPlugins.has(i.name)).length;
        const updatesText = mkOutdated > 0
          ? `${mkOutdated} update${mkOutdated === 1 ? '' : 's'} available ↓`
          : undefined;
        const mkDescription = infos.length === 0
          ? '(no plugins installed)'
          : joinDesc([enabledSummary(infos, enabledMap), updatesText]);
        const folders = infos.map(buildPluginFolder);
        return {
          kind: NodeKind.Container as NodeKind.Container,
          containerKind: 'marketplace' as const,
          label: mk,
          children: folders,
          description: mkDescription,
          // Outdated variant gates the marketplace-level "Update Plugins" command.
          contextValue: mkOutdated > 0 ? 'assetMarketplaceOutdated' : 'assetMarketplace',
          dirPath: mkDir,
          tokenTotals: nonZeroSum(folders.map(f => f.tokenTotals))
        };
      });

    // Plugins root for Reveal (.../plugins), derived from a user install if available,
    // else any install (cache root is shared), else plugin assets fallback.
    const anyUserInstall = [...userInstalls.values()].find(i => i.installPath);
    const anyInstall = anyUserInstall ?? [...installedPlugins.values()].find(i => i.installPath);
    const pluginsRoot = anyInstall
      ? deriveSegmentRoot(anyInstall.installPath, 'plugins')
      : (pluginAssets.length > 0 ? deriveSegmentRoot(pluginAssets[0].filePath, 'plugins') : undefined);

    const allUserInstalled = [...userInstalls.values()];
    const rootUpdates = updatableCount > 0
      ? `${updatableCount} update${updatableCount === 1 ? '' : 's'} available ↓`
      : undefined;
    pluginsFolderNode = {
      kind: NodeKind.Container,
      containerKind: 'plugins',
      label: 'plugins',
      children: marketplaceFolders,
      description: joinDesc([enabledSummary(allUserInstalled, enabledMap), rootUpdates]),
      // Outdated variant gates the "Update All" command; both variants are reveal-able.
      contextValue: updatableCount > 0 ? 'assetPluginsRootOutdated' : 'assetPluginsRoot',
      dirPath: pluginsRoot,
      tokenTotals: nonZeroSum(marketplaceFolders.map(m => m.tokenTotals))
    };
  } else if (pluginAssets.length > 0) {
    // Asset-derived fallback (no metadata): flat plugin folders with type-group children.
    const byPlugin = new Map<string, ClaudeAsset[]>();
    for (const asset of pluginAssets) {
      const pluginName = derivePluginName(asset.filePath);
      const group = byPlugin.get(pluginName);
      if (group) {
        group.push(asset);
      } else {
        byPlugin.set(pluginName, [asset]);
      }
    }
    const sortedPluginNames = [...byPlugin.keys()].sort((a, b) => a.localeCompare(b));
    const pluginFolders: PluginFolderNodeDescriptor[] = sortedPluginNames.map(pluginName => ({
      kind: NodeKind.PluginFolder as NodeKind.PluginFolder,
      pluginName,
      label: pluginName,
      children: buildTypeGroups(byPlugin.get(pluginName)!) as GroupNodeDescriptor[],
      tokenTotals: (() => {
        const t = sumTokenUsage(byPlugin.get(pluginName)!.map(a => a.tokenUsage));
        return t.total > 0 ? t : undefined;
      })()
    }));
    pluginsFolderNode = {
      kind: NodeKind.Container,
      containerKind: 'plugins',
      label: 'plugins',
      children: pluginFolders,
      contextValue: 'assetPluginsRoot',
      dirPath: deriveSegmentRoot(pluginAssets[0].filePath, 'plugins'),
      tokenTotals: nonZeroSum(pluginFolders.map(f => f.tokenTotals))
    };
  }

  // 1. Global container -- appears when global assets, plugin assets, or globalClaudeDir is set.
  //    Memory assets (~/.claude/projects/<project>/memory) are grouped under a nested
  //    "Projects" folder; the Plugins folder is appended last.
  if (globalAssets.length > 0 || pluginsFolderNode !== undefined || !!globalClaudeDir) {
    const memoryAssets = globalAssets.filter(a => a.type === AssetType.Memory);
    const nonMemoryGlobal = globalAssets.filter(a => a.type !== AssetType.Memory);

    const globalChildren: ContainerNodeDescriptor['children'] = [
      ...buildTypeGroups(nonMemoryGlobal, globalClaudeDir)
    ];

    const projectsFolderNode = buildMemoryProjectsFolder(memoryAssets);
    if (projectsFolderNode !== undefined) {
      globalChildren.push(projectsFolderNode);
    }
    if (pluginsFolderNode !== undefined) {
      globalChildren.push(pluginsFolderNode);
    }
    nodes.push({
      kind: NodeKind.Container,
      containerKind: 'global',
      label: 'Global',
      children: globalChildren
    });
  }

  // 2. Working Directory container: the root's own assets rendered flat at the top,
  //    then one sub-container per sub-project (sorted alpha), then the project plugins folder last.
  const sortedProjects = [...projectAssetsByName.entries()].sort(([a], [b]) => a.localeCompare(b));

  const projectPluginsFolder = buildProjectPluginsFolder(installedPlugins, projectTeamEnabled, projectLocalEnabled, outdatedPlugins, projectClaudeDir, pluginAssets);

  // ensureWdBase: when set, always-visible Skill/Subagent/Command groups are injected into
  // the WD flat root area. Prefer the explicit workspace base (set even when .claude does not
  // exist yet, so a fresh project still shows the folders to create/drop into); fall back to the
  // resolved project .claude dir.
  const ensureWdBase = ensureWorkingDirBase ?? projectClaudeDir;

  if (sortedProjects.length > 0 || workingRootAssets.length > 0 || projectPluginsFolder !== undefined || !!ensureWdBase) {
    const wdChildren: ContainerNodeDescriptor['children'] = [];

    // Root-level assets (e.g. the working dir's own .claude/settings.local.json) flat first.
    // When ensureWdBase is set, also inject empty type groups even with no WD assets.
    if (workingRootAssets.length > 0 || ensureWdBase) {
      wdChildren.push(...buildProjectChildren(workingRootAssets, ensureWdBase));
    }

    // Sub-projects as folders
    for (const [projectName, projAssets] of sortedProjects) {
      wdChildren.push({
        kind: NodeKind.Container,
        containerKind: 'project',
        label: projectName,
        children: buildProjectChildren(projAssets),
        // Carry the project root so assets can be drag-copied onto the folder.
        dirPath: projectRootDir(projAssets[0])
      });
    }

    // Project plugins folder is always last
    if (projectPluginsFolder !== undefined) {
      wdChildren.push(projectPluginsFolder);
    }

    nodes.push({
      kind: NodeKind.Container,
      containerKind: 'working-directory',
      label: 'Working Directory',
      children: wdChildren
    });
  }

  // 3. Added Directories container: one folder per user-registered directory. Its own view
  //    sits below Working Directory in the sidebar.
  //    - With the registered-dir list (runtime): show a folder for EVERY registered dir, even
  //      those with no Claude assets yet, so an added directory is always visible/revealable.
  //    - Without it (unit tests): derive folders from the registered assets, grouped by project.
  let addedChildren: ContainerNodeDescriptor['children'] = [];
  if (registeredDirs.length > 0) {
    const byRoot = new Map<string, ClaudeAsset[]>();
    for (const a of registeredAssets) {
      const group = byRoot.get(a.rootPath);
      if (group) group.push(a); else byRoot.set(a.rootPath, [a]);
    }
    addedChildren = [...registeredDirs]
      .sort((a, b) => path.basename(a).localeCompare(path.basename(b)))
      .map(dir => {
        const children = buildProjectChildren(byRoot.get(dir) ?? []);
        return {
          kind: NodeKind.Container as NodeKind.Container,
          containerKind: 'project' as const,
          label: path.basename(dir) || dir,
          children,
          // Make it clear an added dir is registered but simply has no Claude assets yet.
          description: children.length === 0 ? '(no Claude assets)' : undefined,
          contextValue: 'registeredRoot',
          dirPath: dir
        };
      });
  } else {
    const byName = new Map<string, ClaudeAsset[]>();
    for (const a of registeredAssets) {
      const name = deriveProjectInfo(a).project;
      const group = byName.get(name);
      if (group) group.push(a); else byName.set(name, [a]);
    }
    addedChildren = [...byName.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, regAssets]) => ({
        kind: NodeKind.Container as NodeKind.Container,
        containerKind: 'project' as const,
        label: name,
        children: buildProjectChildren(regAssets)
      }));
  }
  if (addedChildren.length > 0) {
    nodes.push({
      kind: NodeKind.Container,
      containerKind: 'added-directories',
      label: 'Added Directories',
      children: addedChildren
    });
  }

  if (!showTokenUsage) {
    for (const n of nodes) stripTokenUsage(n);
  }

  return nodes;
}
