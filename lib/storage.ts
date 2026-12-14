import { MERGE_MODES, isSense, sameSense, type MergeMode, type SenseCard } from './model'
import { hasFields, isCount, isId, isOneOf, isRecord, isText } from './validation'
import { discardPendingSaves } from './persistence'
import { isReviewNotebook, upgradeCards, type ReviewItem } from './review'

export const CONTENT_FILTERS = ['all', 'words_only', 'phrases_only'] as const
export const ORDER_MODES = ['sequential', 'random'] as const
/** word = 看中文写英文；listen = 听发音写英文；example = 例句填空 */
export const QUESTION_MODES = ['word', 'listen', 'example'] as const

export type ContentFilter = (typeof CONTENT_FILTERS)[number]
export type OrderMode = (typeof ORDER_MODES)[number]
export type QuestionMode = (typeof QUESTION_MODES)[number]

/** 与词书无关的练习选项，同时也是练习会话 URL 里承载的部分 */
export interface SessionOptions {
  contentFilter: ContentFilter
  orderMode: OrderMode
  questionMode: QuestionMode
  /** 多义词出题：sense = 每个释义各考一遍；first = 同词只考一次给首条释义；all = 同词只考一次列出全部释义 */
  mergeMode: MergeMode
  showFirstLetter: boolean
  includeConsolidated?: boolean
}

export interface Settings extends SessionOptions {
  bookId: string
  units: string[]
}

export const DEFAULT_SETTINGS: Settings = {
  bookId: 'book2',
  units: [],
  contentFilter: 'all',
  orderMode: 'sequential',
  questionMode: 'word',
  mergeMode: 'sense',
  showFirstLetter: false,
}

/** 英文解释（含英文释义）在预习 / 错题本里的显示方式 */
export const EN_MODES = ['always', 'collapsible', 'hidden'] as const
export type EnMode = (typeof EN_MODES)[number]

/** 例句在预习 / 错题本里的显示方式 */
export const EXAMPLE_MODES = ['always', 'collapsible', 'hidden'] as const
export type ExampleMode = (typeof EXAMPLE_MODES)[number]

/** 国内 / 国际 Edge TTS 与本地浏览器语音；云端失败时使用浏览器兜底。 */
export const SPEECH_PROVIDER_IDS = ['domestic', 'international', 'browser'] as const
export type SpeechProviderId = (typeof SPEECH_PROVIDER_IDS)[number]

export interface SpeechSettings {
  provider: SpeechProviderId
}

export const DEFAULT_SPEECH_SETTINGS: SpeechSettings = {
  provider: 'domestic',
}

/** 个性化偏好（设置页） */
export interface Prefs {
  /** Edge 音色 ShortName 或浏览器 voiceURI；null = 自动选择英文音色 */
  voiceURI: string | null
  /** TTS 语速 */
  rate: number
  /** 英文解释：常显 / 默认收起（可展开）/ 隐藏 */
  enMode: EnMode
  /** 例句：常显 / 默认收起（点词块展开）/ 隐藏 */
  exampleMode: ExampleMode
  /** 打字音效（按键 / 错误 / 完成） */
  keySound: boolean
  /** 练习与复习中的语音朗读；不影响词库朗读和设置页试听 */
  practiceTts: boolean
}

export const DEFAULT_PREFS: Prefs = {
  voiceURI: null,
  rate: 0.9,
  enMode: 'collapsible',
  exampleMode: 'always',
  keySound: true,
  practiceTts: true,
}

/** 单词级学习记录：用于错题本排序、错误次数展示与「已掌握」判断 */
export interface WordStat {
  /** 作答次数（跳过不计） */
  attempts: number
  /** 答错次数（含打字过程中出错、看答案） */
  wrongs: number
  /** 最近一次作答时间戳（毫秒）；0 = 从未作答 */
  lastSeen: number
  /** 最近一次答错时间戳（毫秒）；0 = 没错过 */
  lastWrong: number
}

/** 每日练习记录：首页今日概览与连续天数 */
export interface DayStat {
  /** 练习词数 */
  words: number
  /** 首次作答即正确的词数 */
  correct: number
  /** 累计用时（毫秒，按两次作答的间隔累计） */
  ms: number
}

