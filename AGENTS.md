# browser-extensions

Personal browser extensions, Firefox first; each top-level folder is one extension.

## Repository layout

A collection of independent browser extensions (Firefox WebExtensions) (MIT licensed). Each extension lives in its own top-level directory with its own `manifest.json`; there is no shared build across extensions unless one is added explicitly.

```
<extension-name>/
  manifest.json      # entry point; web-ext runs from this directory
  background.js      # background script (event page / service worker)
  content/           # content scripts injected into pages
  popup/, options/   # browser_action popup and options UI
  icons/
```

Extensions are plain JavaScript with no bundler by default. Introduce a `package.json` / build step inside an extension only when it genuinely needs dependencies.

## Commands

Use Mozilla's `web-ext` via `pnpm dlx`. Run from inside an extension directory, or pass `--source-dir <extension-name>`:

```bash
pnpm dlx web-ext lint --source-dir <extension-name>     # validate manifest, APIs, and AMO rules
pnpm dlx web-ext build --source-dir <extension-name> --artifacts-dir dist/<extension-name> --overwrite-dest
pnpm dlx web-ext run --source-dir <extension-name>      # launches Firefox with the extension (needs a local Firefox; not available in cloud sessions)
```

`web-ext lint` is the primary check in cloud sessions — run it after every manifest or API change. Build artifacts go in `dist/` (git-ignored).

## Firefox-specific conventions

- Target Manifest V3 for new extensions. Firefox MV3 differs from Chrome: background uses `"background": { "scripts": [...] }` (event page), not `service_worker`, and host permissions are opt-in by the user at runtime.
- Every manifest needs `browser_specific_settings.gecko.id` (e.g. `"<name>@shubhs-dev"`) and `strict_min_version: "140.0"` (repo-wide minimum); AMO signing and `storage.sync` depend on a stable ID. Renaming an extension never changes its ID (`clipper` keeps `video-helper@shubhs-dev`): a new one is a new add-on, and installed copies neither update to it nor keep their settings. New AMO submissions also require `browser_specific_settings.gecko.data_collection_permissions`.
- Every manifest also needs `browser_specific_settings.gecko.update_url` set to `https://raw.githubusercontent.com/shubhs-dev/browser-extensions/main/updates.json` so installed copies self-update.
- Every manifest also sets `browser_specific_settings.gecko_android.strict_min_version: "142.0"`: Firefox for Android 142 introduced `data_collection_permissions`, and `web-ext lint` warns without it.
- Every extension page (popup, options, overlay) declares `:root { color-scheme: light dark; }` and follows the browser's theme: system colours (`Canvas`, `CanvasText`, `GrayText`) or `light-dark()` for any fixed colour, with readable contrast in both. Anything drawn into a web page must read on light and dark sites alike.
- Use the promise-based `browser.*` namespace, not callback-style `chrome.*`.
- Request the minimum permissions; prefer `activeTab` and optional permissions over broad host permissions.
- AMO review rejects remote code, `eval`/`new Function`, and minified/obfuscated sources without source. Keep all code in the package and avoid `innerHTML` with untrusted data (lint flags it).

## Releases

Extensions are signed as AMO **unlisted** (self-distributed, personal use) by `.github/workflows/release.yml` → `.github/scripts/release.sh`. On push to `main`, any extension whose manifest `version` is missing from `updates.json` is linted (`--self-hosted`), signed with `web-ext sign --channel unlisted`, published as GitHub Release `<ext>-v<version>` with asset `<ext>-<version>.xpi`, and appended to `updates.json` (committed back by the workflow). So: bump `version` in a manifest whenever an extension's code changes, and never edit `updates.json` by hand. AMO rejects re-signing an existing version. Secrets: `AMO_JWT_ISSUER`, `AMO_JWT_SECRET`.

## Git workflow

Feature branch → PR → merge once `web-ext lint` passes locally for every changed extension (personal-repo process: don't wait for CI). ⚠️ Merging to `main` signs and publishes any extension whose `version` isn't in `updates.json` yet, through Mozilla; bump a version only when that release is wanted.

Dependabot opens monthly PRs for the GitHub Actions versions, and the owner merges them because nothing tests the release workflow.

The repo was named `firefox-extensions` until 2026-12. Installed copies from before then check the old `update_url`, which GitHub redirects for as long as no repo takes that name again: never create a repo called `firefox-extensions`.
