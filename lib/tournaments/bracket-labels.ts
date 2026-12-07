import {
  expectedTableCountForRound,
  playersAtStartOfKoRound,
} from "@/lib/tournaments/ko-bracket"
import type { ApiTournamentFormat } from "@/lib/tournaments/types"

export function knockoutRoundLabel(
  roundNumber: number,
  registeredCount: number,
  advancePerTable: number,
  actualTableCount?: number,
  format?: ApiTournamentFormat,
  isRevivalRound?: boolean,
) {
  if (isRevivalRound) return "Revival Round"

  if (format === "JADE_CHICKEN") {
    if (roundNumber >= 3) return "Final"
    if (actualTableCount != null && actualTableCount > 0) {
      if (actualTableCount <= 4 && roundNumber > 1) return "Final"
      return `Round ${roundNumber}`
    }
  }

  if (actualTableCount != null && actualTableCount > 0) {
    if (actualTableCount === 1) return "Final"
    if (actualTableCount === 2) return "8 Besar"
    if (actualTableCount >= 3 && actualTableCount <= 4) return "16 Besar"
    return `Round ${roundNumber}`
  }

  const players = playersAtStartOfKoRound(
    registeredCount,
    roundNumber,
    advancePerTable,
  )
  const tables = expectedTableCountForRound(
    registeredCount,
    roundNumber,
    advancePerTable,
  )

  if (tables === 1 && players <= 4) return "Final"
  if (players <= 4) return "4 Besar"
  if (players <= 8) return "8 Besar"
  if (players <= 16) return "16 Besar"
  return `Round ${roundNumber}`
}