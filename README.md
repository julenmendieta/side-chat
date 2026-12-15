# side-chat

A Claude Code mod that opens a side chat beside the main chat. The side chat talks to a fork of the conversation: it knows everything the main thread knows, and the main thread does not see it.

Use it to ask a quick question about the work while Claude goes on with the main task, without a new turn in the main thread and without a change to its context.

![The side chat pane next to the main thread, which runs its tests](docs/pane.svg)

The picture is drawn to match the terminal, not captured from it.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install side-chat --marketplace popoffvg/side-chat
```

Answer `y` to add the marketplace, then pick a scope (user scope is first).

From a shell:

```sh
claude plugin install side-chat --marketplace popoffvg/side-chat
```

In the desktop app: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `popoffvg/side-chat`, then **Add plugin**.

The mod needs a Claude Code build that loads mods (hooks modules).

## Usage

| Action | What it does |
| --- | --- |
| `/side` | Opens the side chat pane. |
| `/side <question>` | Opens the pane and asks the question. |
| `/side /<skill> <args>` | Runs the skill in the side chat, read-only. Where the skill would write a file or start an agent, the answer holds what it would write. |
| type in the pane, then `send` | Asks the next question. The side chat keeps its own thread. |
| **Copy** | Under a block the side chat wrote for the main chat: puts its text on the clipboard. |
| **Use in prompt** | Adds the last answer's text for the main chat to the main prompt box, or the whole answer when it has none. Nothing is sent. |
| **New** | Clears the side-chat thread. |
| `Esc` | Returns the keys to the main prompt; the pane stays open. `ctrl+x tab` goes back into it. |
| **Close** or `ctrl+x x` | Closes the pane. The thread stays for the session. |

Ask the side chat to write something for the main chat, such as a message or a prompt, and it puts exactly that text in a `for-main` block. The pane draws each such block in its own frame, headed "For the main chat", with a **Copy** button.

See [examples/](examples/) for sample sessions.

## How it works

```
/side <question>
   └─► $.agent.spawn({ subagentType: 'fork', prompt: side-chat turns so far + question })
          ├─ tool.call, then tool.check: a call of the fork, or of an agent it started, outside the read-only table → deny; Bash not marked read-only → classifier; at tool.check, a read-only call that would ask → allow
          ├─ the fork reads files, runs read-only commands and follows skills, in the background
          └─► agent.report: the answer goes into the pane; the main thread gets no notice
```

- The fork is a background subagent with the main conversation, its model, and its tools. The mod denies every call that is not read-only.
- The `READ_ONLY_TOOLS` table in [hooks/register.tsx](hooks/register.tsx) lists the tools the fork may call. Edits, writes, agents, MCP tools, and other commands are denied. A Bash command that the engine does not mark read-only goes to `$.model.classify`: it runs when the classifier answers `read-only`, and it is denied on any other answer or a failed classification. A read-only call runs without a permission prompt. A deny rule in your settings still blocks it.
- `Skill` is in the table: loading a skill only adds its instructions, and each call the skill leads to is checked on its own. A skill that runs as its own agent (a forked skill) is checked too, since the check covers every agent that a side-chat agent started, at any depth.
- The check runs at `tool.call`, as a call is about to run, and again at `tool.check`. An organization's policy plugin may settle `tool.check` past personal plugins; the refusal at `tool.call` still holds. The classifier's labels are kept per call, so a Bash call is classified once.
- Before the first turn of a session, and after `/clear`, there is nothing to fork. The mod then starts the `Explore` agent with no history, and the pane says why the fork did not start before Explore answers.
- The side-chat thread is session state: it lives through a reload of the mod and ends with the session.

## Development

```sh
claude --plugin-dir ~/path/to/side-chat   # run a session with the mod loaded
claude plugin validate ~/path/to/side-chat
```

The engine writes the API types to `.claude-plugin/types/` when it loads the mod. Then `tsc -p .` type-checks it.

## License

[MIT](LICENSE)
