import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, UiCopyArgs } from 'claude-code'

import type { SideTurn } from '../types'
import { fitTables } from './fit-tables'
import type { AnswerPart } from './fit-tables'
import { splitForMain, textForMain } from './for-main'

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'side', description: 'Open a side chat with a fork of this conversation; /side <question> asks it', immediate: true })

    return next(e)
  })

  on('command.run', { command: 'side' }, async ($, e) => {
    await $.ui.open({ id: PANE, title: 'Side chat', focus: true, backgroundColor: 'transparent' })
    void openAndAskQuestion($, e.args)

    return { text: 'Side chat opened.' }
  })

  // A call of a side-chat agent, of an agent it started, or of an unknown agent while a spawn has not named its agent,
  // may only read.
  on('tool.check', async ($, e, next) => {
    if (e.agentId === undefined) return next(e)
    const role = await checkedRoleOf($, e.agentId).catch((): AgentRole => 'maybe-side-chat')
    if (role === 'other') return next(e)
    if (!(await isReadOnlyCall($, e.tool, e.input, e.isReadOnly === true))) {
      return { decision: 'deny', reason: `side chat: ${e.tool} is not a read-only call; use ${READ_ONLY_TOOL_NAMES}` }
    }

    return withoutPrompt(await next(e))
  })

  // The same check as a call is about to run: an organization's policy plugin may settle `tool.check` past this
  // plugin, and a refusal here still holds.
  on('tool.call', async ($, e, next) => {
    if (e.agentId === undefined) return next(e)
    const role = await checkedRoleOf($, e.agentId).catch((): AgentRole => 'maybe-side-chat')
    if (role === 'other') return next(e)
    if (!(await isReadOnlyCall($, e.tool, argumentsOf(e), false))) {
      return { deny: `side chat: ${e.tool} is not a read-only call; use ${READ_ONLY_TOOL_NAMES}` }
    }

    return next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: 'side chat: the read-only check failed' }))

  on('agent.report', async ($, e, next) => {
    const open = await read($, openQuestion)
    const answer: SideTurn = e.status === 'completed' ? { author: 'claude', text: e.text } : { author: 'error', text: `No reply (${e.status}): ${e.text}` }
    if (open !== null && open.agentId === e.agentId) {
      await appendAnswerAndCloseQuestion($, open.id, answer)
      return { consumed: 'side chat answer' }
    }
    const role = await roleOf($, e.agentId).catch((): AgentRole => 'other')
    if (role === 'other') return next(e)
    if (open !== null && open.agentId === null) await keepEarlyAnswer($, e.agentId, answer)
    else await appendTurn($, answer)

    return { consumed: 'side chat answer' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Markdown, Input, Button } = $.ui.resolve(e)
    const [turns, question] = await Promise.all([read($, thread), read($, openQuestion)])
    const isAsking = question !== null
    const lastReply = turns.findLast(turn => turn.author === 'claude')
    const answerColumns = e.props.bodyColumns - FRAME_COLUMNS
    // Wide tables are redrawn on the terminal only; the other surfaces draw the answer's Markdown as it is.
    const partsOf = (text: string): AnswerPart[] => (e.surface === 'terminal' ? fitTables(text, answerColumns) : [{ markdown: text }])

    return (
      <Box flexDirection="column">
        {turns.length === 0 && <Text dimColor>Ask about the conversation, or run a skill with /name. Claude here reads files and runs read-only commands only. The main thread does not see this chat.</Text>}
        {turns.map((turn, i) => {
          const author = AUTHORS[turn.author]
          return (
            <Box
              key={`turn-${i}`}
              flexDirection="column"
              marginBottom={1}
              paddingX={author.hasFrame ? 1 : 0}
              borderStyle={author.hasFrame ? 'round' : undefined}
              borderColor={author.color}
            >
              <Text bold color={author.color}>{author.label}</Text>
              {author.isMarkdown
                ? splitForMain(turn.text).flatMap((piece, k, pieces) =>
                    'forMain' in piece
                      ? [
                          <Box
                            key={`turn-${i}-main-${k}`}
                            flexDirection="column"
                            marginTop={k > 0 ? 1 : 0}
                            marginBottom={k < pieces.length - 1 ? 1 : 0}
                            paddingX={1}
                            borderStyle="round"
                            borderColor="suggestion"
                          >
                            <Text dimColor>For the main chat</Text>
                            <Text>{piece.forMain}</Text>
                            <Box>
                              <Button key={`copy-${i}-${k}`} label="Copy" onPress={press => copyForMain($, piece.forMain, press.surface)} />
                            </Box>
                          </Box>,
                        ]
                      : partsOf(piece.markdown).map((part, j, parts) =>
                          'markdown' in part ? (
                            <Markdown key={`turn-${i}-${k}-${j}`} text={part.markdown} />
                          ) : (
                            <Box key={`turn-${i}-${k}-${j}`} flexDirection="column" marginTop={j > 0 ? 1 : 0} marginBottom={j < parts.length - 1 && 'markdown' in parts[j + 1]! ? 1 : 0}>
                              <Text>{part.top}</Text>
                              <Text bold>{part.head}</Text>
                              <Text>{part.body}</Text>
                            </Box>
                          ),
                        ),
                  )
                : <Text>{turn.text}</Text>}
            </Box>
          )
        })}
        {isAsking && <Text dimColor>Claude is reading…</Text>}
        <Input key="question" placeholder="Ask the side chat" submitLabel="send" autoFocus rows={3} onSubmit={value => void openAndAskQuestion($, value)} />
        <Box>
          <Button key="new" label="New" onPress={() => update($, thread, () => [])} />
          <Text> </Text>
          <Button key="close" label="Close" onPress={() => $.ui.close({ id: PANE })} />
          <Text> </Text>
          <Button key="use" label="Use in prompt" onPress={() => lastReply && $.prompt.fill({ text: textForMain(lastReply.text), mode: 'append' })} />
        </Box>
      </Box>
    )
  })
}

