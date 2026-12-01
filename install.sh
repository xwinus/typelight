#!/bin/sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
source_app=
destination="$HOME/Applications"
open_after=1
stage_dir=
previous_app=
target_app=
installed=0
step_number=0
step_count=5
# Errors always reach the real stderr, even while a step's output is captured.
exec 3>&2

# Color levels: 0 none, 1 basic, 2 256 colors, 3 true color.
# A terminal gets a sheet in the lamp's warm pool, then a live checklist whose
# build step has a progress rail; tool output is kept out of sight unless
# something fails. Logs and NO_COLOR stay free of ANSI codes.
active_step= step_note= step_started=0 ticker_pid= ui_dir= build_log= failure_log= interrupted=0
tab=$(printf '\t')
temporary_root=${TMPDIR:-/tmp}
temporary_root=${temporary_root%/}
interactive=0 color_level=0 unicode=0
reset= strong= title_style= muted= brass= rail_color= error_color= error_reset=
if test -t 1 && [ "${TERM:-dumb}" != dumb ]; then
  interactive=1
  if [ -z "${NO_COLOR:-}" ]; then
    color_level=1
    case "${COLORTERM:-}:$TERM" in
      truecolor:*|24bit:*) color_level=3 ;;
      *:*-256color) color_level=2 ;;
    esac
  fi
fi
case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in
  *[Uu][Tt][Ff]-8*|*[Uu][Tt][Ff]8*) unicode=1 ;;
esac
if [ "$color_level" -gt 0 ]; then
  reset=$(printf '\033[0m')
  strong=$(printf '\033[1m')
  title_style=$(printf '\033[1;4m')
  muted=$(printf '\033[2m')
  case "$color_level" in
    3) brass=$(printf '\033[1;38;2;227;183;107m'); rail_color=$(printf '\033[38;2;140;108;66m') ;;
    2) brass=$(printf '\033[1;38;5;179m'); rail_color=$(printf '\033[38;5;137m') ;;
    *) brass=$(printf '\033[1;33m'); rail_color=$(printf '\033[2;33m') ;;
  esac
fi
if test -t 2 && [ "${TERM:-dumb}" != dumb ] && [ -z "${NO_COLOR:-}" ]; then
  case "${COLORTERM:-}:$TERM" in
    truecolor:*|24bit:*) error_color=$(printf '\033[1;38;2;217;120;90m') ;;
    *:*-256color) error_color=$(printf '\033[1;38;5;173m') ;;
    *) error_color=$(printf '\033[1;31m') ;;
  esac
  error_reset=$(printf '\033[0m')
fi
if [ "$unicode" -eq 1 ]; then
  rail_glyph='━' track_glyph='─' head_glyph='▲' step_glyph='●' done_glyph='✓' failed_glyph='✗'
  spinner_frames='⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏'
else
  rail_glyph='=' track_glyph='-' head_glyph='^' step_glyph='o' done_glyph='+' failed_glyph='x'
  spinner_frames='. o O o'
fi

banner() {
  # Lit sheet: ink on paper that fades from the lamp's warmth to the room's dusk.
  awk -v level="$color_level" -v reset="$reset" -v title_style="$title_style" \
    -v rail_color="$rail_color" -v brass="$brass" -v rail="$rail_glyph" -v head="$head_glyph" '
    function paper(light,   shade) {
      if (level == 3)
        return sprintf("48;2;%d;%d;%d", 126 + 121 * light, 122 + 115 * light, 122 + 92 * light)
      # The 256-color cube has no muted warm paper, so its pool stays neutral.
      shade = light > .75 ? 255 : light > .62 ? 254 : light > .52 ? 253 : light > .44 ? 252 : \
        light > .37 ? 251 : 250
      return "48;5;" shade
    }
    BEGIN {
      width = 44; margin = 4; line_row = 3
      text[1] = "Typelight"; text[3] = "A typewriter for the small hours."
      caret = margin + length(text[line_row])
      ink = level == 3 ? "38;2;28;23;19" : "38;5;234"
      printf "\n"
      for (row = 0; row <= line_row; row++) {
        if (level < 2) {
          if (row in text) printf "      %s%s%s\n", (row == 1 ? title_style : ""), text[row], reset
          else if (row) printf "\n"
          continue
        }
        out = "  "
        for (column = 0; column < width; column++) {
          glyph = " "; style = ""
          if ((row in text) && column >= margin && column < margin + length(text[row])) {
            glyph = substr(text[row], column - margin + 1, 1)
            if (row == 1) style = "1;4;"
          }
          # Terminal cells are about twice as tall as they are wide.
          dx = (column - caret) / 2; dy = row - line_row
          out = out "\033[0;" style ink ";" paper(exp(-(dx * dx + dy * dy) / 285)) "m" glyph
        }
        print out reset
      }
      out = "  " rail_color
      for (column = 0; column < width; column++)
        out = out (column == caret ? reset brass head reset rail_color : rail)
      print out reset
    }'
}

