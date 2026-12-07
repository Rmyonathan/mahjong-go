"use client"

import { Shuffle, Sparkles, X } from "lucide-react"
import { useEffect, useMemo, useState } from "react"

import type { ApiTournamentTable } from "@/lib/tournaments/types"
import { cn } from "@/lib/utils"

const WIND_GLYPHS = ["東 TONG", "南 NAN", "西 XI", "北 PEI"]

export function UndiTableModal({
  open,
  roundLabel,
  tables,
  waitingPlayers = [],
  waitingLabel = "Grup B · Round 2 (Menunggu Giliran)",
  onClose,
}: {
  open: boolean
  roundLabel: string
  tables: ApiTournamentTable[]
  waitingPlayers?: string[]
  waitingLabel?: string
  onClose: () => void
}) {
  const [phase, setPhase] = useState<"shuffling" | "revealed">("shuffling")
  const [tick, setTick] = useState(0)

  const allNames = useMemo(() => {
    const list: string[] = []
    for (const t of tables) {
      for (const s of t.seats) {
        if (s.playerName) list.push(s.playerName)
      }
    }
    for (const name of waitingPlayers) {
      list.push(name)
    }
    return list
  }, [tables, waitingPlayers])

  useEffect(() => {
    if (!open) return
    setPhase("shuffling")
    setTick(0)

    const interval = window.setInterval(() => {
      setTick((prev) => prev + 1)
    }, 110)

    const doneTimer = window.setTimeout(() => {
      window.clearInterval(interval)
      setPhase("revealed")
    }, 1700)

    return () => {
      window.clearInterval(interval)
      window.clearTimeout(doneTimer)
    }
  }, [open, tables])

  if (!open || tables.length === 0) return null

  return (
    <div className="fixed inset-0 z-[92] flex items-center justify-center p-3 sm:p-6">
      <button
        type="button"
        aria-label="Close table draw"
        className="absolute inset-0 bg-jade-ink/70 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative z-10 max-h-[90dvh] w-full max-w-3xl overflow-y-auto border-[2px] border-jade-ink bg-parchment p-5 shadow-[10px_10px_0_0_var(--jade-ink)] sm:p-6">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 grid size-9 place-items-center border-[2px] border-jade-ink bg-white hover:bg-jade-soft"
        >
          <X className="size-4" />
        </button>

        <div className="text-center">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-jade-accent/30 bg-jade-soft px-3 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-jade-accent">
            {phase === "shuffling" ? (
              <Shuffle className="size-3.5 animate-spin" />
            ) : (
              <Sparkles className="size-3.5" />
            )}
            {phase === "shuffling"
              ? `Mengundi Meja · ${roundLabel}`
              : `Hasil Undian · ${roundLabel}`}
          </div>
          <h2 className="mt-2 font-serif text-2xl uppercase sm:text-3xl">
            {phase === "shuffling"
              ? "Shuffling Players & Winds…"
              : `${tables.length} Table${tables.length === 1 ? "" : "s"} Drawn!`}
          </h2>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {tables.map((table, tableIdx) => (
            <div
              key={table.id}
              className={cn(
                "border-[2px] border-jade-ink bg-white p-3.5 transition-all duration-500",
                phase === "shuffling"
                  ? "animate-pulse bg-jade-soft/20"
                  : "shadow-[4px_4px_0_0_var(--jade-ink)]",
              )}
              style={
                phase === "revealed"
                  ? { transitionDelay: `${Math.min(tableIdx * 70, 420)}ms` }
                  : undefined
              }
            >
              <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-jade-accent">
                Table {table.tableNumber}
              </p>
              <ul className="mt-2 space-y-1.5">
                {table.seats.map((seat, seatIdx) => {
                  const fakeName =
                    allNames.length > 0
                      ? allNames[
                          (tick + tableIdx * 4 + seatIdx) % allNames.length
                        ]
                      : "—"
                  return (
                    <li
                      key={seatIdx}
                      className={cn(
                        "flex items-center justify-between rounded border px-2.5 py-1.5 text-xs transition-colors",
                        phase === "shuffling"
                          ? "border-jade-ink/20 bg-parchment/70"
                          : "border-jade-ink/15 bg-white",
                      )}
                    >
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {WIND_GLYPHS[seatIdx]}
                      </span>
                      <span className="font-medium">
                        {phase === "shuffling"
                          ? fakeName
                          : seat.playerName ?? "BYE"}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>

        {phase === "revealed" && waitingPlayers.length > 0 ? (
          <div className="mt-5 rounded-xl border border-jade-ink/20 bg-white p-3.5">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
              {waitingLabel} · {waitingPlayers.length} Pemain
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {waitingPlayers.map((name, idx) => (
                <span
                  key={`${name}-${idx}`}
                  className="rounded-full border border-jade-ink/15 bg-parchment px-2.5 py-0.5 text-xs"
                >
                  {name}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        <div className="mt-6 flex justify-center gap-3">
          {phase === "shuffling" ? (
            <button
              type="button"
              onClick={() => setPhase("revealed")}
              className="h-10 rounded-full border border-jade-ink px-5 font-mono text-[10px] uppercase tracking-[0.14em]"
            >
              Skip animation
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="h-11 rounded-full bg-jade-accent px-8 font-mono text-[11px] uppercase tracking-[0.14em] text-white"
            >
              Continue to Tables
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