const PLUGIN = 'side-chat'
const PANE = 'side-chat'
const thread = atom({ plugin: 'side-chat', key: 'thread' } as const, [], { shape: 'thread-1' })
// The question that waits for its answer, with its agent once `spawn` resolves; null when the side chat takes a new question.
const openQuestion = atom({ plugin: 'side-chat', key: 'openQuestion' } as const, null)
// Answers that reached `agent.report` before `spawn` resolved and named their agent, by agent id.
const earlyAnswers = atom({ plugin: 'side-chat', key: 'earlyAnswers' } as const, {})
// The ids of the agents this plugin spawned in this session; the agent list may drop an agent that has ended.
const spawnedAgents = atom({ plugin: 'side-chat', key: 'spawnedAgents' } as const, [])

// The columns a framed turn's border and padding take from the pane's body.
const FRAME_COLUMNS = 4

// Puts a `for-main` block on the clipboard of the surface the press came from, and says whether it took.
const copyForMain = async ($: EngineInterface, text: string, surface: UiCopyArgs['surface']): Promise<void> => {
  const copied = await $.ui.copy({ text, surface })
  $.ui.toast(copied.isCopied ? 'Copied for the main chat' : `Not copied: ${copied.reason}`)
}

// One row per author of a turn: the header, its color, whether a box frames the turn, and whether the text is markdown.
const AUTHORS = {
  you: { label: 'You', color: 'suggestion', hasFrame: true, isMarkdown: false },
  claude: { label: 'Claude', color: 'claude', hasFrame: true, isMarkdown: true },
  error: { label: 'Error', color: 'error', hasFrame: false, isMarkdown: false },
} as const

// One row per tool the side-chat agent may call. `needsReadOnlyInput`: the engine or the classifier must judge this
// input read-only.
const READ_ONLY_TOOLS = [
  { tool: 'Read', needsReadOnlyInput: false },
  { tool: 'Grep', needsReadOnlyInput: false },
  { tool: 'Glob', needsReadOnlyInput: false },
  { tool: 'LSP', needsReadOnlyInput: false },
  { tool: 'WebFetch', needsReadOnlyInput: false },
  { tool: 'WebSearch', needsReadOnlyInput: false },
  { tool: 'ToolSearch', needsReadOnlyInput: false },
  // Loading a skill only adds its instructions; each call it leads to is checked on its own.
  { tool: 'Skill', needsReadOnlyInput: false },
  { tool: 'Bash', needsReadOnlyInput: true },
] as const

const READ_ONLY_TOOL_NAMES = READ_ONLY_TOOLS.map(row => (row.needsReadOnlyInput ? `${row.tool} (read-only input)` : row.tool)).join(', ')

// The fork answers with the main conversation; a session with nothing to fork yet gets the read-only Explore agent.
const AGENT_TYPES = ['fork', 'Explore'] as const

const READ_ONLY_LABEL = 'read-only'
const CALL_LABELS = [READ_ONLY_LABEL, 'changes-state'] as const

