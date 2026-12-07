"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMemo, useState } from "react"

import { ManualTableModal } from "@/components/tournaments/manual-table-modal"
import {
  RoundSummaryModal,
  type RoundSummaryData,
} from "@/components/tournaments/round-summary-modal"
import { TournamentHandLogModal } from "@/components/tournaments/tournament-hand-log-modal"
import { UndiTableModal } from "@/components/tournaments/undi-table-modal"
import type { FinalWinLogItem } from "@/components/tournaments/champion-podium-modal"
import { BYE_SEAT_LABEL } from "@/lib/tournaments/table-roll"
import type {
  ApiTournamentDetail,
  ApiTournamentTable,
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

export function TournamentRevivalTab({
  tournament,
  canAdminister,
  canLogHands,
  onRefresh,
  onSwitchToTables,
}: {
  tournament: ApiTournamentDetail
  canAdminister: boolean
  canLogHands: boolean
  onRefresh: () => void
  onSwitchToTables: () => void
}) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null)
  const [logOpen, setLogOpen] = useState(false)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [roundSummary, setRoundSummary] = useState<RoundSummaryData | null>(null)
  const [undiOpen, setUndiOpen] = useState(false)
  const [undiRound, setUndiRound] = useState<number | null>(null)
  const [manualOpen, setManualOpen] = useState(false)
  const [editingTable, setEditingTable] = useState(false)

  const isJadeChicken = tournament.format === "JADE_CHICKEN"
  const targetPoints = isJadeChicken ? 5 : 0
  const maxRevivalSlots = isJadeChicken ? 16 : 999
  const tournamentOpen = tournament.status !== "COMPLETED"

  const activeCount = useMemo(
    () => tournament.entries.filter((e) => e.status === "ACTIVE").length,
    [tournament.entries],
  )
  const revivedEntries = useMemo(
    () =>
      tournament.entries
        .filter((e) => e.status === "REVIVED")
        .sort((a, b) => a.playerName.localeCompare(b.playerName)),
    [tournament.entries],
  )
  const eliminatedEligible = useMemo(
    () =>
      tournament.entries
        .filter(
          (e) =>
            e.status === "ELIMINATED" &&
            e.revivalsUsed < tournament.maxRevivalsPerPlayer,
        )
        .sort((a, b) => a.playerName.localeCompare(b.playerName)),
    [tournament.entries, tournament.maxRevivalsPerPlayer],
  )

  const filteredEliminated = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return eliminatedEligible
    return eliminatedEligible.filter((e) =>
      e.playerName.toLowerCase().includes(q),
    )
  }, [eliminatedEligible, search])

  const remainingCap = isJadeChicken
    ? Math.max(0, maxRevivalSlots - revivedEntries.length)
    : eliminatedEligible.length

  const currentRoundTables = useMemo(
    () =>
      tournament.tables
        .filter((t) => t.roundNumber === tournament.currentRound)
        .sort((a, b) => a.tableNumber - b.tableNumber),
    [tournament.tables, tournament.currentRound],
  )

  const revivedIdSet = useMemo(
    () => new Set(revivedEntries.map((e) => e.id)),
    [revivedEntries],
  )
  const everRevivedIdSet = useMemo(
    () =>
      new Set(
        tournament.entries
          .filter((e) => e.revivalsUsed > 0 || e.status === "REVIVED")
          .map((e) => e.id),
      ),
    [tournament.entries],
  )

  const currentRevivalTables = useMemo(() => {
    const isRevivalTable = (t: ApiTournamentTable) => {
      const seated = t.seats
        .map((s) => s.entryId)
        .filter((id): id is string => Boolean(id))
      return seated.length > 0 && seated.every((id) => revivedIdSet.has(id))
    }
    return currentRoundTables.filter(isRevivalTable)
  }, [currentRoundTables, revivedIdSet])

  const pastRevivalTables = useMemo(() => {
    const isPastRevival = (t: ApiTournamentTable) => {
      if (t.roundNumber >= tournament.currentRound && tournament.status !== "COMPLETED") {
        return false
      }
      const seated = t.seats
        .map((s) => s.entryId)
        .filter((id): id is string => Boolean(id))
      return (
        t.roundNumber > 1 &&
        seated.length > 0 &&
        seated.every((id) => everRevivedIdSet.has(id))
      )
    }
    return tournament.tables
      .filter(isPastRevival)
      .sort((a, b) => a.tableNumber - b.tableNumber)
  }, [tournament.tables, tournament.currentRound, tournament.status, everRevivedIdSet])

  const waitingRegisteredCount = useMemo(
    () => tournament.entries.filter((e) => e.status === "REGISTERED").length,
    [tournament.entries],
  )
  const revivalAlreadyDone =
    tournament.status === "COMPLETED" || pastRevivalTables.length > 0

  const revivalTables =
    currentRevivalTables.length > 0 ? currentRevivalTables : pastRevivalTables

  const hasNonRevivalTablesInCurrentRound =
    currentRoundTables.length > 0 && currentRevivalTables.length === 0

  const selectedTable: ApiTournamentTable | null =
    revivalTables.find((t) => t.id === selectedTableId) ??
    revivalTables[0] ??
    null

  const openTables = revivalTables.filter(
    (t) => t.status !== "FINISHED" || Boolean(t.liveSessionId),
  )
  const allTablesClosed = revivalTables.length > 0 && openTables.length === 0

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
          targetPoints > 0 &&
          next >= targetPoints &&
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
          reachedTarget: targetPoints > 0 && cum >= targetPoints,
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
  }, [selectedTable, tournament.hands, targetPoints])

  const undiTables = useMemo(() => {
    const r = undiRound ?? tournament.currentRound
    return tournament.tables
      .filter((t) => t.roundNumber === r)
      .sort((a, b) => a.tableNumber - b.tableNumber)
  }, [tournament.tables, undiRound, tournament.currentRound])

  async function reviveEntries(entryIds: string[]) {
    if (entryIds.length === 0) return
    setPending(true)
    setError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/revive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tournamentId: tournament.id, entryIds }),
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) {
        setError(data.error ?? "Revive failed")
        return
      }
      setSelectedIds((prev) => prev.filter((id) => !entryIds.includes(id)))
      onRefresh()
    } catch {
      setError("Network error")
    } finally {
      setPending(false)
    }
  }

  async function unreviveEntry(entryId: string) {
    setPending(true)
    setError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/revive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId: tournament.id,
          entryId,
          unrevive: true,
        }),
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) {
        setError(data.error ?? "Could not remove from revival")
        return
      }
      onRefresh()
    } catch {
      setError("Network error")
    } finally {
      setPending(false)
    }
  }

  async function advanceDirectToFinal() {
    setPending(true)
    setError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/revive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId: tournament.id,
          advanceDirectToFinal: true,
        }),
      })
      const data = (await response.json()) as { error?: string; round?: number }
      if (!response.ok) {
        setError(data.error ?? "Could not advance directly to Final")
        return
      }
      onRefresh()
      setUndiRound(data.round ?? tournament.currentRound)
      setUndiOpen(true)
    } catch {
      setError("Network error")
    } finally {
      setPending(false)
    }
  }

  async function rollRevivalTables() {
    setPending(true)
    setError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/tables-roll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId: tournament.id,
          advanceRound: false,
          finishPreviousRound: true,
          revivalOnly: true,
        }),
      })
      const data = (await response.json()) as { error?: string; round?: number }
      if (!response.ok) {
        setError(data.error ?? "Could not roll revival tables")
        return
      }
      onRefresh()
      setUndiRound(data.round ?? tournament.currentRound)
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
        setError(data.error ?? "Could not update table")
        return
      }
      onRefresh()
    } catch {
      setError("Network error")
    } finally {
      setPending(false)
    }
  }

  async function closeRevivalAndAdvance() {
    setPending(true)
    setError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/rounds-advance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId: tournament.id,
          roundNumber: tournament.currentRound,
        }),
      })
      const data = (await response.json()) as {
        error?: string
        nextRound?: number
        rolledTables?: number
        roundSummary?: Omit<RoundSummaryData, "rolledTablesCount" | "nextRound">
      }
      if (!response.ok) {
        setError(data.error ?? "Could not close revival round")
        return
      }
      onRefresh()
      if (data.roundSummary) {
        setRoundSummary({
          ...data.roundSummary,
          rolledTablesCount: data.rolledTables ?? 0,
          nextRound: data.nextRound ?? tournament.currentRound + 1,
        })
        setUndiRound(data.nextRound ?? tournament.currentRound + 1)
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
    <div className="space-y-6">
      {/* Status Banner */}
      <div className="jade-card space-y-2 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-jade-accent">
              Revival Round · Target {isJadeChicken ? "5 HU" : "Top Score"} · Pas 4 Lolos ke Top 16
            </p>
            <h2 className="mt-0.5 font-serif text-xl">
              Revived Players &amp; Revival Tables
            </h2>
          </div>
          <div className="flex flex-wrap gap-2 font-mono text-[10px] uppercase">
            <span className="rounded-full border border-jade-accent/30 bg-jade-soft px-3 py-1 text-jade-accent">
              {revivalAlreadyDone
                ? `Active in Bracket: ${activeCount}`
                : `Advancing (R1): ${activeCount}`}
            </span>
            <span className="rounded-full border border-jade-gold/50 bg-jade-gold/15 px-3 py-1 text-jade-ink">
              {revivalAlreadyDone
                ? `Revival Played: ${everRevivedIdSet.size}${isJadeChicken ? " / 16" : ""}`
                : `Revived: ${revivedEntries.length}${isJadeChicken ? " / 16" : ""}`}
            </span>
            <span className="rounded-full border border-jade-ink/15 bg-white px-3 py-1 text-muted-foreground">
              Eliminated: {eliminatedEligible.length}
            </span>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Setelah Round 1 (Grup A) &amp; Round 2 (Grup B) selesai, pilih pemain yang ikut Revival di bawah, lalu roll meja Revival di tab ini. Setelah semua meja Revival ditutup, <strong>pas 4 pemenang Revival</strong> (fleksibel: misal 8 pemain / 2 meja → Top 2 per meja) akan masuk ke <strong>Final</strong>.
        </p>
      </div>

      {error ? (
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-jade-red">
          {error}
        </p>
      ) : null}

      {/* Revived Roster */}
      {revivalAlreadyDone ? (
        <div className="rounded-xl border border-jade-accent/30 bg-jade-soft/50 p-4">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-jade-accent">
            Revival Round Closed
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Revival round has already finished — 4 winners moved on to Top 16.
            New revivals are closed for this tournament.
          </p>
        </div>
      ) : (
      <div className="jade-card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-serif text-lg">
            Revived Roster ({revivedEntries.length}
            {isJadeChicken ? " / 16" : ""})
          </h3>
          {canAdminister && tournamentOpen && revivedEntries.length >= 1 && revivalTables.length === 0 ? (
            waitingRegisteredCount >= 2 ? (
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-jade-red">
                Finish Round 2 (Grup B · {waitingRegisteredCount} waiting) first
              </span>
            ) : hasNonRevivalTablesInCurrentRound ? (
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-jade-red">
                Close Round {tournament.currentRound} on Live tables first
              </span>
            ) : revivedEntries.length <= 4 ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => void advanceDirectToFinal()}
                  className="tap-press h-10 rounded-full bg-jade-accent px-5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-white disabled:opacity-50"
                >
                  Advance All {revivedEntries.length} Directly to Final →
                </button>
                {revivedEntries.length >= 2 ? (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void rollRevivalTables()}
                    className="tap-press h-10 rounded-full border border-jade-ink px-4 font-mono text-[10px] uppercase tracking-[0.12em] disabled:opacity-50"
                  >
                    Or Roll Revival Table
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => void rollRevivalTables()}
                  className="tap-press h-10 rounded-full bg-jade-accent px-5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-white disabled:opacity-50"
                >
                  Roll Revival Round ({revivedEntries.length} → Top 4)
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setManualOpen(true)}
                  className="tap-press h-10 rounded-full border border-jade-ink px-4 font-mono text-[10px] uppercase tracking-[0.12em] disabled:opacity-50"
                >
                  Undi Table Manual
                </button>
              </div>
            )
          ) : null}
        </div>

        {revivedEntries.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Belum ada member yang di-revive. Pilih dari daftar pemain yang tereliminasi di bawah.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {revivedEntries.map((entry, idx) => (
              <div
                key={entry.id}
                className="inline-flex items-center gap-2 rounded-full border border-jade-gold/50 bg-jade-gold/15 px-3 py-1 text-xs"
              >
                <span className="font-mono text-[10px] text-muted-foreground">
                  #{idx + 1}
                </span>
                <span className="font-medium">{entry.playerName}</span>
                {canAdminister && tournamentOpen && revivalTables.length === 0 ? (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void unreviveEntry(entry.id)}
                    className="ml-1 font-mono text-[10px] uppercase text-jade-red hover:underline"
                  >
                    ×
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
      )}

      {/* Revival Live Tables (same controls as Live tables tab) */}
      {revivalTables.length > 0 ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#102A20]/10 bg-white px-3 py-2 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">
              Revival Round (R{tournament.currentRound})
            </span>
            {targetPoints > 0 ? (
              <span className="ml-2 rounded-full bg-jade-soft px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-jade-accent">
                Target {targetPoints} HU · Fastest Wins
              </span>
            ) : null}
            <span className="ml-2">
              · {revivalTables.length} table{revivalTables.length === 1 ? "" : "s"} ·{" "}
              {openTables.length > 0
                ? `${openTables.length} still open (${openTables.map((t) => `T${t.tableNumber}`).join(", ")})`
                : "all revival tables closed"}
            </span>
          </div>

          {canAdminister && tournamentOpen && !revivalAlreadyDone ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() => void rollRevivalTables()}
                className="tap-press h-10 rounded-full border border-jade-ink px-4 font-mono text-[10px] uppercase tracking-[0.12em] disabled:opacity-50"
              >
                Re-roll Revival
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => setManualOpen(true)}
                className="tap-press h-10 rounded-full border border-jade-ink px-4 font-mono text-[10px] uppercase tracking-[0.12em] disabled:opacity-50"
              >
                Undi Table Manual
              </button>
              <button
                type="button"
                disabled={pending || !allTablesClosed}
                onClick={() => void closeRevivalAndAdvance()}
                className="tap-press h-10 rounded-full bg-jade-accent px-5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-white disabled:opacity-50"
              >
                Close Revival &amp; Roll {isJadeChicken ? "Final" : "Top 16"} (Pas 4)
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setUndiRound(tournament.currentRound)
                  setUndiOpen(true)
                }}
                className="tap-press h-10 rounded-full border border-jade-ink px-4 font-mono text-[10px] uppercase tracking-[0.12em] disabled:opacity-50"
              >
                Undi Animation
              </button>
            </div>
          ) : null}

          <div className="flex gap-2 overflow-x-auto pb-1">
            {revivalTables.map((table) => (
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
                Revival T{table.tableNumber} · {table.status}
              </button>
            ))}
          </div>

          {selectedTable ? (
            <div className="jade-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-serif text-xl">
                  Revival Table {selectedTable.tableNumber}
                </h3>
                <div className="flex items-center gap-2">
                  {canAdminister &&
                  tournamentOpen &&
                  !revivalAlreadyDone &&
                  selectedTable.status !== "FINISHED" ? (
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
                  <span className="rounded-full bg-jade-gold/25 px-2.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-jade-ink">
                    REVIVAL · {selectedTable.status}
                  </span>
                </div>
              </div>

              <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                {selectedTable.seats.map((seat, index) => {
                  const pts = seat.roundScore ?? 0
                  const reached =
                    seat.entryId && selectedTableAnalysis.reachedAt.get(seat.entryId)
                  return (
                    <li
                      key={index}
                      className={cn(
                        "flex items-center justify-between rounded-lg border px-3 py-2",
                        reached
                          ? "border-jade-accent/40 bg-jade-soft/40"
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
                            {revivalTables.flatMap((t) =>
                              t.id === selectedTable.id
                                ? []
                                : t.seats
                                    .filter((s) =>
                                      Boolean(s.entryId && s.playerName),
                                    )
                                    .map((s) => (
                                      <option key={s.entryId!} value={s.entryId!}>
                                        Swap w/ T{t.tableNumber}: {s.playerName}
                                      </option>
                                    )),
                            )}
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
                        {pts}
                        {targetPoints > 0 ? `/${targetPoints}` : ""} pts
                        {reached ? (
                          <span className="ml-1.5 rounded bg-jade-gold/30 px-1.5 py-0.5 text-[10px] font-semibold text-jade-ink">
                            ★ {formatWinClock(reached)}
                          </span>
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
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#102A20]/10 bg-white px-3 py-2 text-sm hover:border-jade-accent/40 hover:bg-jade-soft/30"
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
                    Waktu Hand Win Log · Revival Table {selectedTable.tableNumber}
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
                              {targetPoints > 0 ? `/${targetPoints}` : ""})
                            </span>
                          ) : null}
                        </span>
                        <span className="flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
                          <span>{formatWinClock(w.createdAt)}</span>
                          {canLogHands &&
                          tournamentOpen &&
                          !revivalAlreadyDone &&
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
                  <>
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
                  </>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Easy 1-Click Revival Picker */}
      {canAdminister &&
      tournamentOpen &&
      !revivalAlreadyDone &&
      eliminatedEligible.length > 0 &&
      remainingCap > 0 ? (
        <div className="jade-card space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-jade-accent">
                1-Click Revival Selection
              </p>
              <p className="text-xs text-muted-foreground">
                Pilih pemain tereliminasi untuk masuk Revival Round (sisa slot:{" "}
                <strong>{remainingCap}</strong>).
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  setSelectedIds(
                    filteredEliminated.slice(0, remainingCap).map((e) => e.id),
                  )
                }
                className="h-9 rounded-full border border-jade-ink px-3.5 font-mono text-[10px] uppercase tracking-[0.12em] disabled:opacity-50"
              >
                Select {Math.min(remainingCap, filteredEliminated.length)}
              </button>
              {selectedIds.length > 0 ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setSelectedIds([])}
                  className="h-9 rounded-full border border-jade-ink/30 px-3 font-mono text-[10px] uppercase tracking-[0.12em]"
                >
                  Clear
                </button>
              ) : null}
              <button
                type="button"
                disabled={pending || selectedIds.length === 0}
                onClick={() => void reviveEntries(selectedIds)}
                className="h-9 rounded-full bg-jade-accent px-4 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-white disabled:opacity-40"
              >
                Revive Selected ({selectedIds.length})
              </button>
            </div>
          </div>

          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama pemain tereliminasi…"
            className="w-full rounded-lg border border-jade-ink/20 bg-white px-3 py-2 text-sm outline-none focus:border-jade-accent"
          />

          <div className="grid max-h-72 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
            {filteredEliminated.map((entry) => {
              const checked = selectedIds.includes(entry.id)
              return (
                <div
                  key={entry.id}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
                    checked
                      ? "border-jade-accent bg-jade-soft/50"
                      : "border-jade-ink/15 bg-white",
                  )}
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedIds((prev) =>
                            prev.length >= remainingCap ? prev : [...prev, entry.id],
                          )
                        } else {
                          setSelectedIds((prev) =>
                            prev.filter((id) => id !== entry.id),
                          )
                        }
                      }}
                    />
                    <span className="truncate font-medium">
                      {entry.playerName}
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void reviveEntries([entry.id])}
                    className="shrink-0 rounded-full border border-jade-accent px-2.5 py-0.5 font-mono text-[10px] uppercase text-jade-accent hover:bg-jade-accent hover:text-white disabled:opacity-40"
                  >
                    Revive
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}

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
        onClose={() => {
          setSummaryOpen(false)
          onSwitchToTables()
        }}
        onPlayUndi={() => setUndiOpen(true)}
      />

      <UndiTableModal
        open={undiOpen}
        roundLabel={`Revival / Round ${undiRound ?? tournament.currentRound}`}
        tables={undiTables}
        onClose={() => setUndiOpen(false)}
      />

      <ManualTableModal
        open={manualOpen}
        tournamentId={tournament.id}
        roundLabel="Revival Round"
        eligibleEntries={revivedEntries}
        existingTables={revivalTables}
        revivalOnly
        onClose={() => setManualOpen(false)}
        onSaved={(r) => {
          setManualOpen(false)
          onRefresh()
          setUndiRound(r)
          setUndiOpen(true)
        }}
      />
    </div>
  )
}
