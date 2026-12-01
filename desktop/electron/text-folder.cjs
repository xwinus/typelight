'use strict';

/* The drawer is a folder. Every text in the machine and in the drawer is a plain text file
   there, or a file opened from elsewhere, edited where it lies. The library keeps what the
   editor needs besides (the order of the pile, positions, the floor); the files are the
   texts themselves, and what changes in them outside Typelight comes back into it.

   Nothing here overwrites a change it has not seen: a file changed outside while its text
   was being written stays as it is, and the text is saved beside it as a copy. A file
   leaves the folder only when its text is thrown away (to the system Trash), or when an
   empty text is put away. */

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { validateValues, MAXIMUM_BYTES } = require('./library-store.cjs');
const { readState, writeState, keepOriginalLibrary, FolderWatch } = require('./text-state.cjs');
const files = require('./text-files.cjs');
const { titleFromName, decodeText } = require('../../editor/import.js');

const TEXT = 'typelight.text', TITLE = 'typelight.title', EDITED = 'typelight.edited';
const DRAWER = 'typelight.drawer', DOCUMENT = 'typelight.document';
const LIBRARY_ROOM = MAXIMUM_BYTES - 2 * 1024 * 1024;
const PENDING_MS = 60_000;              // a file just opened, not yet in the drawer, is not forgotten
const pathKey = process.platform === 'linux' ? file => file.normalize('NFC') : file => files.nameKey(file);
const quoted = file => `“${path.basename(file)}”`;

class TextFolder {
  #library; #directory; #trash; #folder; #docs; #watch = new FolderWatch(() => this.onChange?.());
  #known = new Map();                   // id → the text its file holds, as last read or written
  #stale = true;                        // the folder may have changed: look at every file
  #first = true;                        // at startup the files are newer than anything remembered
  #queue = Promise.resolve();
  #ignored = new Set();                 // files that could not be read, already reported
  #parsed = null;                       // the drawer as last read: { json, drawer }

  static savedFolder(directory) {
    try { return readState(directory)?.folder || null; } catch { return null; }
  }

