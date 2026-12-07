import { PrismaClient } from "@prisma/client"

const prisma = new PrismaClient()

try {
  await prisma.$executeRawUnsafe(
    `ALTER TYPE "TournamentFormat" ADD VALUE IF NOT EXISTS 'JADE_CHICKEN';`,
  )
  console.log("Added JADE_CHICKEN to TournamentFormat")
} finally {
  await prisma.$disconnect()
}