/** 每个存储键的当前数据结构，也是备份导入的校验契约。 */
interface StoredData {
  'zjueh.review-notebook': ReviewItem[]
  'zjueh.wrong-words': SenseCard[]
  'zjueh.mastered': SenseCard[]
  'zjueh.settings': Settings
  'zjueh.prefs': Prefs
  'zjueh.speech': SpeechSettings
  'zjueh.word-stats': Record<string, WordStat>
  'zjueh.day-stats': Record<string, DayStat>
}

export const USER_DATA_KEYS = [
  'zjueh.review-notebook',
  'zjueh.wrong-words',
  'zjueh.mastered',
  'zjueh.settings',
  'zjueh.prefs',
  'zjueh.speech',
  'zjueh.word-stats',
  'zjueh.day-stats',
] as const

function isCards(value: unknown): value is SenseCard[] {
  if (!Array.isArray(value)) return false
  const seen = new Set<string>()
  return value.every((card: unknown) => {
    if (!hasFields(card, ['english', 'sense', 'senses']) || !isText(card.english) ||
        !isSense(card.sense) || !Array.isArray(card.senses) || card.senses.length === 0 ||
        !card.senses.every(isSense) || seen.has(card.english)) return false
    const current = card.sense
    if (!card.senses.some((s) => sameSense(s, current))) return false
    seen.add(card.english)
    return true
  })
}

function isSettings(value: unknown): value is Settings {
  return (hasFields(value, Object.keys(DEFAULT_SETTINGS)) || hasFields(value, [...Object.keys(DEFAULT_SETTINGS), 'includeConsolidated'])) && isId(value.bookId) &&
    Array.isArray(value.units) && value.units.every(isId) && new Set(value.units).size === value.units.length &&
    isOneOf(value.contentFilter, CONTENT_FILTERS) && isOneOf(value.orderMode, ORDER_MODES) &&
    isOneOf(value.questionMode, QUESTION_MODES) && isOneOf(value.mergeMode, MERGE_MODES) &&
    typeof value.showFirstLetter === 'boolean' && (value.includeConsolidated === undefined || typeof value.includeConsolidated === 'boolean')
}

function isPrefs(value: unknown): value is StoredData['zjueh.prefs'] {
  const fields = Object.keys(DEFAULT_PREFS)
  return hasFields(value, fields) &&
    (value.voiceURI === null || isText(value.voiceURI)) &&
    typeof value.rate === 'number' && Number.isFinite(value.rate) && value.rate >= 0.5 && value.rate <= 1.5 &&
    isOneOf(value.enMode, EN_MODES) && isOneOf(value.exampleMode, EXAMPLE_MODES) &&
    typeof value.keySound === 'boolean' &&
    typeof value.practiceTts === 'boolean'
}

function isSpeechSettings(value: unknown): value is StoredData['zjueh.speech'] {
  return hasFields(value, Object.keys(DEFAULT_SPEECH_SETTINGS)) &&
    isOneOf(value.provider, SPEECH_PROVIDER_IDS)
}

function toNonNegIntOrZero(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0
  const truncated = Math.trunc(value)
  return Number.isSafeInteger(truncated) ? truncated : 0
}

function cleanLegacyWordKey(rawKey: string): string {
  return rawKey
    .split('\u0000')[0]
    .replace(/\u200b/g, '')
    .replace(/[\u0000-\u001f\u00a0]+/g, ' ')
    .trim()
}

const FORBIDDEN_RECORD_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function isValidDateKey(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    new Date(`${date}T00:00:00.000Z`).toJSON()?.slice(0, 10) === date
}

function hasNonNegNumberField(obj: Record<string, unknown>, fields: readonly string[]): boolean {
  return fields.some(
    (field) => Object.hasOwn(obj, field) && typeof obj[field] === 'number' && Number.isFinite(obj[field]) && obj[field] >= 0,
  )
}

