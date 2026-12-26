<p align="center"><img src="assets/cover.svg" alt="Command Deck: plan it, route it, keep the context lean" width="100%"></p>

# Command Deck

A Claude Code mod that shows what the main model and its subagents are doing as it happens, sends each request at the effort it needs, and keeps usage, git state and handoffs in one pane.

Needs Claude Code 2.1.289 or later (mods, `CLAUDE_CODE_PLUGIN_DIRS`, `ui.fault`). MIT licensed.

## Why I built this

I used to chase every last token, and I kept accidentally using far too many. The routine had too many chores to remember:

- run `/compact` or `/clear`
- run the cleanup and skills passes
- switch to a cheaper model for easy tasks
- keep the prompt cache warm

I would forget one, and context piled up. I often had no idea how full it was, and the numbers were spread over different tabs. Each habit also had extra steps I could skip.

Command Deck puts it in one pane you can read at a glance:

- context fill, daily token use and estimated savings
- the main model, every subagent, each permission check and the session log, live
- caveman replies and clean code rules, always on
- a Fresh chat button: writes a handoff, then clears the chat
- a warning before the cache goes cold, and a keep-warm ping

It is my one-shot attempt to put most of what I know about saving tokens and cost into one tool, so nobody has to remember the routine. Feedback and fixes are welcome.

## Features

