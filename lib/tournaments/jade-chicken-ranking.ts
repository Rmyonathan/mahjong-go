import type { TournamentHand } from "@prisma/client"

export const JADE_CHICKEN_PRELIM_TARGET = 5
export const JADE_CHICKEN_REVIVAL_TARGET = 4
export const JADE_CHICKEN_FINAL_TARGET = 6

export function getJadeChickenRoundTarget(options: {
  isFinal: boolean
  isRevival: boolean
}): number {
  if (options.isFinal) return JADE_CHICKEN_FINAL_TARGET
  if (options.isRevival) return JADE_CHICKEN_REVIVAL_TARGET
  return JADE_CHICKEN_PRELIM_TARGET
}

export interface TableWinEvent {
  handId: string
  handNumber: number
  winnerEntryId: string
  winMethod: TournamentHand["winMethod"]
  points: number
  cumulativeScore: number
  reachedTarget: boolean
  createdAt: string
}

export interface RankedSeatResult {
  entryId: string
  score: number
  reachedTargetAt: string | null
  lastWinAt: string | null
  place: number
}

/**
 * Computes per-seat cumulative scores, exact timestamp when each player first
 * reached `targetPoints`, and a chronological log of winning hands (`waktu hand win`).
 */
export function analyzeTableHands(
  hands: Pick<
    TournamentHand,
    | "id"
    | "tableId"
    | "handNumber"
    | "winnerEntryId"
    | "winMethod"
    | "points"
    | "deltasJson"
    | "createdAt"
  >[],
  tableId: string,
  seatEntryIds: (string | null)[],
  targetPoints: number,
) {
  const scores = new Map<string, number>()
  const reachedTargetAt = new Map<string, string | null>()
  const lastWinAt = new Map<string, string | null>()

  for (const id of seatEntryIds) {
    if (id) {
      scores.set(id, 0)
      reachedTargetAt.set(id, null)
      lastWinAt.set(id, null)
    }
  }

  const tableHands = hands
    .filter((h) => h.tableId === tableId)
    .sort((a, b) => {
      const ta = new Date(a.createdAt).getTime()
      const tb = new Date(b.createdAt).getTime()
      if (ta !== tb) return ta - tb
      return a.handNumber - b.handNumber
    })

  const winEvents: TableWinEvent[] = []

  for (const hand of tableHands) {
    let deltas: number[] = []
    try {
      const parsed = JSON.parse(hand.deltasJson) as unknown
      deltas = Array.isArray(parsed)
        ? parsed.map((value) => Number(value) || 0)
        : []
    } catch {
      deltas = []
    }

    const handIso =
      hand.createdAt instanceof Date
        ? hand.createdAt.toISOString()
        : String(hand.createdAt)

    for (let seatIndex = 0; seatIndex < seatEntryIds.length; seatIndex++) {
      const entryId = seatEntryIds[seatIndex]
      if (!entryId) continue
      const delta = deltas[seatIndex] ?? 0
      const nextScore = (scores.get(entryId) ?? 0) + delta
      scores.set(entryId, nextScore)

      if (delta > 0) {
        lastWinAt.set(entryId, handIso)
        if (
          targetPoints > 0 &&
          nextScore >= targetPoints &&
          !reachedTargetAt.get(entryId)
        ) {
          reachedTargetAt.set(entryId, handIso)
        }
      }
    }

    if (hand.winnerEntryId && scores.has(hand.winnerEntryId)) {
      const cum = scores.get(hand.winnerEntryId) ?? 0
      winEvents.push({
        handId: hand.id,
        handNumber: hand.handNumber,
        winnerEntryId: hand.winnerEntryId,
        winMethod: hand.winMethod,
        points: hand.points,
        cumulativeScore: cum,
        reachedTarget: targetPoints > 0 && cum >= targetPoints,
        createdAt: handIso,
      })
    }
  }

  return {
    scores,
    reachedTargetAt,
    lastWinAt,
    winEvents,
  }
}

