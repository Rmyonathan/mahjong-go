"use client"

import { Award, Crown, Sparkles, Timer, Trophy, X } from "lucide-react"
import { useEffect, useState } from "react"

import { cn } from "@/lib/utils"

export interface PodiumEntry {
  entryId: string
  playerName: string
  place: number
  score: number
  reachedTargetAt: string | null
  lastWinAt: string | null
}

export interface FinalWinLogItem {
  handId: string
  handNumber: number
  winnerName: string
  winMethod: "SELF_DRAW" | "DISCARD" | "DRAW"
  points: number
  cumulativeScore: number
  reachedTarget: boolean
  createdAt: string
}

function formatClockTime(iso: string | null) {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
}

export function ChampionPodiumModal({
  open,
  tournamentTitle,
  podium,
  winLogs,
  targetPoints = 6,
  onClose,
}: {
  open: boolean
  tournamentTitle: string
  podium: PodiumEntry[]
  winLogs: FinalWinLogItem[]
  targetPoints?: number
  onClose: () => void
}) {
  const [revealed, setRevealed] = useState(false)

  useEffect(() => {
    if (!open) {
      setRevealed(false)
      return
    }
    const timer = window.setTimeout(() => setRevealed(true), 80)
    return () => window.clearTimeout(timer)
  }, [open])

  if (!open || podium.length === 0) return null

  const first = podium.find((p) => p.place === 1) ?? podium[0]
  const second = podium.find((p) => p.place === 2) ?? podium[1]
  const third = podium.find((p) => p.place === 3) ?? podium[2]
  const fourth = podium.find((p) => p.place === 4) ?? podium[3]

  const podiumCols = [
    { entry: second, place: 2, heightClass: "h-28 sm:h-32", delay: "delay-200", bg: "bg-[#E7E2D6] border-jade-ink text-jade-ink" },
    { entry: first, place: 1, heightClass: "h-36 sm:h-44", delay: "delay-500", bg: "bg-jade-gold/30 border-jade-ink text-jade-ink shadow-[0_0_32px_rgba(212,167,62,0.35)]" },
    { entry: third, place: 3, heightClass: "h-22 sm:h-24", delay: "delay-100", bg: "bg-[#DFD2C2] border-jade-ink text-jade-ink" },
  ]

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-3 sm:p-6">
      <button
        type="button"
        aria-label="Close champion podium"
        className="absolute inset-0 bg-jade-ink/75 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative z-10 max-h-[92dvh] w-full max-w-2xl overflow-y-auto border-[2px] border-jade-ink bg-parchment p-5 shadow-[10px_10px_0_0_var(--jade-ink)] sm:p-7">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 grid size-9 place-items-center border-[2px] border-jade-ink bg-white hover:bg-jade-soft"
        >
          <X className="size-4" />
        </button>

        <div className="text-center">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-jade-gold/60 bg-jade-gold/20 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.18em] text-jade-ink">
            <Sparkles className="size-3.5 text-jade-accent animate-pulse" />
            Tournament Champion · {tournamentTitle}
          </div>
          <h2 className="mt-2 font-serif text-3xl uppercase tracking-tight sm:text-4xl">
            Final Podium
          </h2>
          <p className="mt-1 font-mono text-[11px] text-muted-foreground">
            Ranked by fastest time reaching {targetPoints} HU points
          </p>
        </div>

        {/* Animated 1-2-3 Podium */}
        <div className="mt-8 grid grid-cols-3 items-end gap-2 sm:gap-4">
          {podiumCols.map(({ entry, place, heightClass, delay, bg }) => {
            if (!entry) return <div key={place} />
            return (
              <div key={entry.entryId} className="flex flex-col items-center">
                <div
                  className={cn(
                    "mb-2 flex flex-col items-center text-center transition-all duration-700",
                    delay,
                    revealed
                      ? "translate-y-0 opacity-100"
                      : "translate-y-6 opacity-0",
                  )}
                >
                  {place === 1 ? (
                    <Crown className="mb-1 size-7 text-amber-600 animate-bounce" />
                  ) : place === 2 ? (
                    <Trophy className="mb-1 size-5 text-slate-600" />
                  ) : (
                    <Award className="mb-1 size-5 text-amber-800" />
                  )}
                  <p className="font-serif text-base font-semibold leading-tight sm:text-xl">
                    {entry.playerName}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] font-semibold text-jade-accent">
                    {entry.score} / {targetPoints} pts
                  </p>
                  <p className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                    <Timer className="size-3" />
                    {entry.reachedTargetAt
                      ? formatClockTime(entry.reachedTargetAt)
                      : entry.lastWinAt
                        ? `Last win ${formatClockTime(entry.lastWinAt)}`
                        : "—"}
                  </p>
                </div>

                <div
                  className={cn(
                    "flex w-full flex-col items-center justify-center border-[2px] transition-all duration-700 ease-out origin-bottom",
                    delay,
                    bg,
                    revealed ? cn(heightClass, "opacity-100 scale-y-100") : "h-4 opacity-0 scale-y-0",
                  )}
                >
                  <span className="font-serif text-3xl font-bold sm:text-4xl">
                    #{place}
                  </span>
                  <span className="font-mono text-[9px] uppercase tracking-[0.16em] opacity-75">
                    {place === 1
                      ? "Champion"
                      : place === 2
                        ? "Runner-up"
                        : "3rd Place"}
                  </span>
                </div>
              </div>
            )
          })}
        </div>

        {/* 4th Place */}
        {fourth ? (
          <div
            className={cn(
              "mt-4 flex items-center justify-between border-[2px] border-jade-ink/40 bg-white px-4 py-2.5 transition-all duration-700 delay-700",
              revealed ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0",
            )}
          >
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs font-bold text-muted-foreground">
                #4
              </span>
              <span className="font-serif text-base">{fourth.playerName}</span>
            </div>
            <div className="text-right font-mono text-[11px]">
              <span className="font-semibold">{fourth.score} pts</span>
              <span className="ml-2 text-muted-foreground">
                {fourth.reachedTargetAt
                  ? formatClockTime(fourth.reachedTargetAt)
                  : fourth.lastWinAt
                    ? formatClockTime(fourth.lastWinAt)
                    : "—"}
              </span>
            </div>
          </div>
        ) : null}

        {/* Final Hand Win Log (Waktu Hand Win) */}
        {winLogs.length > 0 ? (
          <div className="mt-6 border-t border-jade-ink/15 pt-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              Final Table · Waktu Hand Win Log
            </p>
            <ul className="mt-2 max-h-44 space-y-1.5 overflow-y-auto pr-1">
              {winLogs.map((log) => (
                <li
                  key={log.handId}
                  className={cn(
                    "flex items-center justify-between rounded-lg border px-3 py-1.5 text-xs",
                    log.reachedTarget
                      ? "border-jade-gold bg-jade-gold/15 font-medium"
                      : "border-jade-ink/10 bg-white",
                  )}
                >
                  <span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      #{log.handNumber}
                    </span>{" "}
                    · <strong>{log.winnerName}</strong>{" "}
                    <span className="font-mono text-[10px] text-jade-accent">
                      ({log.winMethod === "SELF_DRAW" ? "Zimo +2" : "Discard +1"} →{" "}
                      {log.cumulativeScore}/{targetPoints})
                    </span>
                    {log.reachedTarget ? (
                      <span className="ml-1.5 rounded bg-jade-gold/40 px-1.5 py-0.5 font-mono text-[9px] uppercase">
                        Reached {targetPoints}!
                      </span>
                    ) : null}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {formatClockTime(log.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-full bg-jade-ink px-8 font-mono text-[11px] uppercase tracking-[0.14em] text-white"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
