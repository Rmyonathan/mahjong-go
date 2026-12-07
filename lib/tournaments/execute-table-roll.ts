import type {
  Prisma,
  TournamentEntry,
  TournamentFormat,
  TournamentStatus,
  TournamentTable,
} from "@prisma/client"

import {
  buildSeatingPlan,
  previousTableGroups,
  ROLL_ELIGIBLE_STATUSES,
  tableSeatFields,
} from "@/lib/tournaments/table-roll"

export type RollEligibleEntry = Pick<
  TournamentEntry,
  "id" | "playerName" | "status" | "score"
>

export async function executeTableRoll(
  tx: Prisma.TransactionClient,
  input: {
    tournamentId: string
    tournamentStatus: TournamentStatus
    targetRound: number
    avoidFromRound: number
    isKnockout: boolean
    existingTables: Pick<
      TournamentTable,
      | "roundNumber"
      | "seat1EntryId"
      | "seat2EntryId"
      | "seat3EntryId"
      | "seat4EntryId"
    >[]
    eligible: RollEligibleEntry[]
    finishRoundNumber?: number
    allowReplaceEmptyRound: boolean
    revivalOnly?: boolean
    format?: TournamentFormat
  },
) {
  const {
    tournamentId,
    tournamentStatus,
    targetRound,
    avoidFromRound,
    isKnockout,
    existingTables,
    eligible,
    finishRoundNumber,
    allowReplaceEmptyRound,
    revivalOnly,
    format,
  } = input

  if (eligible.length < 2) {
    throw new Error(
      "Need at least 2 eligible players to roll tables",
    )
  }

  // For Jade Chicken Round 1 with >= 8 registered players, split into two halves:
  // Group A plays Round 1; the remaining REGISTERED players wait for Round 2 (Group B).
  let roundPool = eligible
  if (
    format === "JADE_CHICKEN" &&
    !revivalOnly &&
    targetRound === 1 &&
    eligible.length >= 8 &&
    eligible.every((e) => e.status === "REGISTERED")
  ) {
    const halfTables = Math.max(1, Math.round(eligible.length / 8))
    const groupACount = Math.min(eligible.length - 4, halfTables * 4)
    if (groupACount >= 4) {
      const shuffled = [...eligible]
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!]
      }
      roundPool = shuffled.slice(0, groupACount)
    }
  }

  if (finishRoundNumber != null) {
    await tx.tournamentTable.updateMany({
      where: {
        tournamentId,
        roundNumber: finishRoundNumber,
        status: { in: ["LIVE", "WAITING"] },
      },
      data: { status: "FINISHED" },
    })
  }

  const existingTarget = existingTables.filter(
    (table) => table.roundNumber === targetRound,
  )
  if (existingTarget.length > 0) {
    if (!allowReplaceEmptyRound) {
      throw new Error(
        `Round ${targetRound} already has tables — close the KO round instead of rolling twice`,
      )
    }
    const handsOnRound = await tx.tournamentHand.count({
      where: { tournamentId, roundNumber: targetRound },
    })
    if (handsOnRound > 0) {
      throw new Error("Cannot re-roll — hands already logged this round")
    }
    await tx.tournamentTable.deleteMany({
      where: { tournamentId, roundNumber: targetRound },
    })
  }

  const avoid = previousTableGroups(existingTables, avoidFromRound)
  const plan = buildSeatingPlan(roundPool, avoid)

  const created = []
  let tableNumber = 1
  for (const group of plan) {
    const [s1, s2, s3, s4] = tableSeatFields(group)
    const table = await tx.tournamentTable.create({
      data: {
        tournamentId,
        roundNumber: targetRound,
        tableNumber,
        isKnockoutMatch: Boolean(isKnockout),
        status: "LIVE",
        seat1EntryId: s1,
        seat2EntryId: s2,
        seat3EntryId: s3,
        seat4EntryId: s4,
      },
    })
    created.push(table)
    tableNumber++
  }

  if (!revivalOnly) {
    await tx.tournamentEntry.updateMany({
      where: {
        id: { in: roundPool.map((entry) => entry.id) },
        status: "REGISTERED",
      },
      data: { status: "ACTIVE" },
    })
  }

  await tx.tournament.update({
    where: { id: tournamentId },
    data: {
      currentRound: targetRound,
      status: tournamentStatus === "REGISTRATION" ? "LIVE" : tournamentStatus,
    },
  })

  return created
}

/** Active KO survivors (excludes REVIVED so revived players play their own Revival round first). */
export function koSurvivorEntries(entries: TournamentEntry[]) {
  return entries.filter(
    (entry) =>
      entry.status === "ACTIVE" ||
      entry.status === "CHAMPION",
  )
}

export function rollEligibleEntries(
  entries: TournamentEntry[],
  isKnockout: boolean,
  targetRound: number,
  format?: TournamentFormat,
) {
  if (format === "JADE_CHICKEN" && targetRound === 2) {
    const waitingGroupB = entries.filter((e) => e.status === "REGISTERED")
    if (waitingGroupB.length >= 2) {
      return waitingGroupB
    }
  }
  if (isKnockout && targetRound > 1) {
    const survivors = koSurvivorEntries(entries)
    if (survivors.length < 2) {
      throw new Error(
        "Close KO round first — survivors advance before the next seating",
      )
    }
    return survivors
  }
  return entries.filter((entry) =>
    (ROLL_ELIGIBLE_STATUSES as readonly string[]).includes(entry.status),
  )
}