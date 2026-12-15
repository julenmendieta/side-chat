import { expect, test } from 'claude-code/testing'

import { splitForMain, textForMain } from '../hooks/for-main'

const FENCE = '```'

test('an answer with no for-main block stays one markdown part, and Use in prompt takes all of it', () => {
  const answer = 'Just an answer.\n\n| a | b |'

  expect(splitForMain(answer)).toEqual([{ markdown: answer }])
  expect(textForMain(answer)).toBe(answer)
})

test('each for-main block becomes its own part, and Use in prompt joins the blocks with a blank line', () => {
  const answer = `Here it is:\n\n${FENCE}for-main\nFirst message.\nLine two.\n${FENCE}\n\nAnd another:\n${FENCE}for-main\nSecond.\n${FENCE}\nDone.`

  expect(splitForMain(answer)).toEqual([
    { markdown: 'Here it is:' },
    { forMain: 'First message.\nLine two.' },
    { markdown: 'And another:' },
    { forMain: 'Second.' },
    { markdown: 'Done.' },
  ])
  expect(textForMain(answer)).toBe('First message.\nLine two.\n\nSecond.')
})

test('a block fenced with four backticks keeps the code block inside it', () => {
  const answer = `Prompt:\n\`\`\`\`for-main\nRun this:\n${FENCE}bash\nls\n${FENCE}\n\`\`\`\`\nEnd.`

  expect(splitForMain(answer)).toEqual([{ markdown: 'Prompt:' }, { forMain: `Run this:\n${FENCE}bash\nls\n${FENCE}` }, { markdown: 'End.' }])
})

test('a for-main block that never closes stays markdown', () => {
  const answer = `Start\n${FENCE}for-main\nnever closed`

  expect(splitForMain(answer)).toEqual([{ markdown: answer }])
  expect(textForMain(answer)).toBe(answer)
})

test('a code block with another tag is not a for-main block', () => {
  const answer = `Code:\n${FENCE}python\nx = 1\n${FENCE}`

  expect(splitForMain(answer)).toEqual([{ markdown: answer }])
})
