import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import {
  DEFAULT_PREFS,
  DEFAULT_SETTINGS,
  DEFAULT_SPEECH_SETTINGS,
  loadDayStats,
  loadPrefs,
  loadReviewNotebook,
  loadSettings,
  loadSpeechSettings,
  loadWordStats,
  loadWrongWords,
} from '../lib/storage'

const store = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: {
    get length() { return store.size },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => [...store.keys()][index] ?? null,
    removeItem: (key: string) => store.delete(key),
    setItem: (key: string, value: string) => void store.set(key, value),
  },
})

beforeEach(() => store.clear())

test('首次读取会初始化当前 schema 的默认设置', () => {
  assert.deepEqual(loadPrefs(), DEFAULT_PREFS)
  assert.deepEqual(loadSettings(), DEFAULT_SETTINGS)
  assert.deepEqual(loadSpeechSettings(), DEFAULT_SPEECH_SETTINGS)
  assert.deepEqual(JSON.parse(store.get('zjueh.prefs')!), DEFAULT_PREFS)
  assert.deepEqual(JSON.parse(store.get('zjueh.settings')!), DEFAULT_SETTINGS)
})

test('旧版 v1 错题卡片和混合损坏数组会宽容兼容并升级', () => {
  store.set('zjueh.wrong-words', JSON.stringify([
    { english: 'apple', chinese: 'a fruit 苹果', examples: 'e.g. An [[apple]].' },
    { bad: true },
  ]))
  const wrong = loadWrongWords()
  assert.equal(wrong.length, 1)
  assert.equal(wrong[0].english, 'apple')
  assert.equal(wrong[0].sense.zh, '苹果')
  assert.equal(wrong[0].sense.en, 'a fruit')

  const notebook = loadReviewNotebook()
  assert.equal(notebook.length, 1)
  assert.equal(notebook[0].word.english, 'apple')
})

test('损坏 JSON 与非统计/非配置对象会宽容兜底，保证应用可用', () => {
  store.set('zjueh.word-stats', '{ broken')
  assert.deepEqual(loadWordStats(), {})
  assert.equal(store.get('zjueh.word-stats'), '{}')

  store.set('zjueh.word-stats', JSON.stringify({
    foo: 'bar',
    apple: { attempts: 2, wrongs: 1, lastSeen: 100, lastWrong: 100 },
  }))
  assert.deepEqual(loadWordStats(), {
    apple: { attempts: 2, wrongs: 1, lastSeen: 100, lastWrong: 100 },
  })

  store.set('zjueh.word-stats', JSON.stringify([]))
  assert.deepEqual(loadWordStats(), {})

  store.set('zjueh.day-stats', '{ broken')
  assert.deepEqual(loadDayStats(), {})

  store.set('zjueh.settings', '{ broken')
  assert.deepEqual(loadSettings(), DEFAULT_SETTINGS)

  store.set('zjueh.speech', JSON.stringify({ provider: 'unknown' }))
  assert.deepEqual(loadSpeechSettings(), DEFAULT_SPEECH_SETTINGS)

  store.set('zjueh.review-notebook', '{ broken')
  assert.deepEqual(loadReviewNotebook(), [])
})

test('旧版 word-stats 的 \\u0000 键、空白和不一致计数会平滑合并并写回当前 schema', () => {
  store.set('zjueh.word-stats', JSON.stringify({
    'apple\u0000苹果': { attempts: 2, wrongs: 1, lastSeen: 100, lastWrong: 100 },
    'apple\u0000苹果手机': { attempts: 0, wrongs: 2, lastSeen: 0, lastWrong: 250 },
    'look\u00a0after ': { wrongs: 1, lastWrong: 300 },
  }))
  assert.deepEqual(loadWordStats(), {
    apple: { attempts: 4, wrongs: 3, lastSeen: 250, lastWrong: 250 },
    'look after': { attempts: 1, wrongs: 1, lastSeen: 300, lastWrong: 300 },
  })
  assert.deepEqual(JSON.parse(store.get('zjueh.word-stats')!), {
    apple: { attempts: 4, wrongs: 3, lastSeen: 250, lastWrong: 250 },
    'look after': { attempts: 1, wrongs: 1, lastSeen: 300, lastWrong: 300 },
  })
})

test('旧版 settings（.csv 单元与缺失新字段）、day-stats 与 prefs 会平滑补齐', () => {
  store.set('zjueh.settings', JSON.stringify({
    bookId: 'book2',
    units: ['unit1-1.csv', 'unit1-1', 'unit1-2.csv'],
    questionMode: 'listen',
  }))
  assert.deepEqual(loadSettings(), {
    ...DEFAULT_SETTINGS,
    units: ['unit1-1', 'unit1-2'],
    questionMode: 'listen',
  })

  store.set('zjueh.day-stats', JSON.stringify({
    '2026-05-01': { words: 2, correct: 3, ms: 1234.6 },
  }))
  assert.deepEqual(loadDayStats(), {
    '2026-05-01': { words: 3, correct: 3, ms: 1234 },
  })

  store.set('zjueh.prefs', JSON.stringify({
    voiceURI: null,
    rate: 1.1,
    showEn: true,
    exampleMode: 'hide',
    keySound: false,
  }))
  assert.deepEqual(loadPrefs(), {
    ...DEFAULT_PREFS,
    rate: 1.1,
    enMode: 'always',
    exampleMode: 'hidden',
    keySound: false,
  })
})
