"use client"

import { Plus, Shuffle, Trash2, Users, X } from "lucide-react"
import { useEffect, useMemo, useState } from "react"

import type { ApiTournamentEntry, ApiTournamentTable } from "@/lib/tournaments/types"
import { cn } from "@/lib/utils"

type SeatGrid = [string | null, string | null, string | null, string | null][]

const WIND_SLOTS = ["東 S1", "南 S2", "西 S3", "北 S4"]

export function ManualTableModal({
  open,
  tournamentId,
  roundLabel,
  eligibleEntries,
  existingTables,
  isRound1Split = false,
  revivalOnly = false,
  onClose,
  onSaved,
}: {
  open: boolean
  tournamentId: string
  roundLabel: string
  eligibleEntries: ApiTournamentEntry[]
  existingTables: ApiTournamentTable[]
  isRound1Split?: boolean
  revivalOnly?: boolean
  onClose: () => void
  onSaved: (roundNumber: number) => void
}) {
  const [mode, setMode] = useState<"tables" | "pick-r1">("tables")
  const [tablesGrid, setTablesGrid] = useState<SeatGrid>([])
  const [pickedIds, setPickedIds] = useState<string[]>([])
  const [search, setSearch] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const halfTarget = useMemo(() => {
    if (!isRound1Split) return eligibleEntries.length
    const halfTables = Math.max(1, Math.round(eligibleEntries.length / 8))
    return Math.min(eligibleEntries.length - 4, halfTables * 4)
  }, [isRound1Split, eligibleEntries.length])

  useEffect(() => {
    if (!open) return
    setError(null)
    setSearch("")
    setMode(isRound1Split && existingTables.length === 0 ? "pick-r1" : "tables")

    if (existingTables.length > 0) {
      setTablesGrid(
        existingTables.map((t) => [
          t.seats[0]?.entryId ?? null,
          t.seats[1]?.entryId ?? null,
          t.seats[2]?.entryId ?? null,
          t.seats[3]?.entryId ?? null,
        ]),
      )
      const seated = existingTables.flatMap((t) =>
        t.seats.map((s) => s.entryId).filter((id): id is string => Boolean(id)),
      )
      setPickedIds(seated)
    } else {
      const targetCount = isRound1Split ? halfTarget : eligibleEntries.length
      const tableCount = Math.max(1, Math.ceil(targetCount / 4))
      setTablesGrid(
        Array.from({ length: tableCount }, () => [null, null, null, null]),
      )
      setPickedIds([])
    }
  }, [open, existingTables, isRound1Split, halfTarget, eligibleEntries.length])

  const assignedSet = useMemo(() => {
    const s = new Set<string>()
    for (const row of tablesGrid) {
      for (const id of row) {
        if (id) s.add(id)
      }
    }
    return s
  }, [tablesGrid])

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase()
    const sorted = [...eligibleEntries].sort((a, b) =>
      a.playerName.localeCompare(b.playerName),
    )
    if (!q) return sorted
    return sorted.filter((e) => e.playerName.toLowerCase().includes(q))
  }, [eligibleEntries, search])

  if (!open) return null

  function setSeat(tableIdx: number, seatIdx: number, entryId: string | null) {
    setTablesGrid((prev) =>
      prev.map((row, tIdx) => {
        if (tIdx !== tableIdx) return row
        const copy: [string | null, string | null, string | null, string | null] = [
          ...row,
        ]
        copy[seatIdx] = entryId || null
        return copy
      }),
    )
  }

  function autoFillEmpty() {
    const pool = eligibleEntries
      .filter((e) => !assignedSet.has(e.id))
      .map((e) => e.id)
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[pool[i], pool[j]] = [pool[j]!, pool[i]!]
    }
    let cursor = 0
    setTablesGrid((prev) =>
      prev.map((row) => {
        const copy: [string | null, string | null, string | null, string | null] = [
          ...row,
        ]
        for (let s = 0; s < 4; s++) {
          if (!copy[s] && cursor < pool.length) {
            copy[s] = pool[cursor++]!
          }
        }
        return copy
      }),
    )
  }

  async function submitManualTables() {
    const validTables = tablesGrid.filter(
      (row) => row.filter(Boolean).length >= 2,
    )
    if (validTables.length === 0) {
      setError("Assign at least 2 players to at least 1 table")
      return
    }
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/tournaments/actions/tables-roll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId,
          advanceRound: false,
          finishPreviousRound: true,
          revivalOnly,
          manualTables: validTables,
        }),
      })
      const data = (await res.json()) as { error?: string; round?: number }
      if (!res.ok) {
        setError(data.error ?? "Could not save manual tables")
        return
      }
      onSaved(data.round ?? 1)
    } catch {
      setError("Network error")
    } finally {
      setSaving(false)
    }
  }

  async function submitPickedRound1() {
    if (pickedIds.length < 2) {
      setError("Select at least 2 players for Round 1 (Grup A)")
      return
    }
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/tournaments/actions/tables-roll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId,
          advanceRound: false,
          finishPreviousRound: true,
          revivalOnly: false,
          selectedEntryIds: pickedIds,
        }),
      })
      const data = (await res.json()) as { error?: string; round?: number }
      if (!res.ok) {
        setError(data.error ?? "Could not roll Round 1 for selected players")
        return
      }
      onSaved(data.round ?? 1)
    } catch {
      setError("Network error")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[92] flex items-center justify-center p-3 sm:p-6">
      <button
        type="button"
        aria-label="Close manual table setup"
        className="absolute inset-0 bg-jade-ink/65 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden border-[2px] border-jade-ink bg-parchment shadow-[8px_8px_0_0_var(--jade-ink)]">
        <div className="flex shrink-0 items-center justify-between border-b-[2px] border-jade-ink px-5 py-3.5">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-jade-accent">
              Manual Control · {roundLabel}
            </p>
            <h2 className="font-serif text-2xl">
              {mode === "pick-r1"
                ? "Pilih Pemain Round 1 (Grup A)"
                : "Undi Table Manual"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid size-9 place-items-center border-[2px] border-jade-ink bg-white hover:bg-jade-soft"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex shrink-0 flex-wrap gap-2 border-b border-jade-ink/15 bg-white/60 px-5 py-2.5">
          {isRound1Split ? (
            <button
              type="button"
              onClick={() => setMode("pick-r1")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em]",
                mode === "pick-r1"
                  ? "bg-jade-ink text-white"
                  : "border border-jade-ink/25 bg-white text-jade-ink",
              )}
            >
              <Users className="size-3.5" />
              1 · Pilih Pemain R1 vs R2
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setMode("tables")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em]",
              mode === "tables"
                ? "bg-jade-ink text-white"
                : "border border-jade-ink/25 bg-white text-jade-ink",
            )}
          >
            <Shuffle className="size-3.5" />
            Undi Table Manual ({tablesGrid.length} meja)
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {error ? (
            <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.12em] text-jade-red">
              {error}
            </p>
          ) : null}

          {mode === "pick-r1" ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-jade-accent/30 bg-jade-soft/50 p-3">
                <p className="text-xs">
                  <strong>Grup A (Round 1):</strong> {pickedIds.length} dipilih ·{" "}
                  <strong>Grup B (Round 2):</strong>{" "}
                  {Math.max(0, eligibleEntries.length - pickedIds.length)} menunggu
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPickedIds(
                        eligibleEntries.slice(0, halfTarget).map((e) => e.id),
                      )
                    }
                    className="rounded-full border border-jade-ink bg-white px-3 py-1 font-mono text-[10px] uppercase tracking-[0.1em]"
                  >
                    Auto Pick {halfTarget}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickedIds([])}
                    className="rounded-full border border-jade-ink/30 bg-white px-3 py-1 font-mono text-[10px] uppercase tracking-[0.1em]"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama pemain…"
                className="w-full rounded-lg border border-jade-ink/20 bg-white px-3 py-2 text-sm outline-none focus:border-jade-accent"
              />

              <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
                {filteredEntries.map((entry) => {
                  const checked = pickedIds.includes(entry.id)
                  return (
                    <label
                      key={entry.id}
                      className={cn(
                        "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
                        checked
                          ? "border-jade-accent bg-jade-soft/60 font-semibold"
                          : "border-jade-ink/15 bg-white",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setPickedIds((prev) => [...prev, entry.id])
                            } else {
                              setPickedIds((prev) =>
                                prev.filter((id) => id !== entry.id),
                              )
                            }
                          }}
                        />
                        <span className="truncate">{entry.playerName}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[9px] uppercase text-muted-foreground">
                        {checked ? "Grup A (R1)" : "Grup B (R2)"}
                      </span>
                    </label>
                  )
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  Assigned: <strong>{assignedSet.size}</strong> /{" "}
                  {eligibleEntries.length} eligible players
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={autoFillEmpty}
                    className="rounded-full border border-jade-ink bg-white px-3 py-1 font-mono text-[10px] uppercase tracking-[0.1em] hover:bg-jade-soft"
                  >
                    Auto-Fill Empty Slots
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setTablesGrid((prev) => [
                        ...prev,
                        [null, null, null, null],
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-jade-ink bg-white px-3 py-1 font-mono text-[10px] uppercase tracking-[0.1em]"
                  >
                    <Plus className="size-3" />
                    Add Table
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setTablesGrid((prev) =>
                        prev.map(() => [null, null, null, null]),
                      )
                    }
                    className="rounded-full border border-jade-ink/30 bg-white px-3 py-1 font-mono text-[10px] uppercase tracking-[0.1em]"
                  >
                    Clear All
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {tablesGrid.map((row, tIdx) => (
                  <div
                    key={tIdx}
                    className="rounded-xl border border-jade-ink/20 bg-white p-3"
                  >
                    <div className="flex items-center justify-between">
                      <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-jade-accent">
                        Table {tIdx + 1}
                      </p>
                      {tablesGrid.length > 1 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setTablesGrid((prev) =>
                              prev.filter((_, i) => i !== tIdx),
                            )
                          }
                          className="text-jade-red/70 hover:text-jade-red"
                          title="Remove table"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      ) : null}
                    </div>
                    <div className="mt-2 space-y-1.5">
                      {[0, 1, 2, 3].map((sIdx) => {
                        const currentVal = row[sIdx] ?? ""
                        return (
                          <div key={sIdx} className="flex items-center gap-2">
                            <span className="w-12 shrink-0 font-mono text-[10px] text-muted-foreground">
                              {WIND_SLOTS[sIdx]}
                            </span>
                            <select
                              value={currentVal}
                              onChange={(e) =>
                                setSeat(tIdx, sIdx, e.target.value || null)
                              }
                              className="h-9 min-w-0 flex-1 rounded border border-jade-ink/25 bg-parchment/50 px-2 text-xs outline-none focus:border-jade-accent"
                            >
                              <option value="">— Empty / BYE —</option>
                              {eligibleEntries.map((entry) => {
                                const usedElsewhere =
                                  assignedSet.has(entry.id) &&
                                  entry.id !== currentVal
                                return (
                                  <option
                                    key={entry.id}
                                    value={entry.id}
                                    disabled={usedElsewhere}
                                  >
                                    {entry.playerName}
                                    {usedElsewhere ? " (seated)" : ""}
                                  </option>
                                )
                              })}
                            </select>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t-[2px] border-jade-ink bg-white px-5 py-3">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="h-10 rounded-full border border-jade-ink px-5 font-mono text-[10px] uppercase tracking-[0.12em]"
          >
            Cancel
          </button>
          {mode === "pick-r1" ? (
            <>
              <button
                type="button"
                disabled={saving || pickedIds.length < 2}
                onClick={() => {
                  const tableCount = Math.max(1, Math.ceil(pickedIds.length / 4))
                  const nextGrid: SeatGrid = Array.from(
                    { length: tableCount },
                    (_, tIdx) => [
                      pickedIds[tIdx * 4] ?? null,
                      pickedIds[tIdx * 4 + 1] ?? null,
                      pickedIds[tIdx * 4 + 2] ?? null,
                      pickedIds[tIdx * 4 + 3] ?? null,
                    ],
                  )
                  setTablesGrid(nextGrid)
                  setMode("tables")
                }}
                className="h-10 rounded-full border border-jade-ink px-5 font-mono text-[10px] uppercase tracking-[0.12em] disabled:opacity-40"
              >
                Assign Seats Manually →
              </button>
              <button
                type="button"
                disabled={saving || pickedIds.length < 2}
                onClick={() => void submitPickedRound1()}
                className="h-10 rounded-full bg-jade-accent px-6 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-white disabled:opacity-40"
              >
                {saving
                  ? "Rolling…"
                  : `Roll Selected (${pickedIds.length}) for R1`}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void submitManualTables()}
              className="h-10 rounded-full bg-jade-accent px-6 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-white disabled:opacity-40"
            >
              {saving ? "Saving…" : "Save Manual Tables"}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
