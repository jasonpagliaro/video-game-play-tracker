"use client";

import { Fragment, type ReactNode, useCallback, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  ChevronsDown,
  ChevronsUp,
  Minus,
  MoreHorizontal,
  MoveVertical,
  Plus,
  X,
} from "lucide-react";

import { AutoSaveStatus } from "@/components/autosave/auto-save-status";
import { useAutoSaveField } from "@/components/autosave/use-auto-save-field";
import {
  CompletionTypeBadge,
  InterestBadge,
  SlotBadge,
  SyncStateBadge,
} from "@/components/badges/game-badges";
import { StatusResolutionDialog, type StatusResolutionIntent } from "@/components/backlog/status-resolution-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PendingSubmitButton } from "@/components/ui/pending-submit-button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  BACKLOG_SLOTS,
  COMPLETION_TYPES,
  GAME_STATUSES,
  INTEREST_LABELS,
  PERSONAL_INTERESTS,
  SLOT_LABELS,
  STATUS_LABELS,
  COMPLETION_TYPE_LABELS,
  type GameStatus,
} from "@/lib/backlog/constants";
import {
  gameIsVisibleInTable,
  getDefaultVisibilityScope,
  getGameDestination,
  ghostReasonForGame,
  isGameStatus,
  type GameTableFilters,
  type GameTableView,
  type GameVisibilityScope,
  type GameVisibilitySnapshot,
} from "@/lib/backlog/autosave";
import { confirmForceNext, hasForceNextQueueGate } from "./force-next";
import { RecordReview } from "./record-review";
import { getPlaytimeMetrics } from "@/lib/backlog/playtime-metrics";
import { LocalDate } from "@/components/backlog/local-date";
import { formatPercent } from "@/lib/backlog/format";
import type { AppSettings, GameSummary } from "@/lib/backlog/types";
import {
  autoSaveGameFieldAction,
  bulkUpdateGamesAction,
  queueCommandFeedbackAction,
  previewQueueSortAction,
  sortQueueFeedbackAction,
  toggleInstalledAction,
} from "@/server/actions/game-actions";

type GhostEntry = {
  id: string;
  title: string;
  sourceIndex: number;
  reason: string;
  detailHref: string;
  destinationHref: string;
  destinationLabel: string;
};

type QueueMoveIntent = {
  game: GameSummary;
} | null;

type QueueFeedbackAction = (formData: FormData) => void | Promise<void>;

const QUEUE_SORT_OPTIONS = [
  { value: "app_recommendation", label: "App recommendation" },
  { value: "highest_priority", label: "Highest priority" },
  { value: "highest_interest", label: "Highest interest" },
  { value: "shortest_estimated", label: "Shortest estimated" },
  { value: "least_recently_played", label: "Least recently played" },
  { value: "title", label: "Title A-Z" },
] as const;

type Preview = NonNullable<Awaited<ReturnType<typeof previewQueueSortAction>>["preview"]>;

