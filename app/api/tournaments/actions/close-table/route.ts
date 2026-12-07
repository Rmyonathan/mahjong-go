import { NextResponse } from "next/server"

import { getSessionUser } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { finishGameSession } from "@/lib/session/service"
import { canAdministerTournament, canLogTournamentHands } from "@/lib/tournaments/staff"
import { resolveTournamentStaff } from "@/lib/tournaments/staff-ids"

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Login required" }, { status: 401 })
  }

  const body = (await request.json().catch(() => ({}))) as {
    tournamentId?: string
    tableId?: string
    reopen?: boolean
  }
  const tournamentId = body.tournamentId?.trim()
  const tableId = body.tableId?.trim()
  if (!tournamentId || !tableId) {
    return NextResponse.json(
      { error: "tournamentId and tableId required" },
      { status: 400 },
    )
  }

  const tournament = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    include: {
      staff: { select: { userId: true, role: true } },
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

  const canClose = body.reopen
    ? canAdministerTournament(
        user.id,
        user.role,
        tournament.createdById,
        staff.panitiaUserIds,
      )
    : canLogTournamentHands(user.id, user.role, {
        createdById: tournament.createdById,
        panitiaUserIds: staff.panitiaUserIds,
        wasitUserIds: staff.wasitUserIds,
      })

  if (!canClose) {
    return NextResponse.json(
      { error: "Panitia, wasit, or admin only" },
      { status: 403 },
    )
  }

  const table = await prisma.tournamentTable.findFirst({
    where: { id: tableId, tournamentId },
    include: {
      liveSession: { select: { id: true, status: true } },
    },
  })
  if (!table) {
    return NextResponse.json({ error: "Table not found" }, { status: 404 })
  }

  if (body.reopen) {
    if (table.roundNumber !== tournament.currentRound) {
      return NextResponse.json(
        { error: "Can only reopen tables in the current round" },
        { status: 400 },
      )
    }
    const updated = await prisma.tournamentTable.update({
      where: { id: table.id },
      data: { status: "LIVE" },
    })
    return NextResponse.json({ table: updated })
  }

  if (table.liveSession && table.liveSession.status === "LIVE") {
    await finishGameSession(table.liveSession.id)
  }

  const updated = await prisma.tournamentTable.update({
    where: { id: table.id },
    data: { status: "FINISHED" },
  })

  return NextResponse.json({ table: updated })
}
