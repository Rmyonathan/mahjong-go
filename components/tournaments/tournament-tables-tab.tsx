"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useState } from "react"

import {
  ChampionPodiumModal,
  type FinalWinLogItem,
  type PodiumEntry,
} from "@/components/tournaments/champion-podium-modal"
import { ManualTableModal } from "@/components/tournaments/manual-table-modal"
import {
  RoundSummaryModal,
  type RoundSummaryData,
} from "@/components/tournaments/round-summary-modal"
import { TournamentHandLogModal } from "@/components/tournaments/tournament-hand-log-modal"
import { UndiTableModal } from "@/components/tournaments/undi-table-modal"
import { knockoutRoundLabel } from "@/lib/tournaments/bracket-labels"
import { isFinalKoRound } from "@/lib/tournaments/ko-finals"
import { advancingEntryIdsForTable } from "@/lib/tournaments/round-table-scores"
import { BYE_SEAT_LABEL } from "@/lib/tournaments/table-roll"
import {
  isKnockoutTournamentFormat,
  type ApiTournamentDetail,
  type ApiTournamentTable,
} from "@/lib/tournaments/types"
import { cn } from "@/lib/utils"

function formatWinClock(iso: string | null) {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
}

export function TournamentTablesTab({
  tournament,
  canAdminister,
  canLogHands,
  onRefresh,
}: {
  tournament: ApiTournamentDetail
  canAdminister: boolean
  canLogHands: boolean
  onRefresh: () => void
}) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null)
  const [logOpen, setLogOpen] = useState(false)
  const [podiumOpen, setPodiumOpen] = useState(false)
  const [podiumEntries, setPodiumEntries] = useState<PodiumEntry[]>([])
  const [podiumWinLogs, setPodiumWinLogs] = useState<FinalWinLogItem[]>([])
  const [roundSummary, setRoundSummary] = useState<RoundSummaryData | null>(null)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [undiRound, setUndiRound] = useState<number | null>(null)
  const [undiOpen, setUndiOpen] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [editingTable, setEditingTable] = useState(false)

  const isKo = isKnockoutTournamentFormat(tournament.format)
  const isJadeChicken = tournament.format === "JADE_CHICKEN"
  const advancePerTable = Math.min(
    2,
    Math.max(1, tournament.koAdvancePerTable ?? 1),
  )
  const registeredCount = Math.max(
    tournament.entryCount,
    tournament.maxPlayers,
  )
  const liveRound = tournament.currentRound
  const roundTables = useMemo(
    () =>
      tournament.tables.filter((table) => table.roundNumber === liveRound),
    [tournament.tables, liveRound],
  )
  const waitingRegisteredNames = useMemo(
    () =>
      tournament.entries
        .filter((e) => e.status === "REGISTERED")
        .map((e) => e.playerName),
    [tournament.entries],
  )
  const waitingRegisteredCount = waitingRegisteredNames.length
  const everRevivedExists = useMemo(
    () =>
      tournament.entries.some(
        (e) => e.revivalsUsed > 0 || e.status === "REVIVED",
      ),
    [tournament.entries],
  )
  const liveRoundLabel = isKo
    ? knockoutRoundLabel(
        liveRound,
        registeredCount,
        advancePerTable,
        roundTables.length || undefined,
        tournament.format,
        false,
        waitingRegisteredCount > 0,
      )
    : `Round ${liveRound}`
  const revivedCount = useMemo(
    () => tournament.entries.filter((e) => e.status === "REVIVED").length,
    [tournament.entries],
  )
  const isCurrentRoundRevival = useMemo(() => {
    if (roundTables.length === 0) return false
    const revivedIds = new Set(
      tournament.entries.filter((e) => e.status === "REVIVED").map((e) => e.id),
    )
    const seatedIds = roundTables.flatMap((t) =>
      t.seats.map((s) => s.entryId).filter((id): id is string => Boolean(id)),
    )
    return seatedIds.length > 0 && seatedIds.every((id) => revivedIds.has(id))
  }, [roundTables, tournament.entries])

  const singleTablePlayerCount =
    roundTables.length === 1
      ? roundTables[0]!.seats.filter((s) => Boolean(s.entryId)).length
      : 0
  const isLiveFinal =
    isKo &&
    !isCurrentRoundRevival &&
    (isJadeChicken
      ? waitingRegisteredCount === 0 &&
        (liveRound >= 3 ||
          (liveRound === 1 &&
            tournament.entryCount <= 16 &&
            roundTables.length > 0 &&
            roundTables.length <= 4) ||
          (roundTables.length > 0 &&
            roundTables.length <= 4 &&
            liveRound > 1 &&
            (!tournament.revivalEnabled || everRevivedExists)) ||
          (roundTables.length === 1 &&
            (!tournament.revivalEnabled || everRevivedExists)))
      : isFinalKoRound(
          liveRound,
          roundTables.length,
          registeredCount,
          advancePerTable,
        ) ||
        (roundTables.length === 1 &&
          singleTablePlayerCount >= 2 &&
          singleTablePlayerCount <= 4 &&
          (liveRound > 1 || tournament.entryCount <= 4)))
  const closeKoLabel = isLiveFinal
    ? "Close final & podium"
    : "Close KO round & roll"
  const openTables = roundTables.filter(
    (table) => table.status !== "FINISHED" || Boolean(table.liveSessionId),
  )
  const allTablesClosed =
    roundTables.length > 0 && openTables.length === 0
  const tournamentOpen = tournament.status !== "COMPLETED"

  const selectedTable: ApiTournamentTable | null =
    roundTables.find((table) => table.id === selectedTableId) ??
    roundTables[0] ??
    null

  const roundTargetPoints = isJadeChicken
    ? isLiveFinal
      ? 6
      : isCurrentRoundRevival
        ? 4
        : 5
    : 0

  const selectedTableAnalysis = useMemo(() => {
    if (!selectedTable) {
      return {
        reachedAt: new Map<string, string>(),
        winLogs: [] as FinalWinLogItem[],
      }
    }
    const tableHands = tournament.hands
      .filter((h) => h.tableId === selectedTable.id)
      .sort(
        (a, b) =>
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
          a.handNumber - b.handNumber,
      )
    const cumScores = new Map<string, number>()
    const reachedAt = new Map<string, string>()
    const winLogs: FinalWinLogItem[] = []

    for (const h of tableHands) {
      for (const d of h.deltas) {
        if (!d.entryId) continue
        const next = (cumScores.get(d.entryId) ?? 0) + d.delta
        cumScores.set(d.entryId, next)
        if (
          d.delta > 0 &&
          roundTargetPoints > 0 &&
          next >= roundTargetPoints &&
          !reachedAt.has(d.entryId)
        ) {
          reachedAt.set(d.entryId, h.createdAt)
        }
      }
      if (h.winnerEntryId) {
        const cum = cumScores.get(h.winnerEntryId) ?? 0
        winLogs.push({
          handId: h.id,
          handNumber: h.handNumber,
          winnerName: h.winnerName ?? "Player",
          winMethod: h.winMethod,
          points: h.points,
          cumulativeScore: cum,
          reachedTarget: roundTargetPoints > 0 && cum >= roundTargetPoints,
          createdAt: h.createdAt,
        })
      } else if (h.winMethod === "DRAW") {
        winLogs.push({
          handId: h.id,
          handNumber: h.handNumber,
          winnerName: "Draw · No Winner",
          winMethod: "DRAW",
          points: 0,
          cumulativeScore: 0,
          reachedTarget: false,
          createdAt: h.createdAt,
        })
      }
    }
    return { reachedAt, winLogs }
  }, [selectedTable, tournament.hands, roundTargetPoints])

  const manualEligibleEntries = useMemo(() => {
    if (liveRound === 1) {
      return tournament.entries.filter(
        (e) =>
          e.status === "REGISTERED" ||
          e.status === "ACTIVE" ||
          e.status === "REVIVED",
      )
    }
    if (isJadeChicken && liveRound === 2 && waitingRegisteredCount >= 2) {
      return tournament.entries.filter((e) => e.status === "REGISTERED")
    }
    return tournament.entries.filter(
      (e) => e.status === "ACTIVE" || e.status === "CHAMPION",
    )
  }, [
    tournament.entries,
    liveRound,
    isJadeChicken,
    waitingRegisteredCount,
  ])

  const undiTables = useMemo(() => {
    const r = undiRound ?? liveRound
    return tournament.tables
      .filter((t) => t.roundNumber === r)
      .sort((a, b) => a.tableNumber - b.tableNumber)
  }, [tournament.tables, undiRound, liveRound])

  useEffect(() => {
    if (tournament.status !== "COMPLETED") return
    const finished = tournament.entries
      .filter((e) => e.finishPlace != null && e.finishPlace <= 4)
      .sort((a, b) => (a.finishPlace ?? 9) - (b.finishPlace ?? 9))
    if (finished.length > 0 && podiumEntries.length === 0) {
      setPodiumEntries(
        finished.map((e) => ({
          entryId: e.id,
          playerName: e.playerName,
          place: e.finishPlace ?? 1,
          score: e.score,
          reachedTargetAt: null,
          lastWinAt: null,
        })),
      )
    }
  }, [tournament.status, tournament.entries, podiumEntries.length])

  async function rollTables(advanceRound: boolean, revivalOnly = false) {
    setPending(true)
    setError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/tables-roll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId: tournament.id,
          advanceRound,
          finishPreviousRound: true,
          revivalOnly,
        }),
      })
      const data = (await response.json()) as { error?: string; round?: number }
      if (!response.ok) {
        setError(data.error ?? "Roll failed")
        return
      }
      onRefresh()
      setUndiRound(data.round ?? liveRound)
      setUndiOpen(true)
    } catch {
      setError("Network error")
    } finally {
      setPending(false)
    }
  }

  async function closeOrReopenTable(tableId: string, reopen = false) {
    setPending(true)
    setError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/close-table`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId: tournament.id,
          tableId,
          reopen,
        }),
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) {
        setError(data.error ?? "Could not update table status")
        return
      }
      onRefresh()
    } catch {
      setError("Network error")
    } finally {
      setPending(false)
    }
  }

  async function closeKoRoundAndRoll() {
    setPending(true)
    setError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/rounds-advance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId: tournament.id,
          roundNumber: liveRound,
        }),
      })
      const data = (await response.json()) as {
        error?: string
        final?: boolean
        nextRound?: number
        rolledTables?: number
        podium?: PodiumEntry[]
        roundSummary?: Omit<RoundSummaryData, "rolledTablesCount" | "nextRound">
      }
      if (!response.ok) {
        setError(data.error ?? "Could not advance round")
        return
      }
      onRefresh()
      if (data.final && data.podium && data.podium.length > 0) {
        const roundTableIds = new Set(roundTables.map((t) => t.id))
        const roundHands = tournament.hands
          .filter((h) => roundTableIds.has(h.tableId))
          .sort(
            (a, b) =>
              new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
              a.handNumber - b.handNumber,
          )
        const cum = new Map<string, number>()
        const allWinLogs: FinalWinLogItem[] = []
        const target = isJadeChicken ? 6 : 0
        for (const h of roundHands) {
          for (const d of h.deltas) {
            if (!d.entryId) continue
            cum.set(d.entryId, (cum.get(d.entryId) ?? 0) + d.delta)
          }
          if (h.winnerEntryId) {
            const c = cum.get(h.winnerEntryId) ?? 0
            allWinLogs.push({
              handId: h.id,
              handNumber: h.handNumber,
              winnerName: `T${h.tableNumber} · ${h.winnerName ?? "Player"}`,
              winMethod: h.winMethod,
              points: h.points,
              cumulativeScore: c,
              reachedTarget: target > 0 && c >= target,
              createdAt: h.createdAt,
            })
          }
        }
        setPodiumEntries(data.podium)
        setPodiumWinLogs(allWinLogs)
        setPodiumOpen(true)
      } else if (data.roundSummary) {
        setRoundSummary({
          ...data.roundSummary,
          rolledTablesCount: data.rolledTables ?? 0,
          nextRound: data.nextRound ?? liveRound + 1,
        })
        setUndiRound(data.nextRound ?? liveRound + 1)
        setSummaryOpen(true)
      }
    } catch {
      setError("Network error")
    } finally {
      setPending(false)
    }
  }

  async function openLiveTable(tableId: string, existingSessionId: string | null) {
    if (existingSessionId) {
      router.push(`/session/live?id=${existingSessionId}`)
      return
    }
    setPending(true)
    setError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/open-live-table`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId: tournament.id,
          tableId,
        }),
      })
      const data = (await response.json()) as {
        error?: string
        session?: { id: string }
      }
      if (!response.ok || !data.session?.id) {
        setError(data.error ?? "Could not open live table")
        return
      }
      router.push(`/session/live?id=${data.session.id}`)
    } catch {
      setError("Network error")
    } finally {
      setPending(false)
    }
  }

  const showDevSim =
    process.env.NODE_ENV !== "production" && canAdminister && tournamentOpen

  async function simulateTableHands(count: 1 | 4) {
    if (!selectedTable) return
    setPending(true)
    setError(null)
    try {
      const response = await fetch(
        `/api/tournaments/actions/simulate-table-hands`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tournamentId: tournament.id,
            tableId: selectedTable.id,
            count,
          }),
        },
      )
      const data = (await response.json()) as {
        error?: string
        handsLogged?: number
        sessionId?: string
      }
      if (!response.ok) {
        setError(data.error ?? "Simulate failed")
        return
      }
      onRefresh()
    } catch {
      setError("Network error")
    } finally {
      setPending(false)
    }
  }

  async function editTableSeat(
    tableId: string,
    seatIndex: number,
    newEntryId: string | null,
  ) {
    setPending(true)
    setError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/edit-table-seat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId: tournament.id,
          tableId,
          seatIndex,
          newEntryId,
        }),
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) {
        setError(data.error ?? "Could not update seat")
        return
      }
      onRefresh()
    } catch {
      setError("Network error")
    } finally {
      setPending(false)
    }
  }

  async function removeTournamentHand(handId: string) {
    if (!window.confirm("Remove this logged hand from the table and standings?")) {
      return
    }
    setPending(true)
    setError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/remove-hand`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId: tournament.id,
          handId,
        }),
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) {
        setError(data.error ?? "Could not remove hand")
        return
      }
      onRefresh()
    } catch {
      setError("Network error")
    } finally {
      setPending(false)
    }
  }

  async function logDraw(tableId: string) {
    setPending(true)
    setError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/table-hand`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId: tournament.id,
          tableId,
          winnerSeatIndex: -1,
          method: "draw",
          dealtBySeatIndex: null,
          points: 0,
          combos: [],
        }),
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) {
        setError(data.error ?? "Could not log draw")
        return
      }
      onRefresh()
    } catch {
      setError("Network error")
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      {roundTables.length === 0 ? (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {isKo ? (
            <>
              KO flow: <span className="font-medium">Create tables</span> → play
              →{" "}
              <span className="font-medium">Close KO round &amp; roll</span> (top{" "}
              {advancePerTable} per table by table score, then auto 8 Besar / 4
              Besar / Final seating).{" "}
            </>
          ) : null}
          Roll seating here, then open each table in the full{" "}
          <Link
            href="/schedule"
            className="font-semibold text-jade-accent underline-offset-2 hover:underline"
          >
            live table
          </Link>{" "}
          view (game log, camera scan, score race) — same as schedule meets.
        </p>
        {canAdminister ? (
          <div className="jade-card space-y-3 p-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              Director — create seating
            </p>
            <p className="text-sm">
              Need at least{" "}
              <span className="font-semibold">2 registered players</span> on
              Standings &amp; roster, then roll to create tables for round{" "}
              {liveRound}.
            </p>
            <div className="flex flex-wrap gap-2">
              <AdminToolButton
                disabled={pending}
                onClick={() => void rollTables(false)}
                label={
                  isJadeChicken && liveRound === 2 && waitingRegisteredCount >= 2
                    ? `Roll Round 2 · Grup B (${waitingRegisteredCount} players)`
                    : isJadeChicken && liveRound === 1 && tournament.entryCount >= 8
                      ? `Roll Round 1 · Grup A (Half of ${tournament.entryCount})`
                      : "Create tables (roll)"
                }
                primary
              />
              <AdminToolButton
                disabled={pending}
                onClick={() => setManualOpen(true)}
                label={
                  isJadeChicken && liveRound === 1 && tournament.entryCount >= 8
                    ? "Pick Players / Undi Manual"
                    : "Undi Table Manual"
                }
              />
              {!isKo ? (
                <AdminToolButton
                  disabled={pending}
                  onClick={() => void rollTables(true)}
                  label="Roll next round"
                />
              ) : null}
              {revivedCount >= 2 ? (
                <AdminToolButton
                  disabled={pending}
                  onClick={() => void rollTables(false, true)}
                  label={`Roll Revival Round (${revivedCount} → Top 4)`}
                />
              ) : null}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Tables will appear when the director rolls seating.
          </p>
        )}
        {error ? <ErrorLine message={error} /> : null}
      </div>
      ) : (
    <div className="space-y-4">
      {isJadeChicken ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            {
              title: "1 · Grup A (1/2)",
              sub:
                liveRound === 1
                  ? `${roundTables.length} meja · Main sekarang`
                  : "Selesai",
              active: liveRound === 1,
              done: liveRound > 1,
            },
            {
              title: "2 · Grup B (1/2)",
              sub:
                liveRound === 2
                  ? roundTables.length > 0
                    ? `${roundTables.length} meja · Main sekarang`
                    : `${waitingRegisteredCount} menunggu roll`
                  : liveRound < 2
                    ? `${waitingRegisteredCount} menunggu R2`
                    : "Selesai",
              active: liveRound === 2,
              done: liveRound > 2,
            },
            {
              title: "3 · Revival",
              sub: isCurrentRoundRevival
                ? `${roundTables.length} meja · Pas 4`
                : everRevivedExists && liveRound > 3
                  ? "Selesai"
                  : "Target 4 HU",
              active: isCurrentRoundRevival,
              done: everRevivedExists && !isCurrentRoundRevival && liveRound > 2,
            },
            {
              title: "4 · Final",
              sub: isLiveFinal ? "Target 6 HU · Fastest" : "16 → Juara 1–4",
              active: isLiveFinal,
              done: tournament.status === "COMPLETED",
            },
          ].map((stage) => (
            <div
              key={stage.title}
              className={cn(
                "rounded-xl border px-3 py-2 text-xs",
                stage.active
                  ? "border-jade-accent bg-jade-soft/70 font-semibold text-jade-ink"
                  : stage.done
                    ? "border-jade-ink/15 bg-white/70 text-muted-foreground"
                    : "border-jade-ink/10 bg-white/40 text-muted-foreground",
              )}
            >
              <p className="font-mono text-[10px] uppercase tracking-[0.12em]">
                {stage.title}
              </p>
              <p className="mt-0.5 text-[11px]">{stage.sub}</p>
            </div>
          ))}
        </div>
      ) : null}

      {roundTables.length > 0 ? (
        <div className="rounded-xl border border-[#102A20]/10 bg-white px-3 py-2 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">{liveRoundLabel}</span>
          {roundTargetPoints > 0 ? (
            <span className="ml-2 rounded-full bg-jade-soft px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-jade-accent">
              Target {roundTargetPoints} HU · Fastest Wins
            </span>
          ) : null}
          <span className="ml-2">
            · {roundTables.length} table{roundTables.length === 1 ? "" : "s"} ·{" "}
            {openTables.length > 0
              ? `${openTables.length} still open (${openTables.map((t) => `T${t.tableNumber}`).join(", ")})`
              : "all tables closed"}
          </span>
          {!allTablesClosed && canAdminister ? (
            <span className="mt-1 block text-jade-red">
              Close every table before advancing to the next round.
            </span>
          ) : allTablesClosed && canAdminister && tournamentOpen ? (
            <span className="mt-1 block font-medium text-jade-accent">
              Every table is closed — ready to{" "}
              <span className="font-semibold">
                {isKo ? closeKoLabel : "Roll next round"}
              </span>
              .
            </span>
          ) : null}
        </div>
      ) : null}
      {canAdminister ? (
        <div className="flex flex-wrap gap-2">
          <AdminToolButton
            disabled={pending}
            onClick={() => void rollTables(false)}
            label="Re-roll round"
          />
          <AdminToolButton
            disabled={pending}
            onClick={() => setManualOpen(true)}
            label="Undi Table Manual"
          />
          {!isKo ? (
            <AdminToolButton
              disabled={pending || !allTablesClosed}
              onClick={() => void rollTables(true)}
              label="Roll next round"
            />
          ) : (
            <AdminToolButton
              disabled={pending || !allTablesClosed || !tournamentOpen}
              onClick={() => void closeKoRoundAndRoll()}
              label={
                  isCurrentRoundRevival
                    ? isJadeChicken
                      ? "Close Revival & roll Final (Pas 4)"
                      : "Close Revival & roll Top 16 (Pas 4)"
                    : closeKoLabel
              }
              primary
            />
          )}
          <AdminToolButton
            disabled={pending}
            onClick={() => {
              setUndiRound(liveRound)
              setUndiOpen(true)
            }}
            label="Undi Animation"
          />
          {tournament.status === "COMPLETED" && podiumEntries.length > 0 ? (
            <AdminToolButton
              disabled={pending}
              onClick={() => {
                setPodiumWinLogs(selectedTableAnalysis.winLogs)
                setPodiumOpen(true)
              }}
              label="View Champion Podium"
              primary
            />
          ) : null}
          {revivedCount >= 2 && !isCurrentRoundRevival ? (
            <AdminToolButton
              disabled={pending}
              onClick={() => void rollTables(true, true)}
              label={`Roll Revival Round (${revivedCount} → Top 4)`}
            />
          ) : null}
        </div>
      ) : null}
      {error ? <ErrorLine message={error} /> : null}

      <div className="flex gap-2 overflow-x-auto pb-1">
        {roundTables.map((table) => (
          <button
            key={table.id}
            type="button"
            onClick={() => setSelectedTableId(table.id)}
            className={cn(
              "shrink-0 rounded-full border px-4 py-2 font-mono text-[10px] uppercase tracking-[0.12em]",
              (selectedTable?.id ?? "") === table.id
                ? "border-jade-ink bg-jade-ink text-white"
                : "border-[#102A20]/15 bg-white",
            )}
          >
            Table {table.tableNumber} ·{" "}
            {isKo
              ? knockoutRoundLabel(
                  table.roundNumber,
                  registeredCount,
                  advancePerTable,
                  roundTables.length || undefined,
                  tournament.format,
                  isCurrentRoundRevival,
                )
              : `R${table.roundNumber}`}{" "}
            <span className="opacity-80">· {table.status}</span>
          </button>
        ))}
      </div>

      {selectedTable ? (
        <div className="jade-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-serif text-xl">
              Table {selectedTable.tableNumber} —{" "}
              {isKo
                ? knockoutRoundLabel(
                    selectedTable.roundNumber,
                    registeredCount,
                    advancePerTable,
                    roundTables.length || undefined,
                    tournament.format,
                    isCurrentRoundRevival,
                  )
                : `Round ${selectedTable.roundNumber}`}
            </h3>
            <div className="flex items-center gap-2">
              {canAdminister && tournamentOpen && selectedTable.status !== "FINISHED" ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setEditingTable((v) => !v)}
                  className={cn(
                    "rounded-full px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em]",
                    editingTable
                      ? "bg-jade-ink text-white"
                      : "border border-jade-ink/30 bg-white text-jade-ink hover:bg-jade-soft",
                  )}
                >
                  {editingTable ? "Done Editing" : "Edit Players"}
                </button>
              ) : null}
              {selectedTable.isKnockoutMatch ? (
                <span className="rounded-full bg-jade-ink px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-white">
                  KO
                </span>
              ) : null}
            </div>
          </div>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {selectedTable.seats.map((seat, index) => {
              const seatIds = selectedTable.seats.map((row) => row.entryId)
              const scores = new Map<string, number>()
              for (const row of selectedTable.seats) {
                if (row.entryId) scores.set(row.entryId, row.roundScore ?? 0)
              }
              const advanceIds = new Set(
                advancingEntryIdsForTable(seatIds, scores, advancePerTable),
              )
              const showRoundScore = isKo
              const points = showRoundScore
                ? (seat.roundScore ?? 0)
                : (seat.score ?? 0)
              return (
                <li
                  key={index}
                  className={cn(
                    "flex items-center justify-between rounded-lg border px-3 py-2",
                    isKo && seat.entryId && advanceIds.has(seat.entryId)
                      ? "border-jade-accent/30 bg-jade-soft/40"
                      : "border-[#102A20]/10 bg-white",
                  )}
                >
                  <span className="text-sm">
                    Seat {index + 1} ·{" "}
                    {editingTable ? (
                      <select
                        disabled={pending}
                        value={seat.entryId ?? ""}
                        onChange={(e) =>
                          void editTableSeat(
                            selectedTable.id,
                            index,
                            e.target.value || null,
                          )
                        }
                        className="ml-1 rounded border border-jade-ink/30 bg-white px-2 py-1 text-xs"
                      >
                        <option value="">— {BYE_SEAT_LABEL} —</option>
                        {seat.entryId && seat.playerName ? (
                          <option value={seat.entryId}>{seat.playerName}</option>
                        ) : null}
                        {roundTables.flatMap((t) =>
                          t.id === selectedTable.id
                            ? []
                            : t.seats
                                .filter((s) => Boolean(s.entryId && s.playerName))
                                .map((s) => (
                                  <option key={s.entryId!} value={s.entryId!}>
                                    Swap w/ T{t.tableNumber}: {s.playerName}
                                  </option>
                                )),
                        )}
                        {selectedTableAnalysis.winLogs.length === 0
                          ? manualEligibleEntries
                              .filter(
                                (e) =>
                                  !roundTables.some((t) =>
                                    t.seats.some((s) => s.entryId === e.id),
                                  ),
                              )
                              .map((e) => (
                                <option key={e.id} value={e.id}>
                                  {e.playerName} (Unseated)
                                </option>
                              ))
                          : null}
                      </select>
                    ) : (
                      seat.playerName ?? (
                        <span className="text-muted-foreground">
                          {BYE_SEAT_LABEL}
                        </span>
                      )
                    )}
                  </span>
                  <span className="font-mono text-xs">
                    {points}
                    {roundTargetPoints > 0 ? `/${roundTargetPoints}` : ""} pts
                    {seat.entryId && selectedTableAnalysis.reachedAt.get(seat.entryId) ? (
                      <span className="ml-1.5 rounded bg-jade-gold/30 px-1.5 py-0.5 text-[10px] font-semibold text-jade-ink">
                        ★ {formatWinClock(selectedTableAnalysis.reachedAt.get(seat.entryId) ?? null)}
                      </span>
                    ) : showRoundScore ? (
                      <span className="ml-1 text-muted-foreground">table</span>
                    ) : null}
                  </span>
                </li>
              )
            })}
          </ul>
          {selectedTable.sessionLogs.length > 0 ? (
            <ul className="mt-4 space-y-2">
              {selectedTable.sessionLogs.map((session) => (
                <li key={session.id}>
                  <Link
                    href={
                      session.status === "LIVE"
                        ? `/session/live?id=${session.id}`
                        : `/session/${session.id}`
                    }
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#102A20]/10 bg-white px-3 py-2 text-sm transition hover:border-jade-accent/40 hover:bg-jade-soft/30"
                  >
                    <span>Table session · {session.handCount} hands</span>
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-jade-accent">
                      {session.status === "LIVE"
                        ? "Resume live log"
                        : "Full ledger →"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          {selectedTableAnalysis.winLogs.length > 0 ? (
            <div className="mt-4 rounded-xl border border-jade-ink/12 bg-parchment/60 p-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                Waktu Hand Win Log · Table {selectedTable.tableNumber}
              </p>
              <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto pr-1">
                {selectedTableAnalysis.winLogs.map((w) => (
                  <li
                    key={w.handId}
                    className={cn(
                      "flex items-center justify-between rounded px-2.5 py-1 text-xs",
                      w.reachedTarget
                        ? "bg-jade-gold/20 font-medium"
                        : "bg-white",
                    )}
                  >
                    <span>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        #{w.handNumber}
                      </span>{" "}
                      · {w.winnerName}{" "}
                      {w.winMethod !== "DRAW" ? (
                        <span className="font-mono text-[10px] text-jade-accent">
                          ({w.winMethod === "SELF_DRAW" ? "Zimo +2" : "Discard +1"} →{" "}
                          {w.cumulativeScore}
                          {roundTargetPoints > 0 ? `/${roundTargetPoints}` : ""})
                        </span>
                      ) : null}
                    </span>
                    <span className="flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
                      <span>{formatWinClock(w.createdAt)}</span>
                      {canLogHands &&
                      tournamentOpen &&
                      selectedTable.status !== "FINISHED" ? (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => void removeTournamentHand(w.handId)}
                          className="rounded border border-jade-red/40 px-1.5 py-0.5 text-[9px] uppercase text-jade-red hover:bg-jade-red hover:text-white disabled:opacity-40"
                        >
                          Remove
                        </button>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {tournamentOpen ? (
            <p className="mt-3 text-xs text-muted-foreground">
              When this table finishes playing, click{" "}
              <span className="font-medium">Close table</span>. All tables in
              the round must be closed before{" "}
              <span className="font-medium">{closeKoLabel}</span>.
            </p>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            {canLogHands && tournamentOpen && selectedTable.status !== "FINISHED" ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => void closeOrReopenTable(selectedTable.id, false)}
                className="tap-press h-11 rounded-full border-[2px] border-jade-ink bg-jade-ink px-5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-white disabled:opacity-50"
              >
                Close table
              </button>
            ) : null}
            {canAdminister && tournamentOpen && selectedTable.status === "FINISHED" ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => void closeOrReopenTable(selectedTable.id, true)}
                className="tap-press h-11 rounded-full border border-jade-ink px-5 font-mono text-[10px] uppercase tracking-[0.14em] disabled:opacity-50"
              >
                Reopen table
              </button>
            ) : null}
            {canLogHands && tournamentOpen ? (
              <button
                type="button"
                disabled={pending || selectedTable.status === "FINISHED"}
                onClick={() =>
                  void openLiveTable(
                    selectedTable.id,
                    selectedTable.liveSessionId,
                  )
                }
                className="tap-press h-11 rounded-full bg-jade-accent px-5 font-mono text-[10px] uppercase tracking-[0.14em] text-white disabled:opacity-50"
              >
                {selectedTable.liveSessionId
                  ? "Resume live table"
                  : "Open live table"}
              </button>
            ) : null}
            {canLogHands && tournamentOpen ? (
              <div className="contents">
                <button
                  type="button"
                  disabled={pending || selectedTable.status === "FINISHED"}
                  onClick={() => setLogOpen(true)}
                  className="tap-press h-11 rounded-full border border-jade-accent/50 bg-jade-soft px-5 font-mono text-[10px] uppercase tracking-[0.14em] text-jade-accent disabled:opacity-50"
                >
                  {isJadeChicken
                    ? "Quick log (Chicken Hand)"
                    : "Quick log (scan or calculator)"}
                </button>
                <button
                  type="button"
                  disabled={pending || selectedTable.status === "FINISHED"}
                  onClick={() => void logDraw(selectedTable.id)}
                  className="h-11 rounded-full border border-[#102A20]/15 px-5 font-mono text-[10px] uppercase tracking-[0.14em] disabled:opacity-50"
                >
                  Log draw
                </button>
                {showDevSim ? (
                  <>
                    <button
                      type="button"
                      disabled={pending || selectedTable.status === "FINISHED"}
                      onClick={() => void simulateTableHands(1)}
                      className="h-11 rounded-full border border-dashed border-jade-gold/60 bg-jade-gold/10 px-4 font-mono text-[10px] uppercase tracking-[0.14em] text-jade-ink disabled:opacity-50"
                    >
                      Sim 1 hand
                    </button>
                    <button
                      type="button"
                      disabled={pending || selectedTable.status === "FINISHED"}
                      onClick={() => void simulateTableHands(4)}
                      className="h-11 rounded-full border border-dashed border-jade-gold/60 bg-jade-gold/10 px-4 font-mono text-[10px] uppercase tracking-[0.14em] text-jade-ink disabled:opacity-50"
                    >
                      Sim 4 hands · this table
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
      )}

      <TournamentHandLogModal
        open={logOpen}
        table={selectedTable}
        isChicken={isJadeChicken}
        onClose={() => setLogOpen(false)}
        onLogged={() => {
          setLogOpen(false)
          onRefresh()
        }}
        tournamentId={tournament.id}
      />

      <RoundSummaryModal
        open={summaryOpen}
        summary={roundSummary}
        onClose={() => setSummaryOpen(false)}
        onPlayUndi={() => setUndiOpen(true)}
      />

      <UndiTableModal
        open={undiOpen}
        roundLabel={
          isKo
            ? knockoutRoundLabel(
                undiRound ?? liveRound,
                registeredCount,
                advancePerTable,
                undiTables.length || undefined,
                tournament.format,
                isCurrentRoundRevival,
                waitingRegisteredCount > 0,
              )
            : `Round ${undiRound ?? liveRound}`
        }
        tables={undiTables}
        waitingPlayers={
          (undiRound ?? liveRound) === 1 ? waitingRegisteredNames : []
        }
        onClose={() => setUndiOpen(false)}
      />

      <ChampionPodiumModal
        open={podiumOpen}
        tournamentTitle={tournament.title}
        podium={podiumEntries}
        winLogs={podiumWinLogs}
        targetPoints={isJadeChicken ? 6 : undefined}
        onClose={() => setPodiumOpen(false)}
      />

      <ManualTableModal
        open={manualOpen}
        tournamentId={tournament.id}
        roundLabel={liveRoundLabel}
        eligibleEntries={manualEligibleEntries}
        existingTables={roundTables}
        isRound1Split={
          isJadeChicken && liveRound === 1 && tournament.entryCount >= 8
        }
        onClose={() => setManualOpen(false)}
        onSaved={(r) => {
          setManualOpen(false)
          onRefresh()
          setUndiRound(r)
          setUndiOpen(true)
        }}
      />
    </>
  )
}

function AdminToolButton({
  label,
  onClick,
  disabled,
  primary,
}: {
  label: string
  onClick: () => void
  disabled: boolean
  primary?: boolean
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "tap-press h-10 rounded-full px-4 font-mono text-[10px] uppercase tracking-[0.12em] disabled:opacity-50",
        primary
          ? "bg-jade-accent text-white"
          : "border border-jade-ink",
      )}
    >
      {label}
    </button>
  )
}

function ErrorLine({ message }: { message: string }) {
  return (
    <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-jade-red">
      {message}
    </p>
  )
}
