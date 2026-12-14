<img src="logo.svg" width="72" alt="">

# Typelight

A minimal writing app that behaves like a typewriter in a dim room. The type
head travels along a rail under the line you are writing, and a small lamp on
it lights the paper with a warm pool of light.

The web editor is a static page with no build step or dependencies. The desktop
application uses Electron and shares the same editor on macOS, Windows, and Linux.

## Product direction

The planned commercial product is a desktop writing application sold with a
one-time purchase, with an interactive web demo on the product website. See
[Business model](BUSINESS.md) for the audience, offer, pricing hypotheses, and
validation plan, and [MVP plan](MVP.md) for the required steps before release.
The application described below is the current web prototype.

## Desktop application

One Electron application targets macOS, Windows, and Linux, with a hidden title
bar, translucent controls, system file dialogs, and automatic local backups.
The macOS appearance does not require a separately maintained AppKit version.

In the desktop app the drawer is a folder: every text is a plain `.txt` file in
`Documents/Typelight` (File → Choose Texts Folder… picks another), saved as you
write and named after the text, or after its first line until it is given a
name. Files added, changed, renamed, or deleted there by other applications show
up in the drawer. Opening a file from elsewhere edits it where it lies, in its
own encoding and line endings. Cmd/Ctrl+S saves and says in which file;
Cmd/Ctrl+Shift+S saves a separate copy. A text thrown on the floor has its file
moved to the system Trash. If a file changes outside Typelight while its text is
being written, both versions are kept as separate files.

Run `npm ci` followed by `npm start` for development. Build installers on the
target system with `npm run build:mac`, `npm run build:win`, or
`npm run build:linux`. On macOS, `./install.sh` needs no parameters: it builds,
asks the previous running version to save and quit, and installs into
`~/Applications`. See [Desktop setup](DESKTOP.md) for requirements, storage,
testing, and the remaining release checks.

Desktop recovery is available before the editor opens if the library is damaged
or missing with automatic backups present. Recovery preserves the original file;
closing normally also creates a snapshot of the last saved edits. Portable JSON
backups up to 50 MiB can be imported; malformed backups are rejected without
partially importing their documents.
The desktop File menu's "Version History…" lists dated automatic snapshots.
Choose a snapshot and a text to preview it, then restore that text as a separate
copy in the drawer. The current text and existing copies remain intact.

## Run it

Serve the folder over http and open it in a browser:

    python3 -m http.server 8000

then go to <http://localhost:8000>. Opening `index.html` straight from disk
also works, but without sound: browsers do not let a page read the sample
files from a `file://` address.

Everything it needs is in the folder, the typeface included (Courier Prime, in
`fonts/`, under the SIL Open Font License: see `fonts/OFL.txt`). Opened over
http(s), the page keeps a copy of itself and of everything it loads (`sw.js`),
so after the first visit it works without a connection, and browsers that
offer it can install it as an app.

## How it works

- You type where the head is. Each text remembers its caret, selection, and
  reading position when you switch texts or reopen the app; a text without a
  saved position starts at its end. To correct something further back, click on
  it, or roll the paper there
  and use the arrow keys: the paper is rolled until that line is under the
  head and the carriage goes to the place. What you type goes in there and the
  rest moves along. Left and right move the carriage, up and down the paper,
  Home and End go to the ends of the line, and Escape takes the head back to
  the end of the text.
- Drag on the paper or hold Shift with the arrow keys to select text. Double-click
  selects a word; Shift-click extends the selection. Cmd/Ctrl+A selects the whole
  document, including pages outside the viewport. Cmd/Ctrl+C copies the selection,
  Cmd/Ctrl+X cuts it, and typing, pasting, indenting, or Delete replaces it. Undo restores
  both the text and its previous selection. Escape first clears the selection.
  Option+Arrow on macOS and Ctrl+Arrow elsewhere move by words; adding Shift
  selects them. Shift+Home/End selects to a line boundary and Shift+PageUp/Down
  extends by a screen of text. Touch dragging continues to roll the paper.
- Tab and Shift+Tab move between controls without changing the document.
  Cmd/Ctrl+] inserts four spaces. F6 switches between the tools and the current
  writing, drawer, or page view. Enter and Space activate buttons.
