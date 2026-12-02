# Paint93 server — Phase 6

A single-process authoritative WebSocket service using Node.js 24+, ws and built-in SQLite.
It is independent of Chess960, Firebase, Discord, and Cloudflare Durable Objects. Bind to
127.0.0.1 and terminate TLS at the existing Apache HTTPS virtual host. The Phase 7 client uses this protocol. Windows 93 builds enable the native transport; standalone self-hosted builds can use --paint93. Deploy both matching versions after testing.

## Local testing

From the JSPaint checkout:

    npm ci --prefix server/paint93
    npm run test:paint93
    cd server/paint93
    PAINT93_ORIGINS=http://localhost:1999 npm start

GET http://127.0.0.1:8932/paint93/health returns protocol version and process health.
The WebSocket endpoint is ws://127.0.0.1:8932/paint93/ locally and
wss://enderandrew.com/paint93/ via Apache. Clients must send an allowed Origin.
No secrets go in the WebSocket URL. No public room directory or HTTP write endpoints.

## Protocol v1 (JSON text messages)

All tiles are exact RGBA bytes in row-major order, base64 encoded, not PNG files.
64x64 tiles use 16,384 bytes; edge tiles use their actual width and height.
Keys are canonical column_row, e.g. 1_1. Transparent pixels are zero RGBA.
A missing tile in a snapshot is transparent. A zero tile in a patch is an explicit clear.

First message (within 10 seconds):
- {"type":"hello","version":1,"action":"create","width":640,"height":480}
- {"type":"hello","version":1,"action":"join","invite":"p_<32 lowercase hex digits>"}
- {"type":"hello","version":1,"action":"resume","resume":"r_<64 lowercase hex digits>"}

The server sends welcome with member (public id), role (owner/editor), last_seq,
last_revision and last_epoch. Create returns invite and resume; join returns resume;
resume returns neither. Store credentials privately in the client; never put resume
in a share URL. The owner must keep the invite if they want to share again.
Welcome is followed by snapshot_begin (width,height,revision,epoch), zero or more
snapshot_tiles (tiles array of key,rgba,revision), snapshot_end (revision,epoch),
then presence_list. Stage snapshot data until snapshot_end, then publish it atomically.

After snapshot:
- patch: {"type":"patch","seq":1,"base":0,"epoch":0,"tiles":[{"key":"0_0","rgba":"..."}]}
- replace: same seq/base/epoch plus width,height and complete sparse tiles array. Owner only.
  An empty array replaces the whole canvas with transparent pixels.
- resync: {"type":"resync"} returns another complete snapshot; at most once every 2 seconds.
- presence: {"type":"presence","cursor":{"x":1,"y":2}} or cursor:null.
- leave: {"type":"leave"} closes the connection; credentials remain valid until room expiry.

Each participant starts seq at 1, allows one outstanding mutation, and advances only on
ACK or confirmed last_seq on resume. Retry the exact serialized last message if necessary:
the server hashes its raw bytes. Older sequences and different payloads reusing the
last accepted sequence are rejected. ACK includes seq,revision,epoch,duplicate.
The ACK means the transaction committed, not that every peer rendered it.
Nonduplicate patches broadcast to everyone including the sender after ACK, with
member,seq,revision,epoch and updated tiles. Replace broadcasts a new full snapshot.
Do not skip the sender's authoritative patch event simply because its ACK arrived first.
A same-epoch stale base is accepted only when every touched tile was last changed at or
before that base. Overlap rejects the entire operation with tile_conflict; no mutation,
no sequence advance. A replace requires the exact current revision and increments epoch.
A stale epoch or future revision yields resync_required. On conflict, request a snapshot,
reconcile pending local work explicitly, and retry with the same next seq and new base.
No automatic full-canvas overwrite on conflict. Reconnect always provides full state;
there is no historical operation replay. A new socket resuming a member closes the old one.

Errors: {"type":"error","code":"tile_conflict","seq":1} (seq when available). Invalid
hello or internal error closes the connection. Other protocol errors leave it open.
Presence is ephemeral; no chat, arbitrary URLs, filenames, or executable data are accepted.
Room credentials are bearer secrets, not user accounts. Anybody with the invite can edit.
No layer/sticker sync in v1; the wire document is the bitmap.

## Default limits

