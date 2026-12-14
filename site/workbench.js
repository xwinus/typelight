(() => {
  const change = ' She still had the key.';
  const scenes = {
    undo: {
      poster: 'Undo a change or bring it back.',
      captions: ['“She still had the key.”', 'Last sentence removed.'],
      actions: ['Undo', 'Redo'],
    },
    find: {
      poster: 'Find a word and replace it once or throughout the draft.',
      captions: ['Change “Vienna” to “Prague”.', 'The train now goes to Prague.'],
      actions: ['Replace', 'Undo replacement'],
    },
    pages: {
      poster: 'See your draft at a glance and jump to a page.',
      captions: ['The whole story on one desk.', 'Back at the opening paragraph.'],
      actions: ['Open page one', 'Show all pages'],
    },
    reading: {
      poster: 'Switch to even light and crisp type to read your work back.',
      captions: ['Even light, from margin to margin.', 'The lamp follows the current line.'],
      actions: ['Use writing light', 'Use reading light'],
    },
  };
  function viewFor(name) {
    return typeof name === 'string' && Object.hasOwn(scenes, name) ? name : 'undo';
  }

  // The page overview needs a longer manuscript. Keep the same opening and
  // use the editor's own pagination so it works on narrow desks too.
  const continuation = [
    'The garden first. Then the kitchen, where the radio was always on, and the smell of plums cooking down in a shallow copper pan. Behind the stove there was a little door, painted the same green as the wall.',
    'She drew a plan of the ground floor. Kitchen, stairs, front room. The pencil snagged on a crumb in the fold of the paper. She rubbed it away and drew the pantry in its place.',
    '“Is that my house?”',
    'The man opposite had put down his newspaper. He was pointing at the pantry.',
    '“I grew up there,” he said. “That door was blue.”',
    'Ada looked out of the window. Someone on the platform was trying to get a bicycle into the luggage van. It was easier to watch him than to look at the man again.',
    '“Which side of the river?” she asked.',
    '“The side with the mill.”',
    'There had been two mills. He drew the second one for her on the back of his ticket. A chimney, three windows, a wheel with one paddle missing. When he was done he laid the ticket on the open notebook.',
    'The train gave a small, almost apologetic jerk and they were off.',
    'For a while they sat without speaking. At the end of the carriage the conductor turned on the lights. The windows filled with the faces of the people inside.',
    '“What was behind it?” Ada asked at last.',
    'He held his hands a little way apart. “A staircase about this wide. My mother had to turn sideways to go down it with the washing.”',
    'Ada had expected him to say shelves. She turned to a clean page and wrote staircase in the middle of it. Underneath she wrote washing, and then, after a moment, mother.',
    '“What year was this?”',
    'He counted back on his fingers, starting with the year they had put the bridge in. By the time he reached the summer of the flood she knew what he was going to say.',
    'It was the year her grandmother had gone away.',
    'The conductor came for the tickets. He punched a small, neat hole in the roof of the mill and gave it back. The man tucked it into the notebook, between the kitchen and the stairs.',
    'Outside, a row of allotments gave way to open fields. Now and then a lit window travelled across the glass. Ada could see her own hand moving over the paper, writing faster than she had in years.',
    'She wrote until the pencil broke. The man lent her a pen.',
    'At the next stop he stood up and took a small brown case down from the rack. He had to lean across her to reach it, and she noticed the initials on the handle. They were the same as the ones stamped into the green cover of the book.',
    '“Do you ever go back?” she asked.',
    '“Every Thursday.”',
    'He stepped down onto the platform. She watched him walk the length of the train, past the luggage van and the man with the bicycle, to a narrow gate in the fence.',
    'The pen was still warm in her hand.',
    'Before the train moved again she took the key from the lining of her coat. She laid it flat on the last page, traced its teeth in blue ink and wrote Thursday underneath.',
  ].join('\n\n');

  function demonstration(editor, opening, describe, wait = setTimeout, clear = clearTimeout) {
    let view, changed, timer;
    function cancel() {
      clear(timer);
      timer = undefined;
    }
    function report() {
      const scene = scenes[view];
      describe(scene.captions[+changed], scene.actions[+changed], changed);
    }
    function toggle() {
      cancel();
      if (view === 'undo') changed ? editor.redo() : editor.undo();
      if (view === 'find') {
        if (changed) {
          editor.undo();
          editor.find('Vienna', 'Prague');
        } else if (editor.replace() === false) return;
      }
      if (view === 'pages') editor.pages(changed);
      if (view === 'reading') editor.reading(changed);
      changed = !changed;
      report();
    }
    function select(name) {
      cancel();
      view = viewFor(name);
      changed = false;
      const story = opening + change;
      if (view === 'undo') {
        editor.reset(opening);
        editor.append(change);
      } else if (view === 'pages') {
        editor.reset(story + '\n\n' + continuation, story.length);
        editor.pages(true);
      } else if (view === 'find') {
        editor.reset('Ada unfolded the ticket she had found inside the notebook. The ink was faint, but she could still make out the last line.\n\nOne way to Vienna.');
        editor.find('Vienna', 'Prague');
      } else {
        editor.reset(story);
        editor.reading(true);
      }
      report();
    }
    function play() {
      cancel();
      if (changed) return;
      if (view === 'undo') {
        timer = wait(() => {
          toggle();
          timer = wait(toggle, 1200);
        }, 850);
      } else if (view === 'find') timer = wait(toggle, 2400);
    }
    // Print the same edit on the travelling sheet, with a pause at each end.
    // An undone sentence must stay absent when the visitor scrolls back up.
    function sentenceAt(progress) {
      if (!Number.isFinite(progress) || (view === 'undo' && changed)) return '';
      const fraction = Math.max(0, Math.min(1, (progress - .1) / .72));
      return change.slice(0, Math.floor(fraction * change.length));
    }
    return { select, toggle, play, cancel, sentenceAt };
  }

  function travel(top, height, still, width) {
    if (still || width <= 900 || height < 640 || ![top, height, width].every(Number.isFinite)) return 0;
    return Math.max(0, Math.min(1, (-top / height - .2) / .68));
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { viewFor, demonstration, travel };
    return;
  }

  const section = document.querySelector('.workbench');
  const buttons = [...section.querySelectorAll('[data-view]')];
  const screen = section.querySelector('.screens');
  const poster = screen.querySelector('.poster');
  const shots = poster.querySelectorAll('img');
  const caption = section.querySelector('[role=status]');
  const action = section.querySelector('[data-edit]');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const product = document.querySelector('.product');
  const intro = section.querySelector('.tools-intro');
  let view = 'undo', demo, frame, redraw, played = false;
  function describe(text, label, changed) {
    screen.classList.toggle('overview', view === 'pages' && !changed);
    redraw();
    caption.textContent = text;
    action.querySelector('span').textContent = label;
    action.classList.toggle('forward', view === 'undo' ? changed : !changed);
  }
  function select(name) {
    view = viewFor(name);
    buttons.forEach((item, index) => {
      const current = item.dataset.view === view;
      item.setAttribute('aria-pressed', String(current));
      shots[index].hidden = !current;
      if (current) poster.href = shots[index].src;
    });
    if (demo) {
      demo.select(view);
      played = false;
      const top = section.querySelector('.views').getBoundingClientRect().top;
      const bottom = action.getBoundingClientRect().bottom;
      if (bottom > innerHeight && top > 90) {
        window.scrollTo({ top: scrollY + Math.min(top - 90, bottom - innerHeight + 20),
          behavior: reduced.matches ? 'instant' : 'smooth' });
      }
    } else caption.textContent = scenes[view].poster;
  }
  buttons.forEach(item => item.addEventListener('click', () => select(item.dataset.view)));
  action.addEventListener('click', () => { played = true; demo.toggle(); });
  action.addEventListener('focus', () => { played = true; demo.cancel(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) demo?.cancel(); });
  function mount(wake) {
    redraw = wake;
    frame = document.createElement('iframe');
    frame.name = 'typelight-tools';
    frame.title = 'The night train — editing example';
    frame.inert = true;
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    frame.addEventListener('load', () => {
      const editor = frame.contentDocument?.defaultView?.previewTools;
      if (!editor || !window.typelightOpening) return;
      const ready = demonstration(editor, window.typelightOpening, describe);
      ready.select(view);
      demo = ready;
      buttons[0].textContent = 'Undo & redo';
      action.hidden = false;
      poster.hidden = true;
      screen.classList.add('ready');
    });
    frame.src = document.querySelector('[data-stage]').src;
    screen.append(frame);
  }

  // Align the writing illustration with the tools frame before exchanging them.
  // Read offsets, never the moving illustration's transformed bounding box.
  function arrive(rect, still, px, py) {
    const from = product.parentElement.getBoundingClientRect();
    const progress = travel(from.top, from.height, still, innerWidth);
    if (still || innerWidth <= 900 || innerHeight < 640 || !product.classList.contains('printing')) {
      product.style.transform = product.style.opacity = '';
      section.style.removeProperty('--arrival');
      product.style.removeProperty('--closeup');
      screen.style.transform = intro.style.opacity = intro.style.translate = intro.style.pointerEvents = '';
      return { arrived: true, sentence: '' };
    }
    const x = rect.left + rect.width / 2 - (from.left + product.offsetLeft + product.offsetWidth / 2);
    const y = rect.top + rect.height / 2 - (from.top + product.offsetTop + product.offsetHeight / 2);
    const slide = progress * progress * (3 - 2 * progress);
    const rise = 1 - (1 - progress) ** 1.65;
    const size = 1 + (rect.width / product.offsetWidth - 1) * slide;
    const rest = 1 - slide;
    const landed = progress >= .99;
    product.style.setProperty('--closeup', 1 + .19 * slide);
    product.style.transform = `translate(${x * slide}px, ${y * rise}px) perspective(1500px)
      translateY(calc(var(--depth) * ${rest})) rotateY(${-12 * rest}deg)
      rotateX(calc(var(--tilt) * ${rest})) scale(${size})`;
    product.style.opacity = landed ? 0 : 1;
    section.style.setProperty('--arrival', landed ? 1 : 0);
    intro.style.opacity = Math.max(0, Math.min(1, (progress - .62) / .26));
    intro.style.pointerEvents = progress < .72 ? 'none' : '';
    const lift = y * (rise - 1) + (rect.height - product.offsetHeight * size) / 2;
    intro.style.translate = progress > .62 ? '0 ' + lift + 'px' : '';
    screen.style.transform = landed ? `perspective(1500px) rotateY(${px * 1.8}deg) rotateX(${-py * 1.4}deg)` : '';
    return { arrived: landed, sentence: demo.sentenceAt(progress) };
  }

  // Share the desk's render loop. The editor loads as the preceding chapter
  // approaches and the first edit waits until the paper is actually in view.
  window.typelightTools = (wake, still, px, py) => {
    const rect = screen.parentElement.getBoundingClientRect();
    if (!frame && rect.top < innerHeight * 2.15 && rect.bottom > -innerHeight) mount(wake);
    if (!demo) return;
    const scale = screen.clientWidth / frame.offsetWidth;
    frame.style.transform = 'scale(' + scale + ')';
    const bounds = { top: rect.top, left: rect.left, width: rect.width, height: screen.offsetHeight };
    const { arrived, sentence } = arrive(bounds, still, px, py);
    const visible = arrived && bounds.top < innerHeight - bounds.height * .63 && rect.bottom > bounds.height * .66;
    if (still || !visible || document.hidden) demo.cancel();
    else if (!played) {
      played = true;
      demo.play();
    }
    return sentence;
  };
})();
