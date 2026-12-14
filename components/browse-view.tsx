'use client'

import * as React from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { CircleAlert, Play } from 'lucide-react'
import {
  Box,
  Button,
  Callout,
  Card,
  Container,
  Flex,
  Grid,
  Heading,
  SegmentedControl,
  Select,
  Text,
} from '@radix-ui/themes'
import { CardSkeleton } from '@/components/card-skeleton'
import { LoadingProgress } from '@/components/loading-progress'
import { WordDisplay, type WordSection } from '@/components/word-table'
import { ReviewWordActions } from '@/components/review-word-actions'
import { indexWordOrigins, unitLabel, loadWords, type UnitWords } from '@/lib/data'
import type { GameEngine } from '@/lib/engine'
import { useBooks, useEngine, useSettings, useWordReviewFlags } from '@/lib/hooks'
import type { WordEntry } from '@/lib/model'
import type { WordOrigin } from '@/lib/review'
import { encodeSession } from '@/lib/session'
import { DEFAULT_SETTINGS } from '@/lib/storage'

/** 列表首屏只渲染这么多条，其余靠「显示更多」，避免整册 900+ 词一次性铺满 DOM */
const PAGE_SIZE = 50

const BrowseWordActions = React.memo(function BrowseWordActions({
  engine,
  word,
  origins,
}: {
  engine: GameEngine
  word: WordEntry
  origins?: WordOrigin[]
}) {
  const { favorite, inPlan } = useWordReviewFlags(engine, word.english)
  return <ReviewWordActions engine={engine} word={word} favorite={favorite} inPlan={inPlan} origins={origins} />
})

