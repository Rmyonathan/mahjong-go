import { NextResponse } from "next/server"

import { getSessionUser } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { listPendingRegistrations } from "@/lib/tournaments/pending-registrations"
import { canAdministerTournament } from "@/lib/tournaments/staff"
import { resolveTournamentStaff } from "@/lib/tournaments/staff-ids"
import { buildTournamentDetailPayload } from "@/lib/tournaments/tournament-detail"
import { parseTournamentSessionLogIds } from "@/lib/tournaments/session-log-ids"

interface Params {
  params: Promise<{ id: string }>
}

export async function GET(_request: Request, { params }: Params) {
  const { id } = await params
  const session = await getSessionUser()

  const tournament = await prisma.tournament.findUnique({
    where: { id },
    include: {
      panitiaUser: { select: { name: true } },
      wasitUser: { select: { name: true } },
      staff: { include: { user: { select: { name: true } } } },
      entries: { orderBy: [{ score: "desc" }, { playerName: "asc" }] },
      tables: {
        orderBy: [{ roundNumber: "asc" }, { tableNumber: "asc" }],
        include: {
          liveSession: { select: { id: true, status: true } },
        },
      },
      hands: { orderBy: { createdAt: "desc" } },
    },
  })

  if (!tournament) {
    return NextResponse.json({ error: "Tournament not found" }, { status: 404 })
  }

  const entryLookup = new Map(
    tournament.entries.map((entry) => [entry.id, entry]),
  )
  const myEntry = session
    ? tournament.entries.find((entry) => entry.userId === session.id)
    : undefined

  const tableNumberById = new Map(
    tournament.tables.map((table) => [table.id, table.tableNumber]),
  )

  const sessionIdSet = new Set<string>()
  for (const table of tournament.tables) {
    for (const sessionId of parseTournamentSessionLogIds(table.sessionLogIds)) {
      sessionIdSet.add(sessionId)
    }
  }
  const sessionRows =
    sessionIdSet.size > 0
      ? await prisma.gameSession.findMany({
          where: { id: { in: [...sessionIdSet] } },
          select: {
            id: true,
            title: true,
            status: true,
            startedAt: true,
            endedAt: true,
            _count: { select: { hands: true } },
          },
        })
      : []
  const sessionLogsById = new Map(sessionRows.map((row) => [row.id, row]))

  const detail = buildTournamentDetailPayload({
    tournament,
    entryLookup,
    tableNumberById,
    myEntryId: myEntry?.id ?? null,
    sessionLogsById,
  })

  const pendingList = await listPendingRegistrations(id).catch(() => [])
  const staff = resolveTournamentStaff({
    panitiaUserId: tournament.panitiaUserId,
    wasitUserId: tournament.wasitUserId,
    staff: tournament.staff,
  })
  const canAdmin = session
    ? canAdministerTournament(
        session.id,
        session.role,
        tournament.createdById,
        staff.panitiaUserIds,
      )
    : false

  return NextResponse.json({
    tournament: {
      ...detail,
      myPendingRegistration: session
        ? pendingList.some((p) => p.userId === session.id)
        : false,
      pendingRegistrations: canAdmin
        ? pendingList.map((p) => ({
            id: p.id,
            userId: p.userId,
            playerName: p.playerName,
            createdAt: p.createdAt,
          }))
        : [],
    },
  })
}

/** Allow ADMIN to permanently delete a tournament and its linked sessions. */
export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params
  const user = await getSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Login required" }, { status: 401 })
  }
  if (user.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin only" }, { status: 403 })
  }

  const tournament = await prisma.tournament.findUnique({
    where: { id },
    include: {
      tables: { select: { id: true, sessionLogIds: true } },
    },
  })
  if (!tournament) {
    return NextResponse.json({ error: "Tournament not found" }, { status: 404 })
  }

  const tableIds = tournament.tables.map((t) => t.id)
  const loggedSessionIds = new Set<string>()
  for (const t of tournament.tables) {
    for (const sid of parseTournamentSessionLogIds(t.sessionLogIds)) {
      loggedSessionIds.add(sid)
    }
  }

  await prisma.$transaction(async (tx) => {
    if (tableIds.length > 0 || loggedSessionIds.size > 0) {
      await tx.gameSession.deleteMany({
        where: {
          OR: [
            ...(tableIds.length > 0
              ? [{ tournamentTableId: { in: tableIds } }]
              : []),
            ...(loggedSessionIds.size > 0
              ? [{ id: { in: [...loggedSessionIds] } }]
              : []),
          ],
        },
      })
    }
    await tx.tournament.delete({ where: { id } })
  })

  return NextResponse.json({ deleted: true, id })
}
