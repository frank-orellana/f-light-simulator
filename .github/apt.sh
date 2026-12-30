#!/usr/bin/env bash
# Runs, as root, what installs Ubuntu packages on GitHub's machines:
#   bash .github/apt.sh sh -c 'apt-get update && apt-get install -y pulseaudio'
# The server they come from now and then gives a machine some 40 kB/s: a browser's packages took up to 19 minutes, not
# 20 seconds (December 2026). So it runs twice, the first time only to download, and that has a limit: after one minute it
# goes on from Ubuntu's own server, and after two more from either, for as long as it takes. What has arrived is kept.
# An installation is never cut short.
set -euo pipefail

# GitHub's list of servers, the first in it used first.
MIRRORS=/etc/apt/apt-mirrors.txt
ONLY=/etc/apt/apt.conf.d/99-download-only

root() { sudo env "PATH=$PATH" "$@"; }
# $1: seconds, 0 for no limit; then the command.
within() { root timeout --kill-after=10 "$@"; }

echo 'APT::Get::Download-Only "true";' | sudo tee "$ONLY" > /dev/null
if ! within 60 "$@"; then
  echo '::warning::The packages did not arrive in a minute: on to another server.'
  all=$(cat "$MIRRORS")
  sudo sed -i /azure/d "$MIRRORS"
  if ! within 120 "$@"; then
    echo '::warning::Nor from there in two minutes: on without a limit.'
    echo "$all" | sudo tee "$MIRRORS" > /dev/null
    within 0 "$@"
  fi
fi
sudo rm "$ONLY"
root "$@"
