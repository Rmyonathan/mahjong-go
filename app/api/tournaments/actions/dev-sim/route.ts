import { NextResponse } from "next/server"

import { getSessionUser } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { computePayoutDeltas } from "@/lib/session/live-demo"
import { finishGameSession } from "@/lib/session/service"
import { advanceTournamentRound } from "@/lib/tournaments/advance-round"
import {
  executeTableRoll,
  rollEligibleEntries,
} from "@/lib/tournaments/execute-table-roll"
import { logTournamentHandViaSession } from "@/lib/tournaments/log-hand-via-session"
import { seatedEntryIds } from "@/lib/tournaments/round-table-scores"
import { canAdministerTournament } from "@/lib/tournaments/staff"
import { resolveTournamentStaff } from "@/lib/tournaments/staff-ids"
import { isKnockoutTournamentFormat } from "@/lib/tournaments/types"

function buildSimHandsForSeatCount(seatCount: number) {
  const count = Math.max(2, Math.min(4, seatCount))
  const fanPool = [4, 3, 5, 2]
  const comboPool = [
    [{ label: "All Chows", fan: 2 }, { label: "Red Dragon", fan: 2 }],
    [{ label: "Half Flush", fan: 3 }],
    [{ label: "All Pungs", fan: 3 }, { label: "Seat Wind", fan: 2 }],
    [{ label: "All Chows", fan: 2 }],
  ]
  return [0, 1, 2, 3].map((idx) => {
    const winnerSeatIndex = idx % count
    const method = idx % 2 === 1 ? ("self-draw" as const) : ("discard" as const)
    const dealtBySeatIndex =
      method === "discard" ? (winnerSeatIndex + 1) % count : null
    const totalFan = fanPool[idx % fanPool.length]!
    const deltas = computePayoutDeltas({
      seatCount: count,
      winnerSeatIndex,
      method,
      dealtBySeatIndex,
      totalFan,
    })
    const points = Math.max(...deltas, 0)
    return {
      winnerSeatIndex,
      method,
      dealtBySeatIndex,
      points,
      combos: comboPool[idx % comboPool.length]!,
      tileIds: [] as string[],
      winningTileId: "",
      deltas,
      demoHandId: `dev-sim-${idx}`,
    }
  })
}

