# Session progress for Paseo

Answers "how far along is this agent?" with one click, for every [Paseo](https://paseo.sh) agent.

Agents keep a progress list as a hidden block in their messages. A pill above the composer shows how much is done,
and opens a short overview grouped by state: done, running, waits for you, open, and dropped (with the reason). A
"since you last looked" line tells you what changed since you last opened it.

The UI is in German.

## Install

```sh
paseo plugin add git:evrenverse/paseo-session-progress
```

You need a Paseo daemon 0.20.3 or newer with plugins switched on; Paseo ships with them off:

```sh
paseo daemon config set pluginsEnabled true
```

To stay on a release instead of `main`, add its tag, for example `--ref v0.1.0`. The
[releases](https://github.com/evrenverse/paseo-session-progress/releases) list every version.

## Update and remove

```sh
paseo plugin update session-progress                # review and apply an update
paseo plugin update session-progress --ref v0.1.0   # switch to a release
paseo plugin remove session-progress
```

## Use

- Press the pill above an agent's composer, or `Mod+Shift+O`, to open the overview.
- On compact layouts the overview opens as a bottom sheet.
- Agents number their items and send only the lines that change. When an agent writes its list anew from item 1,
  as agents do after their context was compacted, the new list replaces the old one.

## What it does on your machine

Paseo runs plugins unsandboxed, so here is everything this one touches:

- It appends an instruction of about 2,200 characters (roughly 550 tokens) to the system prompt of every agent
  that is not a background agent (`server/instruction.ts`). Providers that ignore appended system prompts, such as
  the ACP-based ones, never get it, so their agents show no pill.
- Installing, removing or updating the plugin changes that instruction. Paseo then reopens each idle session right
  before its next message, which restarts the provider session and misses the prompt cache once.
- It reads agent messages while a turn runs and when it ends, to find the progress block.
- It stores one JSON file per agent under `$PASEO_HOME/plugin-data/session-progress/` (default `~/.paseo`). When an
  agent is archived, its file moves to `archived/` there and comes back with the agent's next turn. Files unchanged
  for 90 days are deleted when the plugin starts.
- Removing the plugin leaves that folder in place; delete it by hand if you want the lists gone.
- It makes no network requests.

## Development

```sh
npm ci
npm test
npm run typecheck
paseo plugin install "$PWD"           # load this checkout
paseo plugin reload session-progress  # pick up changes
```

Tests run TypeScript directly with `node --test`, so they need Node 22.18 or newer.

## License

[MIT](LICENSE)
