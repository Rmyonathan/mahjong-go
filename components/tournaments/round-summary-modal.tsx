"use client"

import { ArrowRight, CheckCircle2, Shuffle, Timer, X } from "lucide-react"

import { cn } from "@/lib/utils"

export interface RoundSummaryData {
  roundNumber: number
  isFinal: boolean
  isRevivalRound: boolean
  targetPoints: number
  tables: {
    tableNumber: number
    standings: {
      entryId: string
      playerName: string
      place: number
      score: number
      reachedTargetAt: string | null
      advancing: boolean
    }[]
  }[]
  rolledTablesCount: number
  nextRound: number
}

function formatTime(iso: string | null) {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
}

export function RoundSummaryModal({
  open,
  summary,
  onClose,
  onPlayUndi,
}: {
  open: boolean
  summary: RoundSummaryData | null
  onClose: () => void
  onPlayUndi?: () => void
}) {
  if (!open || !summary) return null

  const advancingList = summary.tables.flatMap((t) =>
    t.standings
      .filter((s) => s.advancing)
      .map((s) => ({ ...s, tableNumber: t.tableNumber })),
  )

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-6">
      <button
        type="button"
        aria-label="Close round summary"
        className="absolute inset-0 bg-jade-ink/60 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 max-h-[90dvh] w-full max-w-3xl overflow-y-auto border-[2px] border-jade-ink bg-parchment p-5 shadow-[8px_8px_0_0_var(--jade-ink)] sm:p-6">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 grid size-9 place-items-center border-[2px] border-jade-ink bg-white hover:bg-jade-soft"
        >
          <X className="size-4" />
        </button>

        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-jade-accent">
          {summary.isRevivalRound
            ? `Revival Round Closed`
            : `Round ${summary.roundNumber} Closed`}
          {summary.targetPoints > 0 ? ` · Target ${summary.targetPoints} HU` : ""}
        </p>
        <h2 className="mt-1 font-serif text-2xl uppercase sm:text-3xl">
          Top Standings &amp; Advancing Players
        </h2>

        {/* Advancing summary banner */}
        <div className="mt-4 rounded-xl border border-jade-accent/30 bg-jade-soft/50 p-3.5">
          <p className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-jade-accent">
            <CheckCircle2 className="size-3.5" />
            Going Through ({advancingList.length} players)
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {advancingList.map((player) => (
              <span
                key={player.entryId}
                className="inline-flex items-center gap-1.5 rounded-full border border-jade-accent/30 bg-white px-3 py-1 text-xs font-medium"
              >
                <span>{player.playerName}</span>
                <span className="font-mono text-[10px] text-jade-accent">
                  T{player.tableNumber} · {player.score} pts
                </span>
              </span>
            ))}
          </div>
        </div>

        {/* Per-table standings */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {summary.tables.map((table) => (
            <div
              key={table.tableNumber}
              className="border border-jade-ink/20 bg-white p-3"
            >
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                Table {table.tableNumber}
              </p>
              <ul className="mt-2 space-y-1.5">
                {table.standings.map((row) => {
                  const t = formatTime(row.reachedTargetAt)
                  return (
                    <li
                      key={row.entryId}
                      className={cn(
                        "flex items-center justify-between rounded px-2.5 py-1.5 text-xs",
                        row.advancing
                          ? "border border-jade-accent/30 bg-jade-soft/50 font-medium"
                          : "bg-parchment/60 text-muted-foreground",
                      )}
                    >
                      <span className="truncate">
                        #{row.place} · {row.playerName}
                      </span>
                      <span className="ml-2 shrink-0 font-mono text-[11px]">
                        {row.score} pts
                        {t ? (
                          <span className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] text-jade-accent">
                            <Timer className="size-2.5" />
                            {t}
                          </span>
                        ) : null}
                        {row.advancing ? (
                          <span className="ml-1.5 rounded bg-jade-accent px-1.5 py-0.5 text-[9px] uppercase text-white">
                            Pass
                          </span>
                        ) : null}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          {summary.rolledTablesCount > 0 && onPlayUndi ? (
            <button
              type="button"
              onClick={() => {
                onClose()
                onPlayUndi()
              }}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-jade-accent px-6 font-mono text-[11px] uppercase tracking-[0.14em] text-white"
            >
              <Shuffle className="size-3.5" />
              Undi Table Draw (R{summary.nextRound})
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-11 items-center gap-1.5 rounded-full bg-jade-ink px-6 font-mono text-[11px] uppercase tracking-[0.14em] text-white"
            >
              Continue
              <ArrowRight className="size-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
