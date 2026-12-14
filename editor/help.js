(() => {
  'use strict';

  // Keys as they are printed on the keyboard of the platform: a Mac's modifier symbols in the
  // order its menus use (⌃⌥⇧⌘), and words elsewhere (Ctrl, Alt, Shift).
  const MODIFIERS = {
    mac: { ctrl: ['⌃', 'Control'], alt: ['⌥', 'Option'], shift: ['⇧', 'Shift'], mod: ['⌘', 'Command'] },
    other: { mod: ['Ctrl', 'Control'], ctrl: ['Ctrl', 'Control'], alt: ['Alt', 'Alt'], shift: ['Shift', 'Shift'] },
  };
  const ORDER = { mac: ['ctrl', 'alt', 'shift', 'mod'], other: ['mod', 'ctrl', 'alt', 'shift'] };
  const NAMES = {
    Up: ['↑', 'Up arrow'], Down: ['↓', 'Down arrow'], Left: ['←', 'Left arrow'], Right: ['→', 'Right arrow'],
    UpDown: ['↑ ↓', 'Up or Down arrow'], LeftRight: ['← →', 'Left or Right arrow'],
    Arrows: ['← ↑ ↓ →', 'arrow keys'], PageUpDown: [['Page Up / Down', 'PgUp / PgDn'], 'Page Up or Page Down'],
    Home: ['Home', 'Home'], End: ['End', 'End'], Escape: ['Esc', 'Escape'], Tab: ['Tab', 'Tab'],
    Enter: [['Return', 'Enter'], 'Enter'], Delete: ['Delete', 'Delete'], Plus: ['+', 'Plus'],
    Minus: ['−', 'Minus'], Comma: [',', 'Comma'], Bracket: [']', 'right bracket'], Letter: ['A–Z', 'underlined letter'],
  };

  // 'mod+shift+F' → the caps to draw and the words to say, for one platform.
  function keyCaps(spec, { mac = false } = {}) {
    if (typeof spec !== 'string' || !spec.trim()) throw new Error('A shortcut needs at least one key.');
    const platform = mac ? 'mac' : 'other';
    const parts = spec.split('+').map(part => part.trim());
    const key = parts.pop();
    const held = new Set();
    for (const part of parts) {
      if (!MODIFIERS[platform][part]) throw new Error(`Unknown modifier: ${part}.`);
      held.add(part);
    }
    let cap, spoken;
    if (/^(?:[A-Z0-9]|F\d{1,2})$/.test(key)) cap = spoken = key;
    else if (NAMES[key]) {
      const [shown, said] = NAMES[key];
      cap = Array.isArray(shown) ? shown[mac ? 0 : 1] : shown; spoken = said;
    } else throw new Error(`Unknown key: ${key}.`);
    const mods = ORDER[platform].filter(name => held.has(name)).map(name => MODIFIERS[platform][name]);
    return { caps: [...mods.map(([shown]) => shown), cap], spoken: [...mods.map(([, said]) => said), spoken].join(' ') };
  }

  const esc = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  // A Mac prints a shortcut as one run of symbols (⇧⌘F), as its menus do; elsewhere every key
  // is a cap of its own. Alternatives are joined by "or"; a set of related keys by a slash.
  function keysHtml(specs, mac, joiner = 'or') {
    return specs.map(spec => {
      const { caps, spoken } = keyCaps(spec, { mac });
      const shown = mac ? [caps.slice(0, -1).join('') + (caps.length > 1 && caps.at(-1).length > 1 ? ' ' : '') + caps.at(-1)] : caps;
      return `<span class="help-combo"><span class="sr-only">${esc(spoken)}</span><span aria-hidden="true">${
        shown.map(cap => `<kbd>${esc(cap)}</kbd>`).join('')}</span></span>`;
    }).join(joiner === 'or' ? '<span class="help-or">or</span>' : '<span class="help-or" aria-hidden="true">/</span>');
  }

  // Every shortcut listed here is one the editor or the desktop menu handles (see index.html,
  // editor/selection.js and desktop/electron/menu.cjs).
  function groups({ desktop = false, mac = false } = {}) {
    const rows = [
      ['Writing', [
        ['Undo', ['mod+Z']],
        ['Redo', mac ? ['mod+shift+Z'] : ['mod+Y', 'mod+shift+Z']],
        ['Indent with four spaces', ['mod+Bracket']],
        ['Rename this text', ['F2']],
        desktop && ['Copy the entire text', ['mod+shift+C']],
      ]],
      ['Selecting & moving', [
        ['Select', ['shift+Arrows'], 'Or drag. Shift selects with every move below.'],
        ['A word at a time', [mac ? 'alt+LeftRight' : 'ctrl+LeftRight']],
        ['Start or end of the line', mac ? ['mod+LeftRight'] : ['Home', 'End']],
        ['Start or end of the text', ['mod+UpDown']],
        ['Select all', ['mod+A']],
        ['Previous or next page', ['PageUpDown']],
        ['Back to the end of the text', ['Escape']],
      ]],
      ['Finding & files', [
        ['Find', ['mod+F']],
        ['Find and replace', ['mod+shift+F']],
        ['Next / previous match', ['mod+G', 'mod+shift+G'], '', '/'],
        ['Open a file', ['mod+O']],
        [desktop ? 'Save' : 'Check it is saved', ['mod+S']],
        [desktop ? 'Save a copy' : 'Export a copy', ['mod+shift+S']],
      ]],
      ['In the drawer', [
        ['Browse your texts', ['UpDown']],
        ['Take a text out', ['Enter']],
        ['Rename a text', ['F2']],
        ['Move it up or down', ['alt+UpDown']],
        ['Throw it on the floor', ['Delete']],
        ['Back to writing', ['Escape']],
      ]],
      ['Window & tools', [
        ['Help', ['F1']],
        desktop && ['Settings', ['mod+Comma']],
        [`${desktop ? 'Size' : 'Text size'}: larger / smaller / 100%`, ['mod+Plus', 'mod+Minus', 'mod+0'], '', '/'],
        ['Between writing and tools', ['F6']],
        ['A tool by its underlined letter', [mac ? 'ctrl+Letter' : 'alt+Letter']],
        desktop && ['Even reading light', ['mod+shift+R']],
      ]],
    ];
    return rows.map(([title, items]) => ({ title, items: items.filter(Boolean) }));
  }

  const ICONS = {
    machine: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.5 8h7M8.5 11.5h7M8.5 15h4"/>',
    drawer: '<rect x="4" y="5" width="16" height="14" rx="3"/><path d="M4 12h16M10 8.5h4M10 15.5h4"/>',
    floor: '<circle cx="12" cy="12.5" r="7.5"/><path d="M7 10.5l3 1.5 2.5-3 3.5 2.5M6.5 15l3.5-1 2 2 3.5-1.5"/>',
    kept: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  };
  const icon = name => `<svg class="help-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none"
    stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;

  // The body of the help dialog: how the desk works, where the texts are kept, then the keys.
  function content({ desktop = false, demo = false, mac = false } = {}) {
    const cards = [
      ['machine', 'In the machine', `The text you are writing. Click its name ${desktop ? 'at the top of the window' :
        'beside the word count'}, or press F2, to rename it.`],
      ['drawer', 'In the drawer', 'Your other texts. New text puts this one away; open the Drawer and click a text to take it out again.'],
      ['floor', 'On the floor', 'Texts you throw away from the drawer. The last five stay for 30 days; click one to smooth it out again.'],
    ];
    const kept = demo ? 'This is the demo. Your draft is saved as you write, in this browser only; the sample texts start afresh on every visit. Export text… downloads a copy.' : desktop
      ? 'Every text is a file in your texts folder, saved as you write. Opening a file edits it where it lies; Save a copy… writes a separate file.'
      : 'Your texts are saved as you write, in this browser only. Opening a file brings in a copy. Export text… downloads one text; Back up in the drawer downloads them all.';
    return `
      <section class="help-how" aria-labelledby="helpHowTitle"><h2 id="helpHowTitle">How your desk works</h2>
        <ul class="help-model">${cards.map(([name, title, text]) =>
          `<li>${icon(name)}<h3>${title}</h3><p>${text}</p></li>`).join('')}</ul>
        <p class="help-kept">${icon('kept')}<span>${kept}</span></p>
      </section>
      <section aria-labelledby="helpKeysTitle"><h2 id="helpKeysTitle">Keyboard</h2>
        <div class="help-keys">${groups({ desktop, mac }).map(group => `
          <section class="help-group" aria-label="${esc(group.title)}"><h3>${esc(group.title)}</h3><dl>${
            group.items.map(([label, specs, note, joiner]) => `<div class="help-row"><dt>${esc(label)}${
              note ? `<small>${esc(note)}</small>` : ''}</dt><dd>${keysHtml(specs, mac, joiner)}</dd></div>`).join('')}</dl></section>`).join('')}
        </div>
        <p class="help-settings">Even reading light, ${desktop ? 'interface' : 'text'} size, and typewriter sound are in Settings, the sliders button beside Help.</p>
      </section>`;
  }

  const api = { keyCaps, groups, content };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.TypelightHelp = api;
})();
