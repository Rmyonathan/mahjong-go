"use client"

import { useMemo, useState } from "react"

import { knockoutRoundLabel } from "@/lib/tournaments/bracket-labels"
import {
  canClaimRevival,
  sortStandings,
} from "@/lib/tournaments/tournament-detail"
import { advancingEntryIdsForTable } from "@/lib/tournaments/round-table-scores"
import {
  formatTournamentFeeIdr,
  isKnockoutTournamentFormat,
  tournamentEntryStatusLabel,
  type ApiTournamentDetail,
  type ApiTournamentEntry,
} from "@/lib/tournaments/types"
import {
  ChampionPodiumModal,
  type FinalWinLogItem,
  type PodiumEntry,
} from "@/components/tournaments/champion-podium-modal"
import { TournamentAdminAddPlayer } from "@/components/tournaments/tournament-admin-add-player"
import { TournamentAdminEntryControls } from "@/components/tournaments/tournament-admin-entry-row"
import { cn } from "@/lib/utils"

function statusBadgeClass(status: ApiTournamentEntry["status"]) {
  switch (status) {
    case "CHAMPION":
      return "border-jade-gold/50 bg-jade-gold/15 text-jade-ink"
    case "ACTIVE":
      return "border-jade-accent/40 bg-jade-soft text-jade-accent"
    case "REVIVED":
      return "border-jade-gold/40 bg-jade-gold/10 text-jade-ink"
    case "ELIMINATED":
      return "border-jade-red/30 bg-jade-red/5 text-jade-red"
    default:
      return "border-[#102A20]/12 bg-white text-muted-foreground"
  }
}

