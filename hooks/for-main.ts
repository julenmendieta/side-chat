// Text the side chat writes for the main chat comes in a fenced block tagged `for-main`. `splitForMain` cuts an
// answer into that text and the rest, so the pane can draw each block with a Copy button.

// A piece of an answer: the rest of its markdown, or the text of one `for-main` block.
export type ForMainPart = { markdown: string } | { forMain: string }

// An opening fence of 3 or more backticks tagged `for-main`; the closing fence has at least as many backticks.
const OPENING = /^ {0,3}(`{3,})[ \t]*for-main[ \t]*$/
const CLOSING = /^ {0,3}(`{3,})[ \t]*$/
const EDGE_BLANK_LINES = /^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g

export const splitForMain = (answer: string): ForMainPart[] => {
  const lines = answer.split('\n')
  const parts: ForMainPart[] = []
  let rest: string[] = []
  const keepRest = () => {
    const markdown = rest.join('\n').replace(EDGE_BLANK_LINES, '')
    if (markdown.trim() !== '') parts.push({ markdown })
    rest = []
  }
  for (let i = 0; i < lines.length; i++) {
    const fence = OPENING.exec(lines[i]!)?.[1]
    const close = fence === undefined ? -1 : lines.findIndex((line, j) => j > i && (CLOSING.exec(line)?.[1]?.length ?? 0) >= fence.length)
    // A block that never closes stays in the markdown, with no button.
    if (close === -1) {
      rest.push(lines[i]!)
      continue
    }
    keepRest()
    parts.push({ forMain: lines.slice(i + 1, close).join('\n') })
    i = close
  }
  keepRest()

  return parts
}

// What "Use in prompt" adds: the answer's `for-main` blocks, or the whole answer when it has none.
export const textForMain = (answer: string): string => {
  const blocks = splitForMain(answer).flatMap(part => ('forMain' in part ? [part.forMain] : []))

  return blocks.length > 0 ? blocks.join('\n\n') : answer
}
