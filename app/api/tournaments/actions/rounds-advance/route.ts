import { NextResponse } from "next/server"

import { getSessionUser } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { advanceTournamentRound } from "@/lib/tournaments/advance-round"
import { resolveTournamentStaff } from "@/lib/tournaments/staff-ids"
import { canAdministerTournament } from "@/lib/tournaments/staff"

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Login required" }, { status: 401 })
  }

  const body = (await request.json().catch(() => ({}))) as {
    tournamentId?: string
    roundNumber?: number
  }
  const tournamentId = body.tournamentId?.trim()
  if (!tournamentId) {
    return NextResponse.json({ error: "tournamentId required" }, { status: 400 })
  }

  const tournament = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      id: true,
      createdById: true,
      panitiaUserId: true,
      wasitUserId: true,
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
    return NextResponse.json({ error: "Admin or creator only" }, { status: 403 })
  }

  try {
    const result = await advanceTournamentRound(tournamentId, body.roundNumber)
    return NextResponse.json(result)
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not advance round"
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