display_path() {
  if [ "$HOME" != / ] && [ "${1#"$HOME"/}" != "$1" ]; then
    printf '~/%s' "${1#"$HOME"/}"
  else
    printf '%s' "$1"
  fi
}

# One frame of the active step: spinner, title, and for the build a progress
# rail estimated from the milestones electron-builder writes to its log. Between
# milestones the head creeps towards the next one without ever reaching it.
frame_program='
  BEGIN {
    frame_count = split(frames, spinner, " ")
    if ((getline status < status_file) <= 0) status = ""
    close(status_file)
    if ((getline log_file < progress_file) <= 0) log_file = ""
    close(progress_file)
    stage = 0; bar = ""; used = 5 + length(title)
    if (log_file != "") {
      while ((getline line < log_file) > 0) {
        found = 0
        if (line ~ /added [0-9]+ packages|up to date/) found = 1
        if (line ~ /electron-builder +version=/) found = 2
        if (line ~ /@electron\/rebuild|native dependencies/) found = 3
        if (line ~ /packaging/) found = 4
        if (line ~ /downloading/) found = 5
        if (line ~ /node modules|extracted|downloaded/) found = 6
        if (line ~ /signing/) found = 7
        if (line ~ /^Built: /) found = 8
        if (found > stage) stage = found
      }
      close(log_file)
      # Each milestone names the work that follows it, with its share of the bar.
      split("0 30 32 36 45 52 70 85 96 100", at, " ")
      split("25 3 4 8 6 20 10 8 3", pace, " ")
      split("Installing dependencies|Starting electron-builder|Preparing the build|Rebuilding native modules|" \
        "Packaging the app|Downloading Electron|Collecting modules|Signing the app|Copying the build", names, "|")
      if (stage != previous) since = 0
      from = at[stage + 1]; to = at[stage + 2]
      percent = int(from + (to - from) * .9 * (1 - exp(-since / 10 / pace[stage + 1])))
      status = names[stage + 1]
      width = 20
      if (columns - used >= width + 30) {
        head_at = int(percent * (width - 1) / 100 + .5)
        bar = "  " rail_color
        for (cell = 0; cell < width; cell++)
          bar = bar (cell < head_at ? rail : cell == head_at ? reset brass head reset muted : track)
        bar = bar reset; used += width + 2
      }
      bar = bar sprintf("  %3d%%", percent); used += 6
    }
    room = columns - used - 3
    if (room < 6) status = ""
    else if (length(status) > room) status = substr(status, 1, room - 3) "..."
    printf "%d\t  %s%s%s  %s%s%s%s", stage, brass, spinner[frame % frame_count + 1], reset, strong, title, reset, bar
    if (status != "") printf "  %s%s%s", muted, status, reset
  }'

# Redraw the active step in place until stopped.
ticker() {
  trap - EXIT
  trap 'exit 0' TERM
  frame=0 stage=0 since=0
  while :; do
    output=$(awk -v frame="$frame" -v since="$since" -v previous="$stage" -v columns="$columns" -v title="$1" \
      -v status_file="$ui_dir/status" -v progress_file="$ui_dir/progress" -v frames="$spinner_frames" \
      -v rail="$rail_glyph" -v track="$track_glyph" -v head="$step_glyph" -v reset="$reset" \
      -v strong="$strong" -v muted="$muted" -v brass="$brass" -v rail_color="$rail_color" \
      "$frame_program" 2>/dev/null) || output=
    if [ "${output%%"$tab"*}" != "$stage" ]; then stage=${output%%"$tab"*}; since=0; fi
    printf '\r%s\033[K' "${output#*"$tab"}"
    sleep 0.1
    frame=$((frame + 1)) since=$((since + 1))
  done
}

