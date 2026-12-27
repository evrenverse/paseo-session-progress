# session-progress

A paseo plugin: agents keep a progress list through its `progress` tool (or, without agent tools, as a hidden block
in their messages), and a pill above the composer opens a short overview of it (done, running, waits for you, open,
dropped), with a shortcut. The sidebar's workspace rows get no badge (owner's decision, 2026-12-10). The plugin sits
at the repository root (`paseo-plugin.json`, `index.server.ts`, `index.client.tsx`, `server/`, `client/`, `shared/`).

## Hard rules

1. **GitHub only.** No `npm publish`, no paseo plugin registry. `package.json` keeps `"private": true`. Push only
   when the owner asks.
2. **Build against the daemon that runs.** `@getpaseo/plugin` and `requirements.paseo` in `paseo-plugin.json` match
   the oldest daemon the plugin supports (0.21.1), not the newest CLI. A plugin that asks for a newer version than
   the daemon is refused at install. Check with `paseo plugin install <path>`; the error names the daemon version.
3. **Never restart the daemon from a script.** Load the plugin with `paseo plugin install <absolute path of this
   repository>`, pick up changes with `paseo plugin reload session-progress`, read its output with
   `paseo plugin logs session-progress`.
4. **Work with and without paseo's agent tools.** The `progress` tool reaches an agent only while the daemon's agent
   tools are on (`daemon.tools.enabled`); otherwise the agent gets the instruction for the hidden block. The plugin
   never changes the daemon's config; it only pre-approves its own tool on new agents.
5. **English only**: code, docs, commits. The UI speaks English, and German on a German device; every UI string lives in
   `shared/text.ts`, in both languages. Only the tool's title in the chat (`server/tool.ts`) is always English: the
   daemon does not know the device.
6. **No private data** in tracked files or commits: no local paths, account details, session names or usage numbers.

## Checks

`npm test` and `npm run typecheck`. CI (`.github/workflows/ci.yml`) runs both on every push to `main` and on every
pull request.

## Releases

`npm version <patch|minor|major> --no-git-tag-version` sets the version in `package.json` and `package-lock.json`.
When that commit reaches `main`, CI tags it `v<version>` and creates the GitHub release.

## Layout

| Path | Content |
| --- | --- |
| `paseo-plugin.json`, `package.json`, `tsconfig.json` | manifest and tooling |
| `shared/contracts.ts` | zod schemas, types, the board subscription and the seen RPC |
| `shared/parse.ts` | the progress block parser |
| `shared/text.ts` | all UI strings, per language |
| `shared/summary.ts` | counts, pill look and title, delta since last seen, counts row, clock, done order |
| `server/instruction.ts` | the two instructions, for the tool and for the hidden block; every agent that has a workspace and is not a background agent gets one |
| `server/tool.ts` | the progress tool's input, description, conversion to a block and answers |
| `server/store.ts` | one JSON file per agent under `$PASEO_HOME/plugin-data/session-progress/`, `archived/` for archived agents, 90-day prune |
| `server/merge.ts` | merging a numbered block into the stored list by number; a restarted list replaces it |
| `server/board.ts` | lists in memory, change events, persistence calls |
| `server/live.ts` | block detection while a turn streams, turn text at turn end |
| `index.server.ts` | hooks, the progress tool and its approval, subscription, RPC, live timeline subscriptions |
| `client/language.ts` | the texts in this device's language |
| `client/store.ts` | the client's external store of all lists |
| `client/icons.tsx` | tinted icons and the spinner |
| `client/tint.ts` | colour with alpha for tinted surfaces |
| `client/pill.tsx`, `client/overview.tsx` | composer pill, overview dialog |
| `index.client.tsx` | client registrations |
| `test/` | `node --test` tests, one file per module plus `server.test.ts` |
| `docs/superpowers/` | designs and plans; local only, ignored by git |