export function normalizeLegacyWordStats(value: unknown): Record<string, WordStat> {
  if (!isRecord(value)) return {}
  const out: Record<string, WordStat> = Object.create(null) as Record<string, WordStat>
  for (const [rawKey, rawStat] of Object.entries(value)) {
    if (!isRecord(rawStat) || !hasNonNegNumberField(rawStat, ['attempts', 'wrongs', 'lastSeen', 'lastWrong'])) continue
    const attemptsRaw = toNonNegIntOrZero(rawStat.attempts)
    const wrongsRaw = toNonNegIntOrZero(rawStat.wrongs)
    const lastSeenRaw = toNonNegIntOrZero(rawStat.lastSeen)
    const lastWrongRaw = toNonNegIntOrZero(rawStat.lastWrong)

    const word = cleanLegacyWordKey(rawKey)
    if (!word || FORBIDDEN_RECORD_KEYS.has(word)) continue

    const wrongs = wrongsRaw
    const attempts = Math.max(attemptsRaw, wrongs)
    const lastWrong = lastWrongRaw
    const lastSeen = Math.max(lastSeenRaw, lastWrong)
    const prev = out[word]
    const mergedAttempts = (prev?.attempts ?? 0) + attempts
    const mergedWrongs = Math.min(mergedAttempts, (prev?.wrongs ?? 0) + wrongs)
    const mergedLastSeen = Math.max(prev?.lastSeen ?? 0, lastSeen)
    const mergedLastWrong = Math.min(mergedLastSeen, Math.max(prev?.lastWrong ?? 0, lastWrong))
    if (!Number.isSafeInteger(mergedAttempts) || !Number.isSafeInteger(mergedLastSeen)) continue
    out[word] = {
      attempts: mergedAttempts,
      wrongs: mergedWrongs,
      lastSeen: mergedLastSeen,
      lastWrong: mergedLastWrong,
    }
  }
  return { ...out }
}

export function normalizeLegacyDayStats(value: unknown): Record<string, DayStat> {
  if (!isRecord(value)) return {}
  const out: Record<string, DayStat> = Object.create(null) as Record<string, DayStat>
  for (const [date, rawStat] of Object.entries(value)) {
    if (!isValidDateKey(date) || !isRecord(rawStat) || !hasNonNegNumberField(rawStat, ['words', 'correct', 'ms'])) continue
    const wordsRaw = toNonNegIntOrZero(rawStat.words)
    const correctRaw = toNonNegIntOrZero(rawStat.correct)
    const msRaw = toNonNegIntOrZero(rawStat.ms)
    const correct = correctRaw
    const words = Math.max(wordsRaw, correct)
    out[date] = { words, correct, ms: msRaw }
  }
  return { ...out }
}

export function normalizeLegacySettings(value: unknown): Settings {
  if (!isRecord(value)) return { ...DEFAULT_SETTINGS, units: [] }
  const units: string[] = []
  const seenUnits = new Set<string>()
  if (Array.isArray(value.units)) {
    for (const rawUnit of value.units) {
      if (typeof rawUnit !== 'string') continue
      const unit = rawUnit.trim().replace(/\.csv$/, '')
      if (isId(unit) && !seenUnits.has(unit)) {
        seenUnits.add(unit)
        units.push(unit)
      }
    }
  }
  return {
    bookId: isId(value.bookId) ? value.bookId : DEFAULT_SETTINGS.bookId,
    units,
    contentFilter: isOneOf(value.contentFilter, CONTENT_FILTERS) ? value.contentFilter : DEFAULT_SETTINGS.contentFilter,
    orderMode: isOneOf(value.orderMode, ORDER_MODES) ? value.orderMode : DEFAULT_SETTINGS.orderMode,
    questionMode: isOneOf(value.questionMode, QUESTION_MODES) ? value.questionMode : DEFAULT_SETTINGS.questionMode,
    mergeMode: isOneOf(value.mergeMode, MERGE_MODES) ? value.mergeMode : DEFAULT_SETTINGS.mergeMode,
    showFirstLetter: typeof value.showFirstLetter === 'boolean' ? value.showFirstLetter : DEFAULT_SETTINGS.showFirstLetter,
    ...(typeof value.includeConsolidated === 'boolean' ? { includeConsolidated: value.includeConsolidated } : {}),
  }
}

