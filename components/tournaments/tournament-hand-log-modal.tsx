"use client"

import { useMemo, useState } from "react"

import { CameraScanModal } from "@/components/session/camera-scan-modal"
import type { ConfirmedScanHand } from "@/components/session/camera-scan-modal"
import { HandLogModal } from "@/components/session/hand-log-modal"
import { BYE_SEAT_LABEL } from "@/lib/tournaments/table-roll"
import type { ApiTournamentTable } from "@/lib/tournaments/types"
import type { LiveSeat, LiveWind } from "@/lib/session/live-demo"
import { cn } from "@/lib/utils"

const WINDS: LiveWind[] = ["east", "south", "west", "north"]

function tableToLiveSeats(table: ApiTournamentTable | null): LiveSeat[] {
  if (!table) return []
  return table.seats.map((seat, index) => ({
    wind: WINDS[index] ?? "east",
    playerId: seat.entryId,
    name: seat.playerName ?? BYE_SEAT_LABEL,
    nickname: seat.playerName ?? BYE_SEAT_LABEL,
    net: seat.score ?? 0,
    wins: 0,
    dealtIn: 0,
    selfDraw: 0,
    form: [],
  }))
}

type LogStep = "choose" | "calculator" | "camera"

export function TournamentHandLogModal({
  open,
  table,
  tournamentId,
  isChicken = false,
  onClose,
  onLogged,
}: {
  open: boolean
  table: ApiTournamentTable | null
  tournamentId: string
  isChicken?: boolean
  onClose: () => void
  onLogged: () => void
}) {
  const [step, setStep] = useState<LogStep>("choose")
  const [prevOpen, setPrevOpen] = useState(open)
  const [winnerIdx, setWinnerIdx] = useState(0)
  const [method, setMethod] = useState<"self-draw" | "discard">("self-draw")
  const [dealtIdx, setDealtIdx] = useState(1)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const seats = useMemo(() => tableToLiveSeats(table), [table])

  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setStep("choose")
      setWinnerIdx(0)
      setMethod("self-draw")
      setDealtIdx(seats.length > 1 ? 1 : 0)
      setSubmitError(null)
    }
  }

  if (!table) return null
  const activeTable = table

  async function submit(hand: ConfirmedScanHand) {
    const response = await fetch(`/api/tournaments/actions/table-hand`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tournamentId,
        tableId: activeTable.id,
        winnerSeatIndex: hand.winnerSeatIndex,
        method: hand.method,
        dealtBySeatIndex: hand.dealtBySeatIndex,
        points: hand.points,
        combos: hand.combos,
        tileIds: hand.tileIds,
        winningTileId: hand.winningTileId,
        deltas: hand.deltas,
      }),
    })
    const data = (await response.json()) as { error?: string }
    if (!response.ok) {
      throw new Error(data.error ?? "Could not log hand")
    }
    onLogged()
  }

  function confirmHand(hand: ConfirmedScanHand) {
    setSubmitting(true)
    setSubmitError(null)
    void submit(hand)
      .catch((error: unknown) => {
        const msg =
          error instanceof Error ? error.message : "Could not log hand"
        setSubmitError(msg)
        window.alert(msg)
      })
      .finally(() => setSubmitting(false))
  }

  const activePts = method === "self-draw" ? 2 : 1
  const chickenDeltas = seats.map((_, idx) =>
    idx === winnerIdx ? activePts : 0,
  )

  return (
    <>
      {open && step === "choose" ? (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Log tournament hand"
        >
          {isChicken ? (
            <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto border-[2px] border-jade-ink bg-parchment p-4 shadow-[8px_8px_0_0_var(--jade-ink)] sm:p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-jade-accent">
                    Jade Chicken · +2 Zimo / +1 Discard (No Minus)
                  </p>
                  <h2 className="mt-1 font-serif text-2xl">
                    Quick Chicken Win · Table {table.tableNumber}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setStep("camera")}
                  className="shrink-0 border border-jade-ink bg-white px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.1em] hover:bg-jade-soft"
                >
                  📷 Scan
                </button>
              </div>

              <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                1 · Winner
              </p>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                {seats.map((seat, idx) => (
                  <button
                    key={`${seat.wind}-${idx}`}
                    type="button"
                    onClick={() => {
                      setWinnerIdx(idx)
                      if (dealtIdx === idx) {
                        const fallback = seats.findIndex((_, i) => i !== idx)
                        if (fallback >= 0) setDealtIdx(fallback)
                      }
                    }}
                    className={cn(
                      "flex items-center gap-2 border-[2px] px-3 py-2 text-left transition",
                      winnerIdx === idx
                        ? "border-jade-accent bg-jade-accent text-white"
                        : "border-jade-ink bg-card text-jade-ink hover:bg-jade-soft",
                    )}
                  >
                    <span className="truncate font-mono text-xs uppercase tracking-[0.08em]">
                      S{idx + 1} · {seat.nickname}
                    </span>
                  </button>
                ))}
              </div>

              <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                2 · Method
              </p>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMethod("self-draw")}
                  className={cn(
                    "h-11 border-[2px] font-mono text-xs font-semibold uppercase tracking-[0.12em]",
                    method === "self-draw"
                      ? "border-jade-accent bg-jade-accent text-white"
                      : "border-jade-ink bg-card text-jade-ink hover:bg-jade-soft",
                  )}
                >
                  Zimo · +2
                </button>
                <button
                  type="button"
                  onClick={() => setMethod("discard")}
                  className={cn(
                    "h-11 border-[2px] font-mono text-xs font-semibold uppercase tracking-[0.12em]",
                    method === "discard"
                      ? "border-jade-accent bg-jade-accent text-white"
                      : "border-jade-ink bg-card text-jade-ink hover:bg-jade-soft",
                  )}
                >
                  Discard · +1
                </button>
              </div>

              {method === "discard" ? (
                <div className="mt-4">
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                    3 · Who dealt in
                  </p>
                  <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {seats.map((seat, idx) =>
                      idx === winnerIdx ? null : (
                        <button
                          key={`dealt-${seat.wind}-${idx}`}
                          type="button"
                          onClick={() => setDealtIdx(idx)}
                          className={cn(
                            "h-10 border-[2px] px-2 font-mono text-[11px] uppercase tracking-[0.08em]",
                            dealtIdx === idx
                              ? "border-jade-red bg-jade-red text-white"
                              : "border-jade-ink bg-card text-jade-ink hover:bg-jade-soft",
                          )}
                        >
                          {seat.nickname}
                        </button>
                      ),
                    )}
                  </div>
                </div>
              ) : null}

              <div className="mt-4 border-t border-jade-ink/15 pt-3">
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                  Preview
                </p>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5 text-xs">
                  {seats.map((seat, idx) => {
                    const d = chickenDeltas[idx] ?? 0
                    return (
                      <div
                        key={`prev-${idx}`}
                        className="flex items-center justify-between border border-jade-ink/15 bg-white px-2.5 py-1"
                      >
                        <span className="truncate">{seat.nickname}</span>
                        <span
                          className={cn(
                            "font-mono font-semibold",
                            d > 0 ? "text-jade-accent" : "text-muted-foreground",
                          )}
                        >
                          {d > 0 ? `+${d}` : "0"}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {submitError ? (
                <p className="mt-2 font-mono text-[10px] uppercase text-jade-red">
                  {submitError}
                </p>
              ) : null}

              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="h-11 border-[2px] border-jade-ink bg-white font-mono text-xs uppercase tracking-[0.12em] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    confirmHand({
                      winnerSeatIndex: winnerIdx,
                      method,
                      dealtBySeatIndex: method === "discard" ? dealtIdx : null,
                      tileIds: [],
                      winningTileId: "",
                      combos: [{ label: "Chicken Hand", fan: 0 }],
                      points: activePts,
                      deltas: chickenDeltas,
                    })
                  }
                  className="h-11 border-[2px] border-jade-ink bg-jade-accent font-mono text-xs font-semibold uppercase tracking-[0.12em] text-white disabled:opacity-50"
                >
                  {submitting ? "Logging…" : `Log +${activePts}`}
                </button>
              </div>
            </div>
          ) : (
            <div className="w-full max-w-md space-y-3 rounded-xl border border-[#102A20]/15 bg-[#F6F4EE] p-4 shadow-lg">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                Quick log — Table {table.tableNumber}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setStep("camera")}
                  className="tap-press h-11 rounded-full border-[2px] border-jade-ink bg-white font-mono text-[10px] uppercase tracking-[0.14em]"
                >
                  📷 Camera scan
                </button>
                <button
                  type="button"
                  onClick={() => setStep("calculator")}
                  className="tap-press h-11 rounded-full bg-jade-accent font-mono text-[10px] uppercase tracking-[0.14em] text-white"
                >
                  HKOS calculator
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      ) : null}
      <HandLogModal
        open={open && step === "calculator"}
        seats={seats}
        onClose={() => {
          setStep("choose")
          onClose()
        }}
        ruleset={isChicken ? "chicken" : "jade-hk"}
        onConfirm={confirmHand}
      />
      <CameraScanModal
        open={open && step === "camera"}
        seats={seats}
        ruleset={isChicken ? "chicken" : "jade-hk"}
        isTournamentChicken={isChicken}
        onClose={() => setStep("choose")}
        onConfirm={(hand) => {
          confirmHand(hand)
        }}
      />
    </>
  )
}