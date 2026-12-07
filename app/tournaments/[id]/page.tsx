"use client"

import Link from "next/link"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { Suspense, useCallback, useEffect, useState } from "react"

import { TournamentBracketTab } from "@/components/tournaments/tournament-bracket-tab"
import { TournamentStaffPanel } from "@/components/tournaments/tournament-staff-panel"
import {
  canAdministerTournament,
  canLogTournamentHands,
} from "@/lib/tournaments/staff"
import { TournamentHandHistoryTab } from "@/components/tournaments/tournament-hand-history-tab"
import { TournamentRevivalTab } from "@/components/tournaments/tournament-revival-tab"
import { TournamentTablesTab } from "@/components/tournaments/tournament-tables-tab"
import { TournamentRulesReplace } from "@/components/tournaments/tournament-rules-replace"
import { TournamentStandingsTab } from "@/components/tournaments/tournament-standings-tab"
import {
  formatTournamentFeeIdr,
  isKnockoutTournamentFormat,
  tournamentFormatLabel,
  tournamentStatusLabel,
  type ApiTournamentDetail,
} from "@/lib/tournaments/types"
import { cn } from "@/lib/utils"

type TabId = "standings" | "tables" | "revival" | "bracket" | "history" | "rules"

type AuthUser = { id: string; role?: "ADMIN" | "MEMBER" }

const TAB_QUERY_VALUES: TabId[] = [
  "standings",
  "tables",
  "revival",
  "bracket",
  "history",
  "rules",
]

