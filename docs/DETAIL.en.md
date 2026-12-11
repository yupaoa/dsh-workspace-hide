# Workspace hide

> This page is the technical note: **implementation, boundaries, and known limitations**. Features, what you
> will notice, and operating notes live in the repository [README](../README.en.md).

Tuck rarely used workspaces away so the sidebar and the new-session picker keep only the few you use.
**Hiding only affects display**: the workspace registration, its sessions, session logs, and working
directory all stay as they are; the Host loads whatever it loaded before.

## Behavior

| Where | Effect |
|---|---|
| Sidebar workspace list | All three groupings (by workspace / by workspace tree / flat list) are filtered by the show mode |
| New-session workspace picker | Lists visible workspaces only; "Add workspace…" is unaffected |
| Workspace right-click / "⋯" menu | One extra entry, "Hide workspace"; for a hidden row it reads "Unhide workspace" |
| Sidebar panel list → "Workspace hide" | The plugin page: show mode, the hidden list (searchable, per-row "Show", "Show all"), "Clear hidden list" |

### Show modes

| Option | Meaning |
|---|---|
| Hide hidden ones (default) | Hidden rows disappear, identical to the previous behavior |
| All workspaces (show hidden) | Hidden rows appear; their context menu offers "Unhide workspace" |
| Only hidden ones | Only hidden rows, convenient for restoring them in one go |

The mode lives in `localStorage`, inside the same key as the hidden list.

In "All workspaces", hidden rows are **dimmed** (`opacity: .5`, back to `.85` on hover/focus), so it reads
like archived sessions. The rules are written into this plugin's own stylesheet only: official rows already
carry `data-row-key="workspace:<id>"`, and the selectors are generated from that attribute — **no official
row node is touched**. If that attribute is renamed, dimming silently stops working while everything else
keeps working.

### Hide idle workspaces

Between "Show" and "Hidden workspaces" there is a **batch hide by idle days** section:

- Type "Idle days" (default 30) → the "Preview idle (N)" button computes N live;
- The preview lists matching workspaces with their "Last active" date — **nothing is changed yet**;
- Only "Hide these N" writes (one commit, one broadcast); "Cancel" drops the preview.

Exclusions: workspaces with running sessions, already hidden entries, and an invalid day count (0 or not a
number) leave the candidate list empty.

**Time source** (verified on the installed build):

| Priority | Field | Note |
|---|---|---|
| First | `ctx.sessions.list` → `byId[id].projectionValues.sessionListMetadata.lastPromptAt` | Time of the latest human prompt; readable for cold sessions |
| Fallback | `SessionSummary.updatedAt` (same row) | List-row update time, epoch milliseconds |
| No sessions | Workspace `createdAt` | A workspace with no sessions counts as "never active" |

The workspace's own `updatedAt` **is not used** — the official comment documents it as the last-mutation
instant (rename, reorder), not session activity. Sessions are mapped to workspaces through
`WorkspaceView.sessionIds`; sampling showed no gaps, so no `cwd` fallback is applied. If a profile's
`sessionIds` is itself incomplete, the idle estimate reads older than reality — the preview lists the actual
dates, so it shows.

> Caveat: if a workspace's session list is incomplete on the Host side (for example archived sessions that
> are not loaded), its "last active" may look older than it is. Check the dates in the preview before
> batch hiding.

### Clear hidden list

A danger-colored button at the bottom of the panel opens a confirmation dialog (states the consequences,
focuses "Cancel" by default, Escape dismisses). Confirming writes an empty list (every workspace visible
again), removes the data key and the legacy keys, and the panel shows "Cleared".

**Clearing removes persisted data only, never the plugin**: the next "Hide workspace" writes the key back,
no reinstall needed.

## Implementation

The official `ui-workspace` sidebar browser (`WorkspaceBrowser`) and the new-session picker
(`WorkspacePicker`) read one client snapshot source: `ctx.get('workspaces').list`
(`getSnapshot` / `subscribe`), bound to the global `useWorkspaces` by
`ctx.slots.provideRoot({ hooks: { workspaces } })`. The renderer calls `source.getSnapshot()` dynamically on
every render.

This plugin does one thing: wrap `getSnapshot` on that object, filter `items` by the show mode, and after a
hide/show **wake subscribers through the controller's own broadcast**. As a result:

- The sidebar, tree grouping, flat list, and new-session picker all change together, with no official file touched;
- No shipped plugin is enabled, disabled, or forked;
- Disabling this plugin restores the original behavior immediately (`ctx.effect` unwraps the methods).

The panel and entry points use official slots: the main panel registers into the `main` slot under the
`workspaceHide` key, and the sidebar row registers into `sidebar.panellist`.<br>
`sidebar.footer.action` holds **nothing** — there is no button of this plugin at the sidebar foot.<br>
The clear confirmation dialog registers into `shell.overlay` (the official frame-wide floating layer:
`kind: 'list'`, `scope: 'root'`, no owner props; that layer is **click-through** by default, so the mask
carries `pointer-events: auto` itself). With no pending request the component renders `null`.

### Storage holds ids only

| Key | Content |
|---|---|
| `dsh-workspace-hide/v2` | `{"v":2,"ids":["<uuid>",…],"mode":"hide"}` |

A workspace id is a Host-assigned UUID that is never reused, so the id is the stable key. **Paths, titles,
and timestamps are never stored**: to show a name, the panel looks the id up in the **pre-filter** raw
snapshot (`installFilter().resolve()`) — the filtered snapshot no longer contains that row. If it cannot be
found (the workspace was deleted), the id is shown and marked "This workspace no longer exists".

The legacy key `dsh-workspace-hide/v1` (records with `path/title/at`) is migrated to v2 on first load and
then deleted; the older `dsh-workspace-hide/debug` toggle is removed as well.

### Why the UI refreshes immediately

Notifying only the plugin's own store is not enough: official components may have subscribed to this source
**before** this plugin was installed, and their callbacks sit in the controller's own listener set.

So the broadcast preferably borrows the controller's `invalidate()`: it marks the snapshot dirty and flushes
once in a microtask, waking **every** subscriber (including the official components subscribed earlier). When
that method is missing or throws, the plugin falls back to hanging subscribers on its local store as well —
slower, but never wedged.

Both paths notify exactly once and write no Host state.

## Diagnostics (console)

| Call | Purpose |
|---|---|
| `__dshWorkspaceHide.list()` | Current hidden ids |
| `__dshWorkspaceHide.mode()` / `.setMode('hide'\|'all'\|'only')` | Read / switch the show mode |
| `__dshWorkspaceHide.hide(id)` / `.unhide(id)` | Hide / show manually |
| `__dshWorkspaceHide.clear()` | Clear (deletes the key), same as confirming in the panel |
| `__dshWorkspaceHide.open()` | Select the plugin panel |
| `__dshWorkspaceHide.stats()` | Hidden count, current mode, snapshot subscriber count |
| `__dshWorkspaceHide.dump()` | **Temporary probe**: prints key workspace/session snapshot fields to diagnose the idle time source; not a stable interface and may be removed |

## Boundaries and known limitations

- **Persistence is browser `localStorage`.** Another browser, cleared site data, or another port loses it;
  the failure direction is "everything visible again", never data loss.
- **Uninstalling does not delete the key**: after removal the plugin code no longer loads and nothing runs a
  cleanup. Because only ids are stored, the residue contains no workspace names or paths; to leave nothing
  behind, press "Clear hidden list" before uninstalling, or run
  `localStorage.removeItem('dsh-workspace-hide/v2')`.
- Reinstalling after an uninstall brings the old list back; clearing first leaves nothing.
- The show mode is **not** a permission: with "All workspaces" or "Only hidden ones" the new-session picker
  follows the same snapshot and lists hidden workspaces. The default "Hide hidden ones" does not.
- Sessions inside hidden workspaces **remain findable through sidebar search** and open normally (an
  intentional escape hatch).
- If the session you are viewing belongs to a hidden workspace, the center column still shows it; only the
  sidebar row is missing.
- A hidden workspace holding a session **waiting for approval** has no visible row and is easy to miss —
  switch the panel to "All workspaces" temporarily.
- The snapshot seam is an internal implementation detail of the official package, not a public extension
  point. The plugin self-checks the shape during `apply`; if it does not match, filtering stays off, one
  `dsh-workspace-hide:` warning is logged, and the panel plus entry points keep working.