  constructor({ library, directory, folder, trash }) {
    this.#library = library;
    this.#directory = path.resolve(directory);
    this.#trash = trash;
    const state = readState(this.#directory);
    this.#docs = state?.docs || {};
    this.#folder = path.resolve(folder);
    if (state && pathKey(path.resolve(state.folder)) !== pathKey(this.#folder)) this.#leaveFolder();
    if (!state) keepOriginalLibrary(this.#directory);
    fs.mkdirSync(this.#folder, { recursive: true });
  }

  get folder() { return this.#folder; }

  // Brings the folder and the library to agree, after the editor's changes (or none).
  // Resolves to the values the editor must take up (null when it has them already),
  // things to tell the writer, and where the texts from elsewhere lie.
  sync(changes = null) {
    return this.#enqueue(async () => {
      const full = this.#stale;
      this.#stale = false;
      try { return await this.#run(changes, full); }
      catch (error) { this.#stale = true; this.#parsed = null; throw error; }
    });
  }

  markStale() { this.#stale = true; }

  // A file chosen with Open: its text keeps its id, and is edited where the file lies.
  register(file, bytes) {
    const resolved = path.resolve(file);
    const own = Object.entries(this.#docs).find(([, entry]) => pathKey(entry.path) === pathKey(resolved));
    if (own) { own[1].pending = Date.now(); delete own[1].tossed; return { id: own[0] }; }
    const decoded = decodeText(bytes);
    const external = pathKey(path.dirname(resolved)) !== pathKey(this.#folder);
    const id = randomUUID();
    const entry = { path: resolved, external, named: true, title: titleFromName(path.basename(resolved)),
      format: { encoding: decoded.encoding, bom: decoded.bom, eol: decoded.eol }, pending: Date.now() };
    this.#record(id, entry, decoded.text, fs.statSync(resolved));
    this.#docs[id] = entry;
    this.#saveState();
    return { id };
  }

  places() {
    return Object.fromEntries(Object.entries(this.#docs).filter(([, entry]) => entry.external && !entry.tossed)
      .map(([id, entry]) => [id, path.basename(path.dirname(entry.path))]));
  }

  fileOf(id) { return this.#docs[id]?.path || null; }

  machineId() {
    try { return JSON.parse(this.#library.values[DOCUMENT] || '{}').id || null; } catch { return null; }
  }

  // A text from elsewhere is moved into the folder, keeping its name if it is free.
  adopt(id) {
    return this.#enqueue(() => {
      const entry = this.#docs[id];
      if (!entry?.external) return null;
      const name = files.uniqueName(files.stemOf(entry.path), path.extname(entry.path) || '.txt', files.namesIn(this.#folder));
      const target = path.join(this.#folder, name);
      files.moveFile(entry.path, target);
      this.#noteWrite(target);
      Object.assign(entry, { path: target, external: false });
      this.#saveState();
      return name;
    });
  }

  // Another folder becomes the drawer. The texts in the old one stay there, as they are.
  useFolder(folder) {
    return this.#enqueue(async () => {
      const values = this.#library.values;
      this.#folder = path.resolve(folder);
      fs.mkdirSync(this.#folder, { recursive: true });
      const left = this.#leaveFolder();
      if (left.has(this.machineId())) {
        const id = randomUUID();
        Object.assign(values, { [TEXT]: '', [TITLE]: '', [EDITED]: String(Date.now()),
          [DOCUMENT]: JSON.stringify({ id, anchor: 0, caret: 0, view: 0 }) });
      }
      const drawer = values[DRAWER] && JSON.parse(values[DRAWER]);
      if (drawer) values[DRAWER] = JSON.stringify({ ...drawer, pile: drawer.pile.filter(item => !left.has(item.id)) });
      this.#library.replace(values);
      this.#saveState();
      if (this.onChange) this.#watch.watch(this.#folder);
      this.#stale = false;
      try { return await this.#run(null, true); }
      catch (error) { this.#stale = true; this.#parsed = null; throw error; }
    });
  }

  watch(onChange) { this.onChange = onChange; this.#watch.watch(this.#folder); }

  close() { this.#watch.close(); }

  #enqueue(task) {
    const run = this.#queue.then(task);
    this.#queue = run.catch(() => {});
    return run;
  }

  // Forgets the texts of the folder that is no longer the drawer; their ids.
  #leaveFolder() {
    const left = new Set();
    for (const [id, entry] of Object.entries(this.#docs)) {
      if (entry.external) continue;
      left.add(id);
      this.#forget(id);
    }
    return left;
  }

  #saveState() { writeState(this.#directory, this.#folder, this.#docs); }

  #forget(id) { delete this.#docs[id]; this.#known.delete(id); }

  #noteWrite(file) { this.#watch.written(file); }

  #record(id, entry, text, stat) {
    entry.hash = files.hashText(text);
    entry.stat = files.statKey(stat);
    entry.ino = stat.ino;
    this.#known.set(id, text);
  }

  // Whether a text is what its file held when last read or written.
  #same(id, text, entry) {
    const known = this.#known.get(id);
    if (known !== undefined) return known === text;
    if (files.hashText(text) !== entry.hash) return false;
    this.#known.set(id, text);
    return true;
  }

  // What has happened to a file since it was last read or written.
  #look(entry) {
    const stat = files.statFile(entry.path);
    if (!stat) return { missing: true };
    if (files.statKey(stat) === entry.stat) return { same: true };
    let read;
    try { read = files.readText(entry.path); }
    catch (error) { return { unreadable: error }; }
    if (!read) return { missing: true };
    if (files.hashText(read.text) === entry.hash) {
      entry.stat = files.statKey(read.stat);
      entry.ino = read.stat.ino;
      return { same: true };
    }
    return { read };
  }

  // Into the system Trash; where there is none, into the library's own folder for it.
  async #discard(file) {
    try { await this.#trash(file); }
    catch {
      const aside = path.join(this.#directory, 'Thrown Away');
      fs.mkdirSync(aside, { recursive: true, mode: 0o700 });
      files.moveFile(file, path.join(aside, `${Date.now()}-${path.basename(file)}`));
    }
  }

  async #run(changes, full) {
    const before = this.#library.values;
    const values = { ...before, ...(changes || {}) };
    validateValues(values, before);
    const first = this.#first;
    const notices = [];
    let changed = false, stateDirty = false, drawerDirty = false;
    // While only the text in the machine is being written, the drawer is not read again.
    const touched = full || first || Boolean(changes && DRAWER in changes);
    if (!this.#parsed || this.#parsed.json !== values[DRAWER]) {
      this.#parsed = { json: values[DRAWER], drawer: values[DRAWER] ? JSON.parse(values[DRAWER]) : { v: 1, pile: [], bin: [] } };
    }
    const { drawer } = this.#parsed;

    let meta = null;
    try { meta = JSON.parse(values[DOCUMENT] || 'null'); } catch { /* given a new identity below */ }
    if (!meta?.id) {
      const end = (values[TEXT] || '').length;
      meta = { id: randomUUID(), anchor: end, caret: end, view: end };
      values[DOCUMENT] = JSON.stringify(meta);
      changed = true;
    }
    const machine = { id: meta.id, text: values[TEXT] || '', title: values[TITLE] || '', inMachine: true, item: null };
    const docs = [machine, ...drawer.pile.map(item => ({ id: item.id, text: item.text, title: item.title || '', inMachine: false, item }))]
      .filter(doc => !doc.inMachine || doc.text.trim() || doc.title || this.#docs[doc.id]);
    const binIds = new Set(drawer.bin.map(item => item.id));
    const removed = new Set(), hints = new Map(), arrivals = [];
    const update = (doc, fields) => {
      Object.assign(doc, fields);
      if (doc.inMachine) {
        values[TEXT] = doc.text; values[TITLE] = doc.title;
        if (fields.at) values[EDITED] = String(Math.trunc(fields.at));
      } else {
        doc.item.text = doc.text;
        if (doc.title) doc.item.title = doc.title; else delete doc.item.title;
        if (fields.at) doc.item.at = fields.at;
        drawerDirty = true;
      }
      changed = true;
    };
    let folderNames = null;
    const listed = () => folderNames || (folderNames = files.listTexts(this.#folder));
    const mappedPaths = () => new Set(Object.values(this.#docs).map(entry => pathKey(entry.path)));

    // A folder that has gone (renamed, moved, or on a drive not attached) is made again and
    // every text written into it: nothing leaves the drawer because its folder is away.
    const folderGone = !fs.existsSync(this.#folder);
    if (folderGone) {
      fs.mkdirSync(this.#folder, { recursive: true });
      this.#leaveFolder();
      if (docs.length) notices.push(`The texts folder was missing, so it was made again at ${this.#folder} and your texts were saved into it.`);
      stateDirty = true;
    }

    // 1. What changed in the files outside Typelight.
    for (const doc of docs) {
      const entry = this.#docs[doc.id];
      if (!entry) continue;
      if (entry.tossed || entry.pending) { delete entry.tossed; delete entry.pending; stateDirty = true; }
      const local = !first && (doc.inMachine || touched) && !this.#same(doc.id, doc.text, entry);
      if (!full && !local) continue;
      let look = this.#look(entry);
      if (look.missing && !entry.external) {
        const paths = mappedPaths();
        const moved = listed().find(name => !paths.has(pathKey(path.join(this.#folder, name))) &&
          files.statFile(path.join(this.#folder, name))?.ino === entry.ino);
        if (moved) {                        // renamed outside: the text takes the file's new name
          Object.assign(entry, { path: path.join(this.#folder, moved), named: true, title: titleFromName(moved) });
          update(doc, { title: entry.title });
          stateDirty = true;
          look = this.#look(entry);
        }
      }
      if (look.same) {
        if (first && !this.#same(doc.id, doc.text, entry)) {
          let read = null;
          try { read = files.readText(entry.path); } catch { /* reported by its change, if any */ }
          if (read) { this.#record(doc.id, entry, read.text, read.stat); update(doc, { text: read.text }); }
        }
        continue;
      }
      stateDirty = true;
      if (look.missing) {
        this.#forget(doc.id);
        if (local || doc.inMachine) {
          notices.push(`${quoted(entry.path)} was moved or deleted outside Typelight. Its text has been saved again as a new file.`);
        } else {
          removed.add(doc);
          notices.push(`${quoted(entry.path)} was deleted outside Typelight, so it has left the drawer.`);
        }
        continue;
      }
      if (look.read && (!local || look.read.text === doc.text)) {
        this.#record(doc.id, entry, look.read.text, look.read.stat);
        if (look.read.text !== doc.text) update(doc, { text: look.read.text, at: look.read.stat.mtimeMs });
        continue;
      }
      // Changed outside while it was being written here: both versions are kept.
      this.#forget(doc.id);
      if (look.read) {
        const otherId = randomUUID(), title = titleFromName(path.basename(entry.path));
        const other = { ...entry, named: true, title };
        this.#record(otherId, other, look.read.text, look.read.stat);
        this.#docs[otherId] = other;
        arrivals.push({ id: otherId, text: look.read.text, at: look.read.stat.mtimeMs, ...(title && { title }) });
      }
      const copy = files.cleanName(`${files.stemOf(entry.path)} (Typelight copy)`).slice(0, 120);
      update(doc, { title: copy });
      hints.set(doc.id, { folder: path.dirname(entry.path), external: entry.external,
        extension: path.extname(entry.path) || '.txt', format: entry.format, original: entry.path });
    }

    // Only what was remembered before this start can be older than the files; edits from
    // now on are the writer's, even if saving this time fails.
    this.#first = false;

    // 2. Texts no longer in the machine or the drawer.
    const present = new Set([...docs.map(doc => doc.id), ...arrivals.map(item => item.id)]);
    for (const [id, entry] of Object.entries(this.#docs)) {
      if (present.has(id)) continue;
      if (entry.pending && Date.now() - entry.pending < PENDING_MS) continue;
      if (binIds.has(id)) {
        if (entry.external) { if (!entry.tossed) { entry.tossed = true; stateDirty = true; } continue; }
        const look = this.#look(entry);
        this.#forget(id);
        stateDirty = true;
        if (look.read || look.unreadable) {
          notices.push(`${quoted(entry.path)} changed outside Typelight after it was thrown away, so it stays in the folder.`);
          full = true;
        } else if (!look.missing) await this.#discard(entry.path);
        continue;
      }
      this.#forget(id);
      stateDirty = true;
      if (entry.tossed || entry.external) continue;          // swept from the floor, or only forgotten
      if (!files.statFile(entry.path)) continue;
      let read = null;
      try { read = files.readText(entry.path); } catch { /* kept: it is not ours to judge */ }
      // The editor drops only an empty, unnamed sheet from the machine when another is put in.
      const wasMachine = (() => { try { return JSON.parse(before[DOCUMENT] || '{}').id === id; } catch { return false; } })();
      // A text that has only changed its id (it was never saved under the old one) keeps its file.
      const heir = read && docs.find(doc => !this.#docs[doc.id] && !hints.has(doc.id) && doc.text === read.text);
      if (heir) {
        this.#docs[heir.id] = entry;
        this.#record(heir.id, entry, read.text, read.stat);
      } else if (wasMachine || (read && !read.text.trim())) {
        await this.#discard(entry.path);
      } else {
        // A text in the folder is never lost because the drawer forgot it.
        this.#docs[id] = entry;
        const text = read ? read.text : '';
        if (read) this.#record(id, entry, text, read.stat);
        arrivals.push({ id, text, at: read ? read.stat.mtimeMs : Date.now(), ...(entry.named && entry.title && { title: entry.title }) });
      }
    }

    // 3. The editor's changes: new files, new text, new names.
    const claimed = new Set();
    let unmatched = null;                   // the folder's unknown files, by what is in them
    const matchFile = text => {
      unmatched ||= files.textsByHash(this.#folder, listed().filter(name => !mappedPaths().has(pathKey(path.join(this.#folder, name)))));
      const found = unmatched.get(files.hashText(text));
      return found && !claimed.has(files.nameKey(found.name)) ? found : null;
    };
    for (const doc of docs) {
      if (removed.has(doc) || !doc.inMachine && !touched) continue;
      let entry = this.#docs[doc.id];
      const hint = hints.get(doc.id);
      if (!entry) {
        if (!doc.text.trim() && !doc.title) continue;
        const found = !hint && matchFile(doc.text);
        if (found) {                        // its file is there already (the folder was chosen again)
          claimed.add(files.nameKey(found.name));
          entry = { path: path.join(this.#folder, found.name), external: false, named: Boolean(doc.title), title: doc.title,
            format: { encoding: found.read.encoding, bom: found.read.bom, eol: found.read.eol } };
          this.#record(doc.id, entry, doc.text, found.read.stat);
          this.#docs[doc.id] = entry;
          stateDirty = true;
        } else {
          entry = this.#create(doc, hint);
          this.#docs[doc.id] = entry;
          stateDirty = true;
          if (hint) {
            notices.push(`${quoted(hint.original)} was changed outside Typelight while you were writing. ` +
              `Your version is now ${quoted(entry.path)}; the other one is in the drawer.`);
          }
          continue;
        }
      }
      if (!this.#same(doc.id, doc.text, entry)) {
        const { bytes, format } = files.encodeText(doc.text, entry.format);
        if (format.encoding !== entry.format.encoding) {
          notices.push(`${quoted(entry.path)} is now saved as UTF-8: it holds characters windows-1250 cannot.`);
        }
        const stat = files.writeText(entry.path, bytes);
        this.#noteWrite(entry.path);
        entry.format = format;
        this.#record(doc.id, entry, doc.text, stat);
        stateDirty = true;
      }
      if (this.#rename(doc, entry)) stateDirty = true;
    }

    // 4. Files that have come into the folder.
    if (full) {
      const paths = mappedPaths();
      let room = LIBRARY_ROOM - Object.entries(values).reduce((n, [key, value]) => n + Buffer.byteLength(key) + Buffer.byteLength(value), 0);
      for (const name of listed()) {
        const file = path.join(this.#folder, name);
        if (paths.has(pathKey(file)) || claimed.has(files.nameKey(name))) continue;
        let read;
        try { read = files.readText(file); }
        catch (error) {
          const key = pathKey(file) + ':' + (files.statFile(file)?.mtimeMs ?? '');
          if (!this.#ignored.has(key)) notices.push(`${quoted(file)} was left out of the drawer: ${error.message}`);
          this.#ignored.add(key);
          continue;
        }
        if (!read) continue;
        room -= Buffer.byteLength(JSON.stringify(read.text)) + 200;
        if (room < 0) {
          notices.push('Some files in the folder were left out of the drawer: the library has reached its 50 MB limit.');
          break;
        }
        const id = randomUUID(), title = titleFromName(name);
        const entry = { path: file, external: false, named: true, title,
          format: { encoding: read.encoding, bom: read.bom, eol: read.eol } };
        this.#record(id, entry, read.text, read.stat);
        this.#docs[id] = entry;
        stateDirty = true;
        arrivals.push({ id, text: read.text, at: read.stat.mtimeMs, ...(title && { title }) });
      }
    }

    if (removed.size || arrivals.length) {
      const gone = new Set([...removed].map(doc => doc.id));
      drawer.pile = [...arrivals, ...drawer.pile.filter(item => !gone.has(item.id))];
      drawerDirty = true;
      changed = true;
    }
    if (drawerDirty) this.#parsed = { json: values[DRAWER] = JSON.stringify(drawer), drawer };
    if (stateDirty || first) this.#saveState();
    this.#library.replace(values);
    return { values: changed ? values : null, notices, places: this.places() };
  }

  #create(doc, hint) {
    const folder = hint?.folder || this.#folder;
    fs.mkdirSync(folder, { recursive: true });
    const stem = (hint ? doc.title : doc.title ? files.cleanName(doc.title) : files.openingName(doc.text, !doc.inMachine)) || 'Untitled';
    const { bytes, format } = files.encodeText(doc.text, hint?.format);
    for (let attempt = 0; ; attempt++) {
      const file = path.join(folder, files.uniqueName(stem, hint?.extension || '.txt', files.namesIn(folder)));
      try {
        const stat = files.createText(file, bytes);
        this.#noteWrite(file);
        const entry = { path: file, external: Boolean(hint?.external), named: Boolean(doc.title), title: doc.title, format };
        this.#record(doc.id, entry, doc.text, stat);
        return entry;
      } catch (error) {
        if (error.code !== 'EEXIST' || attempt > 3) throw error;
      }
    }
  }

  // A name given in Typelight becomes the file's name; an unnamed text in the folder is
  // called after its opening words once its first line is written. Whether it renamed.
  #rename(doc, entry) {
    const title = doc.title || '';
    const titleChanged = title !== entry.title;
    if (titleChanged) Object.assign(entry, { named: Boolean(title), title });
    if (entry.external && !titleChanged) return titleChanged;
    if (entry.named && !titleChanged) return false;
    const stem = (entry.named ? files.cleanName(title) : files.openingName(doc.text, !doc.inMachine));
    if (stem === null || (!entry.named && !stem)) return titleChanged;     // (an emptied text keeps its name)
    const wanted = (stem || 'Untitled').normalize('NFC');
    const current = files.stemOf(entry.path).normalize('NFC');
    if (current === wanted || (!titleChanged && current.startsWith(wanted + ' ') && /^\d+$/.test(current.slice(wanted.length + 1)))) {
      return titleChanged;
    }
    const folder = path.dirname(entry.path), own = path.basename(entry.path);
    const name = files.uniqueName(wanted, path.extname(own), files.namesIn(folder), own);
    if (name === own) return titleChanged;
    const target = path.join(folder, name);
    files.moveFile(entry.path, target);
    this.#noteWrite(entry.path);
    this.#noteWrite(target);
    entry.path = target;
    return true;
  }
}

module.exports = { TextFolder };
