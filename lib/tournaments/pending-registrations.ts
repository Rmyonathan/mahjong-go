import { prisma } from "@/lib/db"

export interface PendingRegistrationRow {
  id: string
  tournamentId: string
  userId: string
  playerName: string
  createdAt: string
}

let ensurePromise: Promise<void> | null = null

export function ensurePendingRegistrationTable(): Promise<void> {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "TournamentPendingRegistration" (
          "id" TEXT NOT NULL,
          "tournamentId" TEXT NOT NULL,
          "userId" TEXT NOT NULL,
          "playerName" TEXT NOT NULL,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "TournamentPendingRegistration_pkey" PRIMARY KEY ("id"),
          CONSTRAINT "TournamentPendingRegistration_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE,
          CONSTRAINT "TournamentPendingRegistration_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
        );
      `)
      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "TournamentPendingRegistration_tournamentId_userId_key"
          ON "TournamentPendingRegistration"("tournamentId", "userId");
      `)
    })().catch((err) => {
      ensurePromise = null
      throw err
    })
  }
  return ensurePromise
}

export async function listPendingRegistrations(
  tournamentId: string,
): Promise<PendingRegistrationRow[]> {
  await ensurePendingRegistrationTable()
  const rows = await prisma.$queryRaw<
    Array<{
      id: string
      tournamentId: string
      userId: string
      playerName: string
      createdAt: Date
    }>
  >`
    SELECT "id", "tournamentId", "userId", "playerName", "createdAt"
    FROM "TournamentPendingRegistration"
    WHERE "tournamentId" = ${tournamentId}
    ORDER BY "createdAt" ASC
  `
  return rows.map((r) => ({
    id: r.id,
    tournamentId: r.tournamentId,
    userId: r.userId,
    playerName: r.playerName,
    createdAt:
      r.createdAt instanceof Date
        ? r.createdAt.toISOString()
        : String(r.createdAt),
  }))
}

export async function hasPendingRegistration(
  tournamentId: string,
  userId: string,
): Promise<boolean> {
  await ensurePendingRegistrationTable()
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "TournamentPendingRegistration"
    WHERE "tournamentId" = ${tournamentId} AND "userId" = ${userId}
    LIMIT 1
  `
  return rows.length > 0
}

export async function createPendingRegistration(input: {
  tournamentId: string
  userId: string
  playerName: string
}): Promise<PendingRegistrationRow> {
  await ensurePendingRegistrationTable()
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? `treg_${crypto.randomUUID()}`
      : `treg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  await prisma.$executeRaw`
    INSERT INTO "TournamentPendingRegistration" ("id", "tournamentId", "userId", "playerName")
    VALUES (${id}, ${input.tournamentId}, ${input.userId}, ${input.playerName})
    ON CONFLICT ("tournamentId", "userId") DO NOTHING
  `
  return {
    id,
    tournamentId: input.tournamentId,
    userId: input.userId,
    playerName: input.playerName,
    createdAt: new Date().toISOString(),
  }
}

export async function deletePendingRegistration(
  tournamentId: string,
  requestId: string,
) {
  await ensurePendingRegistrationTable()
  await prisma.$executeRaw`
    DELETE FROM "TournamentPendingRegistration"
    WHERE "id" = ${requestId} AND "tournamentId" = ${tournamentId}
  `
}