export function normalizeLegacyPrefs(value: unknown): Prefs {
  if (!isRecord(value)) return { ...DEFAULT_PREFS }
  return {
    voiceURI: typeof value.voiceURI === 'string' && isText(value.voiceURI) ? value.voiceURI : null,
    rate: typeof value.rate === 'number' && Number.isFinite(value.rate) && value.rate >= 0.5 && value.rate <= 1.5
      ? value.rate : DEFAULT_PREFS.rate,
    enMode: isOneOf(value.enMode, EN_MODES)
      ? value.enMode
      : typeof value.showEn === 'boolean' ? (value.showEn ? 'always' : 'hidden') : DEFAULT_PREFS.enMode,
    exampleMode: isOneOf(value.exampleMode, EXAMPLE_MODES)
      ? value.exampleMode
      : value.exampleMode === 'show' ? 'always' : value.exampleMode === 'hide' ? 'hidden' : DEFAULT_PREFS.exampleMode,
    keySound: typeof value.keySound === 'boolean' ? value.keySound : DEFAULT_PREFS.keySound,
    practiceTts: typeof value.practiceTts === 'boolean' ? value.practiceTts : DEFAULT_PREFS.practiceTts,
  }
}

function cleanTextField(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\u200b/g, '').replace(/\u00a0/g, ' ').trim() : ''
}

function parseLegacyCardSense(raw: unknown, cardPos: unknown): SenseCard['sense'] | null {
  if (!isRecord(raw)) return null
  const zh = typeof raw.zh === 'string' ? raw.zh : ''
  const en = typeof raw.en === 'string' ? raw.en : ''
  if (zh.trim().length === 0 && en.trim().length === 0) return null
  const rawPos = typeof raw.pos === 'string' ? cleanTextField(raw.pos) : typeof cardPos === 'string' ? cleanTextField(cardPos) : ''
  const pos = rawPos && isText(rawPos) ? rawPos : null
  const examples = Array.isArray(raw.examples) ? raw.examples.filter((e): e is string => typeof e === 'string') : []
  return { pos, zh, en, examples }
}

function migrateLegacyV1Card(raw: Record<string, unknown>): SenseCard | null {
  const english = typeof raw.english === 'string' ? cleanLegacyWordKey(raw.english) : ''
  const chinese = typeof raw.chinese === 'string' ? raw.chinese : ''
  const examplesText = typeof raw.examples === 'string' ? raw.examples : ''
  if (!english) return null
  const def = chinese.replace(/\[[^\[\]]*\]/g, '').trim()
  const match = def.match(/[\u4e00-\u9fff\u3000-\u303f\uff01-\uff60]/)
  const zh = match ? def.slice(match.index).trim() : ''
  const en = match ? def.slice(0, match.index).trim() : def
  if (zh.length === 0 && en.length === 0) return null
  const sense: SenseCard['sense'] = {
    pos: null,
    zh,
    en,
    examples: examplesText
      .split('；')
      .map((s) => s.replace(/^e\.g\.\s*/i, '').trim())
      .filter(Boolean),
  }
  return { english, sense, senses: [sense] }
}

export function normalizeLegacyCards(value: unknown): SenseCard[] {
  if (!Array.isArray(value)) return []
  const byWord = new Map<string, SenseCard>()
  const add = (english: string, senses: SenseCard['senses']) => {
    if (!english || senses.length === 0) return
    const existing = byWord.get(english)
    if (!existing) {
      byWord.set(english, { english, sense: senses[0], senses: [...senses] })
      return
    }
    for (const sense of senses) {
      if (!existing.senses.some((s) => sameSense(s, sense))) {
        existing.senses.push(sense)
      }
    }
  }
  for (const item of value) {
    if (!isRecord(item)) continue
    if ('chinese' in item) {
      const migrated = migrateLegacyV1Card(item)
      if (migrated) add(migrated.english, migrated.senses)
      continue
    }
    if (typeof item.english !== 'string') continue
    const english = cleanLegacyWordKey(item.english)
    const rawSenses = Array.isArray(item.senses)
      ? item.senses
      : isRecord(item.sense) ? [item.sense] : []
    const senses = rawSenses
      .map((s) => parseLegacyCardSense(s, item.pos))
      .filter((s): s is SenseCard['sense'] => s !== null)
    add(english, senses)
  }
  return [...byWord.values()]
}