function SortPreview({ selected, onDone }: { selected?: string[]; onDone?: () => void }) {
  const [preset, setPreset] = useState("app_recommendation");
  const [preview, setPreview] = useState<Preview>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  function data() {
    const form = new FormData();
    form.set("scope", selected ? "selected" : "all");
    form.set("preset", preset);
    selected?.forEach(id => form.append("selectedIds", id));
    return form;
  }

  async function review() {
    setError("");
    setPending(true);
    try {
      const result = await previewQueueSortAction(data());
      if (result.preview) setPreview(result.preview);
      else setError(result.error);
    } catch {
      setError("Preview unavailable. No changes were made.");
    } finally {
      setPending(false);
    }
  }

  async function apply() {
    if (!preview) return;
    const form = data();
    form.set("preview", preview.fingerprint);
    setPending(true);
    try {
      if (await sortQueueFeedbackAction(form)) onDone?.();
      else setError("The order could not be applied. Check the queue and preview again.");
    } catch {
      setError("Could not confirm the change. Refresh before trying again.");
    } finally {
      setPreview(undefined);
      setPending(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      {!selected && <Select value={preset} disabled={pending} onValueChange={v => { setPreset(v); setError(""); }}>
        <SelectTrigger aria-label="Queue order" className="h-9 w-52"><SelectValue /></SelectTrigger>
        <SelectContent>{QUEUE_SORT_OPTIONS.map(option =>
          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
      </Select>}
      <Button type="button" size="sm" variant="outline" onClick={review}
        disabled={pending || (!!selected && selected.length < 2)}>
        {pending ? "Working…" : selected ? "Preview selected rebalance" : "Preview full sort"}
      </Button>
      {error && <span role="alert" className="basis-full text-sm text-destructive">{error}</span>}
      <Dialog open={!!preview} onOpenChange={open => { if (!open && !pending) setPreview(undefined); }}>
        {preview && <DialogContent className="grid max-h-[88dvh] min-w-0 grid-cols-[minmax(0,1fr)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{selected ? "Rebalance selected games" : QUEUE_SORT_OPTIONS.find(o => o.value === preset)?.label}</DialogTitle>
            <DialogDescription>
              {preview.moves.length} of {preview.total} queue positions would change.
              {selected ? " Only your selected titles can move." : " This includes games outside the current filters."}
              {" "}Locked, pinned, deferred and missing games stay put.
            </DialogDescription>
          </DialogHeader>
          {preview.moves.length ? <ol className="max-h-[48dvh] divide-y overflow-y-auto" aria-label="Proposed moves">
            {preview.moves.map(move => <li key={move.id} className="flex gap-3 py-2 text-sm">
              <span className="min-w-24 shrink-0 font-mono text-primary">{move.from} → {move.to}</span>
              <span className="wrap-anywhere">{move.title}</span>
            </li>)}
          </ol> : <p className="text-sm">Already in this order.</p>}
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setPreview(undefined)}>Cancel</Button>
            <Button disabled={pending || !preview.moves.length} onClick={apply}>
              {pending ? "Applying…" : "Apply reviewed order"}
            </Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
    </div>
  );
}

export function GameTable({
  games,
  settings,
  view = "all",
  showQueueControls = false,
  rotationGames,
  visibilityScope,
}: {
  games: GameSummary[];
  settings: AppSettings;
  view?: GameTableView;
  showQueueControls?: boolean;
  rotationGames?: GameSummary[];
  visibilityScope?: GameVisibilityScope;
}) {
  const router = useRouter();
  const [globalFilter, setGlobalFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [slotFilter, setSlotFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [resolutionIntent, setResolutionIntent] = useState<StatusResolutionIntent>(null);
  const [queueMoveIntent, setQueueMoveIntent] = useState<QueueMoveIntent>(null);
  const [bulkAction, setBulkAction] = useState("");
  const [bulkValue, setBulkValue] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [ghosts, setGhosts] = useState<GhostEntry[]>([]);
  const activeGames = rotationGames ?? games.filter((game) => game.currentRotation);
  const activeFull = activeGames.length >= settings.maxActiveRotationCount;
  const queuedGames = useMemo(
    () =>
      games
        .filter((game) => game.queueRank != null)
        .sort((a, b) => (a.queueRank ?? Number.MAX_SAFE_INTEGER) - (b.queueRank ?? Number.MAX_SAFE_INTEGER)),
    [games],
  );
  const movableQueuedGames = useMemo(
    () => queuedGames.filter((game) => !game.queueLocked),
    [queuedGames],
  );
  const queuePositions = useMemo(
    () => new Map(queuedGames.map((game, index) => [game.id, index + 1])),
    [queuedGames],
  );
  const resolvedVisibilityScope = visibilityScope ?? getDefaultVisibilityScope(view, games);
  const filters = useMemo<GameTableFilters>(
    () => ({ statusFilter, slotFilter, typeFilter }),
    [slotFilter, statusFilter, typeFilter],
  );

  const filteredData = useMemo(
    () =>
      games.filter((game) => {
        if (statusFilter !== "all" && game.status !== statusFilter) return false;
        if (slotFilter !== "all" && game.backlogSlot !== slotFilter) return false;
        if (typeFilter !== "all" && game.completionType !== typeFilter) return false;
        return true;
      }),
    [games, slotFilter, statusFilter, typeFilter],
  );

  const handleSaved = useCallback(
    (game: Pick<GameSummary, "id" | "title">, sourceIndex: number | undefined, snapshot: GameVisibilitySnapshot) => {
      if (gameIsVisibleInTable(snapshot, resolvedVisibilityScope, filters)) {
        setGhosts((current) => current.filter((ghost) => ghost.id !== snapshot.id));
      } else {
        const destination = getGameDestination(snapshot);
        setGhosts((current) => [
          ...current.filter((ghost) => ghost.id !== snapshot.id),
          {
            id: snapshot.id,
            title: game.title,
            sourceIndex: sourceIndex ?? 0,
            reason: ghostReasonForGame(snapshot),
            detailHref: snapshot.detailHref,
            destinationHref: destination.href,
            destinationLabel: destination.label,
          },
        ]);
      }
      router.refresh();
    },
    [filters, resolvedVisibilityScope, router],
  );

  const columns = useMemo<ColumnDef<GameSummary>[]>(
    () => [
      {
        id: "select",
        header: "",
        cell: ({ row }) => (
          <Checkbox
            checked={selectedIds.includes(row.original.id)}
            onCheckedChange={(checked) =>
              setSelectedIds((current) =>
                checked ? [...new Set([...current, row.original.id])] : current.filter((id) => id !== row.original.id),
              )
            }
            aria-label={`Select ${row.original.title}`}
          />
        ),
      },
      {
        accessorKey: "title",
        header: "Title",
        cell: ({ row }) => (
          <div className="min-w-56">
            <Link href={`/games/${row.original.id}`} className="font-medium hover:underline">
              {row.original.title}
            </Link>
            <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
              {row.original.syncState === "missing_from_latest_sync" && <span className="font-medium text-amber-600">Missing from latest Steam sync</span>}
              {row.original.steamAppId ? <span>App {row.original.steamAppId}</span> : <span>No app id</span>}
              {row.original.notes ? <span className="max-w-48 truncate">- {row.original.notes}</span> : null}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: "My status",
        cell: ({ row }) => (
          <GameStatusAutoSelect
            key={`${row.original.id}-status-${row.original.status}`}
            game={row.original}
            settings={settings}
            activeFull={activeFull}
            sourceIndex={row.index}
            onResolutionNeeded={setResolutionIntent}
            onSaved={handleSaved}
          />
        ),
      },
      {
        id: "badges",
        header: "Category / Type",
        cell: ({ row }) => (
          <div className="flex min-w-64 flex-wrap gap-1">
            <SlotBadge slot={row.original.backlogSlot} />
            <CompletionTypeBadge completionType={row.original.completionType} />
          </div>
        ),
      },
      {
        id: "flags",
        header: "Install / Active",
        cell: ({ row }) => (
          <div className="flex min-w-44 flex-col gap-1">
            <div className="flex gap-2">
              <InstalledToggle
                key={`${row.original.id}-installed-${row.original.installed}`}
                game={row.original}
                sourceIndex={row.index}
                onSaved={handleSaved}
              />
              {row.original.coopRotation ? (
                <Link className="inline-flex h-8 items-center text-sm text-primary hover:underline" href="/#coop">Co-op</Link>
              ) : <RotationToggle
                key={`${row.original.id}-rotation-${row.original.currentRotation}`}
                game={row.original}
                activeFull={activeFull}
                sourceIndex={row.index}
                onResolutionNeeded={setResolutionIntent}
                onSaved={handleSaved}
              />}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "queueRank",
        header: "Queue",
        cell: ({ row }) => (
          <QueueStatusControl
            game={row.original}
            position={queuePositions.get(row.original.id) ?? null}
          />
        ),
      },
      {
        id: "metrics",
        header: "Playtime / Finish",
        cell: ({ row }) => {
          const game = row.original;
          const metrics = getPlaytimeMetrics(game);
          return (
            <div className="min-w-40 text-xs">
              <div>{game.steamAppId ? "Steam" : "Played"} {metrics.played}</div>
              <div className="text-muted-foreground">{game.achievementPercent == null ? "No achievement data" : "Achievements " + formatPercent(game.achievementPercent)}</div>
              <div className="text-muted-foreground">{metrics.typicalFinish === "-" ? "No estimate" :
                metrics.typicalFinish === "Open-ended" ? "Open-ended" : `${metrics.typicalFinish} · ${metrics.basis}`}</div>
            </div>
          );
        },
      },
      {
        id: "review",
        header: "Review",
        cell: ({ row }) => (
          <div className="min-w-36 text-xs">
            <InterestBadge interest={row.original.personalInterest} />
            <div className="mt-1 text-muted-foreground">Steam {row.original.steamReviewScore == null ? "-" : row.original.steamReviewScore + "% positive"}</div>
            <div className="text-muted-foreground"><LocalDate date={row.original.lastPlayed} /></div>
          </div>
        ),
      },
      {
        accessorKey: "syncState",
        header: "Sync",
        cell: ({ row }) => (
          <div className="min-w-32">
            <SyncStateBadge syncState={row.original.syncState} />
            <div className="mt-1 text-xs text-muted-foreground"><LocalDate date={row.original.lastSyncedAt} /></div>
          </div>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Actions for ${row.original.title}`}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link href={`/games/${row.original.id}`}>Open detail</Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={row.original.syncState === "missing_from_latest_sync"}
                onClick={() =>
                  setResolutionIntent({
                    kind: "status",
                    game: row.original,
                    status: "in_progress",
                    sourceIndex: row.index,
                  })
                }
              >
                Start with replacement
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  setResolutionIntent({ kind: "status", game: row.original, status: "dnf", sourceIndex: row.index })
                }
              >
                DNF with reason
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [activeFull, handleSaved, queuePositions, selectedIds, settings],
  );

  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: filteredData,
    columns,
    state: { globalFilter },
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const [rowLimit, setRowLimit] = useState(40);
  const matchingRows = table.getRowModel().rows;
  const visibleRows = matchingRows.slice(0, rowLimit);
  const visibleIds = new Set(visibleRows.map(row => row.original.id));
  const hidden = selectedIds.filter(id => !visibleIds.has(id));
  function clearSelection() {
    setSelectedIds([]);
    setBulkAction("");
    setBulkValue("");
  }
  const tableColSpan = columns.length + (view === "queue" ? 1 : 0);
  const ghostsForIndex = (index: number) =>
    ghosts.filter((ghost) => (index === visibleRows.length ? ghost.sourceIndex >= index : ghost.sourceIndex === index));

  return (
    <div className="grid gap-3">
      {view === "all" && <RecordReview games={games} />}
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-1 flex-wrap gap-2">
          <Input
            placeholder="Search titles"
            value={globalFilter}
            onChange={(event) => setGlobalFilter(event.target.value)}
            className="h-9 max-w-xs"
          />
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 w-40">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {GAME_STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {STATUS_LABELS[status]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={slotFilter} onValueChange={setSlotFilter}>
            <SelectTrigger className="h-9 w-48">
              <SelectValue placeholder="Slot" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All slots</SelectItem>
              {BACKLOG_SLOTS.map((slot) => (
                <SelectItem key={slot} value={slot}>
                  {SLOT_LABELS[slot]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger className="h-9 w-44">
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              {COMPLETION_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {COMPLETION_TYPE_LABELS[type]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {showQueueControls && !selectedIds.length && <SortPreview />}
      </div>

      {selectedIds.length > 0 && (
        <div className="grid min-w-0 gap-3 rounded-lg border bg-card p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <strong>{selectedIds.length} selected</strong>
            {hidden.length > 0 && <>
              <span role="alert">{hidden.length} hidden. Remove them or restore the view before applying.</span>
              <Button size="sm" variant="outline" onClick={() => setSelectedIds(ids => ids.filter(id => visibleIds.has(id)))}>
                Remove hidden
              </Button>
            </>}
            <Button size="sm" variant="ghost" onClick={clearSelection}>Clear selection</Button>
          </div>
          <div className="flex max-h-32 flex-wrap gap-1 overflow-auto">
            {selectedIds.map(id => {
              const title = games.find(g => g.id === id)?.title ?? "Unavailable game";
              return <Button key={id} size="sm" variant="secondary" className="h-auto max-w-full whitespace-normal"
                aria-label={"Deselect " + title} onClick={() => setSelectedIds(ids => ids.filter(v => v !== id))}>
                {hidden.includes(id) && "Hidden · "}{title}<X />
              </Button>;
            })}
          </div>
          {!hidden.length && <div className="flex flex-wrap items-center gap-2">
            <form action={async data => {
              if (await bulkUpdateGamesAction(data)) clearSelection();
            }} className="flex min-w-0 flex-wrap items-center gap-2">
            {selectedIds.map(id => <input key={id} type="hidden" name="selectedIds" value={id} />)}
            <Select name="bulkAction" value={bulkAction} onValueChange={action => { setBulkAction(action); setBulkValue(""); }}>
              <SelectTrigger aria-label="Bulk edit" className="h-9">
                <SelectValue placeholder="Choose edit" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="set_status">Set status</SelectItem>
                <SelectItem value="set_slot">Set slot</SelectItem>
                <SelectItem value="set_completion_type">Set type</SelectItem>
                <SelectItem value="set_interest">Set interest</SelectItem>
                <SelectItem value="park">Park selected</SelectItem>
                <SelectItem value="wont_complete">Won&apos;t Complete</SelectItem>
                <SelectItem value="add_to_queue">Add to queue</SelectItem>
                <SelectItem value="remove_rotation">Remove active</SelectItem>
                <SelectItem value="mark_ignored">Mark ignored</SelectItem>
                <SelectItem value="recalculate_priority">Recalc priority</SelectItem>
              </SelectContent>
            </Select>
            {bulkAction === "set_status" && <Select name="statusValue" value={bulkValue} onValueChange={setBulkValue}>
              <SelectTrigger aria-label="Status" className="h-9">
                <SelectValue placeholder="Choose value" />
              </SelectTrigger>
              <SelectContent>
                {GAME_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {STATUS_LABELS[status]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>}
            {bulkAction === "set_slot" && <Select name="slotValue" value={bulkValue} onValueChange={setBulkValue}>
              <SelectTrigger aria-label="Category" className="h-9">
                <SelectValue placeholder="Choose value" />
              </SelectTrigger>
              <SelectContent>
                {BACKLOG_SLOTS.map((slot) => (
                  <SelectItem key={slot} value={slot}>
                    {SLOT_LABELS[slot]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>}
            {bulkAction === "set_completion_type" && <Select name="typeValue" value={bulkValue} onValueChange={setBulkValue}>
              <SelectTrigger aria-label="Finish style" className="h-9">
                <SelectValue placeholder="Choose value" />
              </SelectTrigger>
              <SelectContent>
                {COMPLETION_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {COMPLETION_TYPE_LABELS[type]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>}
            {bulkAction === "set_interest" && <Select name="interestValue" value={bulkValue} onValueChange={setBulkValue}>
              <SelectTrigger aria-label="Interest" className="h-9">
                <SelectValue placeholder="Choose value" />
              </SelectTrigger>
              <SelectContent>
                {PERSONAL_INTERESTS.map((interest) => (
                  <SelectItem key={interest} value={interest}>
                    {INTEREST_LABELS[interest]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>}
            <PendingSubmitButton size="sm" disabled={!bulkAction || (bulkAction.startsWith("set_") && !bulkValue)} pendingLabel="Applying…">
              Apply to {selectedIds.length}
            </PendingSubmitButton>
            </form>
            {selectedIds.length >= 2 && <SortPreview key={selectedIds.join(",")} selected={selectedIds} onDone={clearSelection} />}
          </div>}
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-border">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <TableHead key={header.id} className="h-10 whitespace-nowrap text-xs">
                      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  ))}
                  {view === "queue" ? <TableHead className="h-10 text-xs">Move</TableHead> : null}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {visibleRows.length || ghosts.length ? (
                <>
                  {visibleRows.map((row, index) => (
                    <Fragment key={row.id}>
                      {ghostsForIndex(index).map((ghost) => (
                        <GhostTableRow
                          key={ghost.id}
                          ghost={ghost}
                          colSpan={tableColSpan}
                          onDismiss={() => setGhosts((current) => current.filter((entry) => entry.id !== ghost.id))}
                        />
                      ))}
                      <TableRow>
                        {row.getVisibleCells().map((cell) => (
                          <TableCell key={cell.id} className="py-2 align-top text-xs">
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </TableCell>
                        ))}
                        {view === "queue" ? (
                          <TableCell className="py-2 align-top">
                            <QueueMoveControls
                              game={row.original}
                              movableGames={movableQueuedGames}
                              onMovePrecise={setQueueMoveIntent}
                            />
                          </TableCell>
                        ) : null}
                      </TableRow>
                    </Fragment>
                  ))}
                  {ghostsForIndex(visibleRows.length).map((ghost) => (
                    <GhostTableRow
                      key={ghost.id}
                      ghost={ghost}
                      colSpan={tableColSpan}
                      onDismiss={() => setGhosts((current) => current.filter((entry) => entry.id !== ghost.id))}
                    />
                  ))}
                </>
              ) : (
                <TableRow>
                  <TableCell colSpan={tableColSpan} className="h-28 text-center text-muted-foreground">
                    No games match this view.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {matchingRows.length > rowLimit && (
        <Button type="button" variant="outline" className="justify-self-center" onClick={() => setRowLimit(rowLimit + 40)}>
          Show {Math.min(40, matchingRows.length - rowLimit)} more ({visibleRows.length} of {matchingRows.length})
        </Button>
      )}
      <StatusResolutionDialog
        intent={resolutionIntent}
        activeGames={activeGames}
        onOpenChange={(open) => {
          if (!open) setResolutionIntent(null);
        }}
        onSaved={(intent, snapshot) => handleSaved(intent.game, intent.sourceIndex, snapshot)}
      />
      <QueueMoveDialog
        intent={queueMoveIntent}
        queuedGames={movableQueuedGames}
        onOpenChange={(open) => {
          if (!open) setQueueMoveIntent(null);
        }}
      />
    </div>
  );
}

function GameStatusAutoSelect({
  game,
  settings,
  activeFull,
  sourceIndex,
  onResolutionNeeded,
  onSaved,
}: {
  game: GameSummary;
  settings: AppSettings;
  activeFull: boolean;
  sourceIndex: number;
  onResolutionNeeded: (intent: StatusResolutionIntent) => void;
  onSaved: (game: Pick<GameSummary, "id" | "title">, sourceIndex: number, snapshot: GameVisibilitySnapshot) => void;
}) {
  const field = useAutoSaveField<GameStatus, GameVisibilitySnapshot>({
    initialValue: game.status,
    save: (value) => autoSaveGameFieldAction({ gameId: game.id, field: "status", value }),
    onSaved: (snapshot) => onSaved(game, sourceIndex, snapshot),
  });

  function handleChange(value: string) {
    if (!isGameStatus(value)) return;
    if (value === "dnf") {
      onResolutionNeeded({ kind: "status", game, status: value, sourceIndex });
      return;
    }
    if (
      value === "in_progress" &&
      !game.currentRotation && !game.coopRotation &&
      settings.inProgressAddsToRotationWhenSpace &&
      activeFull
    ) {
      onResolutionNeeded({ kind: "status", game, status: value, sourceIndex });
      return;
    }
    field.setAndSave(value);
  }

  return (
    <div className="grid min-w-44 gap-1">
      <Select value={field.value} onValueChange={handleChange}>
        <SelectTrigger className="h-8 w-36">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {GAME_STATUSES.map((status) => (
            <SelectItem key={status} value={status}>
              {STATUS_LABELS[status]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <AutoSaveStatus status={field.status} message={field.message} />
    </div>
  );
}

function QueueStatusControl({ game, position }: { game: GameSummary; position: number | null }) {
  if (game.coopRotation) return <span className="text-muted-foreground">Playing in co-op</span>;
  if (game.queueRank == null) {
    const eligible = canAddToQueue(game);
    return (
      <div className="flex min-w-40 flex-wrap items-center gap-1" aria-live="polite">
        <form action={queueCommandFeedbackAction}>
          <input type="hidden" name="gameId" value={game.id} />
          <input type="hidden" name="command" value="add_to_queue" />
          <PendingSubmitButton
            size="sm"
            variant="outline"
            className="h-8 gap-1"
            disabled={!eligible}
            pendingLabel="Queuing..."
          >
            <Plus className="h-3.5 w-3.5" />
            Queue
          </PendingSubmitButton>
        </form>
        <ForceNextQueueButton action={queueCommandFeedbackAction} game={game} label="Up next" />
      </div>
    );
  }

  const forceAlreadyApplied = position === 1 && !hasForceNextQueueGate(game);
  return (
    <div className="flex min-w-40 items-center gap-1" aria-live="polite">
      <span className="rounded-md border border-border px-2 py-1 font-mono text-xs">
        {position === 1 ? "Next" : position ? `#${position}` : "Queued"}
      </span>
      <ForceNextQueueButton action={queueCommandFeedbackAction} game={game} disabled={forceAlreadyApplied} />
      <form action={queueCommandFeedbackAction}>
        <input type="hidden" name="gameId" value={game.id} />
        <input type="hidden" name="command" value="remove_from_queue" />
        <PendingSubmitButton
          size="icon"
          variant="ghost"
          className="h-8 w-8"
          title="Remove from queue"
          aria-label="Remove from queue"
          pendingLabel="Removing..."
          pendingLabelVisible={false}
        >
          <Minus className="h-4 w-4" />
        </PendingSubmitButton>
      </form>
    </div>
  );
}

function ForceNextQueueButton({
  action,
  game,
  label,
  disabled,
}: {
  action: QueueFeedbackAction;
  game: GameSummary;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <form action={action} onSubmit={event => { if (!confirmForceNext(game)) event.preventDefault(); }}>
      <input type="hidden" name="gameId" value={game.id} />
      <input type="hidden" name="command" value="force_next_in_queue" />
      <input type="hidden" name="expectedStatus" value={game.status} />
      <input type="hidden" name="expectedRank" value={game.queueRank ?? ""} />
      <input type="hidden" name="expectedDependency" value={game.deferUntilGameId ?? ""} />
      <input type="hidden" name="expectedSkipUntil" value={game.rotationSkipUntil?.getTime() ?? ""} />
      <PendingSubmitButton
        size={label ? "sm" : "icon"}
        variant="secondary"
        className="h-8 gap-1"
        title="Force up next"
        aria-label="Force up next"
        disabled={disabled || !canForceNextInQueue(game)}
        pendingLabel="Moving..."
        pendingLabelVisible={Boolean(label)}
      >
        <ChevronsUp className="h-3.5 w-3.5" />
        {label}
      </PendingSubmitButton>
    </form>
  );
}

function QueueMoveControls({
  game,
  movableGames,
  onMovePrecise,
}: {
  game: GameSummary;
  movableGames: GameSummary[];
  onMovePrecise: (intent: QueueMoveIntent) => void;
}) {
  const movableIndex = movableGames.findIndex((item) => item.id === game.id);
  const disabled = game.queueLocked || movableIndex === -1;
  const isFirst = movableIndex <= 0;
  const isLast = movableIndex === movableGames.length - 1;

  return (
    <div className="flex gap-1">
      <QueueCommandButton
        action={queueCommandFeedbackAction}
        gameId={game.id}
        command="move_to_top"
        title="Move to top"
        disabled={disabled || isFirst}
      >
        <ChevronsUp className="h-4 w-4" />
      </QueueCommandButton>
      <QueueCommandButton
        action={queueCommandFeedbackAction}
        gameId={game.id}
        command="promote"
        title="Promote"
        disabled={disabled || isFirst}
      >
        <ArrowUp className="h-4 w-4" />
      </QueueCommandButton>
      <QueueCommandButton
        action={queueCommandFeedbackAction}
        gameId={game.id}
        command="demote"
        title="Demote"
        disabled={disabled || isLast}
      >
        <ArrowDown className="h-4 w-4" />
      </QueueCommandButton>
      <QueueCommandButton
        action={queueCommandFeedbackAction}
        gameId={game.id}
        command="move_to_bottom"
        title="Move to bottom"
        disabled={disabled || isLast}
      >
        <ChevronsDown className="h-4 w-4" />
      </QueueCommandButton>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        title="Move before or after"
        disabled={disabled || movableGames.length < 2}
        onClick={() => onMovePrecise({ game })}
      >
        <MoveVertical className="h-4 w-4" />
      </Button>
    </div>
  );
}

function QueueCommandButton({
  action,
  gameId,
  command,
  title,
  disabled,
  children,
}: {
  action: QueueFeedbackAction;
  gameId: string;
  command: string;
  title: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <form action={action}>
      <input type="hidden" name="gameId" value={gameId} />
      <input type="hidden" name="command" value={command} />
      <PendingSubmitButton
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        title={title}
        aria-label={title}
        disabled={disabled}
        pendingLabel="Moving..."
        pendingLabelVisible={false}
      >
        {children}
      </PendingSubmitButton>
    </form>
  );
}

function QueueMoveDialog({
  intent,
  queuedGames,
  onOpenChange,
}: {
  intent: QueueMoveIntent;
  queuedGames: GameSummary[];
  onOpenChange: (open: boolean) => void;
}) {
  const targets = useMemo(
    () => queuedGames.filter((game) => game.id !== intent?.game.id),
    [intent?.game.id, queuedGames],
  );
  const [command, setCommand] = useState<"move_before" | "move_after">("move_before");
  const [targetGameId, setTargetGameId] = useState("");
  const selectedTargetGameId = targets.some((game) => game.id === targetGameId)
    ? targetGameId
    : targets[0]?.id ?? "";

  return (
    <Dialog open={Boolean(intent)} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move queued game</DialogTitle>
          <DialogDescription>
            Place {intent?.game.title ?? "this game"} before or after another queued game.
          </DialogDescription>
        </DialogHeader>
        {intent ? (
          <form action={queueCommandFeedbackAction} className="grid gap-4" onSubmit={() => onOpenChange(false)}>
            <input type="hidden" name="gameId" value={intent.game.id} />
            <input type="hidden" name="command" value={command} />
            <input type="hidden" name="targetGameId" value={selectedTargetGameId} />
            <div className="grid gap-2">
              <Label htmlFor="queue-move-placement">Placement</Label>
              <Select value={command} onValueChange={(value) => setCommand(value as "move_before" | "move_after")}>
                <SelectTrigger id="queue-move-placement">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="move_before">Before</SelectItem>
                  <SelectItem value="move_after">After</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="queue-move-target">Target game</Label>
              <Select value={selectedTargetGameId} onValueChange={setTargetGameId}>
                <SelectTrigger id="queue-move-target">
                  <SelectValue placeholder="Choose queued game" />
                </SelectTrigger>
                <SelectContent>
                  {targets.map((game) => (
                    <SelectItem key={game.id} value={game.id}>
                      {game.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <PendingSubmitButton disabled={!selectedTargetGameId} pendingLabel="Moving...">
                Move
              </PendingSubmitButton>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function canAddToQueue(game: GameSummary) {
  return (
    game.queueRank == null &&
    !game.currentRotation &&
    !game.parkedForLater &&
    game.syncState !== "ignored" &&
    game.status !== "completed" &&
    game.status !== "done_for_now" &&
    game.status !== "dnf" &&
    game.status !== "parked" &&
    game.status !== "wont_complete"
  );
}

function canForceNextInQueue(game: GameSummary) {
  return !game.currentRotation && !game.coopRotation && !game.queueLocked && game.syncState !== "missing_from_latest_sync";
}

function InstalledToggle({
  game,
  sourceIndex,
  onSaved,
}: {
  game: GameSummary;
  sourceIndex: number;
  onSaved: (game: Pick<GameSummary, "id" | "title">, sourceIndex: number, snapshot: GameVisibilitySnapshot) => void;
}) {
  const [pending, startTransition] = useTransition();
  const field = useAutoSaveField<boolean, GameVisibilitySnapshot>({
    initialValue: game.installed,
    save: (value) => autoSaveGameFieldAction({ gameId: game.id, field: "installed", value }),
    serialize: (value) => String(value),
    onSaved: (snapshot) => onSaved(game, sourceIndex, snapshot),
  });

  if (game.status === "installed" && field.value) {
    function uninstall(nextStatus: "not_started" | "in_progress") {
      const form = new FormData();
      form.set("gameId", game.id);
      form.set("installed", "false");
      form.set("nextStatus", nextStatus);
      startTransition(() => toggleInstalledAction(form));
    }
    return <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" disabled={pending} aria-label={`Mark ${game.title} uninstalled`}>Installed</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onSelect={() => uninstall("not_started")}>Mark uninstalled · Not Started</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => uninstall("in_progress")}>Mark uninstalled · In Progress</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>;
  }

  return (
    <div className="grid gap-1">
      <Button
        type="button"
        size="sm"
        variant={field.value ? "default" : "outline"}
        className="h-8"
        aria-pressed={field.value}
        onClick={() => field.setAndSave(!field.value)}
      >
        {field.value ? "Installed" : "Not installed"}
      </Button>
      <AutoSaveStatus status={field.status} message={field.message} />
    </div>
  );
}

function RotationToggle({
  game,
  activeFull,
  sourceIndex,
  onResolutionNeeded,
  onSaved,
}: {
  game: GameSummary;
  activeFull: boolean;
  sourceIndex: number;
  onResolutionNeeded: (intent: StatusResolutionIntent) => void;
  onSaved: (game: Pick<GameSummary, "id" | "title">, sourceIndex: number, snapshot: GameVisibilitySnapshot) => void;
}) {
  const field = useAutoSaveField<boolean, GameVisibilitySnapshot>({
    initialValue: game.currentRotation,
    save: (value) => autoSaveGameFieldAction({ gameId: game.id, field: "currentRotation", value }),
    serialize: (value) => String(value),
    onSaved: (snapshot) => onSaved(game, sourceIndex, snapshot),
  });

  function handleClick() {
    if (!field.value && activeFull) {
      onResolutionNeeded({ kind: "rotation", game, sourceIndex });
      return;
    }
    field.setAndSave(!field.value);
  }

  return (
    <div className="grid gap-1">
      <Button type="button" size="sm" variant={field.value ? "default" : "outline"} className="h-8" disabled={!field.value && game.syncState === "missing_from_latest_sync"} aria-pressed={field.value} onClick={handleClick}>
        {field.value ? "Active" : "Inactive"}
      </Button>
      <AutoSaveStatus status={field.status} message={field.message} />
    </div>
  );
}

function GhostTableRow({
  ghost,
  colSpan,
  onDismiss,
}: {
  ghost: GhostEntry;
  colSpan: number;
  onDismiss: () => void;
}) {
  return (
    <TableRow className="bg-muted/40">
      <TableCell colSpan={colSpan} className="py-3 text-xs text-muted-foreground">
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <div>
            <span className="font-medium text-foreground">{ghost.title}</span>{" "}
            <span>{ghost.reason}</span>
          </div>
          <div className="flex items-center gap-3">
            <Link href={ghost.detailHref} className="font-medium text-foreground underline-offset-4 hover:underline">
              Open detail
            </Link>
            <Link href={ghost.destinationHref} className="underline-offset-4 hover:underline">
              {ghost.destinationLabel}
            </Link>
            <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={onDismiss}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </TableCell>
    </TableRow>
  );
}
