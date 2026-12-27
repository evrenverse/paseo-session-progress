# Session progress for Paseo

Answers "how far along is this agent?" with one click, for every [Paseo](https://paseo.sh) agent.

Agents keep a progress list through a `progress` tool the plugin gives them, so the list follows their work while
a turn runs. Where the tool does not reach an agent, the agent writes the list as a hidden block in its messages
instead. A pill above the composer shows how much is done,
and opens a short overview grouped by state: done, running, waits for you, open, and dropped (with the reason). A
"since you last looked" line tells you what changed since you last opened it.

The UI is in German.

## Install

```sh
paseo plugin add git:evrenverse/paseo-session-progress
```

You need a Paseo daemon 0.21.1 or newer with plugins switched on; Paseo ships with them off:

```sh
paseo daemon config set pluginsEnabled true
```

For live updates, agents need paseo's agent tools. They are on in a default daemon. If you switched
`daemon.mcp.injectIntoAgents` off, turn the tools back on, and switch paseo's own tool groups off if you want to keep
them away from your agents:

```sh
paseo daemon config set daemon.tools.enabled true
paseo daemon config set daemon.tools.groups.orchestration false   # likewise schedules, changeRequests, browser
paseo daemon reload
```

Without agent tools the plugin works from the hidden block, which agents tend to write only at the end of a turn. An
agent is told which of the two to use when paseo opens its session, so after you switch agent tools on or off, run
`paseo agent reload <id>` for a session that is already open. An agent whose own configuration has an MCP server named
`paseo` does not get the tool and keeps no list.

The plugin approves its tool on agents created after it was installed. Claude agents created before that ask
before every call outside bypass mode; add `mcp__paseo__progress` to `permissions.allow` in your Claude Code settings
to stop that.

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
- Agents number their items. A tool call may leave out items the agent already sent as done or dropped; they stay on
  the list, and the tool's answer names every unfinished item a call left out. A block always holds the whole list.
- When an agent starts its list anew from item 1, as agents do after their context was compacted, the tool records
  nothing and answers with the stored list, so the agent can continue it. If the agent sends the new list again, or
  writes it as a block, it replaces the old one.

## What it does on your machine

Paseo runs plugins unsandboxed, so here is everything this one touches:

- It appends an instruction to the system prompt of every agent that has a workspace and is not a background agent
  (`server/instruction.ts`). Agents that paseo's agent tools reach get the version for the tool, about 2,100
  characters (roughly 500 tokens); the others get the version for the hidden block, about 2,500 characters (roughly
  600 tokens). Providers that ignore appended system prompts, such as the ACP-based ones, never get it, so their
  agents show no pill.
- Installing, removing or updating the plugin changes that instruction. Paseo then reopens each idle session right
  before its next message, which restarts the provider session and misses the prompt cache once.
- It gives the same agents a `progress` tool (`server/tool.ts`), served by paseo's MCP server. Each call shows as a
  row titled "Fortschritt" in the agent's chat. On every new agent it adds that tool to the agent's pre-approved
  tools, so calls do not wait for your approval; the tool only writes this plugin's list.
- It reads agent messages while a turn runs and when it ends, to find the progress block. A turn in which the agent
  called the tool ignores its blocks.
- It stores one JSON file per agent under `$PASEO_HOME/plugin-data/session-progress/` (default `~/.paseo`). When an
  agent is archived, its file moves to `archived/` there and comes back with the agent's next turn. Files unchanged
  for 90 days are deleted when the plugin starts.
- Removing the plugin leaves that folder in place; delete it by hand if you want the lists gone. The approval it
  added to agents stays in their settings and covers only a tool named `progress` on paseo's server.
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
