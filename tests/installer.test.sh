#!/bin/sh
set -eu

project_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
test_dir=$(mktemp -d "${TMPDIR:-/tmp}/typelight-installer-test.XXXXXX")
trap 'rm -rf -- "$test_dir"' EXIT HUP INT TERM
fixture="$test_dir/Source With Spaces/Typelight.app"
destination="$test_dir/Applications With Spaces"
data_directory="$test_dir/User Data/Typelight"
expected_data="$test_dir/Expected User Data"
export TYPELIGHT_DATA_DIR="$data_directory"
mkdir -p "$fixture/Contents/MacOS" "$fixture/Contents/Resources" "$destination"
mkdir -p "$data_directory/Backups" "$data_directory/Recovered Originals"
cat > "$data_directory/library.json" <<'JSON'
{"version":1,"values":{"typelight.text":"Příliš žluťoučký kůň 🐎\nPersonal writing","typelight.title":"Current draft","typelight.edited":"1700000000","typelight.prefs":"{\"sound\":false,\"reading\":true,\"zoom\":1.5}","typelight.drawer":"{\"v\":1,\"pile\":[{\"id\":\"draft-1\",\"title\":\"Earlier draft\",\"text\":\"Keep this text\"}],\"bin\":[{\"id\":\"discarded-1\",\"text\":\"Recoverable writing\"}]}"}}
JSON
printf '{"window":{"width":1180,"height":820}}\n' > "$data_directory/Preferences"
cp "$data_directory/library.json" "$data_directory/Backups/library-1700000000000-fixture.json"
printf '{"version":1,"values":{"typelight.text":"Truncated original\000\377' \
  > "$data_directory/Recovered Originals/library-damaged.json"
cp -R "$data_directory" "$expected_data"
cat > "$fixture/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>com.typelight.app</string>
  <key>CFBundleExecutable</key><string>Typelight</string>
  <key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
PLIST
printf 'int main(void) { return 0; }\n' > "$test_dir/fixture.c"
xcrun clang "$test_dir/fixture.c" -o "$fixture/Contents/MacOS/Typelight"
printf 'first version\n' > "$fixture/Contents/Resources/version.txt"
/usr/bin/codesign --force --sign - "$fixture" 2>/dev/null

install_fixture() {
  "$project_dir/install.sh" --app "$fixture" --destination "$destination" --no-open
}
expect_failure() {
  if "$@" > "$test_dir/failure.log" 2>&1; then
    printf 'Expected failure: %s\n' "$*" >&2
    exit 1
  else
    failure_status=$?
  fi
}
assert_data_preserved() {
  diff -r "$expected_data" "$data_directory"
}
assert_no_staging() {
  for staged in "$destination"/.typelight-install.*; do
    [ ! -e "$staged" ] || { printf 'Unexpected staging directory: %s\n' "$staged" >&2; exit 1; }
  done
}

printf 'personal writing\n' > "$destination/personal-text.txt"
install_fixture > "$test_dir/install.log" 2>&1
grep -Fx '  1/5  Preparing the desk' "$test_dir/install.log" > /dev/null
grep -Fx '  5/5  Setting the typewriter in place' "$test_dir/install.log" > /dev/null
grep -Fx '       Ready for your next page.' "$test_dir/install.log" > /dev/null
grep -F "Installed: $(CDPATH= cd -- "$destination" && pwd)/Typelight.app" "$test_dir/install.log" > /dev/null
cmp "$fixture/Contents/Resources/version.txt" "$destination/Typelight.app/Contents/Resources/version.txt"
[ "$(cat "$destination/personal-text.txt")" = 'personal writing' ]
assert_data_preserved
assert_no_staging
printf '%s\n' 'PASS: installs a signed application into a path with spaces and preserves neighboring files'

