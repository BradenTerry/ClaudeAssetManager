# Claude Asset Manager — agent notes

VS Code extension that browses/creates Claude Code assets. `PROJECT_MAP.md` is the
detailed, maintained architecture map — read it before any structural change.

## Commands
- `npm test` already runs `tsc` compile then mocha (ts-node via `tsconfig.test.json`); no separate build step needed first.
- Shipped entry is the esbuild bundle `dist/extension.js` (`npm run bundle`), NOT the `tsc` output in `out/`. Both `out/` and `dist/` are generated and gitignored.

## Conventions
- `src/core/` must never `import 'vscode'` — discovery/parsing/classification lives here and is fully unit-tested with home dir + paths injected (tests never touch the real `~/.claude`). Keep vscode usage in `tree/`, `services/`, `webview/`, `extension.ts`.
- Every dynamic arg passed to the `claude` CLI must go through `src/core/pluginValidation.ts` guards first (see `runClaude` in `extension.ts`).
- Tests fake `vscode` via a `Module._load` hook in `test/integration/vscodeMock.ts`; integration tests import it to activate the extension without Electron.

## Gotchas
- Release version comes from the git tag (`vX.Y.Z`, injected at build time); the `version` in `package.json` is a placeholder — never hand-edit it.
- CI runs the suite on ubuntu/windows/macos because fs/delete behavior differs per OS — take care changing delete logic (`src/core/deleteWithRetry.ts`).
