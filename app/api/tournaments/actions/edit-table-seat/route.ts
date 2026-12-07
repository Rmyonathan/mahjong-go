import { NextResponse } from "next/server"

import { getSessionUser } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { canAdministerTournament } from "@/lib/tournaments/staff"
import { resolveTournamentStaff } from "@/lib/tournaments/staff-ids"

const SEAT_FIELD = [
  "seat1EntryId",
  "seat2EntryId",
  "seat3EntryId",
  "seat4EntryId",
] as const

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Login required" }, { status: 401 })
  }

  const body = (await request.json().catch(() => ({}))) as {
    tournamentId?: string
    tableId?: string
    seatIndex?: number
    newEntryId?: string | null
  }
  const tournamentId = body.tournamentId?.trim()
  const tableId = body.tableId?.trim()
  const seatIndex = Number(body.seatIndex)
  const newEntryId = body.newEntryId?.trim() || null

  if (
    !tournamentId ||
    !tableId ||
    !Number.isInteger(seatIndex) ||
    seatIndex < 0 ||
    seatIndex > 3
  ) {
    return NextResponse.json(
      { error: "tournamentId, tableId, and seatIndex (0..3) required" },
      { status: 400 },
    )
  }

  const tournament = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    include: {
      staff: { select: { userId: true, role: true } },
      entries: true,
      tables: {
        include: {
          liveSession: {
            include: { seats: { orderBy: { seatOrder: "asc" } } },
          },
          _count: { select: { hands: true } },
        },
      },
    },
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
    !canAdministerTournament(
      user.id,
      user.role,
      tournament.createdById,
      staff.panitiaUserIds,
    )
  ) {
    return NextResponse.json({ error: "Admin or panitia only" }, { status: 403 })
  }

  const targetTable = tournament.tables.find((t) => t.id === tableId)
  if (!targetTable) {
    return NextResponse.json({ error: "Table not found" }, { status: 404 })
  }
  if (targetTable.status === "FINISHED") {
    return NextResponse.json(
      { error: "Reopen this table before editing seats" },
      { status: 400 },
    )
  }

  const roundTables = tournament.tables.filter(
    (t) => t.roundNumber === targetTable.roundNumber,
  )
  const fieldA = SEAT_FIELD[seatIndex]!
  const oldEntryId = targetTable[fieldA] ?? null
  if (oldEntryId === newEntryId) {
    return NextResponse.json({ unchanged: true })
  }

  // Check if newEntryId is seated at another seat/table in the same round
  let otherTable: (typeof roundTables)[number] | null = null
  let otherSeatIndex = -1
  if (newEntryId) {
    for (const t of roundTables) {
      const ids = [
        t.seat1EntryId,
        t.seat2EntryId,
        t.seat3EntryId,
        t.seat4EntryId,
      ]
      const idx = ids.indexOf(newEntryId)
      if (idx >= 0) {
        otherTable = t
        otherSeatIndex = idx
        break
      }
    }
  }

  // If this table already has hands logged, only allow swapping with another table/seat in the same round
  // (or replacing with an unassigned player if oldEntryId is replaced).
  const entryById = new Map(tournament.entries.map((e) => [e.id, e]))
  if (newEntryId && !entryById.has(newEntryId)) {
    return NextResponse.json({ error: "Selected player not found" }, { status: 404 })
  }

  await prisma.$transaction(async (tx) => {
    await tx.tournamentTable.update({
      where: { id: targetTable.id },
      data: { [fieldA]: newEntryId },
    })

    // Sync linked live GameSession seat if present
    const syncLiveSeat = async (
      liveSession: (typeof targetTable)["liveSession"],
      sIdx: number,
      entryId: string | null,
    ) => {
      if (!liveSession) return
      const sRow = liveSession.seats[sIdx]
      if (!sRow) return
      const entry = entryId ? entryById.get(entryId) : null
      await tx.sessionSeat.update({
        where: { id: sRow.id },
        data: {
          userId: entry?.userId ?? null,
          guestName: entry ? (entry.userId ? null : entry.playerName) : "BYE",
          tournamentEntryId: entry?.id ?? null,
        },
      })
    }

    await syncLiveSeat(targetTable.liveSession, seatIndex, newEntryId)

    if (otherTable && otherSeatIndex >= 0) {
      const fieldB = SEAT_FIELD[otherSeatIndex]!
      await tx.tournamentTable.update({
        where: { id: otherTable.id },
        data: { [fieldB]: oldEntryId },
      })
      await syncLiveSeat(otherTable.liveSession, otherSeatIndex, oldEntryId)
    }

    // If round 1 and an unassigned REGISTERED player was swapped in, mark them ACTIVE
    if (targetTable.roundNumber === 1 && newEntryId && !otherTable) {
      await tx.tournamentEntry.updateMany({
        where: { id: newEntryId, status: "REGISTERED" },
        data: { status: "ACTIVE" },
      })
    }

    // Update any existing TournamentHand winner/dealtIn references on targetTable if oldEntryId changed
    if (oldEntryId && newEntryId) {
      await tx.tournamentHand.updateMany({
        where: { tableId: targetTable.id, winnerEntryId: oldEntryId },
        data: { winnerEntryId: newEntryId },
      })
      await tx.tournamentHand.updateMany({
        where: { tableId: targetTable.id, dealtInEntryId: oldEntryId },
        data: { dealtInEntryId: newEntryId },
      })
    }
  })

  return NextResponse.json({ updated: true, swappedWithTable: otherTable?.tableNumber ?? null })
}
