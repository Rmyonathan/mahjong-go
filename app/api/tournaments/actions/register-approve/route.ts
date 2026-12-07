import { NextResponse } from "next/server"

import { getSessionUser } from "@/lib/auth"
import { prisma } from "@/lib/db"
import {
  deletePendingRegistration,
  listPendingRegistrations,
} from "@/lib/tournaments/pending-registrations"
import { canAdministerTournament } from "@/lib/tournaments/staff"
import { resolveTournamentStaff } from "@/lib/tournaments/staff-ids"

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Login required" }, { status: 401 })
  }

  const body = (await request.json().catch(() => ({}))) as {
    tournamentId?: string
    action?: "approve" | "reject" | "approve_all"
    requestId?: string
  }

  const tournamentId = body.tournamentId?.trim()
  if (!tournamentId) {
    return NextResponse.json(
      { error: "tournamentId required" },
      { status: 400 },
    )
  }

  const tournament = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    include: {
      _count: { select: { entries: true } },
      staff: { select: { userId: true, role: true } },
    },
  })
  if (!tournament) {
    return NextResponse.json({ error: "Tournament not found" }, { status: 404 })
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

  const pendingList = await listPendingRegistrations(tournamentId)

  if (body.action === "reject") {
    if (!body.requestId) {
      return NextResponse.json({ error: "requestId required" }, { status: 400 })
    }
    await deletePendingRegistration(tournamentId, body.requestId)
    return NextResponse.json({ rejected: true })
  }

  const targets =
    body.action === "approve_all"
      ? pendingList
      : pendingList.filter((r) => r.id === body.requestId)

  if (targets.length === 0) {
    return NextResponse.json(
      { error: "Pending registration not found" },
      { status: 404 },
    )
  }

  let currentCount = tournament._count.entries
  let approvedCount = 0

  for (const reqRow of targets) {
    if (currentCount >= tournament.maxPlayers) break
    const existing = await prisma.tournamentEntry.findFirst({
      where: { tournamentId, userId: reqRow.userId },
      select: { id: true },
    })
    if (!existing) {
      await prisma.tournamentEntry.create({
        data: {
          tournamentId,
          userId: reqRow.userId,
          playerName: reqRow.playerName,
          status: "REGISTERED",
        },
      })
      currentCount += 1
      approvedCount += 1
    }
    await deletePendingRegistration(tournamentId, reqRow.id)
  }

  if (approvedCount === 0 && currentCount >= tournament.maxPlayers) {
    return NextResponse.json({ error: "Tournament is full" }, { status: 409 })
  }

  return NextResponse.json({ approvedCount })
}