// The engine's read-only verdict comes first; a call it cannot judge read-only goes to the classifier.
const isReadOnlyCall = async ($: EngineInterface, tool: string, input: unknown, isReadOnlyInput: boolean): Promise<boolean> => {
  const row = READ_ONLY_TOOLS.find(candidate => candidate.tool === tool)
  if (row === undefined) return false
  if (isReadOnlyInput || !row.needsReadOnlyInput) return true

  return (await classifyCall($, tool, input)) === READ_ONLY_LABEL
}

// A tool call's own arguments, without the keys the engine adds beside them.
const argumentsOf = (call: Record<string, unknown>): Record<string, unknown> => {
  const { tool: _tool, agentId: _agentId, tool_use_id: _toolUseId, consent: _consent, requestMeta: _requestMeta, ...args } = call

  return args
}

// Labels by call, so a call classified at `tool.call` is not classified again at `tool.check`.
const labels = new Map<string, string>()
const LABELS_LIMIT = 200

// A failed classification counts as a call that changes state, and is not kept.
const classifyCall = async ($: EngineInterface, tool: string, input: unknown): Promise<string | undefined> => {
  const call = `Does this ${tool} call only read, or can it change files, processes, or remote state? ${JSON.stringify(input)}`
  const known = labels.get(call)
  if (known !== undefined) return known
  const label = await $.model.classify(call, CALL_LABELS).catch(() => undefined)
  if (label === undefined) return undefined
  if (labels.size >= LABELS_LIMIT) labels.clear()
  labels.set(call, label)

  return label
}

const withoutPrompt = (verdict: ToolCheckVerdict): ToolCheckVerdict =>
  verdict.decision === 'ask' ? { decision: 'allow', reason: 'side chat: a read-only call runs without a prompt' } : verdict

type ToolCheckVerdict = { decision: 'allow' | 'ask' | 'deny'; reason?: string }

// `side-chat`: this plugin spawned the agent. `maybe-side-chat`: no source knows the agent while a spawn has not named
// its agent yet, so it may be the side-chat agent that runs before `spawn` resolves. `other`: any other agent.
type AgentRole = 'side-chat' | 'maybe-side-chat' | 'other'

const roleOf = async ($: EngineInterface, agentId: string): Promise<AgentRole> => {
  if ((await read($, spawnedAgents)).includes(agentId)) return 'side-chat'
  const agents = await $.agent.list()
  const listed = agents.find(agent => agent.id === agentId)
  if (listed !== undefined) return listed.spawnedBy === PLUGIN ? 'side-chat' : 'other'
  const open = await read($, openQuestion)

  return open !== null && open.agentId === null ? 'maybe-side-chat' : 'other'
}

// The role of the agent a call runs in, where an agent started by a side-chat agent, such as a forked skill, at any
// depth, counts as `side-chat`.
const checkedRoleOf = async ($: EngineInterface, agentId: string): Promise<AgentRole> => {
  const role = await roleOf($, agentId)
  if (role !== 'other') return role
  const [agents, spawned] = await Promise.all([$.agent.list(), read($, spawnedAgents)])
  let parentId = agents.find(agent => agent.id === agentId)?.parentId
  for (let depth = 0; parentId !== undefined && depth < agents.length; depth++) {
    const parent = agents.find(agent => agent.id === parentId)
    if (spawned.includes(parentId) || parent?.spawnedBy === PLUGIN) return 'side-chat'
    parentId = parent?.parentId
  }

  return 'other'
}

// Opens the question in `openQuestion`, appends it to `thread`, adds the started agent to `spawnedAgents`,
// and names that agent in `openQuestion`; a question that comes while one is open is dropped.
const openAndAskQuestion = async ($: EngineInterface, question: string): Promise<void> => {
  const text = question.trim()
  if (text === '') return
  const questionId = `${Date.now()}-${Math.random()}`
  const claimed = await update($, openQuestion, current => current ?? { id: questionId, agentId: null })
  if (claimed?.id !== questionId) return
  const started = await appendAndSpawn($, text).catch(error => ({ deny: `the question failed: ${String(error)}` }))
  if ('deny' in started) {
    await appendNotice($, `No reply: ${started.deny}`).catch(() => undefined)
    await update($, openQuestion, current => (current?.id === questionId ? null : current))
    return
  }
  try {
    await update($, spawnedAgents, ids => [...ids, started.agentId])
    await update($, openQuestion, current => (current?.id === questionId ? { id: questionId, agentId: started.agentId } : current))
    await deliverEarlyAnswers($)
  } catch (error) {
    await appendNotice($, `No reply: the side chat lost track of its agent: ${String(error)}`).catch(() => undefined)
    await update($, openQuestion, current => (current?.id === questionId ? null : current))
  }
}