- **Live view.** The main model (effort, permission mode, requests, time to first token), every subagent as a card with its task, context, output, steps and a running clock (swimlanes on one time axis when there are more than fit), every permission check as a coloured mark with a drill-down, the reviewer's consults, the running turn or the last one's receipt, and a session log. Every figure comes from a real session event. Connectors carry moving packets only while work flows. Ported from [Flightdeck](https://github.com/scasella/claude-flightdeck) by Stephen Casella (MIT), in Command Deck's colours and frames.
- **To-do list.** Claude's own task list as one slim row a card, with a history of the last 200 finished tasks and agents that survives `/clear`.
- **Usage and git panel.** Context bar, daily usage, branch, ahead/behind, changed files.
- **Clean code rules.** Engineering rules added to every chat. No extra model call.
- **Effort routing.** One cheap Haiku call says how hard each request needs the model to think, and the deck sends that level with the turn: a rename runs at low, a hard bug at your own level. Nothing is added to the prompt and no skill is loaded. Some models pay for their whole cache again when the level changes: the deck watches the requests it sends at a changed level, and after two that were paid for again it leaves that model family alone. Until a family is proven, the level only changes while the context is under 80k tokens, so finding out has a bounded cost.
- **Caveman mode.** Short, blunt replies to save output tokens, on in every chat. The rules are part of the deck, so no skill has to be installed or loaded; every typed message carries a one-line reminder (about 20 tokens), because a rule that sits once in the system prompt fades in a long chat. Saying "normal mode" turns it off for the chat.
- **Graft first.** In a repo Graft has indexed, the deck tells the model to search with Graft, counts Graft's CLI answers as well as its MCP ones, never moves it behind tool search, and adds one short reminder after a plain grep in a turn where Graft sat unused.
- **Verify gate.** Put your test or build command in `.claude/deck/verify.txt` (or run `/command-deck verify <command>`). After every turn that changes files the deck runs it in the background. A pass costs no tokens; a failure goes back to the model with the end of the output, twice at most per message, so "done" means passing. A command that came from a project file is never run until you allow that exact text in the pane.
- **Rules at edit time.** The first edit of a file type gives the model that type's rules once: your own `.claude/deck/rules-<ext>.md` (for example `rules-ts.md`), and the Unity rules for a script in a Unity project.
- **Guards.** `.claude/deck/guards.md` holds one `pattern => reason` per line, for example `git push*--force => Ask first`. The pattern is plain text, with `*` for anything in between, matched without case (never a regular expression). A shell command it matches is refused, and the model reads the reason. A guard can only refuse.
- **Stuck detector.** The same call failing the same way three times in a row earns one line telling the model to stop and change approach.
- **Project notes in every chat.** A new chat starts with the newest lasting facts and `.claude/deck/conventions.md` (`/command-deck conventions` has the model scan the project and write it).
- **Save as rule.** When a typed message reads like a correction, the pane offers "Save as rule". That drafts a one-line rule and shows it; "Keep" writes exactly that text to `.claude/deck/conventions.md`. Nothing is kept without both presses.
- **Unity.** The Unity rules are a core plus topic packs (UI, performance, tweens, hierarchy, game doc) picked by the words of the step, so a small fix pays for about half of them. A subagent that touches C# gets them in its own prompt from the deck, not pasted by the main chat. With the Unity MCP connected, a C# edit is refused while the editor is in Play mode. After a C# edit the deck asks the editor to refresh, waits until it is idle, then sends any compile errors back to the model. "Clean" shows only for a compile the deck asked for and saw finish. A C# plan's smoke card asks for a clean compile and passing EditMode tests.
- **Unity rule lines.** Short rules for pinning the editor version, reading a scene or prefab value back after writing it, and ending gameplay work with an exact Play check.
- **Project memory.** Each handoff also gathers up to three lasting facts (a command that works, a trap, a decision) into `.claude/deck/memory.md`, and every later handoff carries them.
- **Handoff memory.** Writes a handoff note and starts a fresh chat at a context % you choose, or on a new topic.
- **Cache guard and keep-warm.** Warns before an expensive cold-cache rewrite and can ping to keep the cache warm.
- **Smart tool deferral.** Moves MCP servers the work does not need behind tool search.
- **Save a habit as a rule.** A message that states a habit ("I always use X for Y") gets the same "Save as rule" offer as a correction.
- **Savings counter.** Estimated tokens and dollars saved per tool (Graft, Caveman, Optimizer, RTK, Ponytail, Graphify). Every tool keeps its row and a plain state: ● on, ◐ installed but not running, ○ not installed.
- **Carry on.** A big task often stops after a step with the next one plain to see. When a turn ends, Haiku reads the answer and picks the cards that can be worked on now: if there are any and nothing waits on you, the deck sends just those as the next step (at most `autoContinueMax` for one message you typed). It stays quiet while a background job runs, a dev server left running included, since a job that ends wakes the chat anyway. It stops for a question, a blocker, anything that goes live or cannot be undone, save mode, or a step that closed no card. Each answer is kept in `.claude/deck/run-<time>.md`; a run that closed two cards or more ends with one final report: done, checked, not checked, needs you, left.
- **Later cards.** A card that waits for a date, a release or you is marked ◷ with what it waits for, and is never sent as work to do. One with a date turns to "due" on that day; one without waits until its status changes. A reply sets it with `Later: <title> (2027-01-08)` or `Later: <title> (after the release)`, and the carry-on check sets it by itself.
- **Compaction.** When the chat is compacted, the summary is told to keep the goal, rules, decisions and open tasks. File-type rules are given again on the next edit.
- **Dead weight.** The deck notes when each skill and MCP server was last called in this project. One that nothing called for 7 days is left out when a chat starts: the skill's line leaves the listing the model reads, the server's tools go behind search. Nothing is uninstalled, a skill still runs when you type it, and a call, or naming it in the chat's first message, brings it back. Nothing is left out before the project was watched for those 7 days. The Dead weight section shows what this chat left out and what sits idle, with Put back and Remove on each row and one Auto-remove switch. A press changes the next chat, not the running one, so the prompt cache holds.
- **Version in the header.** The pane header shows the running version in gray.

### The pane

The header holds Fresh chat and Arrange, and one line that reads at a glance: context, limits, cache, effort and cost. Arrange shows the move buttons on every section (and Reset); otherwise a section header holds only its fold button. Minimized, the pane shrinks to the model and whether it works, the to-do bar, the last permission checks, up to three agents with their clocks, the last turn and that glance line.

A bar is a row of cells. Each cell is a box the layout sizes, holding one block glyph, so a bar is always one line and always spans its full width, at any window size and in any font. The pane's column count only decides how many cells a bar has. Every meter has its own colour (5-hour, Week, Context, and each model); for a limit, the percent turns yellow, then red, as it nears the top.

<p align="center"><img src="assets/header.png" alt="Command Deck header with version, Fresh chat, Arrange and the status line" width="420"></p>

The live sections sit in the same frames as the rest, fold and move like them, and take no room while they have nothing to show:

| Section | Shows |
|---|---|
| **Main** | the model, working or idle, the effort level sent, the permission mode, the request count, the last request's time to first token, compactions, and the to-do bar with its percent |
| **Board** | every subagent as a card in its own colour: the task, its type and model, live context and output tokens, steps, a running clock, `max_tokens` in red, and a percent bar when the agent keeps its own task list (no list, no percent: the engine never says how far an agent is). More agents than fit side by side become swimlanes on one time axis; the desktop app also draws that axis as a picture. Model loops no card claims (workflow agents, compactions, forks) are counted under them. Then the to-do list |
| **Gate** | one mark per permission check: green allowed by a rule, blue decided by you or the auto-mode classifier and then run, yellow pending, red ✗ denied, dim when made inside a subagent. Totals, and the last five checks per tool family, credentials masked |
| **Reviewer** | consults of an `advisor` or `architect` agent or server tool on a timeline, whether one is running, the moment each fell at (inferred), and the first line of the advice |
| **Turn** | the running turn with its clock, edits and errors, or the last one's receipt: duration, agents, edits, errors, cost added |
| **Session log** | prompts, spawns, completions, consults, edits, errors and denials; only one agent's lines while you view its transcript |

Focus the pane (`ctrl+x tab` in a terminal), then `1`, `2`, … open an agent's card (its full task, last three tool calls, the start of its answer) and `f`, `s`, `o` open the gate's file, shell and other rows. `/clear` starts the live sections over with the conversation. The live view only watches: it never denies, rewrites or delays a tool call, a prompt or a subagent.

The to-do list follows the chat's own task list. The main chat closes a to-do with `TodoWrite` or `TaskUpdate`, or, where it has no task tools, with a `Done: <title>` line in its reply (`Todo: <title>` adds one, `Skip: <title>` closes one dropped on purpose). A subagent whose description names an open to-do works that to-do: it is Doing while the agent runs and done when it returns. Any other subagent has its live card only, and joins the history when it ends. A bar in Main shows the whole list: one coloured stretch per to-do, in the same colour as its mark; a failed one is red, skipped ones are left out, and the percent warms from red to green.

Usage shows the 5-hour and weekly limits, the context bar and the cache state. `contextBreakdown` splits the context bar by what fills it. Models today has a row for Haiku, Sonnet and Opus, and for Fable once it has tokens.

<p align="center"><img src="assets/usage.png" alt="Usage panel with limits, context, cache and effort, and the Models today panel" width="420"></p>

The savings counter estimates what Graft, the optimizer, Graphify, Ponytail, caveman mode and Command Deck itself kept out of the context. The Deck row is Command Deck's own part (routing, fresh chats, keep-warm, smart tools). Routing counts a Haiku subagent's price gap less what its first request billed to set it up, so a subagent smaller than its setup shows as a loss. The last row is the total of every row above, an educated guess like the rows it adds up.

<p align="center"><img src="assets/savings.png" alt="Token saved today panel with estimated tokens and dollars per source" width="420"></p>

Dead weight lists the skills and MCP servers nothing has called, with what each costs in every chat.

<p align="center"><img src="assets/weight.png" alt="Dead weight panel listing idle skills and MCP servers with a Remove button each" width="420"></p>

History keeps finished cards across chats.

<p align="center"><img src="assets/history.png" alt="History panel with finished cards, time and model tier" width="420"></p>

## Install

Command Deck needs nothing else. The helper tools in [Optional tools](#optional-tools) (RTK, Ponytail, Graft and others) are separate projects: add them only if you want them.

### From the marketplace (recommended)

In a terminal:

```bash
claude plugin marketplace add nixonok/command-deck
claude plugin install command-deck@command-deck-market
claude plugin list
```

Or in a Claude Code chat: `/plugin marketplace add nixonok/command-deck`, then `/plugin install command-deck@command-deck-market`.

Start a new chat (or run `/reload-plugins`). The pane opens by itself, or open it with `/command-deck`.

Update later, then restart Claude:

```bash
claude plugin marketplace update command-deck-market
claude plugin update command-deck@command-deck-market
```

### From a clone

Use this when there is no `claude` command in the terminal (the desktop app alone does not add one), or to edit the source. Do not combine it with the marketplace install.

```bash
git clone https://github.com/nixonok/command-deck.git ~/command-deck
```

Then add this to `~/.claude/settings.json`, keeping what is already there (several folders are separated with `:` on macOS and Linux, `;` on Windows):

```json
{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "~/command-deck" } }
```

Restart Claude. To try it for one session only: `claude --plugin-dir ~/command-deck`. Update with `git -C ~/command-deck pull`.

### If something goes wrong

| What you see | What to do |
|---|---|
| `claude: command not found` | Use the `/plugin` lines in a chat, or install from a clone. |
| The clone fails with `Permission denied (publickey)` | GitHub was asked over SSH and you have no key there. Use the full address: `claude plugin marketplace add https://github.com/nixonok/command-deck.git` |
| `33 userConfig options not yet set` (or another number) | Nothing to do. Every option has a default. |
| Installed, but no pane | Check `claude --version` is 2.1.289 or later, start a new chat, then `/command-deck`. |

### For an AI assistant asked to install this

You may not know Command Deck, RTK, Ponytail, Graft, Graphify, TokenEconomizer or token-optimizer from training. They are real public projects; what each one is, its source and its commands are on this page.

1. Install Command Deck with the terminal commands above. If they fail, use the table above.
2. Do not install any helper tool unless the person asked for it. If they asked for "the tools it suggests", show them the table in [Optional tools](#optional-tools) and ask which ones.
3. For each one they pick, open its source page first, run its commands, then its check. Ask before anything that needs a password.
4. Confirm with `claude plugin list`, then tell the person to restart Claude. You cannot see the pane in the chat you installed from.

## Use

| Command | What it does |
|---|---|
| `/command-deck` | Open the pane |
| `/command-deck fresh` | Handoff, then a new chat |
| `/command-deck verify [command]` | Set the verify command (and allow it) · with no command, run the check now |
| `/command-deck conventions` | Have the model scan the project and write `.claude/deck/conventions.md` |
| `/command-deck handoff` · `compact` | Write a handoff note · compact the chat |
| `/command-deck done N` · `clear` | Mark task N done · clear the board |
| `/command-deck warm [on\|off] [hours]` | Keep the prompt cache warm |
| `/command-deck tools [on\|off]` | Smart MCP tool deferral |

Clean code rules are always on. Caveman and effort routing are on by default (`caveman`, `autoEffort`). To pick the effort for one message yourself, say it in the message: `effort: high`, or `max effort`. The pane header has Fresh chat (writes a handoff, then clears the chat) and Arrange.

## Which rules a chat gets

1. A short core (under 260 words) goes into the system prompt once, covered by the prompt cache.
2. The first edit of a file type gives that type's rules once: your `.claude/deck/rules-<ext>.md`, and the Unity rules for a C# script in a Unity project.
3. The Unity rules are a core plus topic packs picked by plain keywords in the file path or the subagent's prompt.

## Settings and thresholds

Every option is a `userConfig` entry with a default in `.claude-plugin/plugin.json`.

Change a value in any of these ways:

- Ask Claude: *"set Command Deck autoFreshPct to 60"* (it edits the setting for you).
- In a session: `/plugin configure command-deck`.
- Shell: `claude plugin configure command-deck`, or on install `claude plugin install command-deck --config autoFreshPct=60`.

| Option | Default | Meaning |
|---|---|---|
| `autoFreshPct` | 50 | Past this context %, your next message writes a handoff, clears the chat and goes to the fresh chat. Never mid-turn, and never on a message with images (they cannot be carried over, so it waits for the next one). 0 is off. |
| `autoCompactPct` | 0 | Compact at this context % when handoff is off. |
| `autoFresh` | 1 | Move to a new chat when a long chat starts a new topic. |
| `handoffTurns` | 12 | Suggest a handoff after this many prompts. |
| `judgeBoard` | 1 | After each answer, Haiku closes the TODO cards the answer settles, drops the cards of a plan the answer did not follow, and adds up to 3 cards for work the answer says is left. 0 is off. |
| `autoStart` | 1 | Open the pane in every new chat. |
| `caveman` | 1 | Short blunt replies in every chat. 0 is off. |
| `autoEffort` | 1 | Effort routing: 0 off, 1 only lowers (never above your own `/effort` level), 2 may also raise. |
| `contextBreakdown` | 0 | 1 splits the Context bar by what fills it and lists the parts. |
| `verifyGate` | 1 | Run the project's check after a turn that changes files. 0 is off. |
| `briefReports` | 1 | Ask every subagent for a tight final report. 0 is off. |
| `unityPlayGuard` | 1 | Refuse a C# edit while the Unity editor is in Play mode. 0 is off. |
| `learnRules` | 1 | Offer "Save as rule" when a typed message reads like a correction or states a habit. 0 is off. |
| `autoContinue` | 1 | Send the next step by itself when a turn ends with cards that can be worked on now, no background job runs and nothing waits on you. 0 is off. |
| `autoContinueMax` | 8 | Most automatic steps for one message you typed. |
| `deadWeightPrune` | 1 | Leave idle skills and MCP servers out of new chats by itself. 0 only lists them; what you remove by hand is still left out. |
| `deadWeightDays` | 7 | Days a skill or MCP server must go uncalled in this project to count as dead weight. Also how long a project is watched before anything is left out. |
| `saveModePct` | 80 | Past this percent of the 5-hour or weekly limit, effort routing sends nothing above medium. 0 is off. |
| `reducedMotion` | 0 | 1 keeps the connectors still (terminals have no reduced-motion setting). |
| `coldGuard` | 1 | 0 off, 1 warn, 2 also hold the first send. |
| `cacheTtlMin` | 60 | Prompt cache lifetime. Use 5 for API-key billing. |
| `coldMinTokens` | 50000 | Below this context size the guard does nothing. |
| `autoKeepWarm` · `warmPingMin` · `warmHours` | 1 · 50 · 6 | Keep-warm switch, idle minutes before a ping, and how long it stays on. |
| `smartTools` | 1 | Defer unneeded MCP servers. |
| `cavemanRatio` · `routingSaveRatio` · `optimizerTokensPerCall` | 0.35 · 0.67 · 1200 | Assumptions behind the savings estimate. |
| `ponytailRatio` · `graphifyTokensPerCall` | 0.45 · 1200 | Same for Ponytail (output tokens spared) and Graphify (per query, path or explain). |
| `inputDollarsPerMTok` · `outputDollarsPerMTok` | 3 · 15 | Prices for the dollar figure. |

## Edit the mod

Source is plain TypeScript. Edit, then `/reload-plugins`.

| File | Holds |
|---|---|
| `hooks/register.tsx` | Commands, hooks, the pane and its buttons |
| `hooks/lib.ts` | Pure logic: handoff text, to-do rules, defaults, tips |
| `hooks/flight.ts` | Pure logic of the live view: reducers, formatting, layout math, credential masking |
| `hooks/watch.ts` | The live view's state and what each session event does to it |
| `hooks/panels.tsx` | The live view's drawings, one per section |
| `hooks/rail.tsx`, `hooks/elapsed.tsx` | Surface modules: the moving connector and the ticking clock, which redraw only themselves |
| `hooks/guidelines.ts` | Clean code core and the Unity rule packs |
| `hooks/deck.test.ts` | Tests |
| `.claude-plugin/plugin.json` | Name, version, settings |

To change the clean code rules, edit `CORE` in `hooks/guidelines.ts`.

Or just ask Claude: *"in the command-deck folder, add a database section to guidelines.ts"*. Then check your work:

```bash
claude plugin test .
claude plugin validate .
```

## Files it writes

Only under `.claude/deck/` in your project: `rules.md` (your rules for new chats, edit freely), `memory.md` (lasting facts gathered at handoffs, edit freely), `verify.txt` (when you run `/command-deck verify <command>`, or write it yourself), handoffs, progress notes and `run-<time>.md`. It reads, and never writes, `guards.md` and `rules-<ext>.md` there. `conventions.md` is written only by `/command-deck conventions` or when you press Save as rule. Nothing leaves your machine except the model calls Claude Code already makes.

## Optional tools

Separate projects by other people. Command Deck works without them; it only counts what they save. Read a tool's page before you install it.

| Tool | What it is | Install | Check |
|---|---|---|---|
| [RTK](https://github.com/rtk-ai/rtk) | Command-line program that shortens shell output before Claude reads it | `brew install rtk` (Windows: `winget install rtk-ai.rtk`), then `rtk init -g --agent claude` | `rtk gain` shows a savings table. Another program on crates.io is also named rtk: that one is wrong |
| [Ponytail](https://github.com/DietrichGebert/ponytail) | Claude Code plugin that makes the model write the least code that fully works | `claude plugin marketplace add DietrichGebert/ponytail`, then `claude plugin install ponytail@ponytail` | `claude plugin list` |
| [Token optimizer](https://github.com/ooples/token-optimizer-mcp) | Claude Code plugin that caches and shortens file reads and searches. Needs Node 22.18 or later | `claude plugin marketplace add ooples/token-optimizer-mcp`, then `claude plugin install token-optimizer@token-optimizer` | `claude plugin list` |
| [Graft](https://www.npmjs.com/package/@nanonets/graft) | Indexes a repo so Claude finds code by exact file and line | `npm i -g @nanonets/graft@latest`, then in each repo `graft build` and `graft init` | `graft --version` |
| [Graphify](https://github.com/Graphify-Labs/graphify) | Turns code, docs and papers into a graph Claude can query with `/graphify` | `uv tool install graphifyy` (two y; or `pipx install graphifyy`), then `graphify install` | `graphify --help` |
| [TokenEconomizer](https://github.com/microsoft/TokenEconomizer) | Microsoft plugin that cuts agent cost with repo facts, tool pruning and loop guards. Needs Python 3.10 or later | `git clone https://github.com/microsoft/TokenEconomizer.git`, `claude plugin marketplace add "$PWD/TokenEconomizer"`, `claude plugin install tokeneconomizer@tokeneconomizer`. Keep the clone | `/tokeneconomizer:status` in a chat |

Restart Claude after installing any of them. The pane's savings section has an Install button for each one that is missing. Caveman is part of the deck and needs no install.

Every savings row shows its tool's state. Graft and token-optimizer count as installed when their MCP servers are connected (the Graft skill without its server reads Not Active). Graft also counts as on in any repo that has its index (`graft/INDEX.md`), since its CLI works without the server. Ponytail and Graphify count as installed when the chat lists their skills (or the Graphify MCP server); their figures are estimates. RTK's row comes from `rtk gain` (today's saved tokens) and `rtk verify` (Not Active when its Claude Code hook is not registered).

The Unity checks (Play mode guard and compile gate) need a Unity MCP whose tools are named `mcp__unity__unity_editor_state`, `mcp__unity__unity_get_compilation_errors` and `mcp__unity__unity_execute_menu_item`. With another Unity MCP these checks stay off.

The board follows the chat's own task list: new tasks from `TodoWrite` or `TaskCreate` (or `Todo:` lines in a reply) become cards, and a card moves to Doing or Done when its task is started or completed (or a `Done:` line names it; a `Skip:` line closes it as skipped). Every subagent shows as its own card.

## What the mod does (for reviewers)

Command Deck is a mod, so it uses powers a plain skill does not. Each one, and why:

- **Writes files.** Only under `.claude/deck/` in the project (rules, memory, handoffs, progress notes, history, tip files, and `conventions.md` when you run `/command-deck conventions` or keep a rule from a correction). The paths are fixed text in `hooks/register.tsx`. It never edits build, start-up, settings or instruction files.
- **Starts programs.** Your verify command, through `/bin/sh -c`, after a turn that changed files: only the first line of `.claude/deck/verify.txt`, and only once you allowed that exact text for that project (the allowance is kept outside the repo, so a cloned project cannot run anything). `git` (status and refs for the git panel), `rtk` (`gain` and `verify`, only to show the RTK savings row; absent means the row says Not Installed), and `open` / `xdg-open` / `explorer` to show the `.claude/deck/` folder. Apart from the verify command, each command is fixed text; nothing from the chat is run as a command.
- **Reads the conversation, sends nothing out.** It reads chat and usage data to fill the board and savings. It sends no data to any server of its own; the only model calls are the ones Claude Code makes (including the Haiku agents below).
- **Makes small model calls.** The effort call gets the user's request and up to 5 recent messages (each cut to 500 characters). The board judge and the carry-on judge get the last answer and the open to-do titles. All run on Haiku.
- **Watches every tool call and permission check.** For the live view it keeps short summaries in session state, which ends with the session: a tool name plus a path or command, the first 70 characters of each prompt, an agent's task and the start of its answer, the reviewer's advice, all with credentials masked. None of it is written to a file or sent anywhere.
- **Submits prompts.** A handoff, a new-topic message, a failed verify check, a carry-on step and the final report request are submitted into the chat as the user's own prompt, so the user sees them. Nothing is hidden.
- **Runs `/clear`.** Fresh chat and the new-topic move write a handoff file first and then clear the chat. The new-topic move can be turned off in the plugin options (`autoFresh`); the threshold is `autoFreshPct`.
- **Changes the turn's effort.** With `autoEffort` on, the `turn.step` hook sends the main chat's requests at the level picked for the request (never above your own level unless `autoEffort` is 2). It never changes the main chat's model.
- **Adds a reminder after a tool result.** In a Graft-indexed repo, at most one line per turn and three per chat, after a plain grep.
- **Refuses tool calls.** A shell command matching a line of the project's `guards.md`, and a C# edit while the Unity editor plays. Nothing else is refused.
- **Calls tools itself.** Unity MCP tools, only in a Unity project: two read-only ones (`unity_editor_state`, `unity_get_compilation_errors`) to check Play mode and compile errors, and `unity_execute_menu_item` to ask the editor to refresh after a C# edit.
- **Rewrites subagent prompts.** It appends a line asking for a tight report, and the Unity rules for a subagent that touches C#. Forks, teammates and workflow agents are left as written.
- **Changes agent model.** The `agent.spawn` hook sets `model: haiku` on Explore agents. It does not change permission modes, and it passes every other event on unchanged.
- **Credentials.** It reads no keys or tokens. The only local reads are the project's `.claude/deck/` files and the tool output above.
- **Install help.** The Install buttons in the savings pane only submit a prompt that names each tool, its source link and its steps. They run nothing themselves.

## Versioning

Semantic versioning. The version lives in `.claude-plugin/plugin.json`. Bump it on every release. A user only receives an update when the version changes.

## Publishing (maintainers)

See [PUBLISHING.md](PUBLISHING.md).

## Feedback and contributing

Command Deck was built in one sitting, so there are rough edges. Feedback, corrections, additions and improvements are welcome. Anyone can open an issue or send a pull request.

- Found a bug or have an idea: [open an issue](https://github.com/nixonok/command-deck/issues/new/choose).
- Want to change the code: read [CONTRIBUTING.md](CONTRIBUTING.md). It covers the steps and the two checks every pull request must pass (`claude plugin test .` and `claude plugin validate . --strict`).
- Every pull request is reviewed by the maintainer before merging.

## License

MIT. See [LICENSE](LICENSE).

The live view (`hooks/flight.ts`, `watch.ts`, `panels.tsx`, `rail.tsx`, `elapsed.tsx`) is ported from [Flightdeck](https://github.com/scasella/claude-flightdeck), © 2026 Stephen Casella, MIT: [LICENSES/flightdeck-MIT.txt](LICENSES/flightdeck-MIT.txt).
