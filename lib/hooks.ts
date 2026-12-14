'use client'

import * as React from 'react'

import { loadManifest, type BookMeta } from './data'
import { getEngine, type GameEngine } from './engine'
import type { SenseCard } from './model'
import type { ReviewItem } from './review'
import {
  loadPrefs,
  loadSettings,
  savePrefs,
  saveSettings,
  type DayStat,
  type Prefs,
  type Settings,
  type WordStat,
} from './storage'

/** 练习引擎单例；构造函数要读 localStorage，因此挂载后才可用（null = 未就绪） */
export function useEngine(): GameEngine | null {
  const [engine, setEngine] = React.useState<GameEngine | null>(null)
  const [error, setError] = React.useState<Error | null>(null)
  React.useEffect(() => {
    try { setEngine(getEngine()) } catch (cause) {
      setError(cause instanceof Error ? cause : new Error('无法读取本地数据'))
    }
  }, [])
  if (error) throw error
  return engine
}

/** 订阅引擎数据的通用钩子：read 必须是模块级稳定函数（否则每次渲染都会重订阅） */
function useEngineValue<T>(
  engine: GameEngine | null,
  read: (engine: GameEngine) => T,
  fallback: T,
): T {
  const [value, setValue] = React.useState<T>(fallback)

  React.useEffect(() => {
    if (!engine) return
    const sync = () => setValue(read(engine))
    sync()
    return engine.onChange(sync)
  }, [engine, read])

  return value
}

const readWrongWords = (engine: GameEngine) => engine.wrongWords
const readWrongCount = (engine: GameEngine) => engine.dueCount
const readReviewItems = (engine: GameEngine) => engine.reviewItems
const EMPTY_REVIEW_ITEMS: ReviewItem[] = []
const readMastered = (engine: GameEngine) => engine.masteredWords
const readWordStats = (engine: GameEngine) => engine.allWordStats()
const readDayStats = (engine: GameEngine) => engine.dayStats()
const EMPTY_CARDS: SenseCard[] = []
const EMPTY_WORD_STATS: Record<string, WordStat> = {}
const EMPTY_DAY_STATS: Record<string, DayStat> = {}

const minuteListeners = new Set<() => void>()
let minuteTimer: ReturnType<typeof setInterval> | null = null

function subscribeMinuteTick(listener: () => void): () => void {
  minuteListeners.add(listener)
  minuteTimer ??= setInterval(() => {
    minuteListeners.forEach((l) => l())
  }, 30_000)
  return () => {
    minuteListeners.delete(listener)
    if (minuteListeners.size === 0 && minuteTimer !== null) {
      clearInterval(minuteTimer)
      minuteTimer = null
    }
  }
}

/** 页头只订阅数量，不复制整个错题本，也不因无关作答重新渲染。 */
export function useWrongCount(): number {
  const engine = useEngine()
  const [count, setCount] = React.useState(0)
  React.useEffect(() => {
    if (!engine) return
    const sync = () => setCount(readWrongCount(engine))
    sync()
    const unsubscribe = engine.onChange(sync)
    const unsubscribeTick = subscribeMinuteTick(sync)
    return () => { unsubscribe(); unsubscribeTick() }
  }, [engine])
  return count
}

function readWordFlags(engine: GameEngine, english: string): number {
  const item = engine.reviewItem(english)
  return (item?.favoriteAt != null ? 1 : 0) | (item?.schedule != null ? 2 : 0)
}

export function useWordReviewFlags(engine: GameEngine, english: string): { favorite: boolean; inPlan: boolean } {
  const [flags, setFlags] = React.useState(() => readWordFlags(engine, english))
  React.useEffect(() => {
    const sync = () => setFlags(readWordFlags(engine, english))
    sync()
    return engine.onChange(sync)
  }, [engine, english])
  return { favorite: (flags & 1) !== 0, inPlan: (flags & 2) !== 0 }
}

export function useReviewNotebook() {
  const engine = useEngine()
  const items = useEngineValue(engine, readReviewItems, EMPTY_REVIEW_ITEMS)
  return { engine, items }
}

/** 错题本：引擎实例 + 词条列表（随引擎变更实时刷新） */
export function useWrongBook(): { engine: GameEngine | null; words: SenseCard[] } {
  const engine = useEngine()
  const words = useEngineValue(engine, readWrongWords, EMPTY_CARDS)
  return { engine, words }
}

/** 已掌握的词：词条列表（随引擎变更实时刷新） */
export function useMasteredBook(): { engine: GameEngine | null; words: SenseCard[] } {
  const engine = useEngine()
  const words = useEngineValue(engine, readMastered, EMPTY_CARDS)
  return { engine, words }
}

/** 单词级学习记录（错误次数 / 最近作答），key 就是单词本身 */
export function useWordStats(): Record<string, WordStat> {
  const engine = useEngine()
  return useEngineValue(engine, readWordStats, EMPTY_WORD_STATS)
}

/** 每日练习记录（今日概览 / 连续天数） */
export function useDayStats(): Record<string, DayStat> {
  const engine = useEngine()
  return useEngineValue(engine, readDayStats, EMPTY_DAY_STATS)
}

/** 词库清单；books 为 null 表示加载中 */
export function useBooks(): { books: BookMeta[] | null; error: string | null } {
  const [books, setBooks] = React.useState<BookMeta[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    loadManifest()
      .then((m) => setBooks(m.books))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [])

  return { books, error }
}

/** 个性化偏好；初次挂载读取当前 schema，旧或损坏数据通过 error 暴露。 */
export function usePrefs(): [Prefs | null, (next: Prefs) => void, string | null] {
  const [prefs, setPrefs] = React.useState<Prefs | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    try {
      setPrefs(loadPrefs())
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  const update = React.useCallback((next: Prefs) => {
    savePrefs(next)
    setPrefs(next)
    setError(null)
  }, [])

  return [prefs, update, error]
}

/** 练习设置；settings 为 null 表示尚未从 localStorage 读出 */
export function useSettings(): [Settings | null, (next: Settings) => void] {
  const [settings, setSettings] = React.useState<Settings | null>(null)

  React.useEffect(() => setSettings(loadSettings()), [])

  const update = React.useCallback((next: Settings) => {
    setSettings(next)
    saveSettings(next)
  }, [])

  return [settings, update]
}