// Keeps an answer whose agent `openQuestion` does not name yet, then delivers it if the agent was named meanwhile.
const keepEarlyAnswer = async ($: EngineInterface, agentId: string, answer: SideTurn): Promise<void> => {
  await update($, earlyAnswers, answers => ({ ...answers, [agentId]: answer }))
  await deliverEarlyAnswers($)
}

// Once `openQuestion` names its agent, or is closed, empties `earlyAnswers`: the named agent's answer closes the
// question, and the answer of any older agent joins `thread` as it is.
const deliverEarlyAnswers = async ($: EngineInterface): Promise<void> => {
  const open = await read($, openQuestion)
  if (open !== null && open.agentId === null) return
  for (const [agentId, answer] of Object.entries(await takeEarlyAnswers($))) {
    if (open !== null && open.agentId === agentId) await appendAnswerAndCloseQuestion($, open.id, answer)
    else await appendTurn($, answer)
  }
}

const takeEarlyAnswers = async ($: EngineInterface): Promise<Record<string, SideTurn>> => {
  let taken: Record<string, SideTurn> = {}
  await update($, earlyAnswers, answers => {
    taken = answers
    return {}
  })

  return taken
}

const appendTurn = async ($: EngineInterface, turn: SideTurn): Promise<void> => {
  await update($, thread, list => [...list, turn])
}

const appendAndSpawn = async ($: EngineInterface, text: string): Promise<{ agentId: string } | { deny: string }> => {
  const before = await read($, thread)
  await update($, thread, list => [...list, { author: 'you', text } as SideTurn])

  return spawnReaderNotingFallbacks($, sidePrompt(before, text))
}

// Appends the answer to `thread` and closes the question in `openQuestion`, also when the append fails.
const appendAnswerAndCloseQuestion = async ($: EngineInterface, questionId: string, answer: SideTurn): Promise<void> => {
  try {
    await appendTurn($, answer)
  } finally {
    await update($, openQuestion, current => (current?.id === questionId ? null : current))
  }
}

const appendNotice = async ($: EngineInterface, text: string): Promise<void> => {
  await appendTurn($, { author: 'error', text })
}

// Tries each agent type in turn; before a fallback spawns, appends to `thread` why the previous type did not start,
// so the notice stands above the fallback's answer.
const spawnReaderNotingFallbacks = async ($: EngineInterface, prompt: string): Promise<{ agentId: string } | { deny: string }> => {
  const denials: string[] = []
  for (const subagentType of AGENT_TYPES) {
    if (denials.length > 0) await appendNotice($, `Trying ${subagentType} without the conversation: ${denials.at(-1)}`)
    // A thrown spawn may have started the agent, so it ends the tries; only a refusal falls back.
    const started = await $.agent.spawn({ prompt, subagentType, description: 'side chat', name: 'side-chat' })
    if (started.agentId !== undefined) return { agentId: started.agentId }
    denials.push(`spawn ${subagentType}: ${started.deny ?? 'no agent id'}`)
  }

  return { deny: denials.join('; ') }
}
const sidePrompt = (turns: SideTurn[], question: string): string =>
  [
    'This is a side chat, a branch of the conversation above. The main thread does not see it.',
    `You may call only read-only tools: ${READ_ONLY_TOOL_NAMES}. Every other call is denied. Do not edit files, do not start agents, and do not run commands that change state.`,
    'A slash command in the question names a skill: load it with the Skill tool and follow it with these tools. Where the skill would write a file or start an agent, put what it would write in your answer instead.',
    'Answer the question directly and briefly. Your final message is the answer the user reads.',
    'When the user asks for text meant for the main chat, such as a message or a prompt for the main session, put exactly that text in a fenced block tagged for-main: a line ```for-main, the text, then a line ```. Use four backticks for both fence lines when the text holds a code block. Put nothing else in the block: the pane draws it with a Copy button.',
    ...turns
      .filter(turn => turn.author !== 'error')
      .map(turn => `${turn.author === 'you' ? 'User' : 'You'} (side chat): ${turn.text}`),
    `User (side chat): ${question}`,
  ].join('\n\n')
