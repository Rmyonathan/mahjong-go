"use client"

import Link from "next/link"
import { useParams, useSearchParams } from "next/navigation"
import {
  ArrowLeft,
  Crown,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  Shuffle,
  Sparkles,
  Timer,
  Trophy,
  Tv,
} from "lucide-react"
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"

import { knockoutRoundLabel } from "@/lib/tournaments/bracket-labels"
import {
  analyzeTableHands,
  computeRevivalAdvancingSet,
  rankByFastestTarget,
} from "@/lib/tournaments/jade-chicken-ranking"
import { advancingEntryIdsForTable } from "@/lib/tournaments/round-table-scores"
import { canAdministerTournament } from "@/lib/tournaments/staff"
import { BYE_SEAT_LABEL } from "@/lib/tournaments/table-roll"
import {
  isKnockoutTournamentFormat,
  tournamentFormatLabel,
  type ApiTournamentDetail,
  type ApiTournamentTable,
} from "@/lib/tournaments/types"
import { cn } from "@/lib/utils"

type TvView = "tables" | "scoreboard" | "knockout" | "undian"

const TV_VIEWS: { id: TvView; label: string }[] = [
  { id: "tables", label: "Live All Tables" },
  { id: "scoreboard", label: "Live Scoreboard" },
  { id: "knockout", label: "Live Knockout" },
  { id: "undian", label: "Live Undian" },
]

const WIND_GLYPHS = ["東 TONG", "南 NAN", "西 XI", "北 PEI"]
const DICE_FACES = ["⚀", "⚁", "⚂", "⚃", "⚄", "⚅"]

function formatClock(iso: string | null) {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
}