- Two buttons in the upper-right corner keep help and settings apart. The
  question mark (or F1) opens help: keyboard shortcuts and how your texts are
  kept, nothing to change. The sliders beside it open Settings: lamp
  brightness, even reading light, size, typewriter sound and volume (a key plays
  when you let go of the slider), and where your texts are kept, with a backup
  button in a browser and the texts folder in the desktop app (Cmd/Ctrl+, there,
  where both buttons sit in the title bar, opposite the window's own buttons). Even reading light removes shading and distressed ink
  for clearer text and selection. Lighting fades smoothly in both directions;
  dialogs, Find, and its replacement controls ease in and out as well
  (`editor/motion.css`). Reduced motion makes all of these immediate. Dialogs,
  Find, and tooltips are smoked glass lit by the lamp, with the lamp's colour
  as the one accent (`editor/theme.css`); reduced transparency makes them opaque. "Reading" in the menu (Alt/Control+R, and
  Cmd/Ctrl+Shift+R in the desktop app) switches it too. Size controls offer 75–200% scaling: the whole
  interface on desktop, text on the web. Cmd/Ctrl+Plus, Minus, and 0 adjust or
  reset it. Reading preferences are remembered outside demo mode.
- Lines wrap on their own; the head returns and the paper feeds up one line.
- The mouse wheel or a touch drag rolls the paper so you can reread, a line
  at a time like the ratchet of a platen: the paper never rests between two
  lines. Typing brings it back to the line the head is on.
- The paper is A4, in proportion to the type: ten characters to the inch, so
  the sheet is just under 83 characters wide and takes 62 to a line and about
  34 lines. When a sheet is full it rolls out and the next one rolls in. The
  pages of one text stay together: they lie one above another up the table,
  numbered in pencil from the second on. PageUp and PageDown roll from page
  to page, Cmd/Ctrl+Up to the first. The word count also says how many pages
  there are, or, while you are looking back, which one you are on. On a
  screen too narrow for A4 the sheet is narrower and the lines shorter, but it
  is as long.
- "Pages" (there once a text has a second page) steps back from the machine:
  every page lies on the table, small, under the cone of a desk lamp. Click
  one to go back with the paper rolled to it.
- The lamp is computed per pixel in a WebGL shader: a hooded bulb aimed up the
  page, with a penumbra, an uneven reflector, falloff with distance, and
  raking light that picks out the texture of the paper. The lamp in the
  drawer and the desk lamp over the pages are worked out the same way.
  Without WebGL the app falls back to plain gradients.
- The carriage runs on a rounded brushed-steel rail. A small WebGL surface
  renders its subtle moving reflection beneath the shared scene lighting, so
  the rail and its mounts fade into the same shadows as the paper and desk.
  It redraws during movement and lighting changes, then rests. Metal end mounts
  and the carriage share the same finish; CSS keeps the mechanism visible if
  WebGL is unavailable or its context is lost.
- The sounds are recordings of real typewriters. Each strike plays a different
  take, the carriage return is timed to the head's travel, and a bell rings
  eight columns before the right margin. Settings has a volume slider for all
  sounds and a sound checkbox; the Sound tool also mutes or unmutes them.
  Muting retains the chosen volume. The demo and website share their own
  mute preference and start silent. The regular editor keeps its own settings.
- The desk has a drawer for the texts you are not working on. "New text" puts
  the one in the machine away, however many pages it is, and gives you a
  blank sheet; "Drawer" shows the pile, lit by a small lamp under the edge of
  the table. A text of several pages lies there as a bundle held by a paper
  clip. Click a text to put it back in the machine. Hover over one and click
  the slip of paper under its clip to give it a name. Drag a text up or down
  to move it in the pile, or pull it out sideways to throw it away: it lands
  on the floor as a ball of paper, and clicking the ball smooths it out again.
  The floor keeps the last five balls, for thirty days; older ones are gone
  for good. With the keyboard: Tab to the texts, arrows to go between them,
  Alt+arrows to move one, F2 to name it, Delete to throw it away, Enter to
  take it. On a touch screen, hold a text to pick it up.
- The name of the text in the machine sits beside the word count (in the
  desktop app, in the middle of the title bar). Click it, or press F2 while
  writing, to rename the text. On desktop, File → Rename Current Text… also
  has Cmd/Ctrl+Shift+N. An empty name makes the text untitled; renaming preserves
  the text and selection and supplies its suggested export filename.
- On the web, everything is saved in the browser's local storage as you type, on this
  device only. If the browser will not keep it (its storage is full, or
  switched off for the site), "Not saved in this browser" says so beside the
  word count. Cmd/Ctrl+S says whether it is saved. "Export text…" (or
  Cmd/Ctrl+Shift+S) downloads the text in the machine as a plain text file, all
  its pages in one, named after the text if it has been given a name. The
  download is a copy; it does not establish a link to a file for future edits.
  (The desktop app keeps texts as files instead: see above.)
- On the web, "Open file" (or Cmd/Ctrl+O, or dropping files on the page) imports copies of text files.
  One file goes into the machine, and the text that was there is put away in
  the drawer; several go into the drawer, on top of the pile. A text takes its
  name from the file. Editing the imported text leaves the original file unchanged.
  Files are read as UTF-8, or else as windows-1250.
- With the drawer out, "Back up" downloads every text, the one in the machine
  and those in the drawer, as one JSON file. Opening such a file brings its
  texts back into the drawer. Nothing is replaced: a text that is already
  there is not brought in twice. The balls of paper on the floor are not
  backed up.
- "Find" (or Cmd/Ctrl+F) looks for a word in the text in the machine. Every
  place it is gets marked, as with a highlighter, and the arrows beside the
  field, Enter, Shift+Enter or Cmd/Ctrl+G take the head from one to the next. Neither capitals nor accents
  count: "zivot" finds "Život". If texts in the drawer have the word too, it
  says how many; with the drawer out, those stand out and the rest are in
  shadow. Typing, or Esc, puts the word away.
- The replace button (two arrows) in Find, or Cmd/Ctrl+Shift+F, unfolds the
  replacement controls. Replace changes the selected occurrence; Replace all changes every occurrence in the
  current text as one undoable edit. Search is literal and ignores capitals
  and accents; replacement text is inserted literally. An empty replacement
  removes matches. Texts in the drawer are never replaced by these actions.
- With the drawer out, the word count is that of every text, the one in the
  machine and those in the drawer.
- Pointing at a ball of paper on the floor says what is on it and when it goes
  for good, and when the oldest has three days or less left, the drawer says
  so as it comes out. "Sweep the floor" throws every ball away for good, after
  a second click to be sure.
- Printing (Cmd/Ctrl+P) prints the text in the machine on A4, as it lies in
  the machine: Courier at ten characters to the inch, 62 to a line, the pages
  from the second on numbered. "Save as PDF" in the print dialog makes a PDF.
- The app can be open in several tabs. When one tab saves, the others stop
  saving, so as not to write over it, and take up what it saved as soon as
  they are used again.
- Undo and redo (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Ctrl+Y) go back a run of typing
  or of rubbing out at a time, up to a new line. Each text keeps its own undo
  history when switching through the drawer during the current session.
  History is bounded in memory, so older steps may be discarded; it resets
  when the app or page is reopened and is not included in backups.
- Each item of the menu has a letter underlined. Alt and that letter works
  the item from the keyboard (on a Mac it is Control, because Option and a
  letter types characters there): P for the pages, D for the drawer, L for
  the lamp, R for the even reading light, O for the sound, I to find, F to open a file, S to save, N for a
  new text, and with the drawer out B to back up. With the drawer out, "Back
  up" takes the place of "Save .txt", and the blank sheet on top of the pile
  that of "New text".
- Opening the app with `#demo` at the end of the address is the public demo:
  the drawer holds sample texts, marked "Sample", to try it on, and the visitor
  has one text of their own, "Your draft", kept in this browser as they write,
  wherever it lies (`editor/demo.js`). The samples start afresh on every visit,
  so reloading never takes the draft with it; the draft is kept apart from the
  full web app's texts. New text brings the draft back to the machine, and the
  demo opens no files. Export text… and copying stay available. Asking for
  another draft, opening a file or choosing About desktop in version history
  shows a short explanation. The offer opens in a new tab to preserve the draft.
  The drawer hint changes on the third demo visit. A local count and timestamp
  group reloads within 30 minutes. Counting stops at three.

## Website

Serve the repository with `python3 -m http.server 8000` and open
`http://localhost:8000/site/`. For a public release, run `npm run build:public`
and serve only the contents of `build/public/` as a static site. The root
opens the sales page at `site/`. The shared editor ships as `demo.html` in
demo mode even without a URL fragment. Only an embedded showcase uses
temporary preview storage. This build omits the full web app entry point,
install manifest and offline worker. The original editor stays available
in the development checkout.

After editing local scripts or styles in `site/`, run
`node tools/version-site.cjs` to refresh their content hashes in `site/index.html`.
Deploy the updated HTML and assets together. The website uses the editor’s glass, desk textures and live
`index.html#showcase` frame. The sheet fades in after the first editor paint,
with the lamp already lit. A static sheet appears if JavaScript is disabled
or the editor has not responded after five seconds. The embedded editor uses the regular paper
size, margins, type, carriage and lamp. The brass monogram above the sheet
shares the desktop app’s artwork and finish. The outer WebGL pass lights only the
surrounding desk. Scrolling moves the camera towards the rail, then reveals
a separate read-only editor in “One line at a time”. Scrolling forward or back
drives one carriage return and paper feed without touching the visitor’s
draft. “Hear it in action” uses the browser’s native audio player. Both
layouts follow the playback time of one MP3 mixed from the original keys,
bell and carriage. Run `node tools/build-site-audio.cjs` with FFmpeg installed
to rebuild the MP3 after changing the score or samples. Scrolling alone is silent.
Reduced motion keeps the static illustration and lets visitors listen
without animation. Both lighting passes have a CSS fallback.

The navigation sits directly on the desk until the visitor scrolls or opens
the mobile menu. Two layers of blur fade into the page below the links.
Reduced transparency gives the backdrop and dialogs a solid fill.
The demo button echoes the illuminated carriage. The pricing comparison is
one folded sheet with a stacked layout on narrow screens.

Click the page or start typing to replace the introductory text. Only the
empty, active preview offers “Give me a first line” for a local story opening.
Leaving a blank preview brings the introduction back. Back or Escape keeps
the sheet in memory and shows a short excerpt at the bottom of the site.
The controls dim while typing and return on a pause, pointer motion or
keyboard navigation. Reduced motion keeps them visible.
“Continue writing online” transfers the visitor’s words to the separate
browser demo draft. If the demo already contains writing, the visitor can
append or cancel. Until the transfer succeeds, the site asks the browser to
warn before leaving unsaved writing. A browser may suppress that warning.
If storage fails the site keeps the sheet open and offers the text for copying.
Returning visitors can resume their draft without showing its text on the
landing page. The three editor previews use staged sample writing from the
demo. Their full-size links open separately to preserve the current sheet.

Desktop pricing is a preview until sales open. With an empty `data-recipient`
in `site/index.html`, “Email the link” prepares a message with the current
desktop link for the visitor to send to themselves. Set a monitored address
to offer a beta notification request instead. Both use the visitor’s mail
app. The site has no mailing list service.

For local checks, listen for `typelight:milestone` on `window` before
`site.js` runs. Each name is emitted once per page in `event.detail`.
The names are `visit`, `first-input`, `starter`, `open-demo`, `resume-demo`,
`desktop` (the desktop anchor), `email-link` and `request-notice`. The latter
two indicate a click only. No draft text, addresses or identifiers are
included. The site sends no analytics to a server.

Run `npm test` for unit tests. With the local server running, use
`node_modules/.bin/electron tests/site-runtime.cjs` to check the frame, sound
preview, drawer, demo transfer and responsive layouts in an isolated session.
Append `--no-site-gl` to exercise the CSS fallback or `--public` to test
the generated public build after running `npm run build:public`.

## Sounds

The samples in `sounds/` (typewriters, paper, a drawer) are cut from recordings by Joseph Sardin
([BigSoundBank.com](https://bigsoundbank.com)) and knufds
([Freesound.org](https://freesound.org)), all released under CC0 1.0. See
[sounds/README.md](sounds/README.md) for the sources and for how to rebuild
them with `tools/build-sounds.py`.

## Desk

The table under the sheet is a CC0 scan from [Poly Haven](https://polyhaven.com),
"Wood Table Worn" by Dimitrios Savva and Rico Cilliers. See
[textures/README.md](textures/README.md).

## Status

An early prototype. Desktop builds share one implementation, but each target
still requires installation and runtime checks before a public release. The
web editor has been checked in desktop Chrome; real phones and very long
manuscripts need further testing. Documents stay on the device; there is no sync.

## License

The code is MIT, see [LICENSE](LICENSE). The sound samples and the desk texture
are CC0 1.0.