export function TournamentStandingsTab({
  tournament,
  userId,
  isAdmin,
  canAdminister,
  onRevive,
  onRegister,
  onRefresh,
  actionPending,
  actionError,
}: {
  tournament: ApiTournamentDetail
  userId: string | null
  isAdmin: boolean
  canAdminister: boolean
  onRevive: (entryId: string) => void
  onRegister: () => void
  onRefresh: () => void
  actionPending: boolean
  actionError: string | null
}) {
  const isKo = isKnockoutTournamentFormat(tournament.format)
  const [selectedForRevive, setSelectedForRevive] = useState<string[]>([])
  const [bulkReviving, setBulkReviving] = useState(false)
  const [bulkError, setBulkError] = useState<string | null>(null)
  const [podiumOpen, setPodiumOpen] = useState(false)
  const [approvalBusy, setApprovalBusy] = useState(false)
  const [approvalError, setApprovalError] = useState<string | null>(null)

  async function handleApproval(
    action: "approve" | "reject" | "approve_all",
    requestId?: string,
  ) {
    setApprovalBusy(true)
    setApprovalError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/register-approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId: tournament.id,
          action,
          requestId,
        }),
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) {
        setApprovalError(data.error ?? "Approval action failed")
        return
      }
      onRefresh()
    } catch {
      setApprovalError("Network error")
    } finally {
      setApprovalBusy(false)
    }
  }

  const podiumData = useMemo(() => {
    if (tournament.status !== "COMPLETED") {
      return { entries: [] as PodiumEntry[], winLogs: [] as FinalWinLogItem[] }
    }
    const finalRoundTables = tournament.tables.filter(
      (t) => t.roundNumber === tournament.currentRound,
    )
    const finalTableIds = new Set(finalRoundTables.map((t) => t.id))
    const targetPts = tournament.format === "JADE_CHICKEN" ? 6 : 0
    const reachedAt = new Map<string, string>()
    const lastWinAt = new Map<string, string>()
    const winLogs: FinalWinLogItem[] = []

    if (finalTableIds.size > 0) {
      const tableHands = tournament.hands
        .filter((h) => finalTableIds.has(h.tableId))
        .sort(
          (a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
            a.handNumber - b.handNumber,
        )
      const cumScores = new Map<string, number>()
      for (const h of tableHands) {
        for (const d of h.deltas) {
          if (!d.entryId) continue
          const next = (cumScores.get(d.entryId) ?? 0) + d.delta
          cumScores.set(d.entryId, next)
          if (d.delta > 0) {
            lastWinAt.set(d.entryId, h.createdAt)
            if (targetPts > 0 && next >= targetPts && !reachedAt.has(d.entryId)) {
              reachedAt.set(d.entryId, h.createdAt)
            }
          }
        }
        if (h.winnerEntryId) {
          const cum = cumScores.get(h.winnerEntryId) ?? 0
          winLogs.push({
            handId: h.id,
            handNumber: h.handNumber,
            winnerName: `T${h.tableNumber} · ${h.winnerName ?? "Player"}`,
            winMethod: h.winMethod,
            points: h.points,
            cumulativeScore: cum,
            reachedTarget: targetPts > 0 && cum >= targetPts,
            createdAt: h.createdAt,
          })
        }
      }
    }

    const entries: PodiumEntry[] = tournament.entries
      .filter((e) => e.finishPlace != null && e.finishPlace <= 4)
      .sort((a, b) => (a.finishPlace ?? 9) - (b.finishPlace ?? 9))
      .map((e) => ({
        entryId: e.id,
        playerName: e.playerName,
        place: e.finishPlace ?? 1,
        score: e.score,
        reachedTargetAt: reachedAt.get(e.id) ?? null,
        lastWinAt: lastWinAt.get(e.id) ?? null,
      }))

    return { entries, winLogs }
  }, [
    tournament.status,
    tournament.tables,
    tournament.currentRound,
    tournament.format,
    tournament.hands,
    tournament.entries,
  ])

  const eliminatedRevivable = useMemo(
    () =>
      tournament.entries.filter(
        (e) =>
          e.status === "ELIMINATED" &&
          e.revivalsUsed < tournament.maxRevivalsPerPlayer,
      ),
    [tournament.entries, tournament.maxRevivalsPerPlayer],
  )
  const revivedCount = useMemo(
    () => tournament.entries.filter((e) => e.status === "REVIVED").length,
    [tournament.entries],
  )
  const everRevivedIds = useMemo(
    () =>
      new Set(
        tournament.entries
          .filter((e) => e.revivalsUsed > 0 || e.status === "REVIVED")
          .map((e) => e.id),
      ),
    [tournament.entries],
  )
  const pastRevivalExists = useMemo(
    () =>
      tournament.tables.some((t) => {
        if (t.roundNumber <= 1) return false
        if (
          t.roundNumber >= tournament.currentRound &&
          tournament.status !== "COMPLETED"
        ) {
          return false
        }
        const seated = t.seats
          .map((s) => s.entryId)
          .filter((id): id is string => Boolean(id))
        return (
          seated.length > 0 && seated.every((id) => everRevivedIds.has(id))
        )
      }),
    [
      tournament.tables,
      tournament.currentRound,
      tournament.status,
      everRevivedIds,
    ],
  )
  const revivalAlreadyDone =
    tournament.status === "COMPLETED" || pastRevivalExists
  const remainingRevivalSlots =
    tournament.format === "JADE_CHICKEN"
      ? Math.max(0, 16 - revivedCount)
      : eliminatedRevivable.length

  async function reviveMany(entryIds: string[]) {
    if (entryIds.length === 0) return
    setBulkReviving(true)
    setBulkError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/revive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tournamentId: tournament.id, entryIds }),
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) {
        setBulkError(data.error ?? "Could not revive selected players")
        return
      }
      setSelectedForRevive([])
      onRefresh()
    } catch {
      setBulkError("Network error")
    } finally {
      setBulkReviving(false)
    }
  }
  const advancePerTable = Math.min(
    2,
    Math.max(1, tournament.koAdvancePerTable ?? 1),
  )
  const registeredCount = Math.max(
    tournament.entryCount,
    tournament.maxPlayers,
  )
  const liveRoundTables = tournament.tables.filter(
    (table) => table.roundNumber === tournament.currentRound,
  )

  const ranked = sortStandings(
    tournament.entries,
    isKo && tournament.status === "COMPLETED",
  )

  const showRegister =
    Boolean(userId) &&
    !tournament.myEntryId &&
    !tournament.myPendingRegistration &&
    tournament.status === "REGISTRATION" &&
    tournament.entryCount < tournament.maxPlayers

  const pendingRegistrations = tournament.pendingRegistrations ?? []

  return (
    <div className="space-y-4">
      {tournament.status === "COMPLETED" && podiumData.entries.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-[2px] border-jade-gold bg-jade-gold/15 p-4">
          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-jade-ink">
              Tournament Completed · Champion: {podiumData.entries[0]?.playerName}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Final ranking (1st–4th) by fastest time reaching{" "}
              {tournament.format === "JADE_CHICKEN" ? "6 HU points" : "top score"}.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPodiumOpen(true)}
            className="tap-press h-10 rounded-full bg-jade-ink px-5 font-mono text-[10px] uppercase tracking-[0.14em] text-white"
          >
            View Champion Podium
          </button>
        </div>
      ) : null}

      <ChampionPodiumModal
        open={podiumOpen}
        tournamentTitle={tournament.title}
        podium={podiumData.entries}
        winLogs={podiumData.winLogs}
        targetPoints={tournament.format === "JADE_CHICKEN" ? 6 : undefined}
        onClose={() => setPodiumOpen(false)}
      />

      {tournament.myPendingRegistration && !tournament.myEntryId ? (
        <div className="rounded-xl border border-jade-gold/50 bg-jade-gold/15 p-4">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-jade-ink">
            Registration Pending Approval
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Your registration request has been submitted and is waiting for Admin / Panitia approval.
          </p>
        </div>
      ) : null}

      {showRegister ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-jade-accent/30 bg-jade-soft/40 p-4">
          <p className="text-sm">
            Join this open — entry{" "}
            <span className="font-semibold">
              {formatTournamentFeeIdr(tournament.entryFeeIdr)}
            </span>{" "}
            <span className="text-xs text-muted-foreground">
              (requires admin approval)
            </span>
          </p>
          <button
            type="button"
            disabled={actionPending}
            onClick={onRegister}
            className="tap-press h-10 rounded-full bg-jade-accent px-4 font-mono text-[10px] uppercase tracking-[0.14em] text-white disabled:opacity-50"
          >
            Register now
          </button>
        </div>
      ) : null}

      {canAdminister && pendingRegistrations.length > 0 ? (
        <div className="jade-card space-y-3 border-jade-gold/60 bg-jade-gold/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-jade-ink">
                Pending Player Approvals ({pendingRegistrations.length})
              </p>
              <p className="text-xs text-muted-foreground">
                Approve players before they enter the tournament roster.
              </p>
            </div>
            <button
              type="button"
              disabled={approvalBusy}
              onClick={() => void handleApproval("approve_all")}
              className="tap-press h-9 rounded-full bg-jade-accent px-4 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-white disabled:opacity-50"
            >
              Approve All ({pendingRegistrations.length})
            </button>
          </div>
          {approvalError ? (
            <p className="font-mono text-[10px] uppercase text-jade-red">
              {approvalError}
            </p>
          ) : null}
          <ul className="grid gap-2 sm:grid-cols-2">
            {pendingRegistrations.map((req) => (
              <li
                key={req.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-jade-ink/15 bg-white px-3 py-2 text-xs"
              >
                <span className="truncate font-medium">{req.playerName}</span>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    disabled={approvalBusy}
                    onClick={() => void handleApproval("approve", req.id)}
                    className="rounded-full bg-jade-accent px-2.5 py-1 font-mono text-[10px] uppercase text-white disabled:opacity-40"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={approvalBusy}
                    onClick={() => void handleApproval("reject", req.id)}
                    className="rounded-full border border-jade-red/40 px-2.5 py-1 font-mono text-[10px] uppercase text-jade-red disabled:opacity-40"
                  >
                    Reject
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {actionError ? (
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-jade-red">
          {actionError}
        </p>
      ) : null}

      {canAdminister ? (
        <TournamentAdminAddPlayer
          tournament={tournament}
          onRefresh={onRefresh}
        />
      ) : null}

      {isKo && liveRoundTables.length > 0 ? (
        <div className="space-y-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            {knockoutRoundLabel(
              tournament.currentRound,
              registeredCount,
              advancePerTable,
              liveRoundTables.length || undefined,
              tournament.format,
            )}{" "}
            · table scores (this round only)
          </p>
          <ul className="grid gap-4 lg:grid-cols-2">
            {liveRoundTables.map((table) => {
              const seatIds = table.seats.map((seat) => seat.entryId)
              const scores = new Map<string, number>()
              for (const seat of table.seats) {
                if (seat.entryId) scores.set(seat.entryId, seat.roundScore ?? 0)
              }
              const advanceIds = new Set(
                advancingEntryIdsForTable(seatIds, scores, advancePerTable),
              )
              const ordered = [...table.seats]
                .filter((seat) => seat.entryId)
                .sort(
                  (a, b) =>
                    (b.roundScore ?? 0) - (a.roundScore ?? 0) ||
                    (a.playerName ?? "").localeCompare(b.playerName ?? ""),
                )
              return (
                <li
                  key={table.id}
                  className="rounded-xl border border-[#102A20]/10 bg-white p-4"
                >
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                    Table {table.tableNumber}
                  </p>
                  <ol className="mt-2 space-y-1.5">
                    {ordered.map((seat, idx) => (
                      <li
                        key={seat.entryId}
                        className={cn(
                          "flex justify-between rounded-lg px-2 py-1.5 text-sm",
                          advanceIds.has(seat.entryId ?? "")
                            ? "bg-jade-soft/50"
                            : "",
                        )}
                      >
                        <span>
                          {idx + 1}. {seat.playerName}
                        </span>
                        <span className="font-mono text-xs">
                          {seat.roundScore ?? 0}
                        </span>
                      </li>
                    ))}
                  </ol>
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}

      {canAdminister &&
      tournament.revivalEnabled &&
      !revivalAlreadyDone &&
      eliminatedRevivable.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-jade-gold/45 bg-jade-gold/10 px-4 py-3">
          <div className="text-xs">
            <span className="font-mono font-semibold uppercase tracking-[0.12em]">
              Revival Quick-Pick
            </span>
            <span className="ml-2 text-muted-foreground">
              {revivedCount} revived
              {tournament.format === "JADE_CHICKEN" ? " / 16 max" : ""} ·{" "}
              {eliminatedRevivable.length} eliminated available
            </span>
            {bulkError ? (
              <p className="mt-1 font-mono text-[10px] uppercase text-jade-red">
                {bulkError}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bulkReviving || remainingRevivalSlots === 0}
              onClick={() =>
                setSelectedForRevive(
                  eliminatedRevivable
                    .slice(0, remainingRevivalSlots)
                    .map((e) => e.id),
                )
              }
              className="rounded-full border border-jade-ink/25 bg-white px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] hover:bg-jade-soft disabled:opacity-40"
            >
              Select {Math.min(remainingRevivalSlots, eliminatedRevivable.length)}
            </button>
            {selectedForRevive.length > 0 ? (
              <button
                type="button"
                onClick={() => setSelectedForRevive([])}
                className="rounded-full border border-jade-ink/25 bg-white px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em]"
              >
                Clear
              </button>
            ) : null}
            <button
              type="button"
              disabled={bulkReviving || selectedForRevive.length === 0}
              onClick={() => void reviveMany(selectedForRevive)}
              className="rounded-full bg-jade-accent px-3.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-white disabled:opacity-40"
            >
              {bulkReviving
                ? "Reviving…"
                : `Revive Selected (${selectedForRevive.length})`}
            </button>
          </div>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-[#102A20]/10 bg-white">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead>
            <tr className="border-b border-[#102A20]/10 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              <th className="px-3 py-3">Rank</th>
              <th className="px-3 py-3">Player</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-3 py-3 text-right">
                {isKo && tournament.status === "COMPLETED"
                  ? "Place"
                  : isKo
                    ? "Event"
                    : "Score"}
              </th>
              <th className="px-3 py-3 text-right">Revivals</th>
              <th className="px-3 py-3" />
            </tr>
          </thead>
          <tbody>
            {ranked.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-3 py-10 text-center text-muted-foreground"
                >
                  No players registered yet.
                </td>
              </tr>
            ) : (
              ranked.map((entry, index) => {
                const isSelf = Boolean(
                  userId && entry.userId && entry.userId === userId,
                )
                const reviveEligible =
                  !revivalAlreadyDone &&
                  canClaimRevival(
                  tournament,
                  entry,
                  isSelf,
                )
                return (
                  <tr
                    key={entry.id}
                    className={cn(
                      "border-b border-[#102A20]/6 last:border-0",
                      isSelf && "bg-jade-soft/30",
                    )}
                  >
                    <td className="px-3 py-3 font-mono text-xs">{index + 1}</td>
                    <td className="px-3 py-3 font-medium">{entry.playerName}</td>
                    <td className="px-3 py-3">
                      <span
                        className={cn(
                          "inline-flex rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em]",
                          statusBadgeClass(entry.status),
                        )}
                      >
                        {tournamentEntryStatusLabel(entry.status)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right font-mono">
                      {isKo && tournament.status === "COMPLETED"
                        ? entry.finishPlace
                          ? `${entry.finishPlace}${entry.finishPlace === 1 ? "st" : entry.finishPlace === 2 ? "nd" : entry.finishPlace === 3 ? "rd" : "th"}`
                          : "—"
                        : isKo
                          ? "—"
                          : entry.score}
                    </td>
                    <td className="px-3 py-3 text-right font-mono">
                      {entry.revivalsUsed}/{tournament.maxRevivalsPerPlayer}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {canAdminister &&
                        tournament.revivalEnabled &&
                        entry.status === "ELIMINATED" &&
                        entry.revivalsUsed < tournament.maxRevivalsPerPlayer ? (
                          <>
                            <input
                              type="checkbox"
                              aria-label={`Select ${entry.playerName} for revival`}
                              checked={selectedForRevive.includes(entry.id)}
                              onChange={(e) =>
                                setSelectedForRevive((prev) =>
                                  e.target.checked
                                    ? [...prev, entry.id]
                                    : prev.filter((id) => id !== entry.id),
                                )
                              }
                              className="size-4 accent-jade-accent"
                            />
                            <button
                              type="button"
                              disabled={bulkReviving || actionPending || remainingRevivalSlots === 0}
                              onClick={() => void reviveMany([entry.id])}
                              className="tap-press rounded-full bg-jade-gold px-2.5 py-1 font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-jade-ink hover:bg-jade-gold/80 disabled:opacity-40"
                            >
                              Revive
                            </button>
                          </>
                        ) : reviveEligible ? (
                          <button
                            type="button"
                            disabled={actionPending}
                            onClick={() => onRevive(entry.id)}
                            className="tap-press rounded-full border border-jade-gold/50 bg-jade-gold/10 px-3 py-1 font-mono text-[9px] uppercase tracking-[0.1em] disabled:opacity-50"
                          >
                            Buy revival (
                            {formatTournamentFeeIdr(tournament.revivalFeeIdr)})
                          </button>
                        ) : null}
                        {isAdmin ? (
                          <TournamentAdminEntryControls
                            tournamentId={tournament.id}
                            entry={entry}
                            onUpdated={onRefresh}
                          />
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}