function normalizeLegacyReviewNotebook(value: unknown): ReviewItem[] {
  if (!Array.isArray(value)) return []
  const out: ReviewItem[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (!isReviewNotebook([item])) continue
    if (seen.has(item.word.english)) continue
    seen.add(item.word.english)
    out.push(item)
  }
  return out
}

function isWordStats(value: unknown): value is Record<string, WordStat> {
  return isRecord(value) && Object.entries(value).every(([word, stat]) =>
    isText(word) && !FORBIDDEN_RECORD_KEYS.has(word) &&
    hasFields(stat, ['attempts', 'wrongs', 'lastSeen', 'lastWrong']) &&
    isCount(stat.attempts) && isCount(stat.wrongs) && stat.wrongs <= stat.attempts &&
    isCount(stat.lastSeen) && isCount(stat.lastWrong) && stat.lastWrong <= stat.lastSeen)
}

function isDayStats(value: unknown): value is Record<string, DayStat> {
  return isRecord(value) && Object.entries(value).every(([date, stat]) =>
    isValidDateKey(date) &&
    hasFields(stat, ['words', 'correct', 'ms']) && isCount(stat.words) &&
    isCount(stat.correct) && stat.correct <= stat.words && isCount(stat.ms))
}

export const STORAGE_VALIDATORS: { [K in keyof StoredData]: (value: unknown) => value is StoredData[K] } = {
  'zjueh.review-notebook': isReviewNotebook,
  'zjueh.wrong-words': isCards,
  'zjueh.mastered': isCards,
  'zjueh.settings': isSettings,
  'zjueh.prefs': isPrefs,
  'zjueh.speech': isSpeechSettings,
  'zjueh.word-stats': isWordStats,
  'zjueh.day-stats': isDayStats,
}

export const UPGRADE_BACKUP_KEY = 'zjueh.upgrade-backup-v2'

function parseJsonSafe<K extends keyof StoredData>(
  key: K,
): { found: false } | { found: true; validJson: false } | { found: true; validJson: true; value: unknown } {
  const raw = localStorage.getItem(key)
  if (raw === null) return { found: false }
  try {
    return { found: true, validJson: true, value: JSON.parse(raw) }
  } catch {
    return { found: true, validJson: false }
  }
}

function write<K extends keyof StoredData>(key: K, value: StoredData[K]) {
  localStorage.setItem(key, JSON.stringify(value))
}

function tryWrite<K extends keyof StoredData>(key: K, value: StoredData[K]) {
  try {
    write(key, value)
  } catch {
    /* 存储受限或已满时保留内存恢复结果，保证页面继续可用 */
  }
}

function loadTolerant<K extends keyof StoredData>(
  key: K,
  fallback: () => StoredData[K],
  recover: (value: unknown) => StoredData[K],
  options?: { writeOnMissing?: boolean; writeOnRecover?: boolean },
): StoredData[K] {
  const parsed = parseJsonSafe(key)
  if (!parsed.found) {
    const initial = fallback()
    if (options?.writeOnMissing) tryWrite(key, initial)
    return initial
  }
  if (!parsed.validJson) {
    const recovered = fallback()
    if (options?.writeOnRecover !== false) tryWrite(key, recovered)
    return recovered
  }
  if (STORAGE_VALIDATORS[key](parsed.value)) return parsed.value
  const recovered = recover(parsed.value)
  const finalValue = STORAGE_VALIDATORS[key](recovered) ? recovered : fallback()
  if (options?.writeOnRecover !== false) tryWrite(key, finalValue)
  return finalValue
}

