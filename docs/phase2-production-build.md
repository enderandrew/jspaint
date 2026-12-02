# Phase 2: production bundling and startup performance

## Build

Node >=22.13 (as before). The isolated build-tool package pins esbuild to the exact version
already present in the worker's lockfile, and includes its platform-specific optional dependency
integrity records. The normal root dependency tree and package-lock.json are unchanged.

    npm run setup:bundler
    npm run build-w93:optimized
    npm run build-pages:optimized

Custom outputs work with the same disposable direct-child directory restriction as Phase 1:

    npm run build-w93:optimized -- custom-dist

The regular npm run build-w93 and node scripts/build-pages.mjs remain dependency-free,
unbundled compatibility builds. Optimized is deliberately opt-in pending browser validation.
Move unmarked legacy output folders aside before the first build.

## How it works

index.html is the startup-order manifest. The application has a classic deferred
app-state.js script between two groups of ES modules. Localization still uses document.write
and the classic vendors expose global variables. Do not concatenate these into an ESM bundle.

- Bundle the static pre-state graph into src/jspaint-core-<content-hash>.js.
- Keep app-state.js in its original position, with its global lexical bindings intact.
- Bundle the post-state graph into src/jspaint-startup-<content-hash>.js.
- Export unique aliases from the bundles; generated facades at the original module URLs
  re-export those bindings, so native dynamic imports and external consumers see the same
  module state. The startup bundle imports the core's bindings directly.
- Leave dynamic imports and vendor ESM native and preserve original asset paths.
- Minify whitespace and syntax, preserve identifiers where practical, retain legal comments.
- Do not move CSS: RTL stylesheet switching, print media, and theme-specific disabling depend
  on separate link elements and their existing filenames. Classic scripts and localization
  remain separate. Electron and Worker builds are unchanged.
- Bundle files live under src/, already covered by the existing Pages service worker.
  Windows 93's build still excludes Firebase and the Paint service worker.

build-report.json reports graph counts, bundle sizes and gzip estimates. It does not
claim that all JS requests are reduced to two; vendors, lazy modules and facades requested
later are still separate. The build reports actual output sizes, not benchmarks.

## Validation

    npm run test:production-build

This runs a small bundling fixture (startup order, live binding identity, lazy imports) and
Playwright against unbundled, optimized Pages and optimized Windows 93. It checks startup
resource counts, host marker, real PNG open, drawing, undo/redo and original export identity.
The manual CI workflow invokes Production build validation as an independent job, without deploying anything. Select the reliability branch in Actions > CI > Run workflow. The standalone validation workflow is also available once it exists on the default branch.
The existing npm test suite should still be run on the unbundled source.

Important: optimized browser builds have not yet been executed in the connector environment.
Do not deploy the optimized build until the smoke test and manual locale/theme checks pass.
The Pages deployment workflow still uses the existing unbundled build by default.

## Hosting

Deploy the complete generated directory, including the small module facades and optional
files. Do not copy only the two JS bundles. Serve hashed bundles with long-lived HTTP caching
when the host permits it, but keep index.html and the unhashed facades revalidatable.
Deploy the matching index and bundles together; do not remove the previous hashed bundles
while old tabs may still request them. Windows 93's own service-worker cache must be refreshed
with the app update. HTTP gzip/Brotli can be enabled separately at the web server.