export async function POST(request: Request) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "Not available in production" }, { status: 404 })
  }

  const user = await getSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Login required" }, { status: 401 })
  }

  const body = (await request.json().catch(() => ({}))) as {
    tournamentId?: string
    action?: "fill_players" | "run_sim"
    targetCount?: number
  }
  const tournamentId = body.tournamentId?.trim()
  if (!tournamentId) {
    return NextResponse.json({ error: "tournamentId required" }, { status: 400 })
  }

  const initial = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    include: {
      entries: true,
      tables: true,
      staff: { select: { userId: true, role: true } },
    },
  })
  if (!initial) {
    return NextResponse.json({ error: "Tournament not found" }, { status: 404 })
  }

  const staff = resolveTournamentStaff({
    panitiaUserId: initial.panitiaUserId,
    wasitUserId: initial.wasitUserId,
    staff: initial.staff,
  })
  if (
    !canAdministerTournament(
      user.id,
      user.role,
      initial.createdById,
      staff.panitiaUserIds,
    )
  ) {
    return NextResponse.json({ error: "Admin or creator only" }, { status: 403 })
  }

  if (body.action === "fill_players") {
    const goal = Math.min(
      initial.maxPlayers,
      Math.max(2, Number(body.targetCount ?? 48) || 48),
    )
    const needed = Math.max(0, goal - initial.entries.length)
    if (needed === 0) {
      return NextResponse.json({ ok: true, added: 0, total: initial.entries.length })
    }

    const existingUserIds = new Set(
      initial.entries.map((e) => e.userId).filter((id): id is string => Boolean(id)),
    )
    const availableUsers = await prisma.user.findMany({
      where: {
        id: { notIn: [...existingUserIds] },
      },
      select: { id: true, name: true },
      take: needed,
    })

    const toCreate: Array<{
      tournamentId: string
      userId: string | null
      playerName: string
      status: "REGISTERED"
    }> = []

    for (const u of availableUsers) {
      toCreate.push({
        tournamentId,
        userId: u.id,
        playerName: u.name,
        status: "REGISTERED",
      })
    }

    let guestIdx = initial.entries.length + toCreate.length + 1
    while (toCreate.length < needed) {
      toCreate.push({
        tournamentId,
        userId: null,
        playerName: `Sim Member #${guestIdx}`,
        status: "REGISTERED",
      })
      guestIdx += 1
    }

    await prisma.tournamentEntry.createMany({ data: toCreate })
    return NextResponse.json({
      ok: true,
      added: toCreate.length,
      total: initial.entries.length + toCreate.length,
    })
  }

  if (initial.status === "COMPLETED") {
    return NextResponse.json(
      { error: "Tournament is already completed" },
      { status: 400 },
    )
  }

  const isKnockout = isKnockoutTournamentFormat(initial.format)
  if (!isKnockout) {
    return NextResponse.json(
      { error: "Dev KO sim only runs on Knockout / Hybrid KO tournaments" },
      { status: 400 },
    )
  }

  const eligible = rollEligibleEntries(
    initial.entries,
    true,
    initial.currentRound,
  )
  if (eligible.length < 2) {
    return NextResponse.json(
      { error: "Need at least 2 registered players to run KO sim" },
      { status: 400 },
    )
  }

  try {
    // Roll initial round tables if none exist yet
    const hasCurrentRoundTables = initial.tables.some(
      (t) => t.roundNumber === initial.currentRound,
    )
    if (!hasCurrentRoundTables) {
      await prisma.$transaction((tx) =>
        executeTableRoll(tx, {
          tournamentId,
          tournamentStatus: initial.status,
          targetRound: initial.currentRound,
          avoidFromRound: Math.max(1, initial.currentRound - 1),
          isKnockout: true,
          existingTables: initial.tables,
          eligible,
          allowReplaceEmptyRound: true,
        }),
      )
    }

    let roundsSimulated = 0
    for (let guard = 0; guard < 10; guard++) {
      const current = await prisma.tournament.findUnique({
        where: { id: tournamentId },
        include: { tables: true },
      })
      if (!current || current.status === "COMPLETED") break

      const roundTables = current.tables.filter(
        (t) => t.roundNumber === current.currentRound && t.status !== "FINISHED",
      )
      if (roundTables.length === 0) break

      for (const table of roundTables) {
        const seats = seatedEntryIds(table)
        const hands = buildSimHandsForSeatCount(seats.length)
        let sessionId: string | null = null
        for (const hand of hands) {
          const res = await logTournamentHandViaSession({
            tournamentId,
            tableId: table.id,
            captainUserId: user.id,
            hand,
          })
          sessionId = res.sessionId
        }
        if (sessionId) {
          await finishGameSession(sessionId)
        }
      }

      const advanceRes = await advanceTournamentRound(
        tournamentId,
        current.currentRound,
        { force: true },
      )
      roundsSimulated += 1
      if (advanceRes.final) break

      // If Round 1 paused for Revival in JADE_CHICKEN, auto-revive 16 eliminated
      // players and roll the dedicated Revival Round before Top 16!
      if (advanceRes.rolledTables === 0) {
        if (
          initial.format === "JADE_CHICKEN" &&
          initial.revivalEnabled &&
          current.currentRound === 1
        ) {
          const eliminated = await prisma.tournamentEntry.findMany({
            where: {
              tournamentId,
              status: "ELIMINATED",
              revivalsUsed: { lt: initial.maxRevivalsPerPlayer },
            },
            take: 16,
          })
          if (eliminated.length >= 2) {
            await prisma.tournamentEntry.updateMany({
              where: { id: { in: eliminated.map((e) => e.id) } },
              data: {
                status: "REVIVED",
                revivalsUsed: { increment: 1 },
                eliminatedRound: null,
              },
            })
            const latestTables = await prisma.tournamentTable.findMany({
              where: { tournamentId },
            })
            await prisma.$transaction((tx) =>
              executeTableRoll(tx, {
                tournamentId,
                tournamentStatus: "LIVE",
                targetRound: advanceRes.nextRound,
                avoidFromRound: current.currentRound,
                isKnockout: true,
                existingTables: latestTables,
                eligible: eliminated,
                allowReplaceEmptyRound: true,
                revivalOnly: true,
              }),
            )
            continue
          }
        }
        break
      }
    }

    return NextResponse.json({
      ok: true,
      roundsSimulated,
      playersCount: eligible.length,
    })
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not run KO simulation"
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
