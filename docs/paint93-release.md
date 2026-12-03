# Paint93 release and deployment

The validated implementation baseline is commit
`17e41baafa533a5e09ff1135edcff9672a8a4f27`, CI run [47038033839](https://github.com/enderandrew/jspaint/actions/runs/47038033839).
All five CI jobs passed, including the real browser recovery test. External
service tests without their required configuration were skipped.

## Debian 13 deployment

Use Node.js 24 LTS and npm. Check `node --version` and `command -v node`.
Debian's packaged Node may be older; use a trusted Node distribution and
do not replace the existing Chess960 runtime without checking compatibility.

Install git, curl, ca-certificates and sqlite3. Clone the validated revision
outside the web root, then install only the server dependencies:

    sudo git clone https://github.com/enderandrew/jspaint.git /opt/jspaint
    cd /opt/jspaint
    sudo git checkout --detach 17e41baafa533a5e09ff1135edcff9672a8a4f27
    sudo npm ci --omit=dev --prefix server/paint93
    npm run test:paint93

Create a dedicated account (skip if it already exists):

    sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin paint93
    sudo ss -ltnp 'sport = :8932'
    sudo install -m 0644 server/paint93/deploy/paint93.service /etc/systemd/system/paint93.service

If Node is not at /usr/bin/node, adjust ExecStart to its absolute path.
Keep the checkout readable by the service account and not writable by it.
The unit creates /var/lib/paint93 with restricted permissions.

Optional /etc/paint93.env (root-owned, mode 0600):

    PAINT93_PORT=8932
    PAINT93_ORIGINS=https://enderandrew.com
    PAINT93_DATA=/var/lib/paint93
    PAINT93_MAX_ROOMS=64
    PAINT93_TTL_DAYS=30

    sudo systemctl daemon-reload
    sudo systemctl enable --now paint93
    sudo systemctl status paint93 --no-pager
    curl --fail http://127.0.0.1:8932/paint93/health

Enable Apache modules:

    sudo a2enmod proxy proxy_http proxy_wstunnel
    sudo apachectl -S

Insert server/paint93/deploy/apache.conf inside the existing HTTPS virtual
host before broad proxy rules. Keep Chess960 rules unchanged. Then:

    sudo apachectl configtest
    sudo systemctl reload apache2
    curl --fail https://enderandrew.com/paint93/health

Verify a real WebSocket upgrade (HTTP 101) from the allowed origin and test
two browser contexts. Keep port 8932 bound to loopback only. The health
endpoint is not a substitute for testing collaboration.

Invitation URLs contain bearer credentials. Omit query strings and full
referrers from access logs; review analytics and other proxy logs too.
See the server README for limits and the lack of token revocation.

## Client build and rollback

    npm ci
    npm run setup:bundler
    npm run build-w93:optimized

Deploy the entire w93-dist directory, not individual bundles. Standalone
native builds use npm run build-pages:paint93:optimized. Standard Pages
builds retain Firebase.

Keep the previous client and server revisions. Stop the service before
archiving the entire /var/lib/paint93 directory (including SQLite side files),
or use the SQLite backup API. Restart the service after backup. Restore a
database only while the service is stopped, with the original ownership and
permissions. Never run multiple daemons against the same database.

Windows 93 desktop staging and its release archive/catalog rebuild are
separate from the JSPaint CI baseline. Full desktop and live Apache testing
remain required before a production rollout.