stop_ticker() {
  [ -n "$ticker_pid" ] || return 0
  kill "$ticker_pid" 2>/dev/null || :
  wait "$ticker_pid" 2>/dev/null || :
  ticker_pid=
}

elapsed() {
  seconds=$(($(date +%s) - step_started))
  if [ "$seconds" -ge 60 ]; then
    printf '%dm %02ds' $((seconds / 60)) $((seconds % 60))
  elif [ "$seconds" -ge 3 ]; then
    printf '%ds' "$seconds"
  fi
}

# Settle the active step as done or failed, leaving one permanent line.
end_step() {
  [ -n "$active_step" ] || return 0
  if [ "$interactive" -eq 1 ]; then
    stop_ticker
    exec 2>&3
    if [ "${1:-done}" = done ]; then
      mark="$brass$done_glyph$reset"
    else
      mark="$error_color$failed_glyph$error_reset"
    fi
    duration=$(elapsed)
    if [ -n "$step_note" ] && [ -n "$duration" ]; then
      step_note="$step_note  $duration"
    else
      step_note="$step_note$duration"
    fi
    if [ -n "$step_note" ]; then
      printf '\r  %s  %-32s  %s%s%s\033[K\n' "$mark" "$active_step" "$muted" "$step_note" "$reset"
    else
      printf '\r  %s  %s\033[K\n' "$mark" "$active_step"
    fi
  fi
  active_step=
}

step() {
  end_step
  step_number=$((step_number + 1))
  active_step=$1 step_note=
  if [ "$interactive" -eq 1 ]; then
    if [ -z "$ui_dir" ]; then
      ui_dir=$(mktemp -d "$temporary_root/typelight-install.XXXXXX")
      columns=$(tput cols 2>/dev/null) || columns=80
      case "$columns" in ''|*[!0-9]*) columns=80 ;; esac
      printf '\n\033[?25l'
    fi
    : > "$ui_dir/status"; : > "$ui_dir/progress"; : > "$ui_dir/output"
    failure_log="$ui_dir/output"
    step_started=$(date +%s)
    # Tool messages would tear the animated line; keep them for a failure report.
    exec 2>"$ui_dir/output"
    ticker "$1" 2>/dev/null &
    ticker_pid=$!
  else
    printf '\n  %d/%d  %s\n' "$step_number" "$step_count" "$1"
  fi
}

detail() {
  if [ "$interactive" -eq 1 ]; then
    printf '%s\n' "$1" > "$ui_dir/status"
  else
    printf '       %s\n' "$1"
  fi
}

# A short result that stays next to the finished step.
note() {
  if [ "$interactive" -eq 1 ]; then step_note=$1; else detail "$1"; fi
}

finish() {
  end_step
  if [ "$interactive" -eq 1 ]; then
    printf '\n  %s%s%s  %s%s%s\n' "$brass" "$step_glyph" "$reset" "$strong" 'Ready for your next page.' "$reset"
    printf '     %s%s%s\n' "$muted" "Installed: $(display_path "$target_app")" "$reset"
    printf '     %s%s%s\n\n' "$muted" 'Documents and backups are preserved.' "$reset"
  else
    printf '\n       %s\n' 'Ready for your next page.'
    detail "Installed: $(display_path "$target_app")"
    detail 'Documents and backups are preserved.'
    printf '\n'
  fi
}

heading() {
  printf '  %s%s%s\n' "$title_style" "$1" "$reset"
}

