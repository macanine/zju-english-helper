import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import {
  DEFAULT_PREFS,
  DEFAULT_SETTINGS,
  DEFAULT_SPEECH_SETTINGS,
  loadPrefs,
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

test('旧错题卡片结构不会被迁移', () => {
  store.set('zjueh.wrong-words', JSON.stringify([{ english: 'apple', chinese: '苹果' }]))
  assert.throws(() => loadWrongWords(), /本地数据版本不匹配：zjueh\.wrong-words/)
})

test('损坏 JSON 不会静默变成空数据', () => {
  store.set('zjueh.word-stats', '{ broken')
  assert.throws(() => loadWordStats(), /本地数据损坏：zjueh\.word-stats/)
})
