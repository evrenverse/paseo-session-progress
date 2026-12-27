# Session progress for Paseo

How far along is this agent, and does it wait for you? One pill above the composer answers it for every
[Paseo](https://paseo.sh) agent, while it works.

<p>
  <img src="docs/images/pill.png" width="32%" alt="A chat with the pill 3/9 above the composer, in amber because an item waits for the user">
  <img src="docs/images/overview.png" width="32%" alt="The overview: what waits for you, what runs, what is open, done and dropped, and what changed since the last look">
  <img src="docs/images/phone.png" width="32%" alt="The same overview as a bottom sheet on a phone, with long groups shortened">
</p>

The pictures show an invented project in a simplified Paseo window.

- **The pill** shows how many items are done. Its icon turns amber when something waits for you, green when all is done.
  It appears once an agent's work has three or more steps.
- **The overview** groups the list: waiting for you, running, open, done with the time, and dropped with the reason.
- **Since you last looked:** one line counts what was finished, added and dropped in the meantime, and new and finished
  items are marked.
- **It moves while the agent works:** agents keep the list through a `progress` tool the plugin gives them, not only at
  the end of a turn.
- **Made for long sessions:** finished items stay on the list, and an agent whose context was compacted gets its list
  back from the `progress` tool.

The plugin's texts are in English, and in German on a German device. Your agents write the items in your language.

## Install

```sh
paseo plugin add git:evrenverse/paseo-session-progress
```

You need a Paseo daemon 0.21.1 or newer with plugins switched on; Paseo ships with them off:

```sh
paseo daemon config set pluginsEnabled true
```

To install a release instead of `main`, add its tag, for example `--ref v0.4.0`. The
[releases](https://github.com/evrenverse/paseo-session-progress/releases) list every version. A plain `update` offers
`main` again, so name the release there too.

### Live updates

For live updates, agents need Paseo's agent tools. They are on in a default daemon. If you switched
`daemon.mcp.injectIntoAgents` off, turn the tools back on, and switch Paseo's own tool groups off if you want to keep
them away from your agents:

```sh
paseo daemon config set daemon.tools.enabled true
paseo daemon config set daemon.tools.groups.orchestration false   # likewise schedules, changeRequests, browser
paseo daemon reload
```

Without agent tools the agent writes the list as a hidden block in its messages instead, which agents tend to do only at
the end of a turn. An agent is told which of the two to use when Paseo opens its session, so after you switch agent
tools on or off, run `paseo agent reload <id>` for a session that is already open.

The plugin approves its tool on agents created after it was installed. Claude agents created before that ask before
every call outside bypass mode; add `mcp__paseo__progress` to `permissions.allow` in your Claude Code settings to stop
that.

## Update and remove

```sh
paseo plugin update session-progress                # review and apply what is on main
paseo plugin update session-progress --ref v0.4.0   # switch to a release
paseo plugin remove session-progress
```

## Use

- Press the pill above an agent's composer, or `Mod+Shift+O`, to open the overview. On a phone it is a bottom sheet.
- You don't have to ask for the list. An agent starts one when its work has three or more steps, and keeps none for a
  question or a single fix.

### What the words mean

| In the overview | Meaning |
| --- | --- |
| Waiting for you | this item is blocked until you answer |
| Running now | it works on this now |
| Open | still to do; the mark **you** means that you will have to do it |
| Done | done, with the time; earlier work that the agent lists late has none |
| Dropped | dropped, with the reason |
| **new** | added since you last looked |
| green background | finished since you last looked |
| As of | when the list last changed |

### How the list is kept

- Agents number their items. A tool call may leave out items the agent already sent as done or dropped; they stay on
  the list, and the tool's answer names every unfinished item a call left out. A block always holds the whole list.
- When an agent starts its list anew from item 1, as agents do after their context was compacted, the tool records
  nothing and answers with the stored list, so the agent can continue it. If the agent sends the new list again, or
  writes it as a block, it replaces the old one.

## Limits

- The German texts are untested on iPhones; one may show English although it is set to German.
- Providers that ignore appended system prompts, such as the ACP-based ones, never get the instruction, so their agents
  show no pill.
- An agent whose own configuration has an MCP server named `paseo` does not get the tool and keeps no list.
- The list is what the agent says about its work; the plugin does not check it.
- An item that was both added and finished since you last looked is not counted in the "since" line.

## What it does on your machine

Paseo runs plugins unsandboxed, so here is everything this one touches:

- It appends an instruction to the system prompt of every agent that has a workspace and is not a background agent
  (`server/instruction.ts`). Agents that Paseo's agent tools reach get the version for the tool, about 2,100
  characters (roughly 500 tokens); the others get the version for the hidden block, about 2,500 characters (roughly
  600 tokens).
- Installing, removing or updating the plugin changes that instruction. Paseo then reopens each idle session right
  before its next message, which restarts the provider session and misses the prompt cache once.
- It gives the same agents a `progress` tool (`server/tool.ts`), served by Paseo's MCP server. Each call shows as a
  row titled "Progress" in the agent's chat, in every language. On every new agent it adds that tool to the agent's
  pre-approved tools, so calls do not wait for your approval; the tool only writes this plugin's list.
- It reads agent messages while a turn runs and when it ends, to find the progress block. A turn in which the agent
  called the tool ignores its blocks.
- It stores one JSON file per agent under `$PASEO_HOME/plugin-data/session-progress/` (default `~/.paseo`): the list and
  when you last looked at it, on whichever device. When an agent is archived, its file moves to `archived/` there and
  comes back with the agent's next turn. Files unchanged for 90 days are deleted when the plugin starts.
- Removing the plugin leaves that folder in place; delete it by hand if you want the lists gone. The approval it
  added to agents stays in their settings and covers only a tool named `progress` on Paseo's server.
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

[MIT](LICENSE). This plugin is not affiliated with Paseo.
