import { prisma } from "@/lib/db"
import {
  executeTableRoll,
  koSurvivorEntries,
} from "@/lib/tournaments/execute-table-roll"
import { isFinalKoRound } from "@/lib/tournaments/ko-finals"
import { isKnockoutTournamentFormat } from "@/lib/tournaments/types"
import {
  analyzeTableHands,
  getJadeChickenRoundTarget,
  rankByFastestTarget,
} from "@/lib/tournaments/jade-chicken-ranking"
import {
  rankSeatedByRoundScore,
  roundTableScores,
  seatedEntryIds,
} from "@/lib/tournaments/round-table-scores"

function shouldRollNextKoRound(
  survivorCount: number,
  advancePerTable: number,
) {
  if (survivorCount < 2) return false
  if (survivorCount <= 4) return survivorCount > advancePerTable
  return true
}

export async function advanceTournamentRound(
  tournamentId: string,
  requestedRound?: number,
  options?: { force?: boolean },
) {
  const tournament = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    include: {
      tables: {
        include: {
          liveSession: { select: { id: true, status: true } },
        },
      },
      entries: true,
      hands: true,
    },
  })
  if (!tournament) {
    throw new Error("Tournament not found")
  }

  const roundNumber = requestedRound ?? tournament.currentRound
  const advancePerTable = Math.min(
    2,
    Math.max(1, tournament.koAdvancePerTable ?? 1),
  )
  const roundTables = tournament.tables.filter(
    (table) => table.roundNumber === roundNumber,
  )
  if (roundTables.length === 0) {
    throw new Error("No tables in that round")
  }

  if (!options?.force) {
    const openTables = roundTables
      .filter(
        (table) =>
          table.status !== "FINISHED" || table.liveSession?.status === "LIVE",
      )
      .sort((a, b) => a.tableNumber - b.tableNumber)
    if (openTables.length > 0) {
      const nums = openTables.map((t) => `Table ${t.tableNumber}`).join(", ")
      throw new Error(
        `Close all tables before advancing to the next round (still open: ${nums})`,
      )
    }
  }

  const isKnockout = isKnockoutTournamentFormat(tournament.format)
  const isJadeChicken = tournament.format === "JADE_CHICKEN"
  const koTables = roundTables.filter((table) => table.isKnockoutMatch)
  const eliminated: string[] = []
  const advanced: string[] = []
  const podium: {
    entryId: string
    playerName: string
    place: number
    score: number
    reachedTargetAt: string | null
    lastWinAt: string | null
  }[] = []
  const roundSummaryTables: {
    tableNumber: number
    standings: {
      entryId: string
      playerName: string
      place: number
      score: number
      reachedTargetAt: string | null
      advancing: boolean
    }[]
  }[] = []

  const entryCount = tournament.entries.length
  const nextRound = roundNumber + 1
  let rolledTables: unknown[] = []
  let closedFinal = false

  const entryById = new Map(tournament.entries.map((e) => [e.id, e]))
  const seatedAll = koTables.flatMap((t) => seatedEntryIds(t))
  const isRevivalRound =
    seatedAll.length > 0 &&
    seatedAll.every((id) => entryById.get(id)?.status === "REVIVED")
  const waitingRegistered = tournament.entries.filter(
    (e) => e.status === "REGISTERED",
  )
  const everRevivedExists = tournament.entries.some(
    (e) => e.revivalsUsed > 0 || e.status === "REVIVED",
  )

  const singleTablePlayerCount =
    koTables.length === 1
      ? seatedEntryIds(koTables[0]!).filter(Boolean).length
      : 0
  const isFinal =
    isKnockout &&
    !isRevivalRound &&
    (isJadeChicken
      ? (roundNumber >= 3 && waitingRegistered.length === 0) ||
        (roundNumber === 1 &&
          waitingRegistered.length === 0 &&
          entryCount <= 16 &&
          koTables.length > 0 &&
          koTables.length <= 4) ||
        (roundNumber === 2 &&
          waitingRegistered.length === 0 &&
          (!tournament.revivalEnabled || everRevivedExists) &&
          koTables.length > 0 &&
          koTables.length <= 4) ||
        (koTables.length === 1 &&
          singleTablePlayerCount <= 4 &&
          waitingRegistered.length === 0 &&
          (!tournament.revivalEnabled || everRevivedExists))
      : isFinalKoRound(
          roundNumber,
          koTables.length,
          entryCount,
          advancePerTable,
        ) ||
        (koTables.length === 1 &&
          singleTablePlayerCount >= 2 &&
          singleTablePlayerCount <= 4 &&
          (roundNumber > 1 || entryCount <= 4)))

  const targetPoints = isJadeChicken
    ? getJadeChickenRoundTarget({ isFinal, isRevival: isRevivalRound })
    : 0

  await prisma.$transaction(async (tx) => {
    for (const table of roundTables) {
      await tx.tournamentTable.update({
        where: { id: table.id },
        data: { status: "FINISHED" },
      })
    }

    if (isFinal && koTables.length >= 1) {
      const allFinalResults: {
        entryId: string
        playerName: string
        tableNumber: number
        tablePlace: number
        score: number
        reachedTargetAt: string | null
        lastWinAt: string | null
      }[] = []

      for (const table of [...koTables].sort(
        (a, b) => a.tableNumber - b.tableNumber,
      )) {
        const seatIds = seatedEntryIds(table)
        const analysis = analyzeTableHands(
          tournament.hands,
          table.id,
          seatIds,
          targetPoints,
        )
        const rankedResults = isJadeChicken
          ? rankByFastestTarget(seatIds, analysis)
          : rankSeatedByRoundScore(
              seatIds,
              roundTableScores(tournament.hands, table.id, seatIds),
            ).map((entryId, i) => ({
              entryId,
              score: analysis.scores.get(entryId) ?? 0,
              reachedTargetAt: analysis.reachedTargetAt.get(entryId) ?? null,
              lastWinAt: analysis.lastWinAt.get(entryId) ?? null,
              place: i + 1,
            }))

        roundSummaryTables.push({
          tableNumber: table.tableNumber,
          standings: rankedResults.map((res, idx) => ({
            entryId: res.entryId,
            playerName: entryById.get(res.entryId)?.playerName ?? "Player",
            place: idx + 1,
            score: res.score,
            reachedTargetAt: res.reachedTargetAt,
            advancing: idx === 0,
          })),
        })

        for (const res of rankedResults) {
          allFinalResults.push({
            entryId: res.entryId,
            playerName: entryById.get(res.entryId)?.playerName ?? "Player",
            tableNumber: table.tableNumber,
            tablePlace: res.place,
            score: res.score,
            reachedTargetAt: res.reachedTargetAt,
            lastWinAt: res.lastWinAt,
          })
        }
      }

      // Overall Final ranking across all Final tables: fastest to reach target (6 HU) wins!
      allFinalResults.sort((a, b) => {
        if (a.reachedTargetAt && b.reachedTargetAt) {
          const diff =
            new Date(a.reachedTargetAt).getTime() -
            new Date(b.reachedTargetAt).getTime()
          if (diff !== 0) return diff
        } else if (a.reachedTargetAt && !b.reachedTargetAt) {
          return -1
        } else if (!a.reachedTargetAt && b.reachedTargetAt) {
          return 1
        }
        if (b.score !== a.score) return b.score - a.score
        if (a.lastWinAt && b.lastWinAt) {
          const diff =
            new Date(a.lastWinAt).getTime() - new Date(b.lastWinAt).getTime()
          if (diff !== 0) return diff
        } else if (a.lastWinAt) {
          return -1
        } else if (b.lastWinAt) {
          return 1
        }
        return a.tablePlace - b.tablePlace || a.tableNumber - b.tableNumber
      })

      for (let index = 0; index < allFinalResults.length; index++) {
        const res = allFinalResults[index]!
        const place = index + 1
        if (place <= 4) {
          podium.push({
            entryId: res.entryId,
            playerName: res.playerName,
            place,
            score: res.score,
            reachedTargetAt: res.reachedTargetAt,
            lastWinAt: res.lastWinAt,
          })
        }

        if (place === 1) {
          advanced.push(res.entryId)
          await tx.tournamentEntry.update({
            where: { id: res.entryId },
            data: {
              status: "CHAMPION",
              finishPlace: 1,
              eliminatedRound: null,
              score: res.score,
            },
          })
        } else if (place <= 4) {
          advanced.push(res.entryId)
          await tx.tournamentEntry.update({
            where: { id: res.entryId },
            data: {
              status: "ELIMINATED",
              finishPlace: place,
              eliminatedRound: roundNumber,
              score: res.score,
            },
          })
        } else {
          eliminated.push(res.entryId)
          await tx.tournamentEntry.update({
            where: { id: res.entryId },
            data: {
              status: "ELIMINATED",
              finishPlace: place,
              eliminatedRound: roundNumber,
              score: res.score,
            },
          })
        }
      }

      await tx.tournament.update({
        where: { id: tournamentId },
        data: { status: "COMPLETED", currentRound: roundNumber },
      })
      closedFinal = true
    } else if (isRevivalRound) {
      // Revival round: pick #1 from each revival table, then fill remaining spots
      // up to exactly 4 (pas 4) by best runner-up scores across all revival tables.
      const REVIVAL_SLOTS = 4
      const tableWinners: string[] = []
      const runnersUp: {
        entryId: string
        place: number
        score: number
        reachedTargetAt: string | null
        lastWinAt: string | null
      }[] = []
      const perTableAnalysis = new Map<
        number,
        {
          entryId: string
          playerName: string
          place: number
          score: number
          reachedTargetAt: string | null
        }[]
      >()

      for (const table of koTables) {
        const seatIds = seatedEntryIds(table)
        const analysis = analyzeTableHands(
          tournament.hands,
          table.id,
          seatIds,
          targetPoints,
        )
        const rankedResults = isJadeChicken
          ? rankByFastestTarget(seatIds, analysis)
          : rankSeatedByRoundScore(
              seatIds,
              roundTableScores(tournament.hands, table.id, seatIds),
            ).map((entryId, i) => ({
              entryId,
              score: analysis.scores.get(entryId) ?? 0,
              reachedTargetAt: analysis.reachedTargetAt.get(entryId) ?? null,
              lastWinAt: analysis.lastWinAt.get(entryId) ?? null,
              place: i + 1,
            }))

        if (rankedResults[0]) tableWinners.push(rankedResults[0].entryId)
        for (let i = 1; i < rankedResults.length; i++) {
          const res = rankedResults[i]!
          runnersUp.push({
            entryId: res.entryId,
            place: i + 1,
            score: res.score,
            reachedTargetAt: res.reachedTargetAt,
            lastWinAt: res.lastWinAt,
          })
        }
        perTableAnalysis.set(
          table.tableNumber,
          rankedResults.map((res, idx) => ({
            entryId: res.entryId,
            playerName: entryById.get(res.entryId)?.playerName ?? "Player",
            place: idx + 1,
            score: res.score,
            reachedTargetAt: res.reachedTargetAt,
          })),
        )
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
      const needed = Math.max(0, REVIVAL_SLOTS - tableWinners.length)
      const extraWinners = runnersUp.slice(0, needed).map((r) => r.entryId)
      const revivalAdvanceSet = new Set([...tableWinners, ...extraWinners])

      for (const [tableNumber, rows] of [...perTableAnalysis.entries()].sort(
        (a, b) => a[0] - b[0],
      )) {
        roundSummaryTables.push({
          tableNumber,
          standings: rows.map((r) => ({
            ...r,
            advancing: revivalAdvanceSet.has(r.entryId),
          })),
        })
      }

      for (const entryId of seatedAll) {
        if (revivalAdvanceSet.has(entryId)) {
          advanced.push(entryId)
          await tx.tournamentEntry.update({
            where: { id: entryId },
            data: {
              status: "ACTIVE",
              eliminatedRound: null,
              score: 0,
              finishPlace: null,
            },
          })
        } else {
          eliminated.push(entryId)
          await tx.tournamentEntry.update({
            where: { id: entryId },
            data: {
              status: "ELIMINATED",
              eliminatedRound: roundNumber,
              finishPlace: null,
            },
          })
        }
      }
    } else {
      for (const table of [...koTables].sort(
        (a, b) => a.tableNumber - b.tableNumber,
      )) {
        const seatIds = seatedEntryIds(table)
        const analysis = analyzeTableHands(
          tournament.hands,
          table.id,
          seatIds,
          targetPoints,
        )
        const rankedResults = isJadeChicken
          ? rankByFastestTarget(seatIds, analysis)
          : rankSeatedByRoundScore(
              seatIds,
              roundTableScores(tournament.hands, table.id, seatIds),
            ).map((entryId, i) => ({
              entryId,
              score: analysis.scores.get(entryId) ?? 0,
              reachedTargetAt: analysis.reachedTargetAt.get(entryId) ?? null,
              lastWinAt: analysis.lastWinAt.get(entryId) ?? null,
              place: i + 1,
            }))
        const winners = rankedResults.slice(0, advancePerTable)
        const losers = rankedResults.slice(advancePerTable)
        const winnerSet = new Set(winners.map((w) => w.entryId))

        roundSummaryTables.push({
          tableNumber: table.tableNumber,
          standings: rankedResults.map((res, idx) => ({
            entryId: res.entryId,
            playerName: entryById.get(res.entryId)?.playerName ?? "Player",
            place: idx + 1,
            score: res.score,
            reachedTargetAt: res.reachedTargetAt,
            advancing: winnerSet.has(res.entryId),
          })),
        })

        for (const res of winners) {
          advanced.push(res.entryId)
          await tx.tournamentEntry.update({
            where: { id: res.entryId },
            data: {
              status: "ACTIVE",
              eliminatedRound: null,
              score: 0,
              finishPlace: null,
            },
          })
        }
        for (const res of losers) {
          eliminated.push(res.entryId)
          await tx.tournamentEntry.update({
            where: { id: res.entryId },
            data: {
              status: "ELIMINATED",
              eliminatedRound: roundNumber,
              finishPlace: null,
            },
          })
        }
      }
    }

    if (closedFinal) {
      return
    }

    if (isKnockout && koTables.length > 0) {
      await tx.tournament.update({
        where: { id: tournamentId },
        data: { currentRound: nextRound },
      })

      const freshEntries = await tx.tournamentEntry.findMany({
        where: { tournamentId },
      })
      const survivors = koSurvivorEntries(freshEntries)

      const pauseForGroupB =
        isJadeChicken && roundNumber === 1 && waitingRegistered.length >= 2

      const pauseForRevival =
        isJadeChicken &&
        tournament.revivalEnabled &&
        !isRevivalRound &&
        !pauseForGroupB &&
        !everRevivedExists &&
        (roundNumber === 1 || roundNumber === 2)

      if (
        !pauseForGroupB &&
        !pauseForRevival &&
        shouldRollNextKoRound(survivors.length, advancePerTable)
      ) {
        rolledTables = await executeTableRoll(tx, {
          tournamentId,
          tournamentStatus: tournament.status,
          targetRound: nextRound,
          avoidFromRound: roundNumber,
          isKnockout: true,
          existingTables: tournament.tables,
          eligible: survivors,
          allowReplaceEmptyRound: false,
          format: tournament.format,
        })
      }
    } else {
      await tx.tournament.update({
        where: { id: tournamentId },
        data: { currentRound: nextRound },
      })
    }
  })

  return {
    roundNumber,
    nextRound: closedFinal ? roundNumber : nextRound,
    advancePerTable,
    advanced,
    eliminated,
    rolledTables: rolledTables.length,
    final: closedFinal,
    isRevivalRound,
    targetPoints,
    podium,
    roundSummary: {
      roundNumber,
      isFinal: closedFinal,
      isRevivalRound,
      targetPoints,
      tables: roundSummaryTables,
    },
  }
}