function TournamentDetailInner() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const id = typeof params.id === "string" ? params.id : ""
  const [tournament, setTournament] = useState<ApiTournamentDetail | null>(null)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<TabId>("standings")
  const [actionPending, setActionPending] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!id) return
    setError(null)
    try {
      const response = await fetch(`/api/tournaments/${id}`)
      const data = (await response.json()) as {
        tournament?: ApiTournamentDetail
        error?: string
      }
      if (!response.ok) {
        setError(data.error ?? "Could not load tournament")
        setTournament(null)
        return
      }
      setTournament(data.tournament ?? null)
    } catch {
      setError("Network error")
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    const fromQuery = searchParams.get("tab")
    if (
      fromQuery &&
      TAB_QUERY_VALUES.includes(fromQuery as TabId)
    ) {
      setTab(fromQuery as TabId)
    }
  }, [searchParams])

  useEffect(() => {
    void refresh()
    void fetch("/api/auth/me")
      .then(async (response) => {
        if (!response.ok) return null
        const data = (await response.json()) as { user?: AuthUser | null }
        return data.user ?? null
      })
      .then(setUser)
      .catch(() => setUser(null))
  }, [refresh])

  const isAdmin = user?.role === "ADMIN"

  const canAdminister = Boolean(
    user &&
      tournament &&
      canAdministerTournament(
        user.id,
        user.role ?? "MEMBER",
        tournament.createdById,
        tournament.panitiaUserIds ?? [],
      ),
  )
  const canLogHands = Boolean(
    user &&
      tournament &&
      canLogTournamentHands(user.id, user.role ?? "MEMBER", {
        createdById: tournament.createdById,
        panitiaUserIds: tournament.panitiaUserIds ?? [],
        wasitUserIds: tournament.wasitUserIds ?? [],
      }),
  )

  async function handleRegister() {
    if (!id) return
    setActionPending(true)
    setActionError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tournamentId: id }),
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) {
        setActionError(data.error ?? "Registration failed")
        return
      }
      await refresh()
    } catch {
      setActionError("Network error")
    } finally {
      setActionPending(false)
    }
  }

  async function handleRevive(entryId: string) {
    if (!id) return
    setActionPending(true)
    setActionError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/revive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tournamentId: id, entryId }),
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) {
        setActionError(data.error ?? "Revival failed")
        return
      }
      await refresh()
    } catch {
      setActionError("Network error")
    } finally {
      setActionPending(false)
    }
  }

  async function handleDeleteTournament() {
    if (!id || !tournament) return
    if (
      !window.confirm(
        `Delete "${tournament.title}" permanently?\n\nThis will remove all entries, tables, hands, and linked live sessions.`,
      )
    ) {
      return
    }
    setActionPending(true)
    setActionError(null)
    try {
      const response = await fetch(`/api/tournaments/${id}`, {
        method: "DELETE",
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) {
        setActionError(data.error ?? "Could not delete tournament")
        return
      }
      router.push("/tournaments")
    } catch {
      setActionError("Network error")
    } finally {
      setActionPending(false)
    }
  }

  async function handleDevFillPlayers() {
    if (!id || !tournament) return
    setActionPending(true)
    setActionError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/dev-sim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentId: id,
          action: "fill_players",
          targetCount: Math.min(48, tournament.maxPlayers),
        }),
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) {
        setActionError(data.error ?? "Fill players failed")
        return
      }
      await refresh()
    } catch {
      setActionError("Network error")
    } finally {
      setActionPending(false)
    }
  }

  async function handleDevKoSim() {
    if (!id) return
    setActionPending(true)
    setActionError(null)
    try {
      const response = await fetch(`/api/tournaments/actions/dev-sim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tournamentId: id }),
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) {
        setActionError(data.error ?? "KO simulation failed")
        return
      }
      await refresh()
      setTab("bracket")
    } catch {
      setActionError("Network error")
    } finally {
      setActionPending(false)
    }
  }

  const isDev = process.env.NODE_ENV === "development"
  const showDevSim =
    isDev &&
    canAdminister &&
    tournament != null &&
    tournament.status !== "COMPLETED" &&
    isKnockoutTournamentFormat(tournament.format)

  const revivalSummary = tournament
    ? tournament.revivalEnabled
      ? `Revival open · ${formatTournamentFeeIdr(tournament.revivalFeeIdr)} · ${tournament.totalRevivalSlotsUsed} slot${tournament.totalRevivalSlotsUsed === 1 ? "" : "s"} · pool ${formatTournamentFeeIdr(tournament.revivalBuyInPoolIdr)}`
      : "Revivals off"
    : ""

  const revivedCount = tournament
    ? tournament.entries.filter((e) => e.status === "REVIVED").length
    : 0

  const tabs: {
    id: TabId
    label: string
    shortLabel: string
  }[] = [
    { id: "standings", label: "Standings & roster", shortLabel: "Roster" },
    { id: "tables", label: "Live tables", shortLabel: "Tables" },
    ...(tournament?.revivalEnabled
      ? [
          {
            id: "revival" as const,
            label:
              revivedCount > 0
                ? `Revival round (${revivedCount})`
                : "Revival round",
            shortLabel:
              revivedCount > 0 ? `Revival (${revivedCount})` : "Revival",
          },
        ]
      : []),
    { id: "bracket", label: "Knockout / bracket", shortLabel: "Bracket" },
    {
      id: "history",
      label:
        tournament && isKnockoutTournamentFormat(tournament.format)
          ? "Sessions & hands"
          : "Hand history",
      shortLabel: "History",
    },
    { id: "rules", label: "Rules PDF", shortLabel: "Rules" },
  ]

  if (loading) {
    return (
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-16">
        <p className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
          Loading tournament…
        </p>
      </main>
    )
  }

  if (error || !tournament) {
    return (
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-16">
        <p className="font-mono text-xs uppercase tracking-[0.16em] text-jade-red">
          {error ?? "Not found"}
        </p>
        <Link
          href="/tournaments"
          className="mt-4 inline-block font-mono text-[10px] uppercase tracking-[0.14em] text-jade-accent"
        >
          ← All tournaments
        </Link>
      </main>
    )
  }

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-6 sm:px-6 sm:py-10">
      <Link
        href="/tournaments"
        className="font-mono text-[10px] uppercase tracking-[0.14em] text-jade-accent"
      >
        ← Tournaments
      </Link>

      <header className="mt-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <span className="rounded-full border border-[#102A20]/12 bg-[#F6F4EE] px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em]">
              {tournamentFormatLabel(tournament.format)}
            </span>
            <span className="rounded-full border border-jade-accent/30 bg-jade-soft px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-jade-accent">
              {tournamentStatusLabel(tournament.status)}
            </span>
            <Link
              href={`/tournaments/${tournament.id}/tv`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full border border-jade-ink bg-jade-ink px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-white hover:opacity-90"
            >
              TV Screen ↗
            </Link>
            {isAdmin ? (
              <button
                type="button"
                disabled={actionPending}
                onClick={() => void handleDeleteTournament()}
                className="rounded-full border border-jade-red/40 bg-white px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-jade-red hover:bg-jade-red hover:text-white disabled:opacity-40"
              >
                Delete
              </button>
            ) : null}
          </div>
          {showDevSim ? (
            <div className="flex flex-wrap gap-2">
              {tournament.entryCount < Math.min(48, tournament.maxPlayers) ? (
                <button
                  type="button"
                  disabled={actionPending}
                  onClick={() => void handleDevFillPlayers()}
                  className="border-[2px] border-jade-ink bg-white px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-jade-ink hover:bg-jade-soft disabled:opacity-40"
                >
                  {actionPending
                    ? "Filling…"
                    : `Dev: Fill ${Math.min(48, tournament.maxPlayers)} Players`}
                </button>
              ) : null}
              <button
                type="button"
                disabled={actionPending}
                onClick={() => void handleDevKoSim()}
                className="border-[2px] border-jade-gold bg-jade-gold/25 px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-jade-ink hover:bg-jade-gold/45 disabled:opacity-40"
              >
                {actionPending
                  ? "Running KO Sim…"
                  : `Dev: Run KO Sim (${tournament.entryCount} players)`}
              </button>
            </div>
          ) : null}
        </div>
        <h1 className="font-serif text-3xl uppercase leading-[0.95] tracking-tight sm:text-5xl">
          {tournament.title}
        </h1>
        {tournament.subtitle ? (
          <p className="text-muted-foreground">{tournament.subtitle}</p>
        ) : null}

        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="jade-card px-4 py-3">
            <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              Registration fee
            </dt>
            <dd className="mt-1 font-serif text-xl">
              {formatTournamentFeeIdr(tournament.entryFeeIdr)}
            </dd>
          </div>
          <div className="jade-card px-4 py-3">
            <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              Prize pool
            </dt>
            <dd className="mt-1 text-sm">
              {tournament.prizePoolText || "TBA"}
            </dd>
          </div>
          <div className="jade-card px-4 py-3">
            <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              Participants
            </dt>
            <dd className="mt-1 font-mono text-lg">
              {tournament.entryCount} / {tournament.maxPlayers}
            </dd>
          </div>
          <div className="jade-card px-4 py-3">
            <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              Revival pool
            </dt>
            <dd className="mt-1 text-xs leading-relaxed">{revivalSummary}</dd>
          </div>
        </dl>
      </header>

      <TournamentStaffPanel
        tournament={tournament}
        canEdit={canAdminister}
        onUpdated={() => void refresh()}
      />

      <div className="jade-divider mt-8" />

      <div
        role="tablist"
        className="mt-6 -mx-1 flex snap-x snap-mandatory gap-1 overflow-x-auto rounded-2xl border border-[#102A20]/10 bg-white p-1 px-1 sm:mx-0 sm:rounded-full"
      >
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-label={item.label}
            onClick={() => setTab(item.id)}
            className={cn(
              "snap-start shrink-0 rounded-full px-3 py-2 font-mono text-[9px] uppercase tracking-[0.1em] sm:px-4 sm:text-[10px] sm:tracking-[0.12em]",
              tab === item.id
                ? "bg-jade-ink text-white"
                : "text-muted-foreground",
            )}
          >
            <span className="sm:hidden">{item.shortLabel}</span>
            <span className="hidden sm:inline">{item.label}</span>
          </button>
        ))}
      </div>

      <div className="mt-6">
        {tab === "standings" ? (
          <TournamentStandingsTab
            tournament={tournament}
            userId={user?.id ?? null}
            isAdmin={isAdmin}
            canAdminister={canAdminister}
            onRevive={handleRevive}
            onRegister={handleRegister}
            onRefresh={() => void refresh()}
            actionPending={actionPending}
            actionError={actionError}
          />
        ) : null}
        {tab === "tables" ? (
          <TournamentTablesTab
            tournament={tournament}
            canAdminister={canAdminister}
            canLogHands={canLogHands}
            onRefresh={() => void refresh()}
          />
        ) : null}
        {tab === "revival" && tournament.revivalEnabled ? (
          <TournamentRevivalTab
            tournament={tournament}
            canAdminister={canAdminister}
            canLogHands={canLogHands}
            onRefresh={() => void refresh()}
            onSwitchToTables={() => setTab("tables")}
          />
        ) : null}
        {tab === "bracket" ? (
          <TournamentBracketTab tournament={tournament} />
        ) : null}
        {tab === "history" ? (
          <TournamentHandHistoryTab tournament={tournament} />
        ) : null}
        {tab === "rules" ? (
          <div className="space-y-4">
            {tournament.format === "JADE_CHICKEN" ? (
              <div className="jade-card space-y-4 p-5">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-jade-accent">
                    House Rule · Jade Mahjong × House of Metta
                  </p>
                  <h2 className="mt-1 font-serif text-2xl">
                    Chicken Hand Tournament Rules
                  </h2>
                </div>
                <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed">
                  <li><strong>Zimo (Self-Drawn):</strong> +2 stiker HU · <strong>Menang Discard:</strong> +1 stiker HU · <strong>Tidak ada minus poin</strong>.</li>
                  <li><strong>False HU:</strong> lanjut permainan dengan <em>DEAD HAND</em>.</li>
                  <li><strong>Tempat duduk &amp; Meja:</strong> meja berdasarkan nomor pendaftaran; kursi berdasarkan tile <strong>Tung, Nan, Si, Pei</strong>. Tidak ada Dead Walls; hitung walls, bunga &amp; giliran berlawanan arah jarum jam.</li>
                  <li><strong>Special Hand &amp; Kong:</strong> Seven Pair, Semi-Flush, Full-Flush boleh HU (tetap +2 Zimo / +1 Discard). Kong sendiri boleh ditutup.</li>
                  <li><strong>Etika Meja:</strong> Dilarang ke toilet atau bertanya cara bermain saat permainan dimulai. Salah sebut Chi/Pong: kartu kuning (ke-1), kartu merah + <em>DEAD HAND</em> (ke-2). Dilarang melihat HP (bantuan luar = potong 1 stiker).</li>
                </ul>
                <div className="grid gap-3 border-t border-jade-ink/15 pt-3 sm:grid-cols-3">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-jade-accent">
                      Babak Penyisihan (8 Des 2026)
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      48 pemain (2 grup × 6 meja) · maks 90 menit · capai <strong>5 stiker HU</strong> tercepat · Top 1/meja lolos (12 pemain).
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-jade-accent">
                      Babak Revival (9 Des 2026)
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Maks 16 pemain (4 meja, Rp 100.000, daftar 12:00) · maks 60 menit · capai <strong>4 stiker HU</strong> tercepat · 4 pemain lolos ke Final.
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-jade-accent">
                      Babak Final (9 Des 2026)
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      16 pemain (4 meja) · maks 120 menit · capai <strong>6 stiker HU</strong> tercepat = Winner. Prize: Rp 1.500k / 1.250k / 750k / 500k.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Official{" "}
                <span className="font-semibold text-foreground">Zung Jung</span>{" "}
                tournament rules or your club&apos;s house PDF. Read before
                registration and revival buy-ins.
              </p>
            )}
            <TournamentRulesReplace
              tournamentId={tournament.id}
              rulesPdfUrl={tournament.rulesPdfUrl}
              rulesPdfName={tournament.rulesPdfName}
              canEdit={canAdminister}
              onUpdated={() => void refresh()}
            />
          </div>
        ) : null}
      </div>
    </main>
  )
}

export default function TournamentDetailPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex w-full max-w-7xl flex-1 items-center justify-center px-4 py-16">
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
            Loading…
          </p>
        </main>
      }
    >
      <TournamentDetailInner />
    </Suspense>
  )
}