# Phase 7 — Paint93 client

Windows 93 builds select the native WebSocket transport automatically. Self-hosted standalone:
npm run build-pages:paint93 or npm run build-pages:paint93:optimized. Ordinary Pages builds
retain the legacy Firebase session menus for compatibility with static hosting; Discord REST
is unchanged in its original profile. The native build excludes Firebase SDK files and
uses the same-origin /paint93/ endpoint (WSS on HTTPS). Install the matching Phase 6 daemon
and Apache proxy before enabling collaboration on your site.

Extras > Multi-User > Host Paint Room / New Blank Room / Join or Resume Room.
Host uploads an initial authoritative replace before displaying the invitation. Join accepts
p_ codes or invitation links; manual resume accepts a private r_ code from Room Status.
Resume codes are deliberately in memory unless the user copies them privately. Browser
reload does not silently reconnect; save the private code and original invitation to resume.
W93 desktop ?paint= links route through the Phase 5 bridge and are consumed on launch.
No room tokens in session hashes. Share only invitation codes, never resume codes.

Client maintains authoritative tile baseline, staged snapshots, and one in-flight edit.
ACK alone does not advance the rendered revision: sender's own patch/snapshot must arrive.
Reconnect uses persisted last_seq to determine whether the last mutation committed, then
three-way merges the new snapshot against the appropriate baseline. Disjoint tiles merge;
overlap or incompatible resize pauses with the local painting preserved. Use Room Status
to reconnect without discarding, or Save As and explicit Resync to discard local pixels.
Leave retains the current local bitmap and autosave. The local backup slot is separate
from the pre-room document. New/Open changes the session and disconnects. Presence uses
a throttled cursor and clears on host hide/blur; inbound updates wait for completed
gestures/selections. The client bounds queued messages and reconnect retries.

Limits: bitmap only, 2048 square, owner resize, tile-granularity conflict resolution,
no shared stickers/text/page elements. Local undo/redo works until an authoritative
remote render, which resets the history to avoid undoing another participant's work.
No selective collaborative undo yet. A browser can quantize semitransparent RGBA;
incoming tiles are normalized through the local canvas before diffing. Raw RGBA base64
remains the wire format. Full-canvas comparisons and base64 encoding occur on committed
changes and remote updates; fine-grained dirty tracking and compressed binary transport
remain performance follow-ups.

Run npm ci --prefix server/paint93, npm run test:paint93 and npm run test:production-build.
Tests cover replica merging, tile boundaries, ACK/echo ordering, lost ACK reconnect,
conflict preservation, initial upload and incomplete snapshots. The exact committed JS
was exercised in a lightweight harness with mock timers/transport (six initial cases
passed). A real two-client ws/SQLite test is included for CI. Real socket, browser,
optimized build and Windows 93 end-to-end checks remain outstanding.
