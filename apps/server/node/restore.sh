#!/bin/bash
# Run on the test server by scripts/testDatabase.ts: ~/restore.sqlite becomes the API's database, and the API brings it up to
# date as it starts. The one there now stays in backups/; it comes back if the API does not start with the other.
set -euo pipefail
BASE=${BASE:-/srv/f-light} # another in its test
DATA="$BASE/data"

works() {
  for _ in $(seq 20); do
    if curl -fsS http://127.0.0.1:8787/v1/health >/dev/null 2>&1; then return 0; fi
    sleep 0.5
  done
  return 1
}

aside="$BASE/backups/$(date -u +%Y%m%dT%H%M%SZ)-before-restore"

# Until the database is safely aside, nothing of it is touched.
unchanged() {
  trap - ERR
  echo "Nothing was changed: the database there could not be kept aside (none there, or no room?)." >&2
  sudo rm -rf "$aside"
  rm -f ~/restore.sqlite
  sudo systemctl start f-light-api
  exit 1
}

back() {
  trap - ERR
  echo "It did not work: the database from before is put back." >&2
  sudo journalctl -u f-light-api -n 15 --no-pager >&2 || true
  sudo systemctl stop f-light-api
  rm -f ~/restore.sqlite
  if ! sudo test -s "$aside/f-light.sqlite" || ! sudo find "$DATA" -maxdepth 1 -name 'f-light.sqlite*' -delete || ! sudo find "$aside" -type f -exec cp -p -t "$DATA" {} +; then
    echo "That failed too, and the API is stopped. The database from before is in $aside: put it back by hand (apps/server/README.md, Backups)." >&2
    exit 1
  fi
  sudo systemctl start f-light-api
  if works; then echo "The API runs as before." >&2; else echo "The API does not start with that either: sudo journalctl -u f-light-api" >&2; fi
  exit 1
}

trap unchanged ERR
sudo systemctl stop f-light-api
sudo mkdir -p "$aside"
sudo chmod 700 "$BASE/backups"
sudo find "$DATA" -maxdepth 1 -name 'f-light.sqlite*' -exec cp -p -t "$aside" {} + # with its -wal, if the API did not close it; with \; a cp that failed would not count
sudo test -s "$aside/f-light.sqlite" # find is content with no file at all
trap back ERR
sudo find "$DATA" -maxdepth 1 -name 'f-light.sqlite*' -delete # an old -wal would be read into the new file
sudo install -o f-light -g f-light -m 640 ~/restore.sqlite "$DATA/f-light.sqlite"
rm ~/restore.sqlite
sudo systemctl start f-light-api
works
echo "$aside"
