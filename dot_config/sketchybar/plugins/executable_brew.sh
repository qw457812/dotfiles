#!/bin/bash

# # https://github.com/FelixKratz/SketchyBar/discussions/12?sort=new#discussioncomment-5297228
# # super simple but still quite useful: an homebrew package update tracker. shows the number of outdated packages.
# outdated=$(brew outdated --quiet | wc -l | tr -d " ")
# # threshold=30
# threshold=0
#
# # only show menubar item above threshold
# if [[ $outdated -gt $threshold ]] ; then
# 	label="$outdated"
# 	icon="🍺 "
# fi
#
# sketchybar --set "$NAME" icon="$icon" label="$label"

source "$CONFIG_DIR/colors.sh"

export HOMEBREW_NO_AUTO_UPDATE=1
# SketchyBar inherits SIGCHLD=SIG_IGN, which breaks Homebrew's Ruby process handling.
if ! OUT="$(/usr/bin/python3 -c 'import os, signal, sys; signal.signal(signal.SIGCHLD, signal.SIG_DFL); os.execvp(sys.argv[1], sys.argv[1:])' brew outdated 2>/dev/null)"; then
  sketchybar --set "$NAME" drawing=on label="!" icon.color="$RED"
  exit 0
fi
COUNT=0
if [[ -n "$OUT" ]]; then
  COUNT="$(wc -l <<< "$OUT" | tr -d ' ')"
fi

DRAWING=on

COLOR=$RED

case "$COUNT" in
  [3-5][0-9]) COLOR=$ORANGE
  ;;
  [1-2][0-9]) COLOR=$YELLOW
  ;;
  [1-9]) COLOR=$WHITE
  ;;
  0) COLOR=$GREEN
     COUNT=􀆅
     DRAWING=off
  ;;
esac

sketchybar --set $NAME drawing=$DRAWING label=$COUNT icon.color=$COLOR
