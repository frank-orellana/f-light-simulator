#!/usr/bin/env bash
# Installs Ubuntu packages on GitHub's machines: bash .github/apt.sh pulseaudio ...
# The server they come from now and then gives a machine some 40 kB/s: a browser's packages took up to 19 minutes, not
# 20 seconds (December 2026). So a download has a limit: after one minute it goes on from Ubuntu's own server, and after
# two more from either, for as long as it takes. What has arrived is kept, and only downloads are cut short, never an
# installation.
set -euo pipefail
[ $# -gt 0 ] || { echo 'Which packages?' >&2; exit 1; }

# GitHub's list of servers, the first in it used first.
MIRRORS=/etc/apt/apt-mirrors.txt

# $1: seconds, 0 for no limit; then the packages.
download() {
  local limit=$1
  shift
  # shellcheck disable=SC2016 # the packages are for the inner shell
  sudo timeout --kill-after=10 "$limit" sh -c 'apt-get update -q && apt-get install -yq --no-install-recommends --download-only "$@"' sh "$@"
}

if ! download 60 "$@"; then
  echo '::warning::The packages did not arrive in a minute: on to another server.'
  all=$(cat "$MIRRORS")
  sudo sed -i /azure/d "$MIRRORS"
  if ! download 120 "$@"; then
    echo '::warning::Nor from there in two minutes: on without a limit.'
    echo "$all" | sudo tee "$MIRRORS" > /dev/null
    download 0 "$@"
  fi
fi
sudo apt-get install -yq --no-install-recommends "$@"
