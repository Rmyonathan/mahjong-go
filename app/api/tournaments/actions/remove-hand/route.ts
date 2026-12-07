import { NextResponse } from "next/server"

import { getSessionUser } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { seatedEntryIds } from "@/lib/tournaments/round-table-scores"
import { canLogTournamentHands } from "@/lib/tournaments/staff"
import { resolveTournamentStaff } from "@/lib/tournaments/staff-ids"

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Login required" }, { status: 401 })
  }

  const body = (await request.json().catch(() => ({}))) as {
    tournamentId?: string
    handId?: string
  }
  const tournamentId = body.tournamentId?.trim()
  const handId = body.handId?.trim()
  if (!tournamentId || !handId) {
    return NextResponse.json(
      { error: "tournamentId and handId required" },
      { status: 400 },
    )
  }

  const tournament = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    include: { staff: { select: { userId: true, role: true } } },
  })
  if (!tournament) {
    return NextResponse.json({ error: "Tournament not found" }, { status: 404 })
  }
  if (tournament.status === "COMPLETED") {
    return NextResponse.json(
      { error: "Tournament is already completed" },
      { status: 400 },
    )
  }

  const staff = resolveTournamentStaff({
    panitiaUserId: tournament.panitiaUserId,
    wasitUserId: tournament.wasitUserId,
    staff: tournament.staff,
  })
  if (
    !canLogTournamentHands(user.id, user.role, {
      createdById: tournament.createdById,
      panitiaUserIds: staff.panitiaUserIds,
      wasitUserIds: staff.wasitUserIds,
    })
  ) {
    return NextResponse.json(
      { error: "Panitia, wasit, or admin only" },
      { status: 403 },
    )
  }

  const hand = await prisma.tournamentHand.findFirst({
    where: { id: handId, tournamentId },
    include: {
      table: {
        include: {
          liveSession: {
            include: {
              seats: { orderBy: { seatOrder: "asc" } },
              hands: { orderBy: { handNumber: "asc" } },
            },
          },
        },
      },
    },
  })
  if (!hand) {
    return NextResponse.json({ error: "Hand not found" }, { status: 404 })
  }
  if (hand.table.status === "FINISHED") {
    return NextResponse.json(
      { error: "Reopen the table before removing a hand" },
      { status: 400 },
    )
  }

  let deltas: number[] = []
  try {
    const parsed = JSON.parse(hand.deltasJson) as unknown
    deltas = Array.isArray(parsed) ? parsed.map((v) => Number(v) || 0) : []
  } catch {
    deltas = []
  }

  const seatIds = seatedEntryIds(hand.table)

  await prisma.$transaction(async (tx) => {
    for (let i = 0; i < seatIds.length; i++) {
      const entryId = seatIds[i]
      const delta = deltas[i] ?? 0
      if (entryId && delta !== 0) {
        await tx.tournamentEntry.update({
          where: { id: entryId },
          data: { score: { decrement: delta } },
        })
      }
    }

    await tx.tournamentHand.delete({ where: { id: hand.id } })

    const remainingT = await tx.tournamentHand.findMany({
      where: { tableId: hand.tableId },
      orderBy: { handNumber: "asc" },
      select: { id: true, handNumber: true },
    })
    for (let i = 0; i < remainingT.length; i++) {
      const row = remainingT[i]!
      if (row.handNumber !== i + 1) {
        await tx.tournamentHand.update({
          where: { id: row.id },
          data: { handNumber: i + 1 },
        })
      }
    }

    // Also sync linked live GameSession if present
    const liveSession = hand.table.liveSession
    if (liveSession) {
      const sessionHand = liveSession.hands.find(
        (h) => h.handNumber === hand.handNumber,
      )
      if (sessionHand) {
        const sDeltasRaw = sessionHand.deltasJson as
          | number[]
          | Record<string, number>
        const sDeltas = Array.isArray(sDeltasRaw)
          ? sDeltasRaw
          : liveSession.seats.map((s) => Number(sDeltasRaw[s.id] ?? 0))

        for (let i = 0; i < liveSession.seats.length; i++) {
          const seat = liveSession.seats[i]!
          const sDelta = Number(sDeltas[i] ?? 0)
          const won = sessionHand.winnerSeatId === seat.id
          const dealt =
            sessionHand.winMethod === "DISCARD" &&
            sessionHand.dealtInSeatId === seat.id
          await tx.sessionSeat.update({
            where: { id: seat.id },
            data: {
              netPoints: { decrement: sDelta },
              wins: won && seat.wins > 0 ? { decrement: 1 } : undefined,
              selfDraws:
                won &&
                sessionHand.winMethod === "SELF_DRAW" &&
                seat.selfDraws > 0
                  ? { decrement: 1 }
                  : undefined,
              dealtInCount:
                dealt && seat.dealtInCount > 0 ? { decrement: 1 } : undefined,
            },
          })
        }

        await tx.handRecord.delete({ where: { id: sessionHand.id } })
        const remainingS = liveSession.hands.filter(
          (h) => h.id !== sessionHand.id,
        )
        for (let i = 0; i < remainingS.length; i++) {
          const row = remainingS[i]!
          if (row.handNumber !== i + 1) {
            await tx.handRecord.update({
              where: { id: row.id },
              data: { handNumber: i + 1 },
            })
          }
        }
      }
    }
  })

  return NextResponse.json({ removed: true, handId: hand.id })
}
