# Phase 4: parody reliability and performance

- Generate images/ai-manifest.json from numbered paintings, including gaps and multiple supported extensions. The current repository has 27 paintings; static builds regenerate the catalog. Run npm run generate:ai-manifest after adding images to an unbuilt development copy.
- Guard delayed AI Mode startup, AI Prompt, Enhance, Content-Aware Fill and Defragment against document/selection changes. Closing dialogs cancels their scoped timers; obsolete prompt tasks cannot mutate a newly opened dialog.
- AI Mode and Blue Screen Brush use exclusive palette ownership. Stop releases AI painting references, cancels pending fake crashes and removes crash listeners. AI Mode reuses its settled ImageData for history rather than reading the canvas again.
- Enhance uses history-branch counts, so undo/redo and branching restore the enhancement progression.
- Content-Aware Fill reads only the four surrounding one-pixel strips. Clippy's cutout remains cached and generated at runtime; no image assets were altered.
- Defragment retains the original cluster key and uint32 tie ordering. Bucket sorting needs a four-byte temporary pixel buffer instead of eight bytes per pixel, plus fixed-size tables. Worker processing uses transferable buffers; a synchronous fallback supports browsers that restrict workers. Stop terminates the worker and leaves the picture unchanged; the fake 99% stall remains.
- Assistant delayed hide/therapy timers are canceled on a new activation, and idle nudges pause while the document is hidden. Other menu-joke progress timers are canceled on close.

Run npm run test:parody and npm test. Updated AI Mode/Prompt fixtures serve a test catalog. The enhancement regression now expects the history-aware count. Full Playwright and actual production builds have not been run here. Target guards check document/history/selection identity and dimensions; they are not a general pixel revision tracker. Worker errors can fall back to synchronous sorting. Windows 93 host-specific minimize/close lifecycle integration remains Phase 5.

The production bundler deliberately keeps defragment-sort.js as a standalone shared module so the worker never imports a DOM-dependent facade. The bundler fixture checks that the original file remains intact.