printf 'second version\n' > "$fixture/Contents/Resources/version.txt"
/usr/bin/codesign --force --sign - "$fixture" 2>/dev/null
install_fixture > "$test_dir/upgrade.log" 2>&1
[ "$(cat "$destination/Typelight.app/Contents/Resources/version.txt")" = 'second version' ]
assert_data_preserved
assert_no_staging
printf '%s\n' 'PASS: upgrades an existing app while preserving library, preferences, backups and recovered originals byte-for-byte'

# Simulate a terminal by answering yes to isatty checks; everything else runs unchanged.
in_terminal() {
  script=$1; shift
  TERM=xterm-256color COLORTERM= NO_COLOR=1 LANG=en_US.UTF-8 LC_ALL= TMPDIR="$test_dir/tmp" /bin/sh -c \
    "test() { case \"\$1\" in -t) return 0 ;; esac; command test \"\$@\"; }
$(cat "$script")" "$script" "$@"
}
mkdir -p "$test_dir/tmp"
in_terminal "$project_dir/install.sh" --app "$fixture" --destination "$destination" --no-open > "$test_dir/terminal.log" 2>&1
for finished in 'Preparing the desk' 'Checking the typewriter' 'Loading a fresh sheet' 'Saving your place' \
  'Setting the typewriter in place'; do
  grep -F "✓  $finished" "$test_dir/terminal.log" > /dev/null
done
grep -F '●  Ready for your next page.' "$test_dir/terminal.log" > /dev/null
assert_data_preserved
assert_no_staging
printf '%s\n' 'PASS: a terminal shows a checklist that settles every step'

# A source build in a terminal: the output goes to a log and a progress rail follows its milestones.
fake_project="$test_dir/Fake Project"
mkdir -p "$fake_project/tools"
cp "$project_dir/install.sh" "$fake_project/install.sh"
cp "$project_dir/tools/quit-desktop.js" "$fake_project/tools/quit-desktop.js"
cat > "$fake_project/tools/build-desktop.sh" <<EOF
#!/bin/sh
for line in 'RAW BUILD OUTPUT' 'added 283 packages in 1s' '  • electron-builder  version=26.18.0' \\
  '  • packaging       platform=darwin arch=arm64'; do
  printf '%s\n' "\$line"; sleep 0.4
done
mkdir -p "$fake_project/build"
rm -rf "$fake_project/build/Typelight.app"
cp -R "$fixture" "$fake_project/build/Typelight.app"
printf 'Built: %s\n' "$fake_project/build/Typelight.app"
EOF
chmod +x "$fake_project/tools/build-desktop.sh"
in_terminal "$fake_project/install.sh" --destination "$destination" --no-open > "$test_dir/build.log" 2>&1
grep -F 'Packaging the app' "$test_dir/build.log" > /dev/null
grep -E '━+●─+ +[0-9]+%' "$test_dir/build.log" > /dev/null
grep -F '✓  Building Typelight' "$test_dir/build.log" > /dev/null
if grep -F 'RAW BUILD OUTPUT' "$test_dir/build.log" > /dev/null; then
  printf '%s\n' 'Build output must stay out of the terminal after a successful build.' >&2
  exit 1