/**
 * Ranks seated players in Jade Chicken (or fastest-to-target KO):
 * 1. Players who reached `targetPoints` rank ahead of those who haven't,
 *    ordered by earliest `reachedTargetAt` (fastest time wins!).
 * 2. Remaining players rank by highest `score`, then earliest `lastWinAt`.
 */
export function rankByFastestTarget(
  seatEntryIds: (string | null)[],
  analysis: ReturnType<typeof analyzeTableHands>,
): RankedSeatResult[] {
  const activeIds = seatEntryIds.filter((id): id is string => Boolean(id))

  const sorted = [...activeIds].sort((a, b) => {
    const ra = analysis.reachedTargetAt.get(a) ?? null
    const rb = analysis.reachedTargetAt.get(b) ?? null

    if (ra && rb) {
      const diff = new Date(ra).getTime() - new Date(rb).getTime()
      if (diff !== 0) return diff
    } else if (ra && !rb) {
      return -1
    } else if (!ra && rb) {
      return 1
    }

    const scoreDiff =
      (analysis.scores.get(b) ?? 0) - (analysis.scores.get(a) ?? 0)
    if (scoreDiff !== 0) return scoreDiff

    const la = analysis.lastWinAt.get(a) ?? null
    const lb = analysis.lastWinAt.get(b) ?? null
    if (la && lb) {
      const diff = new Date(la).getTime() - new Date(lb).getTime()
      if (diff !== 0) return diff
    } else if (la && !lb) {
      return -1
    } else if (!la && lb) {
      return 1
    }

    return a.localeCompare(b)
  })

  return sorted.map((entryId, index) => ({
    entryId,
    score: analysis.scores.get(entryId) ?? 0,
    reachedTargetAt: analysis.reachedTargetAt.get(entryId) ?? null,
    lastWinAt: analysis.lastWinAt.get(entryId) ?? null,
    place: index + 1,
  }))
}

/**
 * Computes the exact pas-4 advancing entry IDs across all tables in a Revival round:
 * picks #1 from each table, then fills remaining slots up to 4 by best place (#2s),
 * earliest target/score timestamp, and highest score.
 */
export function computeRevivalAdvancingSet(
  tables: { id: string; seatEntryIds: (string | null)[] }[],
  hands: Parameters<typeof analyzeTableHands>[0],
  targetPoints = JADE_CHICKEN_REVIVAL_TARGET,
  slots = 4,
): Set<string> {
  const tableWinners: string[] = []
  const runnersUp: {
    entryId: string
    place: number
    score: number
    reachedTargetAt: string | null
    lastWinAt: string | null
  }[] = []

  for (const table of tables) {
    const analysis = analyzeTableHands(
      hands,
      table.id,
      table.seatEntryIds,
      targetPoints,
    )
    const ranked = rankByFastestTarget(table.seatEntryIds, analysis)
    if (ranked[0]) tableWinners.push(ranked[0].entryId)
    for (let i = 1; i < ranked.length; i++) {
      const r = ranked[i]!
      runnersUp.push({
        entryId: r.entryId,
        place: i + 1,
        score: r.score,
        reachedTargetAt: r.reachedTargetAt,
        lastWinAt: r.lastWinAt,
      })
    }
  }

  runnersUp.sort((a, b) => {
    if (a.place !== b.place) return a.place - b.place
    if (a.reachedTargetAt && b.reachedTargetAt) {
      const diff =
        new Date(a.reachedTargetAt).getTime() -
        new Date(b.reachedTargetAt).getTime()
      if (diff !== 0) return diff
    } else if (a.reachedTargetAt) return -1
    else if (b.reachedTargetAt) return 1

    if (b.score !== a.score) return b.score - a.score

    if (a.lastWinAt && b.lastWinAt) {
      const diff =
        new Date(a.lastWinAt).getTime() - new Date(b.lastWinAt).getTime()
      if (diff !== 0) return diff
    } else if (a.lastWinAt) return -1
    else if (b.lastWinAt) return 1

    return a.entryId.localeCompare(b.entryId)
  })

  const needed = Math.max(0, slots - tableWinners.length)
  return new Set([
    ...tableWinners,
    ...runnersUp.slice(0, needed).map((r) => r.entryId),
  ])
}
