#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
dir="$HOME/Library/Application Support/PortfolioBackups"
label=local.portfolio.weekly
plist="$HOME/Library/LaunchAgents/$label.plist"
mkdir -p "$dir" "$HOME/Library/LaunchAgents"
if [[ ! -e "$dir/archive" ]]; then
  /usr/bin/swiftc Archive.swift -o "$dir/archive"
  "$dir/archive" init
fi
install -m 700 weekly.sh "$dir/weekly.sh"
cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>$label</string>
<key>ProgramArguments</key><array><string>$dir/weekly.sh</string></array>
<key>RunAtLoad</key><true/>
<key>StartCalendarInterval</key><dict><key>Hour</key><integer>3</integer><key>Minute</key><integer>0</integer></dict>
<key>StandardOutPath</key><string>$dir/job.log</string>
<key>StandardErrorPath</key><string>$dir/job.log</string>
</dict></plist>
PLIST
plutil -lint "$plist"
domain="gui/$(id -u)"
if launchctl print "$domain/$label" >/dev/null 2>&1; then launchctl bootout "$domain/$label"; fi
launchctl bootstrap "$domain" "$plist"