fi
set -- "$test_dir/tmp"/*
[ ! -e "$1" ] || { printf 'Unexpected temporary files: %s\n' "$*" >&2; exit 1; }
assert_data_preserved
assert_no_staging
printf '%s\n' 'PASS: a terminal build shows a progress rail, hides build output and removes its log'

cat > "$fake_project/tools/build-desktop.sh" <<'EOF'
#!/bin/sh
printf '%s\n' 'added 283 packages in 1s' '  • packaging       platform=darwin'
printf '%s\n' '  ⨯ Cannot find module "electron"' >&2
exit 1
EOF
in_terminal "$fake_project/install.sh" --destination "$destination" --no-open > "$test_dir/build-failure.log" 2>&1 &&
  { printf '%s\n' 'Expected the failing build to stop installation.' >&2; exit 1; }
grep -F '✗  Building Typelight' "$test_dir/build-failure.log" > /dev/null
grep -F '!  The build failed. Installation stopped.' "$test_dir/build-failure.log" > /dev/null
grep -F '⨯ Cannot find module "electron"' "$test_dir/build-failure.log" > /dev/null
kept_log=$(sed -n 's/^ *Full build log: //p' "$test_dir/build-failure.log")
grep -F 'Cannot find module' "$kept_log" > /dev/null
rm -f -- "$kept_log"
if grep -F 'Ready for your next page.' "$test_dir/build-failure.log" > /dev/null; then
  printf '%s\n' 'A failed build must not report success.' >&2
  exit 1
fi
[ "$(cat "$destination/Typelight.app/Contents/Resources/version.txt")" = 'second version' ]
assert_data_preserved
assert_no_staging
printf '%s\n' 'PASS: a failed terminal build reports its last lines and keeps the full log'

expect_failure "$project_dir/install.sh" --app "$destination/Typelight.app" --destination "$destination" --no-open
[ -x "$destination/Typelight.app/Contents/MacOS/Typelight" ]
printf '%s\n' 'PASS: rejects installing a bundle over itself'

foreign_destination="$test_dir/Unrelated Applications"
mkdir -p "$foreign_destination/Typelight.app/Contents"
cp "$fixture/Contents/Info.plist" "$foreign_destination/Typelight.app/Contents/Info.plist"
/usr/libexec/PlistBuddy -c 'Set :CFBundleIdentifier com.example.unrelated' "$foreign_destination/Typelight.app/Contents/Info.plist"
expect_failure "$project_dir/install.sh" --app "$fixture" --destination "$foreign_destination" --no-open
[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$foreign_destination/Typelight.app/Contents/Info.plist")" = com.example.unrelated ]
printf '%s\n' 'PASS: refuses to replace an unrelated application'

ln -s "$destination" "$test_dir/Linked Applications"
expect_failure "$project_dir/install.sh" --app "$fixture" --destination "$test_dir/Linked Applications" --no-open
printf '%s\n' 'PASS: refuses a symbolic-link destination'

printf 'unexpected modification\n' > "$fixture/Contents/Resources/version.txt"
expect_failure install_fixture
grep -Fx '  !  Application signature verification failed.' "$test_dir/failure.log" > /dev/null
if grep -F 'Ready for your next page.' "$test_dir/failure.log" > /dev/null; then
  printf '%s\n' 'Failed installation must not report success.' >&2
  exit 1
fi
[ "$(cat "$destination/Typelight.app/Contents/Resources/version.txt")" = 'second version' ]
assert_data_preserved
assert_no_staging
printf '%s\n' 'PASS: rejects a damaged signature without touching the installed application'
/usr/bin/codesign --force --sign - "$fixture" 2>/dev/null

mkdir "$test_dir/failing-commands"
cat > "$test_dir/failing-commands/mv" <<'EOF'
#!/bin/sh
case "$1" in
  */.typelight-install.*/Typelight.app) exit 1 ;;
esac
exec /bin/mv "$@"
EOF
chmod +x "$test_dir/failing-commands/mv"
expect_failure env PATH="$test_dir/failing-commands:$PATH" "$project_dir/install.sh" \
  --app "$fixture" --destination "$destination" --no-open
[ "$(cat "$destination/Typelight.app/Contents/Resources/version.txt")" = 'second version' ]
/usr/bin/codesign --verify --deep --strict "$destination/Typelight.app"
assert_data_preserved
assert_no_staging
printf '%s\n' 'PASS: restores the previous application when replacing it fails'

mkdir "$test_dir/interrupted-commands"
cat > "$test_dir/interrupted-commands/mv" <<'EOF'
#!/bin/sh
case "$2" in
  */.typelight-install.*/previous.app)
    /bin/mv "$@" || exit 1
    kill -TERM "$PPID"
    exit 0 ;;