/** /browse：预习整本词库 —— 词典表格里看释义与例句，点按整行朗读 */
export function BrowseView() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { books, error: booksError } = useBooks()
  const [settings] = useSettings()
  const engine = useEngine()

  // 选择状态放在 URL 查询串里（units 缺省 = 全部单元），刷新 / 分享不丢
  const bookId = books?.some((b) => b.id === searchParams.get('book')) ? searchParams.get('book')! : (books?.[0]?.id ?? '')
  const bookUnits = books?.find((b) => b.id === bookId)?.units ?? []
  const unitsParam = searchParams.get('units')
  const unitIds = React.useMemo(() => {
    if (!unitsParam) return bookUnits
    const valid = unitsParam.split(',').filter((u) => bookUnits.includes(u))
    return valid.length > 0 ? valid : bookUnits
  }, [bookUnits, unitsParam])

  const update = (next: { bookId?: string; unitIds?: string[] | 'all' }) => {
    const b = next.bookId ?? bookId
    const allUnits = books?.find((x) => x.id === b)?.units ?? []
    const us = next.unitIds === 'all' ? allUnits : (next.unitIds ?? unitIds)
    const p = new URLSearchParams()
    if (b) p.set('book', b)
    if (us.length > 0 && us.length < allUnits.length) p.set('units', us.join(','))
    router.replace(`/browse?${p.toString()}`, { scroll: false })
  }

  // 按单元逐个加载，合并同帧完成批次后更新，避免多单元依次触发整页重算
  const unitKey = `${bookId}\u0000${unitIds.join(',')}`
  const [groups, setGroups] = React.useState<UnitWords[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [loadedUnits, setLoadedUnits] = React.useState(0)
  const [loadingUnits, setLoadingUnits] = React.useState(false)
  React.useEffect(() => {
    if (!bookId || unitIds.length === 0) return
    let cancelled = false
    let frame: number | null = null
    let doneCount = 0
    setGroups(null)
    setError(null)
    setLoadedUnits(0)
    setLoadingUnits(true)
    const nextGroups: Array<UnitWords | null> =
      Array.from({ length: unitIds.length }, () => null)

    const flush = (immediate = false) => {
      if (cancelled) return
      const snapshot = nextGroups.filter((group): group is UnitWords => group !== null)
      const apply = () => {
        setLoadedUnits(doneCount)
        setGroups(snapshot)
      }
      if (immediate) apply()
      else React.startTransition(apply)
    }

    const scheduleFlush = () => {
      if (frame !== null || cancelled) return
      frame = window.requestAnimationFrame(() => {
        frame = null
        flush(false)
      })
    }

    Promise.all(
      unitIds.map(async (unit, index) => {
        try {
          const words = await loadWords(bookId, [unit])
          if (!cancelled) {
            nextGroups[index] = { unitId: unit, words }
          }
        } catch (err: unknown) {
          if (!cancelled) setError(err instanceof Error ? err.message : String(err))
        } finally {
          if (!cancelled) {
            doneCount += 1
            scheduleFlush()
          }
        }
      }),
    ).then(() => {
      if (frame !== null) {
        window.cancelAnimationFrame(frame)
        frame = null
      }
      if (!cancelled) {
        flush(true)
        setLoadingUnits(false)
      }
    })
    return () => {
      cancelled = true
      if (frame !== null) window.cancelAnimationFrame(frame)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitKey])

  const [visibleLimit, setVisibleLimit] = React.useState(PAGE_SIZE)
  React.useEffect(() => setVisibleLimit(PAGE_SIZE), [unitKey])
  const originsByWord = React.useMemo(() => indexWordOrigins(bookId, groups ?? []), [bookId, groups])

  const { totalVisible, sections, shown } = React.useMemo(() => {
    const visibleGroups = groups ?? []
    let total = 0
    for (const g of visibleGroups) total += g.words.length
    const list: WordSection[] = []
    let count = 0
    for (const g of visibleGroups) {
      if (count >= visibleLimit) break
      if (g.words.length === 0) continue
      const take = g.words.slice(0, visibleLimit - count)
      count += take.length
      list.push({
        key: g.unitId,
        // 多单元时才显示分组行；数量取该组匹配到的词数
        label: unitIds.length > 1 ? `Unit ${unitLabel(g.unitId)} · ${g.words.length} 词` : undefined,
        words: take,
      })
    }
    return { totalVisible: total, sections: list, shown: count }
  }, [groups, visibleLimit, unitIds.length])

  const practiceHref = React.useMemo(() => {
    const base = settings ?? DEFAULT_SETTINGS
    return `/practice?${encodeSession({
      kind: 'practice',
      bookId,
      units: unitIds,
      options: {
        contentFilter: 'all',
        orderMode: base.orderMode,
        questionMode: base.questionMode,
        mergeMode: base.mergeMode,
        showFirstLetter: base.showFirstLetter,
        ...(base.includeConsolidated ? { includeConsolidated: true } : {}),
      },
    })}`
  }, [settings, bookId, unitIds])

  const renderActions = React.useMemo(() => {
    if (!engine) return undefined
    return (word: WordEntry) => (
      <BrowseWordActions engine={engine} word={word} origins={originsByWord.get(word.english)} />
    )
  }, [engine, originsByWord])

  if (!books) {
    return (
      <Container size="3" px="4" py="6">
        <CardSkeleton />
      </Container>
    )
  }

  const isAllUnits = unitIds.length === bookUnits.length

  return (
    <Container size="3" px="4" py="6">
      <Flex direction="column" gap="4">
        <Card size={{ initial: '2', sm: '3' }} className="anim-in-up">
          <Flex direction="column" gap="4">
            <Box>
              <Heading as="h2" size="4">
                预习词库
              </Heading>
            </Box>
            <Grid columns={{ initial: '1', sm: '2' }} gap="3">
              <Box>
                <Text as="div" size="2" weight="medium" mb="1">
                  词书
                </Text>
                <SegmentedControl.Root
                  aria-label="选择词书"
                  value={bookId}
                  onValueChange={(v) => update({ bookId: v, unitIds: 'all' })}
                  size="3"
                  className="w-full"
                >
                  {books.map((b) => (
                    <SegmentedControl.Item key={b.id} value={b.id}>
                      {b.name}
                    </SegmentedControl.Item>
                  ))}
                </SegmentedControl.Root>
              </Box>
              <Box>
                <Text as="div" size="2" weight="medium" mb="1">
                  单元
                </Text>
                <Select.Root
                  size="3"
                  value={isAllUnits ? 'all' : (unitIds[0] ?? 'all')}
                  onValueChange={(v) => update({ unitIds: v === 'all' ? 'all' : [v] })}
                >
                  <Select.Trigger
                    aria-label="选择单元"
                    className="browse-unit-trigger"
                  />
                  <Select.Content position="popper">
                    <Select.Item value="all">全部单元（{bookUnits.length}）</Select.Item>
                    {bookUnits.map((u) => (
                      <Select.Item key={u} value={u}>
                        Unit {unitLabel(u)}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>
              </Box>
            </Grid>
            <Button
              size="3"
              variant="soft"
              asChild
              disabled={totalVisible === 0}
              className="w-full"
            >
              <Link href={practiceHref}>
                <Play size={16} />
                练习当前范围
              </Link>
            </Button>

            {(booksError ?? error) && (
              <Callout.Root color="red" variant="soft" size="2">
                <Callout.Icon>
                  <CircleAlert size={16} />
                </Callout.Icon>
                <Callout.Text>{booksError ?? error}</Callout.Text>
              </Callout.Root>
            )}
          </Flex>
        </Card>

        {!groups ? (
          <CardSkeleton label="正在加载词库…" loaded={loadedUnits} total={unitIds.length} />
        ) : totalVisible === 0 ? (
          <Flex direction="column" align="center" gap="2" py="8">
            <Text size="5">🔍</Text>
            <Text size="3" weight="medium">
              当前范围没有词条
            </Text>
          </Flex>
        ) : (
          <>
            {loadingUnits && (
              <LoadingProgress label="正在继续加载词条…" loaded={loadedUnits} total={unitIds.length} />
            )}
            <WordDisplay sections={sections} renderActions={renderActions} />
            {totalVisible > shown && (
              <Flex justify="center" py="2">
                <Button
                  size="3"
                  variant="soft"
                  color="gray"
                  onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
                >
                  显示更多（还有 {totalVisible - shown} 条）
                </Button>
              </Flex>
            )}
          </>
        )}
      </Flex>
    </Container>
  )
}