function TvScreenInner() {
  const params = useParams()
  const searchParams = useSearchParams()
  const id = typeof params.id === "string" ? params.id : ""

  const initialView = ((): TvView => {
    const v = searchParams.get("view")
    if (v === "tables" || v === "scoreboard" || v === "knockout" || v === "undian") {
      return v
    }
    return "tables"
  })()

  const [view, setView] = useState<TvView>(initialView)
  const [tournament, setTournament] = useState<ApiTournamentDetail | null>(null)
  const [authUser, setAuthUser] = useState<{
    id: string
    role?: "ADMIN" | "MEMBER"
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [autoRotate, setAutoRotate] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [rollingTv, setRollingTv] = useState(false)

  // Undian dice-roll per-player animation state
  const [undiShuffling, setUndiShuffling] = useState(false)
  const [undiTick, setUndiTick] = useState(0)
  const [revealedSeatCount, setRevealedSeatCount] = useState(0)
  const prevTableIdsKeyRef = useRef<string>("")

  const refresh = useCallback(async () => {
    if (!id) return
    try {
      const res = await fetch(`/api/tournaments/${id}`, { cache: "no-store" })
      const data = (await res.json()) as {
        tournament?: ApiTournamentDetail
        error?: string
      }
      if (!res.ok || !data.tournament) {
        setError(data.error ?? "Could not load tournament")
        return
      }
      setTournament(data.tournament)
      setError(null)
      setLastUpdated(new Date())
    } catch {
      setError("Network error")
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void refresh()
    void fetch("/api/auth/me")
      .then(async (res) => {
        if (!res.ok) return null
        const data = (await res.json()) as {
          user?: { id: string; role?: "ADMIN" | "MEMBER" } | null
        }
        return data.user ?? null
      })
      .then(setAuthUser)
      .catch(() => setAuthUser(null))
    const timer = window.setInterval(() => {
      void refresh()
    }, 3500)
    return () => window.clearInterval(timer)
  }, [refresh])

  useEffect(() => {
    if (!autoRotate) return
    const cycle: TvView[] = ["tables", "scoreboard", "knockout"]
    const timer = window.setInterval(() => {
      setView((prev) => {
        const idx = cycle.indexOf(prev)
        return cycle[(idx + 1) % cycle.length] ?? "tables"
      })
    }, 12000)
    return () => window.clearInterval(timer)
  }, [autoRotate])

  useEffect(() => {
    function onFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener("fullscreenchange", onFsChange)
    return () => document.removeEventListener("fullscreenchange", onFsChange)
  }, [])

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen().catch(() => undefined)
    } else {
      void document.exitFullscreen().catch(() => undefined)
    }
  }

  const triggerUndiShuffle = useCallback(() => {
    setUndiShuffling(true)
    setUndiTick(0)
    setRevealedSeatCount(0)
  }, [])

  const totalUndiSeats = useMemo(
    () =>
      (tournament?.tables ?? [])
        .filter((t) => t.roundNumber === tournament?.currentRound)
        .reduce((sum, t) => sum + t.seats.length, 0),
    [tournament?.tables, tournament?.currentRound],
  )

  useEffect(() => {
    if (!undiShuffling) return
    const tickTimer = window.setInterval(() => {
      setUndiTick((t) => t + 1)
    }, 90)

    let revealTimer: number | undefined
    const warmup = window.setTimeout(() => {
      setRevealedSeatCount(1)
      revealTimer = window.setInterval(() => {
        setRevealedSeatCount((prev) => {
          const next = prev + 1
          if (totalUndiSeats > 0 && next >= totalUndiSeats) {
            window.clearInterval(tickTimer)
            if (revealTimer) window.clearInterval(revealTimer)
            setUndiShuffling(false)
            return totalUndiSeats
          }
          return next
        })
      }, 380)
    }, 950)

    return () => {
      window.clearInterval(tickTimer)
      window.clearTimeout(warmup)
      if (revealTimer) window.clearInterval(revealTimer)
    }
  }, [undiShuffling, totalUndiSeats])

  const isKo = tournament ? isKnockoutTournamentFormat(tournament.format) : false
  const isJadeChicken = tournament?.format === "JADE_CHICKEN"
  const advancePerTable = Math.min(
    2,
    Math.max(1, tournament?.koAdvancePerTable ?? 1),
  )
  const registeredCount = tournament
    ? Math.max(tournament.entryCount, tournament.maxPlayers)
    : 0

  const currentRoundTables = useMemo(() => {
    if (!tournament) return []
    return tournament.tables
      .filter((t) => t.roundNumber === tournament.currentRound)
      .sort((a, b) => a.tableNumber - b.tableNumber)
  }, [tournament])

  // Auto-trigger Undian dice-roll animation when new/re-rolled tables appear from app
  useEffect(() => {
    const key = currentRoundTables
      .map(
        (t) =>
          `${t.roundNumber}:${t.id}:${t.seats.map((s) => s.entryId ?? "").join(",")}`,
      )
      .join("|")
    if (
      prevTableIdsKeyRef.current &&
      key &&
      key !== prevTableIdsKeyRef.current &&
      view === "undian"
    ) {
      triggerUndiShuffle()
    }
    prevTableIdsKeyRef.current = key
  }, [currentRoundTables, view, triggerUndiShuffle])

  const canAdminister = Boolean(
    authUser &&
      tournament &&
      canAdministerTournament(
        authUser.id,
        authUser.role ?? "MEMBER",
        tournament.createdById,
        tournament.panitiaUserIds ?? [],
      ),
  )

  async function handleTvRollUndi() {
    if (!tournament || rollingTv) return
    setRollingTv(true)
    try {
      const res = await fetch(`/api/tournaments/actions/tables-roll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId: tournament.id,
          advanceRound: false,
          finishPreviousRound: true,
          revivalOnly: isCurrentRoundRevival,
        }),
      })
      const data = (await res.json()) as { error?: string }
      if (!res.ok) {
        window.alert(data.error ?? "Could not roll tables")
        return
      }
      await refresh()
      triggerUndiShuffle()
    } finally {
      setRollingTv(false)
    }
  }

  const everRevivedIds = useMemo(
    () =>
      new Set(
        (tournament?.entries ?? [])
          .filter((e) => e.revivalsUsed > 0 || e.status === "REVIVED")
          .map((e) => e.id),
      ),
    [tournament?.entries],
  )

  const isCurrentRoundRevival = useMemo(() => {
    if (currentRoundTables.length === 0 || !tournament) return false
    const revivedNow = new Set(
      tournament.entries
        .filter((e) => e.status === "REVIVED")
        .map((e) => e.id),
    )
    const seated = currentRoundTables.flatMap((t) =>
      t.seats.map((s) => s.entryId).filter((eid): eid is string => Boolean(eid)),
    )
    return (
      seated.length > 0 &&
      (seated.every((eid) => revivedNow.has(eid)) ||
        (tournament.currentRound === 2 &&
          seated.every((eid) => everRevivedIds.has(eid))))
    )
  }, [currentRoundTables, tournament, everRevivedIds])

  const waitingRegisteredCount = (tournament?.entries ?? []).filter(
    (e) => e.status === "REGISTERED",
  ).length
  const everRevivedExists = (tournament?.entries ?? []).some(
    (e) => e.revivalsUsed > 0 || e.status === "REVIVED",
  )
  const isCurrentRoundFinal = Boolean(
    tournament &&
      isKo &&
      !isCurrentRoundRevival &&
      (isJadeChicken
        ? waitingRegisteredCount === 0 &&
          (tournament.currentRound >= 3 ||
            (tournament.currentRound === 1 &&
              tournament.entryCount <= 16 &&
              currentRoundTables.length > 0 &&
              currentRoundTables.length <= 4) ||
            (currentRoundTables.length > 0 &&
              currentRoundTables.length <= 4 &&
              tournament.currentRound > 1 &&
              (!tournament.revivalEnabled || everRevivedExists)) ||
            currentRoundTables.length === 1)
        : currentRoundTables.length === 1),
  )

  const targetPoints = isJadeChicken
    ? isCurrentRoundFinal
      ? 6
      : isCurrentRoundRevival
        ? 4
        : 5
    : 0

  const currentRoundLabel = useMemo(() => {
    if (!tournament) return "Round"
    if (!isKo) return `Round ${tournament.currentRound}`
    return knockoutRoundLabel(
      tournament.currentRound,
      registeredCount,
      advancePerTable,
      currentRoundTables.length || undefined,
      tournament.format,
      isCurrentRoundRevival,
    )
  }, [
    tournament,
    isKo,
    registeredCount,
    advancePerTable,
    currentRoundTables.length,
    isCurrentRoundRevival,
  ])

  // Compute reachedTargetAt & recent win logs for the current round
  const roundAnalytics = useMemo(() => {
    const reachedAt = new Map<string, string>()
    const lastWinAt = new Map<string, string>()
    const recentWins: {
      id: string
      handNumber: number
      tableNumber: number
      winnerName: string
      winMethod: "SELF_DRAW" | "DISCARD" | "DRAW"
      cumulative: number
      reachedTarget: boolean
      createdAt: string
    }[] = []

    if (!tournament) return { reachedAt, lastWinAt, recentWins }

    const tableIds = new Set(currentRoundTables.map((t) => t.id))
    const handsAsc = tournament.hands
      .filter((h) => tableIds.has(h.tableId))
      .sort(
        (a, b) =>
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
          a.handNumber - b.handNumber,
      )

    const cum = new Map<string, number>()
    for (const h of handsAsc) {
      for (const d of h.deltas) {
        if (!d.entryId) continue
        const next = (cum.get(d.entryId) ?? 0) + d.delta
        cum.set(d.entryId, next)
        if (d.delta > 0) {
          lastWinAt.set(d.entryId, h.createdAt)
          if (
            targetPoints > 0 &&
            next >= targetPoints &&
            !reachedAt.has(d.entryId)
          ) {
            reachedAt.set(d.entryId, h.createdAt)
          }
        }
      }
      if (h.winnerEntryId) {
        const c = cum.get(h.winnerEntryId) ?? 0
        recentWins.push({
          id: h.id,
          handNumber: h.handNumber,
          tableNumber: h.tableNumber,
          winnerName: h.winnerName ?? "Player",
          winMethod: h.winMethod,
          cumulative: c,
          reachedTarget: targetPoints > 0 && c >= targetPoints,
          createdAt: h.createdAt,
        })
      }
    }

    return {
      reachedAt,
      lastWinAt,
      recentWins: recentWins.reverse(),
    }
  }, [tournament, currentRoundTables, targetPoints])

  // Live Scoreboard rows (current round seated players ranked by fastest-to-target, then score)
  const scoreboardRows = useMemo(() => {
    if (!tournament) return []
    const rows: {
      entryId: string
      playerName: string
      tableNumber: number
      score: number
      reachedAt: string | null
      lastWinAt: string | null
      isTableLeader: boolean
    }[] = []

    for (const table of currentRoundTables) {
      const seatIds = table.seats.map((s) => s.entryId)
      const scores = new Map<string, number>()
      for (const s of table.seats) {
        if (s.entryId) scores.set(s.entryId, s.roundScore ?? 0)
      }
      const advSet = new Set(
        advancingEntryIdsForTable(seatIds, scores, advancePerTable),
      )

      for (const s of table.seats) {
        if (!s.entryId || !s.playerName) continue
        rows.push({
          entryId: s.entryId,
          playerName: s.playerName,
          tableNumber: table.tableNumber,
          score: s.roundScore ?? 0,
          reachedAt: roundAnalytics.reachedAt.get(s.entryId) ?? null,
          lastWinAt: roundAnalytics.lastWinAt.get(s.entryId) ?? null,
          isTableLeader: advSet.has(s.entryId),
        })
      }
    }

    rows.sort((a, b) => {
      if (a.reachedAt && b.reachedAt) {
        return (
          new Date(a.reachedAt).getTime() - new Date(b.reachedAt).getTime()
        )
      }
      if (a.reachedAt) return -1
      if (b.reachedAt) return 1
      if (b.score !== a.score) return b.score - a.score
      if (a.lastWinAt && b.lastWinAt) {
        return (
          new Date(a.lastWinAt).getTime() - new Date(b.lastWinAt).getTime()
        )
      }
      if (a.lastWinAt) return -1
      if (b.lastWinAt) return 1
      return a.tableNumber - b.tableNumber || a.playerName.localeCompare(b.playerName)
    })

    return rows
  }, [tournament, currentRoundTables, advancePerTable, roundAnalytics])

  const serializedHands = useMemo(
    () =>
      (tournament?.hands ?? []).map((h) => ({
        ...h,
        deltasJson: JSON.stringify(h.deltas.map((d) => d.delta)),
      })),
    [tournament?.hands],
  )

  // Knockout rounds grouped
  const knockoutRounds = useMemo(() => {
    if (!tournament) return []
    const map = new Map<number, ApiTournamentTable[]>()
    for (const t of tournament.tables) {
      const list = map.get(t.roundNumber) ?? []
      list.push(t)
      map.set(t.roundNumber, list)
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a - b)
      .map(([roundNumber, tables]) => {
        const seatedIds = tables.flatMap((t) =>
          t.seats.map((s) => s.entryId).filter((eid): eid is string => Boolean(eid)),
        )
        const isRevival =
          roundNumber > 1 &&
          seatedIds.length > 0 &&
          seatedIds.every((eid) => everRevivedIds.has(eid))
        return {
          roundNumber,
          isRevival,
          label: isKo
            ? knockoutRoundLabel(
                roundNumber,
                registeredCount,
                advancePerTable,
                tables.length,
                tournament.format,
                isRevival,
              )
            : `Round ${roundNumber}`,
          tables: [...tables].sort((a, b) => a.tableNumber - b.tableNumber),
        }
      })
  }, [tournament, isKo, registeredCount, advancePerTable, everRevivedIds])

  const waitingRegisteredPlayers = useMemo(
    () =>
      (tournament?.entries ?? [])
        .filter((e) => e.status === "REGISTERED")
        .map((e) => e.playerName),
    [tournament?.entries],
  )
  const undiPoolNames = useMemo(() => {
    if (!tournament) return []
    if (currentRoundTables.length > 0) {
      return [
        ...currentRoundTables
          .flatMap((t) => t.seats.map((s) => s.playerName))
          .filter((n): n is string => Boolean(n)),
        ...waitingRegisteredPlayers,
      ]
    }
    return tournament.entries
      .filter((e) => e.status === "REGISTERED" || e.status === "ACTIVE" || e.status === "REVIVED")
      .map((e) => e.playerName)
  }, [tournament, currentRoundTables, waitingRegisteredPlayers])

  const podiumEntries = useMemo(() => {
    if (!tournament || tournament.status !== "COMPLETED") return []
    return tournament.entries
      .filter((e) => e.finishPlace != null && e.finishPlace <= 4)
      .sort((a, b) => (a.finishPlace ?? 9) - (b.finishPlace ?? 9))
  }, [tournament])

  if (loading) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0B1C15] text-[#F6F4EE]">
        <p className="font-mono text-xs uppercase tracking-[0.22em] text-emerald-300">
          Connecting TV Broadcast…
        </p>
      </div>
    )
  }

  if (error || !tournament) {
    return (
      <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-[#0B1C15] p-6 text-[#F6F4EE]">
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-red-400">
          {error ?? "Tournament not found"}
        </p>
        <Link
          href={`/tournaments/${id}`}
          className="rounded-full border border-emerald-400/40 px-4 py-2 font-mono text-xs uppercase tracking-[0.14em]"
        >
          ← Back to Tournament
        </Link>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-[100] flex flex-col overflow-hidden bg-[#0A1913] text-[#F6F4EE]">
      {/* Top Broadcast Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-emerald-400/20 bg-[#0E241B] px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          <Link
            href={`/tournaments/${tournament.id}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 font-mono text-[10px] uppercase tracking-[0.14em] text-white/80 hover:bg-white/10"
          >
            <ArrowLeft className="size-3.5" />
            Hub
          </Link>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-300">
              <span className="size-2 rounded-full bg-emerald-400 animate-pulse" />
              LIVE TV
            </span>
            <h1 className="font-serif text-lg uppercase tracking-tight sm:text-2xl">
              {tournament.title}
            </h1>
            <span className="hidden rounded-full border border-amber-300/30 bg-amber-400/10 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-amber-200 sm:inline-block">
              {tournamentFormatLabel(tournament.format)} · {currentRoundLabel}
              {targetPoints > 0 ? ` · Target ${targetPoints} HU` : ""}
            </span>
          </div>
        </div>

        {/* View Switcher & Broadcast Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {TV_VIEWS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setAutoRotate(false)
                setView(tab.id)
              }}
              className={cn(
                "rounded-full px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] transition",
                view === tab.id
                  ? "bg-emerald-500 font-semibold text-[#07150F]"
                  : "border border-white/15 bg-white/5 text-white/80 hover:bg-white/10",
              )}
            >
              {tab.label}
            </button>
          ))}

          <div className="mx-1 hidden h-5 w-px bg-white/15 sm:block" />

          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em]",
              autoRotate
                ? "border-amber-400/60 bg-amber-400/20 text-amber-200"
                : "border-white/15 bg-white/5 text-white/75",
            )}
            title="Auto-rotate views every 12 seconds"
          >
            {autoRotate ? <Pause className="size-3" /> : <Play className="size-3" />}
            Auto
          </button>

          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex size-8 items-center justify-center rounded-full border border-white/15 bg-white/5 text-white/80 hover:bg-white/10"
            title="Refresh now"
          >
            <RefreshCw className="size-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex size-8 items-center justify-center rounded-full border border-white/15 bg-white/5 text-white/80 hover:bg-white/10"
            title="Toggle fullscreen"
          >
            {isFullscreen ? (
              <Minimize2 className="size-3.5" />
            ) : (
              <Maximize2 className="size-3.5" />
            )}
          </button>
        </div>
      </header>

      {/* Main TV Viewport */}
      <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        {/* VIEW 1: LIVE ALL TABLES */}
        {view === "tables" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-emerald-300">
                  {currentRoundLabel} · {currentRoundTables.length} Table
                  {currentRoundTables.length === 1 ? "" : "s"}
                  {targetPoints > 0 ? ` · First to ${targetPoints} HU` : ""}
                </p>
              </div>
              {lastUpdated ? (
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/50">
                  Sync {lastUpdated.toLocaleTimeString("id-ID")}
                </p>
              ) : null}
            </div>

            {currentRoundTables.length === 0 ? (
              <div className="flex min-h-[55vh] flex-col items-center justify-center rounded-2xl border border-white/10 bg-white/5 p-8 text-center">
                <Tv className="size-10 text-emerald-300/70" />
                <p className="mt-3 font-serif text-2xl">
                  Waiting for {currentRoundLabel} Table Draw
                </p>
                <p className="mt-1 text-sm text-white/60">
                  Tables will appear here automatically as soon as the director rolls seating.
                </p>
              </div>
            ) : (
              <div
                className={cn(
                  "grid gap-3",
                  currentRoundTables.length <= 1
                    ? "mx-auto max-w-2xl grid-cols-1"
                    : currentRoundTables.length <= 4
                      ? "grid-cols-1 md:grid-cols-2"
                      : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
                )}
              >
                {currentRoundTables.map((table) => {
                  const seatIds = table.seats.map((s) => s.entryId)
                  const scores = new Map<string, number>()
                  for (const s of table.seats) {
                    if (s.entryId) scores.set(s.entryId, s.roundScore ?? 0)
                  }
                  const advSet = new Set(
                    advancingEntryIdsForTable(seatIds, scores, advancePerTable),
                  )
                  const isFinished = table.status === "FINISHED"

                  return (
                    <div
                      key={table.id}
                      className={cn(
                        "rounded-xl border p-3.5 transition",
                        isFinished
                          ? "border-white/15 bg-[#11241B]/70"
                          : "border-emerald-400/30 bg-[#122B20] shadow-[0_0_24px_rgba(16,185,129,0.08)]",
                      )}
                    >
                      <div className="flex items-center justify-between border-b border-white/10 pb-2">
                        <span className="font-serif text-lg font-semibold">
                          Table {table.tableNumber}
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em]",
                            isFinished
                              ? "bg-white/10 text-white/60"
                              : "bg-emerald-500/20 text-emerald-300",
                          )}
                        >
                          {!isFinished ? (
                            <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          ) : null}
                          {table.status}
                        </span>
                      </div>

                      <ul className="mt-2.5 space-y-1.5">
                        {table.seats.map((seat, idx) => {
                          const pts = seat.roundScore ?? 0
                          const reached = seat.entryId
                            ? roundAnalytics.reachedAt.get(seat.entryId)
                            : null
                          const isLeader =
                            Boolean(seat.entryId) && advSet.has(seat.entryId!)
                          return (
                            <li
                              key={idx}
                              className={cn(
                                "flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm",
                                reached
                                  ? "border border-amber-400/50 bg-amber-400/15 text-amber-100"
                                  : isLeader && pts > 0
                                    ? "bg-emerald-500/15 text-emerald-100"
                                    : "bg-black/20 text-white/85",
                              )}
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <span className="font-mono text-[10px] text-white/50">
                                  {["東", "南", "西", "北"][idx]}
                                </span>
                                <span className="truncate font-medium">
                                  {seat.playerName ?? BYE_SEAT_LABEL}
                                </span>
                              </span>
                              <span className="ml-2 shrink-0 font-mono text-xs font-semibold">
                                {pts}
                                {targetPoints > 0 ? `/${targetPoints}` : ""}
                                {reached ? (
                                  <span className="ml-1.5 text-[10px] text-amber-300">
                                    ★ {formatClock(reached)}
                                  </span>
                                ) : null}
                              </span>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ) : null}

        {/* VIEW 2: LIVE SCOREBOARD */}
        {view === "scoreboard" ? (
          <div className="space-y-6">
            {tournament.status === "COMPLETED" && podiumEntries.length > 0 ? (
              <div className="rounded-2xl border border-amber-400/40 bg-gradient-to-b from-amber-500/15 to-[#10261C] p-6">
                <div className="text-center">
                  <p className="inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-[0.2em] text-amber-300">
                    <Crown className="size-4" />
                    Official Tournament Champions
                  </p>
                  <h2 className="mt-1 font-serif text-3xl uppercase sm:text-4xl">
                    Final Podium
                  </h2>
                </div>
                <div className="mt-6 grid gap-4 sm:grid-cols-4">
                  {podiumEntries.map((entry) => (
                    <div
                      key={entry.id}
                      className={cn(
                        "rounded-xl border p-4 text-center",
                        entry.finishPlace === 1
                          ? "border-amber-400 bg-amber-400/20"
                          : "border-white/15 bg-black/25",
                      )}
                    >
                      <p className="font-serif text-3xl font-bold text-amber-300">
                        #{entry.finishPlace}
                      </p>
                      <p className="mt-1 font-serif text-xl">{entry.playerName}</p>
                      <p className="mt-1 font-mono text-xs text-emerald-300">
                        {entry.score} pts
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
              {/* Live Leaderboard */}
              <div className="rounded-2xl border border-white/15 bg-[#10261C] p-5">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-emerald-300">
                      {currentRoundLabel} · Live Ranking
                    </p>
                    <h2 className="font-serif text-2xl uppercase">
                      Scoreboard {targetPoints > 0 ? `(Target ${targetPoints} HU)` : ""}
                    </h2>
                  </div>
                  <Trophy className="size-6 text-amber-300" />
                </div>

                {scoreboardRows.length === 0 ? (
                  <p className="py-10 text-center text-sm text-white/60">
                    No active tables in {currentRoundLabel} yet.
                  </p>
                ) : (
                  <div className="mt-3 max-h-[65vh] overflow-y-auto pr-1">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-white/10 font-mono text-[10px] uppercase tracking-[0.14em] text-white/50">
                        <tr>
                          <th className="py-2 pr-2">#</th>
                          <th className="py-2 pr-2">Player</th>
                          <th className="py-2 pr-2">Table</th>
                          <th className="py-2 pr-2 text-right">Score</th>
                          <th className="py-2 text-right">Target Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/10">
                        {scoreboardRows.map((row, idx) => (
                          <tr
                            key={row.entryId}
                            className={cn(
                              row.reachedAt
                                ? "bg-amber-400/15 text-amber-100"
                                : row.isTableLeader && row.score > 0
                                  ? "bg-emerald-500/10"
                                  : "",
                            )}
                          >
                            <td className="py-2.5 pr-2 font-mono text-xs text-white/60">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 pr-2 font-medium">
                              {row.playerName}
                            </td>
                            <td className="py-2.5 pr-2 font-mono text-xs text-white/70">
                              T{row.tableNumber}
                            </td>
                            <td className="py-2.5 pr-2 text-right font-mono font-semibold text-emerald-300">
                              {row.score}
                              {targetPoints > 0 ? `/${targetPoints}` : ""}
                            </td>
                            <td className="py-2.5 text-right font-mono text-xs">
                              {row.reachedAt ? (
                                <span className="inline-flex items-center gap-1 rounded bg-amber-400/25 px-2 py-0.5 text-amber-200">
                                  <Timer className="size-3" />
                                  {formatClock(row.reachedAt)}
                                </span>
                              ) : row.lastWinAt ? (
                                <span className="text-white/50">
                                  {formatClock(row.lastWinAt)}
                                </span>
                              ) : (
                                "—"
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Live Hand Win Ticker */}
              <div className="rounded-2xl border border-white/15 bg-[#10261C] p-5">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-amber-300">
                      Real-Time Feed
                    </p>
                    <h2 className="font-serif text-2xl uppercase">
                      Waktu Hand Win
                    </h2>
                  </div>
                  <Timer className="size-5 text-emerald-300" />
                </div>

                {roundAnalytics.recentWins.length === 0 ? (
                  <p className="py-10 text-center text-sm text-white/60">
                    Waiting for first winning hand…
                  </p>
                ) : (
                  <ul className="mt-3 max-h-[65vh] space-y-2 overflow-y-auto pr-1">
                    {roundAnalytics.recentWins.slice(0, 30).map((w) => (
                      <li
                        key={w.id}
                        className={cn(
                          "flex items-center justify-between rounded-xl border px-3 py-2 text-xs",
                          w.reachedTarget
                            ? "border-amber-400/50 bg-amber-400/15"
                            : "border-white/10 bg-black/25",
                        )}
                      >
                        <div>
                          <p className="font-semibold text-white">
                            T{w.tableNumber} · {w.winnerName}
                          </p>
                          <p className="font-mono text-[10px] text-emerald-300">
                            {w.winMethod === "SELF_DRAW" ? "Zimo +2" : "Discard +1"} →{" "}
                            {w.cumulative}
                            {targetPoints > 0 ? `/${targetPoints} HU` : " pts"}
                            {w.reachedTarget ? " ★ TARGET!" : ""}
                          </p>
                        </div>
                        <span className="font-mono text-[11px] text-white/70">
                          {formatClock(w.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        ) : null}

        {/* VIEW 3: LIVE KNOCKOUT */}
        {view === "knockout" ? (
          <div className="space-y-6">
            {knockoutRounds.length === 0 ? (
              <div className="flex min-h-[55vh] items-center justify-center rounded-2xl border border-white/10 bg-white/5 p-8 text-center">
                <p className="font-serif text-2xl text-white/75">
                  Bracket will appear once Round 1 tables are rolled.
                </p>
              </div>
            ) : (
              <div className="grid gap-6 lg:grid-cols-3">
                {knockoutRounds.map((round) => (
                  <section
                    key={round.roundNumber}
                    className="rounded-2xl border border-white/15 bg-[#10261C] p-4"
                  >
                    <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                      <h2 className="font-serif text-xl uppercase text-emerald-300">
                        {round.label}
                      </h2>
                      <span className="font-mono text-[10px] uppercase text-white/50">
                        {round.tables.length} table
                        {round.tables.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    <div className="mt-3 max-h-[68vh] space-y-3 overflow-y-auto pr-1">
                      {(() => {
                        const revivalAdv = round.isRevival
                          ? computeRevivalAdvancingSet(
                              round.tables.map((t) => ({
                                id: t.id,
                                seatEntryIds: t.seats.map((s) => s.entryId),
                              })),
                              serializedHands,
                              4,
                            )
                          : null

                        return round.tables.map((table) => {
                          const seatIds = table.seats.map((s) => s.entryId)
                          const scores = new Map<string, number>()
                          for (const s of table.seats) {
                            if (s.entryId) scores.set(s.entryId, s.roundScore ?? 0)
                          }
                          const advSet = revivalAdv
                            ? revivalAdv
                            : new Set(
                                isJadeChicken
                                  ? rankByFastestTarget(
                                      seatIds,
                                      analyzeTableHands(
                                        serializedHands,
                                        table.id,
                                        seatIds,
                                        round.label === "Final" ? 6 : 5,
                                      ),
                                    )
                                      .slice(0, advancePerTable)
                                      .map((r) => r.entryId)
                                  : advancingEntryIdsForTable(
                                      seatIds,
                                      scores,
                                      advancePerTable,
                                    ),
                              )
                          const finished = table.status === "FINISHED"

                        return (
                          <div
                            key={table.id}
                            className="rounded-xl border border-white/10 bg-black/25 p-3"
                          >
                            <div className="flex items-center justify-between font-mono text-[10px] uppercase text-white/60">
                              <span>Table {table.tableNumber}</span>
                              <span>{table.status}</span>
                            </div>
                            <ul className="mt-2 space-y-1">
                              {table.seats.map((seat, idx) => {
                                const isAdv =
                                  finished &&
                                  Boolean(seat.entryId) &&
                                  advSet.has(seat.entryId!)
                                const isOut =
                                  finished &&
                                  Boolean(seat.entryId) &&
                                  !advSet.has(seat.entryId!)
                                return (
                                  <li
                                    key={idx}
                                    className={cn(
                                      "flex items-center justify-between rounded px-2 py-1 text-xs",
                                      isAdv
                                        ? "bg-emerald-500/20 font-semibold text-emerald-200"
                                        : isOut
                                          ? "text-white/40 line-through"
                                          : "text-white/85",
                                    )}
                                  >
                                    <span className="truncate">
                                      {seat.playerName ?? BYE_SEAT_LABEL}
                                    </span>
                                    <span className="ml-2 font-mono">
                                      {seat.roundScore ?? 0}
                                    </span>
                                  </li>
                                )
                              })}
                            </ul>
                          </div>
                        )
                      })
                      })()}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {/* VIEW 4: LIVE UNDIAN */}
        {view === "undian" ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-400/25 bg-[#10261C] p-4">
              <div>
                <p className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-emerald-300">
                  {undiShuffling ? (
                    <Shuffle className="size-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="size-3.5" />
                  )}
                  {undiShuffling
                    ? `Mengundi Meja · ${currentRoundLabel}…`
                    : `Live Undian · ${currentRoundLabel}`}
                </p>
                <h2 className="mt-1 font-serif text-2xl uppercase sm:text-3xl">
                  {undiShuffling
                    ? "Shuffling Players & Winds (東 南 西 北)…"
                    : currentRoundTables.length > 0
                      ? `${currentRoundTables.length} Tables Drawn`
                      : "Waiting for Table Draw"}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canAdminister && tournament.status !== "COMPLETED" ? (
                  <button
                    type="button"
                    onClick={() => void handleTvRollUndi()}
                    disabled={rollingTv || undiShuffling}
                    className="inline-flex h-10 items-center gap-2 rounded-full bg-amber-400 px-5 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#07150F] disabled:opacity-40"
                  >
                    <span className={rollingTv ? "animate-spin" : ""}>🎲</span>
                    {rollingTv
                      ? "Rolling…"
                      : currentRoundTables.length > 0
                        ? "Re-roll & Undi"
                        : `Roll & Undi ${currentRoundLabel}`}
                  </button>
                ) : null}
                {undiShuffling ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRevealedSeatCount(totalUndiSeats)
                      setUndiShuffling(false)
                    }}
                    className="inline-flex h-10 items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 font-mono text-[11px] uppercase tracking-[0.14em] text-white"
                  >
                    Skip Animation
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={triggerUndiShuffle}
                    disabled={currentRoundTables.length === 0}
                    className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#07150F] disabled:opacity-40"
                  >
                    <Shuffle className="size-3.5" />
                    Replay Dice Undi
                  </button>
                )}
              </div>
            </div>

            {currentRoundTables.length === 0 ? (
              <div className="flex min-h-[50vh] flex-col items-center justify-center rounded-2xl border border-white/10 bg-white/5 p-8 text-center">
                <Shuffle className="size-10 text-emerald-300/70" />
                <p className="mt-3 font-serif text-2xl">
                  Ready for {currentRoundLabel} Undian
                </p>
                <p className="mt-1 text-sm text-white/60">
                  As soon as the director clicks Roll Tables, the draw will animate live on this screen.
                </p>
              </div>
            ) : (
              <div
                className={cn(
                  "grid gap-3",
                  currentRoundTables.length <= 4
                    ? "grid-cols-1 md:grid-cols-2"
                    : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
                )}
              >
                {currentRoundTables.map((table, tableIdx) => (
                  <div
                    key={table.id}
                    className={cn(
                      "rounded-xl border p-3.5 transition-all duration-500",
                      undiShuffling
                        ? "animate-pulse border-amber-400/50 bg-amber-400/10"
                        : "border-emerald-400/30 bg-[#122B20]",
                    )}
                  >
                    <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-emerald-300">
                      Table {table.tableNumber}
                    </p>
                    <ul className="mt-2.5 space-y-1.5">
                      {table.seats.map((seat, seatIdx) => {
                        const globalSeatIdx = tableIdx * 4 + seatIdx
                        const isRevealed =
                          !undiShuffling || globalSeatIdx < revealedSeatCount
                        const isRollingNow =
                          undiShuffling && globalSeatIdx === revealedSeatCount
                        const diceFace =
                          DICE_FACES[(undiTick + globalSeatIdx) % DICE_FACES.length]
                        const randomName =
                          undiPoolNames.length > 0
                            ? undiPoolNames[
                                (undiTick + tableIdx * 4 + seatIdx) %
                                  undiPoolNames.length
                              ]
                            : "—"
                        return (
                          <li
                            key={seatIdx}
                            className={cn(
                              "flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm transition-all duration-300",
                              isRollingNow
                                ? "border border-amber-400 bg-amber-400/25 scale-[1.02]"
                                : isRevealed && undiShuffling
                                  ? "border border-emerald-400/40 bg-emerald-500/20"
                                  : "bg-black/25",
                            )}
                          >
                            <span className="flex items-center gap-1.5 font-mono text-[10px] text-white/60">
                              <span>{WIND_GLYPHS[seatIdx]}</span>
                              {!isRevealed ? (
                                <span
                                  className={cn(
                                    "text-base leading-none",
                                    isRollingNow
                                      ? "animate-bounce text-amber-300"
                                      : "text-white/40",
                                  )}
                                >
                                  {diceFace}
                                </span>
                              ) : null}
                            </span>
                            <span
                              className={cn(
                                "font-medium",
                                isRollingNow
                                  ? "text-amber-200"
                                  : isRevealed
                                    ? "text-white"
                                    : "text-white/45",
                              )}
                            >
                              {isRevealed
                                ? seat.playerName ?? BYE_SEAT_LABEL
                                : randomName}
                            </span>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
            {!undiShuffling &&
            tournament.currentRound === 1 &&
            waitingRegisteredPlayers.length > 0 ? (
              <div className="rounded-2xl border border-white/15 bg-[#10261C] p-4">
                <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-amber-300">
                  Grup B · Round 2 ({waitingRegisteredPlayers.length} Pemain Menunggu Giliran)
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {waitingRegisteredPlayers.map((name, idx) => (
                    <span
                      key={`${name}-${idx}`}
                      className="rounded-full border border-white/15 bg-black/25 px-3 py-1 text-xs text-white/85"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </main>
    </div>
  )
}

export default function TournamentTvPage() {
  return (
    <Suspense
      fallback={
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0A1913] text-white">
          <p className="font-mono text-xs uppercase tracking-[0.18em]">
            Loading TV View…
          </p>
        </div>
      }
    >
      <TvScreenInner />
    </Suspense>
  )
}