esac
exec /bin/mv "$@"
EOF
chmod +x "$test_dir/interrupted-commands/mv"
expect_failure env PATH="$test_dir/interrupted-commands:$PATH" "$project_dir/install.sh" \
  --app "$fixture" --destination "$destination" --no-open
[ "$failure_status" -eq 130 ]
[ "$(cat "$destination/Typelight.app/Contents/Resources/version.txt")" = 'second version' ]
/usr/bin/codesign --verify --deep --strict "$destination/Typelight.app"
assert_data_preserved
assert_no_staging
printf '%s\n' 'PASS: SIGTERM after moving the old app restores it and preserves all user data'

mkdir "$test_dir/blocked-rollback-commands"
cat > "$test_dir/blocked-rollback-commands/mv" <<'EOF'
#!/bin/sh
case "$1" in
  */.typelight-install.*/Typelight.app|*/.typelight-install.*/previous.app) exit 1 ;;
esac
exec /bin/mv "$@"
EOF
chmod +x "$test_dir/blocked-rollback-commands/mv"
expect_failure env PATH="$test_dir/blocked-rollback-commands:$PATH" "$project_dir/install.sh" \
  --app "$fixture" --destination "$destination" --no-open
[ ! -e "$destination/Typelight.app" ]
set -- "$destination"/.typelight-install.*/previous.app
[ "$#" -eq 1 ] && [ -d "$1" ]
retained_app=$(CDPATH= cd -- "$1" && pwd)
[ "$failure_status" -ne 0 ]
grep -F "Previous application retained at $retained_app" "$test_dir/failure.log" > /dev/null
[ "$(cat "$retained_app/Contents/Resources/version.txt")" = 'second version' ]
/usr/bin/codesign --verify --deep --strict "$retained_app"
assert_data_preserved
# Recover only the temporary fixture after verifying that rollback failure kept it.
/bin/mv "$retained_app" "$destination/Typelight.app"
rm -rf -- "$(dirname -- "$retained_app")"
assert_no_staging
printf '%s\n' 'PASS: failed rollback retains the signed previous app and preserves all user data'

mkdir -p "$test_dir/blocked-installer/tools"
cp "$project_dir/install.sh" "$test_dir/blocked-installer/install.sh"
printf 'function run() { throw new Error("Quit was blocked"); }\n' > "$test_dir/blocked-installer/tools/quit-desktop.js"
expect_failure sh "$test_dir/blocked-installer/install.sh" --app "$fixture" --destination "$destination" --no-open
[ "$(cat "$destination/Typelight.app/Contents/Resources/version.txt")" = 'second version' ]
/usr/bin/codesign --verify --deep --strict "$destination/Typelight.app"
assert_data_preserved
assert_no_staging
printf '%s\n' 'PASS: a failed quit leaves the installed application intact'

# Use a separate fixture process; never send quit to a personal Typelight copy.
xcrun clang -fobjc-arc -framework AppKit "$project_dir/tests/fixtures/installer-app.m" \
  -o "$fixture/Contents/MacOS/Typelight"
/usr/bin/codesign --force --sign - "$fixture" 2>/dev/null
install_fixture > "$test_dir/prepare-running.log" 2>&1
marker="$test_dir/pending-save.txt"
"$destination/Typelight.app/Contents/MacOS/Typelight" "$marker" &
fixture_pid=$!
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  [ ! -f "$marker.ready" ] || break
  sleep 0.2
done
[ -f "$marker.ready" ] || { printf '%s\n' 'Fixture did not start.' >&2; exit 1; }
install_fixture > "$test_dir/running-upgrade.log" 2>&1
wait "$fixture_pid"
[ "$(cat "$marker")" = 'pending writing saved' ]
assert_data_preserved
assert_no_staging
printf '%s\n' 'PASS: normally quits the running target and waits for its pending save before replacing it'
