import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  buildCards,
  extractBlanks,
  firstLetterIndices,
  type WordEntry,
} from '../lib/model'

const sense = (zh = '', en = '', examples: string[] = [], pos: string | null = null) => ({
  pos,
  zh,
  en,
  examples,
})
const word = (english: string, pos: string | null = 'v.', senses = [sense()]): WordEntry => ({
  english,
  senses: senses.map((s) => ({ ...s, pos: s.pos ?? pos })),
})

test('buildCards 默认按释义展开（每个释义一道题）', () => {
  const multi: WordEntry = { english: 'sprawl', senses: [sense('（建筑群）杂乱延伸'), sense('摊开手脚躺着')] }
  const cards = buildCards([multi, word('wander')], 'sense')
  assert.deepEqual(
    cards.map((c) => [c.english, c.sense.zh]),
    [
      ['sprawl', '（建筑群）杂乱延伸'],
      ['sprawl', '摊开手脚躺着'],
      ['wander', ''],
    ]
  )
  // 每张卡都带着该词的全部释义，提示与错题本展示都靠它
  assert.deepEqual(cards[0].senses.map((s) => s.zh), ['（建筑群）杂乱延伸', '摊开手脚躺着'])
  assert.equal(cards[2].senses.length, 1)
})

test('buildCards 的 first / all：同词只考一次', () => {
  const multi: WordEntry = { english: 'split', senses: [sense('离婚，分手'), sense('产生分歧，分裂')] }
  for (const mode of ['first', 'all'] as const) {
    const cards = buildCards([multi], mode)
    assert.equal(cards.length, 1)
    assert.equal(cards[0].sense.zh, '离婚，分手') // 题面用第一条释义
    assert.equal(cards[0].senses.length, 2) // 但提示里能拿到全部释义
  }
})

test('extractBlanks 按出现顺序取 [[..]] 内的词', () => {
  assert.deepEqual(extractBlanks('He would not have [[succeeded]] if he had not been a [[clever]] man.'), [
    'succeeded',
    'clever',
  ])
  assert.deepEqual(extractBlanks('没有标记的例句'), [])
})

test('firstLetterIndices 标出每个词首个字母，跳过词首标点与纯符号段', () => {
  assert.deepEqual([...firstLetterIndices('apple')], [0])
  assert.deepEqual([...firstLetterIndices('come to terms with')], [0, 5, 8, 14])
  assert.deepEqual([...firstLetterIndices('(just) in case')], [1, 7, 10])
  assert.deepEqual([...firstLetterIndices('roll / trip off the tongue')], [0, 7, 12, 16, 20])
  assert.deepEqual([...firstLetterIndices('bring ······ to life')], [0, 13, 16])
  assert.deepEqual([...firstLetterIndices('Cévennes')], [0])
  assert.deepEqual([...firstLetterIndices('')], [])
})
