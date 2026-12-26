<p align="center"><img src="assets/cover.svg" alt="Command Deck" width="100%"></p>

# Command Deck

A Claude Code mod with one job: **make "done" mean done, and stop costly mistakes.**

- **Proof check.** After Claude changes code, your project's own test or build runs by itself. A failure goes back to Claude. A pass says nothing and costs nothing.
- **Guards.** Name a shell command Claude must never run in this project, and it is refused with your reason. In Unity projects: no script edits while the game plays, and real compile errors go back to Claude.
- **Later list.** Dated reminders like "check crashes on 28 Dec", kept across chats. It only shows them. It never sends a message for you.
- **A small pane.** The last check, what is due, how full the context and your limits are, and git. Only real numbers, no estimates.

It adds nothing to the system prompt and about 60 tokens to a chat, once: the name of its reminder tool. Needs Claude Code 2.1.289 or later. MIT licensed.

## Install

The easy way is to ask Claude:

> Install Command Deck from https://github.com/nixonok/command-deck with everything it suggests.

Or in a terminal:

```bash
claude plugin marketplace add nixonok/command-deck
claude plugin install command-deck-full@command-deck-market
```

`command-deck-full` brings Command Deck and [Ponytail](https://github.com/DietrichGebert/ponytail), which makes Claude write less code. For Command Deck alone, or when you already have Ponytail, install `command-deck@command-deck-market`. In a chat, the same lines work as `/plugin marketplace add …` and `/plugin install …`.

Start a new chat. The pane opens by itself, or with `/command-deck`.

Then, if you want them, `/command-deck setup` has Claude install the two programs a plugin cannot bring (RTK and Graft, see [Optional tools](#optional-tools)). It asks you first.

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
| `3 userConfig options not yet set` | Nothing to do. Every option has a default. |
| Installed, but no pane | Check `claude --version` is 2.1.289 or later, start a new chat, then `/command-deck`. |

### For an AI assistant asked to install this

You may not know Command Deck, Ponytail, RTK or Graft from training. They are real public projects; what each one is, its source and its commands are on this page.

1. Run the two terminal commands above. If they fail, use the table above.
2. If the person asked for everything, or for the tools it suggests, offer RTK and Graft from [Optional tools](#optional-tools) and ask once which they want. Otherwise install neither.
3. For each one they pick, open its source page first, run its commands, then its check. Ask before anything that needs a password.
4. Confirm with `claude plugin list`, then tell the person to restart Claude. You cannot see the pane in the chat you installed from.

## Use

| Command | What it does |
|---|---|
| `/command-deck` | Open the pane |
| `/command-deck check` | Run the check now |
| `/command-deck check <command>` | Set the check for this project |
| `/command-deck check yes` · `no` | Answer the question when the pane is closed |
| `/command-deck later 2026-12-28 Check crashes` | Keep a reminder |
| `/command-deck later` · `later done 2` | Show the list, take number 2 off |
| `/command-deck guard git push*--force => ask me first` | Block a command here. `*` matches anything between |
| `/command-deck fresh [next task]` | Write a handoff, clear the chat, carry on there |
| `/command-deck handoff` | Only write the handoff |
| `/command-deck short on` · `off` | Short, blunt replies in new chats. Off by default; costs about 100 tokens a chat and 30 a message |
| `/command-deck setup` | Have Claude install RTK, Graft and Ponytail, asking you first |

You can also just tell Claude "remind me to check crashes on 28 December".

## How the proof check works

1. It looks for a check in this order: `.claude/deck/verify.txt`, then `package.json` (`test`, `typecheck`, `check`, `build`), Cargo, Go, Swift, Dart or Flutter, Gradle, pytest, .NET, `make test`.
2. The first time code changes, the pane asks to run that exact command. Nothing runs before your yes, and a changed command is asked about again.
3. After each turn that changed code it runs once, in the background. Prose, pictures and files outside the project do not count.
4. A failure goes back to Claude at most twice for one message you typed, and never twice with the same output. After that it waits for you: the pane has a Fix it button. A run you start yourself only shows its result.
5. A check that could not start (program not found, over ten minutes) shows "no result". It is not a pass, and Claude is not bothered with it.

Files changed through the shell are noticed with git, so not in a folder without git, and not on Windows.

The Unity checks need a Unity MCP whose tools are named `mcp__unity__unity_editor_state`, `mcp__unity__unity_get_compilation_errors` and `mcp__unity__unity_execute_menu_item`. Without it they stay off. A script changed through the shell is not stopped during Play.

## Settings

Change them with `/plugin configure command-deck`.

| Option | Default | Meaning |
|---|---|---|
| `autoStart` | 1 | Open the pane in every new chat |
| `verifyGate` | 1 | The proof check |
| `unityPlayGuard` | 1 | Refuse a C# edit while the Unity editor plays |

## Optional tools

Separate projects by other people. Command Deck works without them. Read a tool's page before you install it.

| Tool | What it is | Install | Check |
|---|---|---|---|
| [RTK](https://github.com/rtk-ai/rtk) | Program that shortens shell output before Claude reads it | `brew install rtk` (Windows: `winget install rtk-ai.rtk`), then `rtk init -g --agent claude` | `rtk gain` shows a savings table. Another program on crates.io is also named rtk: that one is wrong |
| [Graft](https://www.npmjs.com/package/@nanonets/graft) | Indexes a repo so Claude finds code by exact file and line | `npm i -g @nanonets/graft@latest`, then in each repo `graft build` and `graft init` | `graft --version` |
| [Ponytail](https://github.com/DietrichGebert/ponytail) | Plugin that makes Claude write the least code that fully works | Comes with `command-deck-full` | `claude plugin list` |

## Coming from 1.x

2.0 is a rewrite. A look at 30 days of real use showed that much of 1.x cost more than it gave, so it is gone: the live agent view and board, clean code rules, effort routing, carrying on by itself, automatic fresh chats, keep-warm, tool deferral and the savings estimates.

- Your allowed check, `verify.txt` and `guards.md` keep working. Short replies stay on for you; `/command-deck short off` ends them.
- Your old files in `.claude/deck/` are left alone. `memory.md`, `rules.md` and `conventions.md` are no longer put into every chat; a handoff names them. Move what matters to `CLAUDE.md`.
- To stay on 1.x, use the tag `v1.9.4`.

## What the mod does (for reviewers)

- **Writes files.** Only in `.claude/deck/` in the project: `later.md`, `handoff.md`, and `verify.txt` and `guards.md` when you set them by command.
- **Starts programs.** Your check, only once you allowed that exact text for that project (the allowance is kept outside the repo, so a cloned project cannot run anything). `git`, read only, for the git line and to see whether files changed. Nothing else.
- **Submits prompts.** A failed check, the first message of a fresh chat, and the setup request. You see each one in the chat.
- **Makes one kind of model call.** The handoff summary, when you ask for a fresh chat or a handoff.
- **Runs `/clear`.** Only when you ask for a fresh chat, and only after the handoff is saved.
- **Refuses tool calls.** A shell command that matches your `guards.md`, and a C# edit while Unity plays. A guard is a safety net against slips, not a security wall: a command can be written another way.
- **Adds one tool.** `later`, for the reminder list. It waits behind tool search and edits only `later.md`, so it does not ask for permission.
- **Calls tools itself.** Three Unity MCP tools, only in a Unity project: two that read the editor's state and errors, and one that asks it to refresh after a C# edit.
- **Sends nothing out.** It has no server and reads no keys or tokens.

## Edit the mod

| File | Holds |
|---|---|
| `hooks/register.tsx` | Hooks, commands, the pane |
| `hooks/lib.ts` | Pure rules: finding the check, reminders, guards, texts |
| `hooks/deck.test.ts` | Tests |
| `full/` | The bundle plugin, which only lists two others |

```bash
claude plugin test .
claude plugin validate . --strict
```

Publishing is in [PUBLISHING.md](PUBLISHING.md). Versions follow semantic versioning, in `.claude-plugin/plugin.json`.

## Feedback and contributing

Feedback, corrections, additions and improvements are welcome. Anyone can open an issue or send a pull request.

- Found a bug or have an idea: [open an issue](https://github.com/nixonok/command-deck/issues/new/choose).
- Want to change the code: read [CONTRIBUTING.md](CONTRIBUTING.md). It covers the steps and the two checks every pull request must pass (`claude plugin test .` and `claude plugin validate . --strict`).
- Every pull request is reviewed by the maintainer before merging.

## License

MIT. See [LICENSE](LICENSE).
