# dsh-workspace-hide

[![CI](https://github.com/yupaoa/dsh-workspace-hide/actions/workflows/ci.yml/badge.svg)](https://github.com/yupaoa/dsh-workspace-hide/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@yupaoa/dsh-workspace-hide)](https://www.npmjs.com/package/@yupaoa/dsh-workspace-hide)

[中文](README.md) | English

Adds a "workspace hide" layer to the DSH sidebar: rarely used workspaces drop out of the list, while the
workspaces themselves and their sessions keep loading exactly as before.

![The Workspace hide panel: show modes, hide idle workspaces, a searchable hidden list and a clear entry; on the left, "Hide workspace" in the workspace menu](docs/images/preview-en.png)

## What it does

| Where | What you get |
|---|---|
| Workspace right-click / "⋯" menu | "Hide workspace"; for an already hidden row it reads "Unhide workspace" |
| Sidebar panel list → "Workspace hide" | The plugin page: show mode, the hidden list (searchable, per-row "Show", "Show all" in the corner), "Clear hidden list" |
| "Hide idle workspaces" on the same page | Batch hiding by idle days: type the days → "Preview idle (N)" → confirm or cancel |

### Show modes

| Option | What you see |
|---|---|
| Hide hidden ones (default) | Hidden workspaces are gone from the list |
| All workspaces (show hidden) | Hidden rows appear again and are **dimmed**, so you can tell which are hidden |
| Only hidden ones | Only hidden workspaces, convenient for restoring them in one go |

## What you will notice

- **Hiding only affects display.** The workspace registration, its session logs, and its directory stay
  untouched; the Host loads whatever it loaded before.
- **Unarchived sessions of a hidden workspace do not disappear.** In the grouped view they land in the
  "Ungrouped" group at the bottom of the list and can still be opened — an intentional escape hatch.
- **Search still finds** sessions inside hidden workspaces, and they open normally.
- **The new-session workspace picker lists only visible workspaces.**
- Switching to "All workspaces" or "Only hidden ones" changes that picker too: the show mode is a **view**,
  never a permission.
- If a hidden workspace holds a session **waiting for approval**, the sidebar shows no row for it; switch to
  "All workspaces" to see it.

## Notes

- **Uninstalling does not delete the storage key.** Once the plugin stops loading nothing runs the cleanup,
  so installing it again brings the same hidden list back. To leave no browser residue, press
  "Clear hidden list" (it asks for confirmation) before uninstalling, or run
  `localStorage.removeItem('dsh-workspace-hide/v2')`.
- Only workspace ids (UUIDs) are stored, never paths or titles. Another browser, or cleared site data,
  simply shows every workspace again — no data is lost.
- The plugin keeps working after clearing: the next hide writes the list back on its own.
- This is not access control: any hidden workspace can be restored, and the panel lists them all.
- Check the "Last active" dates in the preview before batch hiding.

## How it sits in DSH

No shipped plugin is modified, disabled, or forked. The entry points use official slots (the global panel
`main/workspaceHide` plus the sidebar panel list `sidebar.panellist`), and the confirmation dialog uses
`shell.overlay`; the sidebar footer holds no button from this plugin.

**Implementation, boundaries, and known limitations live in [docs/DETAIL.en.md](docs/DETAIL.en.md)** — this
page only covers what it does, how to use it, and what to watch out for.

## Install

The package name is **`@yupaoa/dsh-workspace-hide`** (the unscoped `dsh-workspace-hide` is taken on npm by
someone else).

From this directory, use DSH's plugin installation flow: **Plugins** → **Add plugin** → pick this directory
(or `dsh plugin --profile <profile> add <this directory>`). After a page reload, the sidebar panel list has a
new "Workspace hide" row.

From GitHub:

```bash
git clone https://github.com/yupaoa/dsh-workspace-hide.git
dsh plugin --profile desktop add ./dsh-workspace-hide
```

> **Upgrading from an older version**: from 0.3.0 the package name carries the `@yupaoa` scope, because the
> client loader id equals the package name, **uninstall the old package before installing the new one** —
> installing over it triggers duplicate factory registration.

## Development

```bash
node --test test/*.test.mjs
```

The pure logic (hidden-list normalization, tri-state filtering, the hidden store, the snapshot wrapper and
its broadcast, storage migration and purge) lives in `client.js` under `exports.lib`; `test/harness.mjs`
loads it in Node through a `window.__ModuleLoader__` stub, no browser required.

## License

[MIT](LICENSE) © 2026 yupaoa
