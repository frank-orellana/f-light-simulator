#!/bin/bash
# Run on the test server by scripts/nodeDeploy.ts, as often as you like: only what is missing is done. In ~/deploy lie
# app/ (dist-node) and, when they are new, places/. "fresh" as first argument deletes the database and the bug reports' files.
set -euo pipefail
NODE=v24.24.0
BASE=/srv/f-light

if [ "$(/opt/node/bin/node --version 2>/dev/null)" != "$NODE" ]; then
  cd "$(mktemp -d)"
  file="node-$NODE-linux-x64.tar.xz"
  curl -fsSLO "https://nodejs.org/dist/$NODE/$file"
  curl -fsSL "https://nodejs.org/dist/$NODE/SHASUMS256.txt" | grep " $file\$" | sha256sum -c -
  sudo rm -rf /opt/node.new
  sudo mkdir /opt/node.new
  sudo tar -xJf "$file" -C /opt/node.new --strip-components=1 --no-same-owner
  sudo rm -rf /opt/node
  sudo mv /opt/node.new /opt/node
  rm "$file"
fi

id f-light >/dev/null 2>&1 || sudo useradd --system --home-dir "$BASE" --shell /usr/sbin/nologin f-light
sudo mkdir -p "$BASE/data/places"

# The program may write its data and nothing else, and sees no other's files.
sudo tee /etc/systemd/system/f-light-api.service >/dev/null <<UNIT
[Unit]
Description=f-light API (test)
After=network-online.target
Wants=network-online.target

[Service]
User=f-light
WorkingDirectory=$BASE/app
Environment=NODE_ENV=production PORT=8787 DATA_DIR=$BASE/data "ALLOWED_ORIGINS=${ALLOWED_ORIGINS:-}"
# ADMIN_TOKEN=... and the sign-in's AUTH_SECRET=..., in a file only root may read: an Environment= line can be read by any user here.
EnvironmentFile=-/etc/f-light-api.env
ExecStart=/opt/node/bin/node --enable-source-maps server.mjs
Restart=always
RestartSec=2
MemoryMax=600M
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ReadWritePaths=$BASE/data

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload

sudo systemctl stop f-light-api 2>/dev/null || true
# The database as it was, before the new program changes it (going back: apps/server/README.md, The test site).
if sudo test -f "$BASE/data/f-light.sqlite"; then
  copy="$BASE/backups/$(date -u +%Y%m%dT%H%M%SZ)"
  sudo mkdir -p "$copy"
  sudo chmod 700 "$BASE/backups"
  # With its -wal, if the program did not close it. With \; for the +, find would not say that a cp failed.
  if ! sudo find "$BASE/data" -maxdepth 1 -name 'f-light.sqlite*' -exec cp -p -t "$copy" {} + || ! sudo test -s "$copy/f-light.sqlite"; then
    echo "The database could not be copied (no room?): nothing was deployed." >&2
    sudo rm -rf "$copy"
    sudo systemctl start f-light-api
    exit 1
  fi
fi
if [ "${1:-}" = fresh ]; then
  sudo find "$BASE/data" -maxdepth 1 -name 'f-light.sqlite*' -print -delete # by root: this user may not look in there
  sudo rm -rf "$BASE/data/bugs"
fi
sudo rm -rf "$BASE/app"
sudo mv ~/deploy/app "$BASE/app"
if [ -d ~/deploy/places ]; then sudo rm -rf "$BASE/data/places"; sudo mv ~/deploy/places "$BASE/data/places"; fi
rm -rf ~/deploy
sudo chown -R root:root "$BASE/app"
sudo chown -R f-light:f-light "$BASE/data"
sudo chmod -R u=rwX,go=rX "$BASE/app"
sudo chmod 750 "$BASE/data"
sudo systemctl enable --quiet --now f-light-api

for _ in $(seq 20); do
  if curl -fsS http://127.0.0.1:8787/v1/health 2>/dev/null; then
    echo
    # It works: the last 3 copies stay.
    { sudo ls "$BASE/backups" 2>/dev/null || true; } | sort | head -n -3 | while read -r old; do sudo rm -rf "${BASE:?}/backups/$old"; done
    exit 0
  fi
  sleep 0.5
done
sudo journalctl -u f-light-api -n 30 --no-pager
exit 1