- 2048x2048 maximum, 4,194,304 pixels; 64 tiles per patch, up to 1024 per replace.
- 24 MiB max inbound message; raw full 2048-square canvas is 16 MiB (~21.34 MiB base64).
- 16 tiles per snapshot chunk; 32 MiB queued outbound bytes per socket, then disconnect.
- 32 simultaneous sockets, 8 per room, 32 issued member credentials per room.
- 60-message burst, 20 messages/sec refill; 24 MiB byte burst, 2 MiB/sec refill.
- Global create budget 8 rooms, refill one per minute; 64 total rooms by default.
- Rooms expire 30 days after last activity; active rooms are refreshed every 30 seconds.
- Ping/pong every 30 seconds; per-message compression disabled. SQLite WAL, FULL sync,
  foreign keys, 2 GiB main-database page cap. WAL/temporary files are additional disk usage.
- PAINT93_MAX_ROOMS=1..64 and PAINT93_TTL_DAYS=1..365 are configurable. Defaults above.

This is intended for a small personal site, not an internet-scale multi-tenant service.
Origin checks are browser cross-site protection, not authentication of arbitrary programs.
Anonymous room creation can still exhaust the quota; put additional rate limits or access
control at the proxy if needed. Permanent participant credentials count toward the room
limit even when offline; revocation/rotation and account-level authorization are deferred.
Do not run multiple daemon instances against one database: fanout and presence are local.
Large snapshots and synchronous SQLite commits can block the event loop briefly.
The raw JSON transport prioritizes correctness; binary/compressed tiles are a future protocol.

## Linux / Apache deployment (example; review paths and port before installing)

Install Node 24 or newer, clone the matching branch to /opt/jspaint, ensure it is readable
by the unprivileged service account, and install dependencies:

    cd /opt/jspaint
    npm ci --omit=dev --prefix server/paint93

Keep src/paint93-protocol.js and src/host-invite.js in the checkout; server imports them.
Keep source and SQLite data outside the public document root.

    sudo useradd --system --no-create-home --shell /usr/sbin/nologin paint93
    sudo cp server/paint93/deploy/paint93.service /etc/systemd/system/
    sudo systemctl daemon-reload
    sudo systemctl enable --now paint93
    sudo systemctl status paint93
    curl http://127.0.0.1:8932/paint93/health

If node is not /usr/bin/node, adjust ExecStart. Port 8932 is a proposed dedicated port;
verify it is free. The default service data directory is /var/lib/paint93, mode 0700.
Optional overrides go in /etc/paint93.env, e.g. PAINT93_ORIGINS=https://enderandrew.com.
The service template includes a 768 MiB memory ceiling; adjust after observing workload.

Insert deploy/apache.conf in the existing HTTPS virtual host, BEFORE catch-all proxy rules.
Do not replace the existing /chess93/ configuration. On Debian/Ubuntu, if needed:

    sudo a2enmod proxy proxy_http proxy_wstunnel
    sudo apachectl configtest
    sudo systemctl reload apache2
    curl https://enderandrew.com/paint93/health

Other distributions may use httpd instead of apache2. Do not expose port 8932 publicly.
Use SQLite's backup API or stop the service before copying its database; do not copy only
a live main DB and discard its WAL. Journal logs deliberately exclude tokens/pixel data.
To disable: remove the Paint-specific proxy rules and reload Apache, then
sudo systemctl disable --now paint93. Retain /var/lib/paint93 if you want to restore rooms.

## Verification

Run npm run test:paint93. Unit tests exercise protocol validation, SQLite transactions,
revisions, stale tile conflicts, persistence, expiry, and rollback; real WebSocket
tests exercise handshake, origin rejection, snapshot, ACK, presence and resume.
The CI job uses Node 24. During implementation, the exact committed protocol/store
source files and both corresponding test files were copied into a local Node 22.16
runtime and their Git blob hashes matched against GitHub. All five protocol and
SQLite tests passed, including forced rollback and reopening the on-disk database.
The real ws integration test was not executed: the dependency is unavailable in
this environment and package downloads fail. Node 24, full CI/lint, Apache and
browser validation remain outstanding.

## Invitation privacy

Phase 5 uses a bearer invitation in the desktop URL query. Apache access logs,
analytics, browser history and referrers may expose that query even though the
WebSocket daemon never logs credentials. Configure access logs to omit query strings
(e.g. log the path with %U instead of the full request line %r), avoid recording
full referrers and set a suitable Referrer-Policy such as no-referrer for the host
and Paint pages. Review any proxy/CDN/analytics logs too. Do not use shared rooms
for sensitive documents. The current protocol has no token rotation or revocation.