usage() {
  banner
  printf '\n'
  heading 'Usage'
  printf '    %s\n\n' './install.sh [--app PATH] [--destination DIR] [--no-open]'
  cat <<'EOF'
    Without options, the installer builds Typelight from this checkout,
    replaces any previous copy in ~/Applications, and opens it.

EOF
  heading 'Options'
  cat <<'EOF'
    --app PATH         Install an already built, signed Typelight.app instead.
    --destination DIR  Install Typelight.app in this directory without sudo.
    --no-open          Do not launch after installing.
    -h, --help         Show this help.

EOF
  heading 'Good to know'
  cat <<'EOF'
    Source builds require macOS, Node.js 22+, and npm.
    The app runs on macOS 14 or newer.
    A running copy is asked to save and quit automatically. If quitting is
    blocked, installation stops without forcibly terminating the app.
    Documents and backups are preserved; only the app bundle is replaced.
    Local builds use an ad hoc signature. No quarantine or Gatekeeper settings
    are changed. Set NO_COLOR=1 to disable terminal colors.

EOF
}

warn() {
  printf '  %s!%s  %s\n' "$error_color" "$error_reset" "$*" >&3
}

fail() {
  end_step failed
  printf '\n' >&3
  warn "$*"
  if [ -n "$failure_log" ] && [ -s "$failure_log" ]; then
    printf '\n' >&3
    tail -n 12 "$failure_log" | sed "s/^/     $muted/; s/\$/$reset/" >&3
    if [ "$failure_log" = "$build_log" ]; then
      printf '\n     Full build log: %s\n' "$build_log" >&3
      build_log=
    fi
  fi
  printf '\n' >&3
  exit 1
}
cleanup() {
  if [ -n "$active_step" ]; then end_step failed; fi
  stop_ticker
  [ "$interrupted" -eq 0 ] || { printf '\n' >&3; warn 'Installation interrupted.'; printf '\n' >&3; }
  # A failed build keeps its log for the report; otherwise it is temporary.
  [ -z "$build_log" ] || rm -f -- "$build_log"
  [ "$interactive" -eq 0 ] || [ -z "$ui_dir" ] || printf '\033[?25h'
  [ -z "$ui_dir" ] || rm -rf -- "$ui_dir"
  if [ "$installed" -eq 0 ] && [ -n "$previous_app" ] && [ -e "$previous_app" ]; then
    if [ ! -e "$target_app" ]; then
      mv "$previous_app" "$target_app" || warn 'Automatic rollback could not restore the previous application.'
    fi
  fi
  if [ -n "$stage_dir" ] && [ -d "$stage_dir" ]; then
    # Retain the old app if an unexpected failure prevented rollback.
    if [ "$installed" -eq 0 ] && [ -n "$previous_app" ] && [ -e "$previous_app" ]; then
      warn "Previous application retained at $previous_app"
    else
      rm -rf -- "$stage_dir"
    fi
  fi
}
trap cleanup EXIT
trap 'interrupted=1; exit 130' HUP INT TERM

while [ "$#" -gt 0 ]; do
  case "$1" in
    --app)
      [ "$#" -ge 2 ] || fail 'Missing --app path.'
      source_app=$2; shift 2 ;;
    --destination)
      [ "$#" -ge 2 ] && [ -n "$2" ] || fail 'Missing --destination directory.'
      destination=$2; shift 2 ;;
    --no-open) open_after=0; shift ;;
    -h|--help) usage; exit 0 ;;
    *) fail "Unknown argument: $1" ;;
  esac
done

banner
[ -n "$source_app" ] || step_count=$((step_count + 1))
[ "$open_after" -eq 0 ] || step_count=$((step_count + 1))
step 'Preparing the desk'
detail 'Checking macOS and installation requirements.'
[ "$(uname -s)" = Darwin ] || fail 'This installer is for macOS.'
[ "$(id -u)" -ne 0 ] || fail 'Run without sudo; the default destination is ~/Applications.'
os_version=$(sw_vers -productVersion)
[ "${os_version%%.*}" -ge 14 ] || fail 'Typelight requires macOS 14 or newer.'

