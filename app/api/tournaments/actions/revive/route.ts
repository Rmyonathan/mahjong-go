import { NextResponse } from "next/server"

import { getSessionUser } from "@/lib/auth"
import { prisma } from "@/lib/db"
import {
  executeTableRoll,
  koSurvivorEntries,
} from "@/lib/tournaments/execute-table-roll"
import { canAdministerTournament } from "@/lib/tournaments/staff"
import { resolveTournamentStaff } from "@/lib/tournaments/staff-ids"
import { isKnockoutTournamentFormat } from "@/lib/tournaments/types"

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Login required" }, { status: 401 })
  }

  const body = (await request.json().catch(() => ({}))) as {
    tournamentId?: string
    entryId?: string
    entryIds?: string[]
    unrevive?: boolean
    advanceDirectToFinal?: boolean
  }
  const tournamentId = body.tournamentId?.trim()
  if (!tournamentId) {
    return NextResponse.json({ error: "tournamentId required" }, { status: 400 })
  }

  const tournament = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    include: {
      staff: { select: { userId: true, role: true } },
      entries: { select: { id: true, status: true, revivalsUsed: true } },
      tables: {
        select: {
          roundNumber: true,
          status: true,
          seat1EntryId: true,
          seat2EntryId: true,
          seat3EntryId: true,
          seat4EntryId: true,
        },
      },
    },
  })
  if (!tournament) {
    return NextResponse.json({ error: "Tournament not found" }, { status: 404 })
  }
  if (!tournament.revivalEnabled) {
    return NextResponse.json(
      { error: "Revivals are disabled for this tournament" },
      { status: 403 },
    )
  }
  if (tournament.status === "COMPLETED") {
    return NextResponse.json(
      { error: "Tournament is already completed" },
      { status: 400 },
    )
  }
  const everRevivedIds = new Set(
    tournament.entries
      .filter((e) => e.revivalsUsed > 0 || e.status === "REVIVED")
      .map((e) => e.id),
  )
  const revivalRoundAlreadyFinished = tournament.tables.some((t) => {
    if (t.roundNumber <= 1 || t.status !== "FINISHED") return false
    const seated = [
      t.seat1EntryId,
      t.seat2EntryId,
      t.seat3EntryId,
      t.seat4EntryId,
    ].filter((id): id is string => Boolean(id))
    return seated.length > 0 && seated.every((id) => everRevivedIds.has(id))
  })
  if (revivalRoundAlreadyFinished) {
    return NextResponse.json(
      { error: "Revival round is already closed" },
      { status: 400 },
    )
  }

  const isAdmin = user.role === "ADMIN"
  const staff = resolveTournamentStaff({
    panitiaUserId: tournament.panitiaUserId,
    wasitUserId: tournament.wasitUserId,
    staff: tournament.staff,
  })
  const canAdmin = canAdministerTournament(
    user.id,
    user.role,
    tournament.createdById,
    staff.panitiaUserIds,
  )

  if (body.advanceDirectToFinal) {
    if (!canAdmin) {
      return NextResponse.json({ error: "Admin or panitia only" }, { status: 403 })
    }
    const waitingRegistered = tournament.entries.filter(
      (e) => e.status === "REGISTERED",
    )
    if (waitingRegistered.length >= 2) {
      return NextResponse.json(
        { error: "Finish Round 2 (Grup B) before advancing Revival to Final" },
        { status: 400 },
      )
    }
    const revivedNow = tournament.entries.filter((e) => e.status === "REVIVED")
    if (revivedNow.length === 0 || revivedNow.length > 4) {
      return NextResponse.json(
        { error: "Direct-to-Final is only available when 1–4 players are in Revival" },
        { status: 400 },
      )
    }

    const currentRoundHasTables = tournament.tables.some(
      (t) => t.roundNumber === tournament.currentRound,
    )
    const targetRound = currentRoundHasTables
      ? tournament.currentRound + 1
      : tournament.currentRound

    const rolled = await prisma.$transaction(async (tx) => {
      await tx.tournamentEntry.updateMany({
        where: { id: { in: revivedNow.map((e) => e.id) } },
        data: {
          status: "ACTIVE",
          eliminatedRound: null,
          score: 0,
          finishPlace: null,
        },
      })
      const freshEntries = await tx.tournamentEntry.findMany({
        where: { tournamentId },
      })
      const survivors = koSurvivorEntries(freshEntries)
      return executeTableRoll(tx, {
        tournamentId,
        tournamentStatus: tournament.status,
        targetRound,
        avoidFromRound: Math.max(1, targetRound - 1),
        isKnockout: isKnockoutTournamentFormat(tournament.format),
        existingTables: tournament.tables,
        eligible: survivors,
        allowReplaceEmptyRound: false,
        format: tournament.format,
      })
    })

    return NextResponse.json({
      advancedDirectToFinal: true,
      round: targetRound,
      rolledTables: rolled.length,
    })
  }

  if (body.unrevive && body.entryId) {
    if (!canAdmin) {
      return NextResponse.json({ error: "Admin or panitia only" }, { status: 403 })
    }
    const entry = await prisma.tournamentEntry.findFirst({
      where: { id: body.entryId, tournamentId, status: "REVIVED" },
    })
    if (!entry) {
      return NextResponse.json(
        { error: "Revived entry not found" },
        { status: 404 },
      )
    }
    await prisma.tournamentEntry.update({
      where: { id: entry.id },
      data: {
        status: "ELIMINATED",
        revivalsUsed: Math.max(0, entry.revivalsUsed - 1),
      },
    })
    return NextResponse.json({ unrevived: true, entryId: entry.id })
  }

  if (Array.isArray(body.entryIds) && body.entryIds.length > 0) {
    if (!canAdmin) {
      return NextResponse.json({ error: "Admin or panitia only" }, { status: 403 })
    }
    const existingRevived = await prisma.tournamentEntry.count({
      where: { tournamentId, status: "REVIVED" },
    })
    const maxRevived = tournament.format === "JADE_CHICKEN" ? 16 : 999
    const remainingCap = Math.max(0, maxRevived - existingRevived)
    if (remainingCap === 0) {
      return NextResponse.json(
        { error: "Revival round is full (max 16 players)" },
        { status: 400 },
      )
    }

    const candidates = await prisma.tournamentEntry.findMany({
      where: {
        id: { in: body.entryIds },
        tournamentId,
        status: "ELIMINATED",
        revivalsUsed: { lt: tournament.maxRevivalsPerPlayer },
      },
      take: remainingCap,
    })
    if (candidates.length === 0) {
      return NextResponse.json(
        { error: "No eligible eliminated players selected" },
        { status: 400 },
      )
    }

    await prisma.tournamentEntry.updateMany({
      where: { id: { in: candidates.map((c) => c.id) } },
      data: {
        status: "REVIVED",
        revivalsUsed: { increment: 1 },
        eliminatedRound: null,
      },
    })

    return NextResponse.json({
      revivedCount: candidates.length,
      totalRevivedNow: existingRevived + candidates.length,
    })
  }
  const entry = body.entryId
    ? await prisma.tournamentEntry.findFirst({
        where: { id: body.entryId, tournamentId },
      })
    : await prisma.tournamentEntry.findFirst({
        where: { tournamentId, userId: user.id },
      })

  if (!entry) {
    return NextResponse.json({ error: "Entry not found" }, { status: 404 })
  }
  if (!isAdmin && entry.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  if (entry.status !== "ELIMINATED") {
    return NextResponse.json(
      { error: "Only eliminated players can buy a revival slot" },
      { status: 400 },
    )
  }
  if (entry.revivalsUsed >= tournament.maxRevivalsPerPlayer) {
    return NextResponse.json(
      { error: "Maximum revivals already used" },
      { status: 400 },
    )
  }
  if (tournament.format === "JADE_CHICKEN") {
    const currentRevived = await prisma.tournamentEntry.count({
      where: { tournamentId, status: "REVIVED" },
    })
    if (currentRevived >= 16) {
      return NextResponse.json(
        { error: "Revival round is full (max 16 players)" },
        { status: 400 },
      )
    }
  }

  const updated = await prisma.tournamentEntry.update({
    where: { id: entry.id },
    data: {
      status: "REVIVED",
      revivalsUsed: entry.revivalsUsed + 1,
      eliminatedRound: null,
    },
  })

  const revivalSlots = await prisma.tournamentEntry.aggregate({
    where: { tournamentId },
    _sum: { revivalsUsed: true },
  })
  const totalRevivalSlotsUsed = revivalSlots._sum.revivalsUsed ?? 0

  return NextResponse.json({
    entry: updated,
    revivalBuyInRecordedIdr: tournament.revivalFeeIdr,
    totalRevivalSlotsUsed,
    revivalBuyInPoolIdr: totalRevivalSlotsUsed * tournament.revivalFeeIdr,
  })
}