/** 一次性升级旧版错题与已掌握词卡；读取异常或旧结构会宽容抢救并兜底，保证不阻塞打开应用。 */
export function loadReviewNotebook(): ReviewItem[] {
  const existing = parseJsonSafe('zjueh.review-notebook')
  if (existing.found) {
    if (existing.validJson && isReviewNotebook(existing.value)) return existing.value
    const recovered = existing.validJson ? normalizeLegacyReviewNotebook(existing.value) : []
    tryWrite('zjueh.review-notebook', recovered)
    return recovered
  }

  const hasLegacyCollection =
    localStorage.getItem('zjueh.wrong-words') !== null ||
    localStorage.getItem('zjueh.mastered') !== null
  if (hasLegacyCollection && localStorage.getItem(UPGRADE_BACKUP_KEY) === null) {
    const data: Record<string, unknown> = {}
    for (const key of USER_DATA_KEYS) {
      const raw = localStorage.getItem(key)
      if (raw !== null) {
        try { data[key] = JSON.parse(raw) } catch { data[key] = raw }
      }
    }
    localStorage.setItem(
      UPGRADE_BACKUP_KEY,
      JSON.stringify({ app: 'zjueh', version: 2, exportedAt: new Date().toISOString(), data }),
    )
  }

  const wrong = loadWrongWords()
  const mastered = loadMastered()
  const upgraded = upgradeCards(wrong, mastered, Date.now())
  if (hasLegacyCollection) {
    saveReviewNotebook(upgraded)
    localStorage.removeItem('zjueh.wrong-words')
    localStorage.removeItem('zjueh.mastered')
  }
  return upgraded
}

export function saveReviewNotebook(items: ReviewItem[]) {
  write('zjueh.review-notebook', items)
}

export function loadWrongWords(): SenseCard[] {
  return loadTolerant('zjueh.wrong-words', () => [], normalizeLegacyCards, { writeOnRecover: false })
}

export function saveWrongWords(words: SenseCard[]) {
  write('zjueh.wrong-words', words)
}

export function loadMastered(): SenseCard[] {
  return loadTolerant('zjueh.mastered', () => [], normalizeLegacyCards, { writeOnRecover: false })
}

export function saveMastered(words: SenseCard[]) {
  write('zjueh.mastered', words)
}

export function loadWordStats(): Record<string, WordStat> {
  return loadTolerant('zjueh.word-stats', () => ({}), normalizeLegacyWordStats)
}

export function saveWordStats(stats: Record<string, WordStat>) {
  write('zjueh.word-stats', stats)
}

export function loadDayStats(): Record<string, DayStat> {
  return loadTolerant('zjueh.day-stats', () => ({}), normalizeLegacyDayStats)
}

export function saveDayStats(days: Record<string, DayStat>) {
  write('zjueh.day-stats', days)
}

export function loadSettings(): Settings {
  return loadTolerant(
    'zjueh.settings',
    () => ({ ...DEFAULT_SETTINGS, units: [] }),
    normalizeLegacySettings,
    { writeOnMissing: true },
  )
}

export function saveSettings(settings: Settings) {
  write('zjueh.settings', settings)
}

export function loadPrefs(): Prefs {
  return loadTolerant(
    'zjueh.prefs',
    () => ({ ...DEFAULT_PREFS }),
    normalizeLegacyPrefs,
    { writeOnMissing: true },
  )
}

export function savePrefs(prefs: Prefs) {
  write('zjueh.prefs', prefs)
}

export function loadSpeechSettings(): SpeechSettings {
  return loadTolerant(
    'zjueh.speech',
    () => ({ ...DEFAULT_SPEECH_SETTINGS }),
    () => ({ ...DEFAULT_SPEECH_SETTINGS }),
    { writeOnMissing: true },
  )
}

export function saveSpeechSettings(settings: SpeechSettings) {
  write('zjueh.speech', settings)
}

/** 用户主动重置失效的偏好数据；不迁移旧字段，也不影响学习记录。 */
export function resetPrefs() {
  localStorage.removeItem('zjueh.prefs')
}

/** 用户主动重置当前 schema；不执行迁移，也不触碰主题偏好。 */
export function resetUserData() {
  discardPendingSaves()
  for (const key of USER_DATA_KEYS) localStorage.removeItem(key)
  localStorage.removeItem(UPGRADE_BACKUP_KEY)
}