if [ -z "$source_app" ]; then
  step 'Building Typelight'
  detail 'Asking any development copy to save and quit.'
  [ -x "$script_dir/tools/build-desktop.sh" ] || fail 'Pass --app with a built Typelight.app.'
  # A development copy may be running from a build output that will be replaced.
  quit_result=$(/usr/bin/osascript -l JavaScript "$script_dir/tools/quit-desktop.js" \
    "$script_dir/build/Typelight.app" "$script_dir/build/electron/mac/Typelight.app" \
    "$script_dir/build/electron/mac-arm64/Typelight.app" "$script_dir/build/electron/mac-universal/Typelight.app") ||
    fail 'The running development copy could not quit. Build and installation stopped.'
  [ -z "$quit_result" ] || note "$quit_result"
  if [ "$interactive" -eq 1 ]; then
    build_log=$(mktemp "$temporary_root/typelight-build.XXXXXX")
    failure_log=$build_log
    printf '%s\n' "$build_log" > "$ui_dir/progress"
    "$script_dir/tools/build-desktop.sh" --platform mac --dir > "$build_log" 2>&1 ||
      fail 'The build failed. Installation stopped.'
  else
    detail 'Build output follows; this may take a few minutes.'
    printf '\n'
    "$script_dir/tools/build-desktop.sh" --platform mac --dir || fail 'The build failed. Installation stopped.'
  fi
  source_app="$script_dir/build/Typelight.app"
fi
step 'Checking the typewriter'
detail 'Verifying the application bundle and its signature.'
[ -d "$source_app" ] && [ ! -L "$source_app" ] || fail 'The source must be an application bundle, not a symbolic link.'
source_app=$(CDPATH= cd -- "$source_app" && pwd)

validate_app() {
  app_id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$1/Contents/Info.plist" 2>/dev/null) || return 1
  app_executable=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$1/Contents/Info.plist" 2>/dev/null) || return 1
  [ "$app_id" = com.typelight.app ] && [ "$app_executable" = Typelight ] &&
    [ -f "$1/Contents/MacOS/Typelight" ] && [ -x "$1/Contents/MacOS/Typelight" ]
}
validate_app "$source_app" || fail 'The source is not a valid Typelight application.'
/usr/bin/codesign --verify --deep --strict "$source_app" || fail 'Application signature verification failed.'

[ ! -L "$destination" ] || fail 'Refusing a symbolic link as the destination directory.'
mkdir -p "$destination"
destination=$(CDPATH= cd -- "$destination" && pwd)
target_app="$destination/Typelight.app"
[ "$source_app" != "$target_app" ] || fail 'The application is already at the destination.'
[ ! -L "$target_app" ] || fail 'Refusing to replace a symbolic link.'
if [ -e "$target_app" ]; then
  validate_app "$target_app" || fail 'Refusing to replace an application that is not Typelight.'
fi

step 'Loading a fresh sheet'
detail 'Staging and verifying the new copy.'
stage_dir=$(mktemp -d "$destination/.typelight-install.XXXXXX")
/usr/bin/ditto "$source_app" "$stage_dir/Typelight.app"
/usr/bin/codesign --verify --deep --strict "$stage_dir/Typelight.app" || fail 'Copied application failed verification.'
step 'Saving your place'
detail 'Asking any running previous copy to save and quit.'
if [ "$destination" = "$HOME/Applications" ]; then
  # The standard install also handles copies launched from Downloads or a DMG.
  set -- --all
else
  set -- "$target_app" "$source_app"
fi
quit_result=$(/usr/bin/osascript -l JavaScript "$script_dir/tools/quit-desktop.js" "$@") ||
  fail 'Update stopped; the previous application and its documents are preserved.'
[ -z "$quit_result" ] || note "$quit_result"
step 'Setting the typewriter in place'
detail 'Replacing only the application bundle.'
if [ -e "$target_app" ]; then
  previous_app="$stage_dir/previous.app"
  mv "$target_app" "$previous_app"
fi
mv "$stage_dir/Typelight.app" "$target_app"
installed=1
if [ "$open_after" -eq 1 ]; then
  step 'Turning on the light'
  detail 'Opening Typelight.'
  /usr/bin/open "$target_app" || fail "Typelight was installed, but could not open. Launch it from $target_app."
fi
finish
