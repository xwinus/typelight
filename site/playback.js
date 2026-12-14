(() => {
  // The return-01 recording starts moving at 60 ms and hits the stop at 760 ms.
  const SWEEP_START = .06, SWEEP_END = .76;

  // The same timing drives the audio build and both layouts of the live sheet.
  const intervals = [.083, .105, .072, .091, .079, .102, .068, .088, .094, .091];

  function score(plan) {
    const { story, start, margin, lift, landing, end } = plan || {};
    if (typeof story !== 'string' || story[margin] !== '\n' ||
        !(start >= 0 && start < margin && margin < lift && lift < landing && landing < end)) return [];
    const progress = step => (step - start) / (end - start);
    const first = Math.max(start, story.lastIndexOf(' ', margin - 14) + 1);
    const events = [{ at: 0, progress: progress(first) }];
    let at = .19;
    for (let i = first; i < story.length; i++) {
      if (i === margin) {
        at += .12;
        events.push({ at, sample: 'return-01', gain: .8 });
        events.push({ at: at + SWEEP_START, progress: progress(lift), sweep: true });
        events.push({ at: at + SWEEP_END, progress: progress(landing) });
        at += SWEEP_END + .09;
        continue;
      }
      const index = i - first;
      const space = story[i] === ' ';
      const step = i < margin ? i + 1 : landing + i - margin;
      events.push({ at, sample: space ? 'space-01' : 'key-0' + (index % 6 + 1),
        gain: space ? .8 : 1, progress: progress(step) });
      if (i === margin - 9) events.push({ at: at + .02, sample: 'bell-01', gain: .3 });
      at += space ? .125 : intervals[index % intervals.length];
    }
    return events;
  }

  function progressAt(events, seconds) {
    if (!Array.isArray(events) || !Number.isFinite(seconds)) return 0;
    let current;
    for (const event of events) {
      if (event.progress === undefined) continue;
      if (event.at > seconds) {
        if (current?.sweep) {
          const t = (seconds - current.at) / (event.at - current.at);
          return current.progress + t * (event.progress - current.progress);
        }
        break;
      }
      current = event;
    }
    return current?.progress ?? 0;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { score, progressAt };
    return;
  }

  window.typelightPlayback = (product, planFor, show) => {
    const button = document.querySelector('[data-listen]');
    const error = document.querySelector('[data-audio-error]');
    const compact = matchMedia('(max-width: 540px)');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let playing;

    function stop() {
      if (!playing) return;
      const session = playing;
      playing = null;
      clearTimeout(session.timeout);
      if (session.audio) {
        session.audio.onended = session.audio.onerror = null;
        session.audio.pause();
      }
      button.querySelector('span').textContent = 'Hear it in action';
      button.querySelector('use').setAttribute('href', '#play');
    }

    function fail(session) {
      if (playing !== session) return;
      stop();
      error.textContent = 'Audio unavailable. Please try again.';
    }

    async function play() {
      const session = playing = {};
      const events = score(planFor(compact.matches));
      error.textContent = '';
      button.querySelector('span').textContent = 'Stop playback';
      button.querySelector('use').setAttribute('href', '#stop');
      try {
        // Play the entire take through the native media player, including in Safari.
        const audio = session.audio = new Audio('assets/sounds/preview.mp3');
        audio.onended = () => {
          if (playing !== session) return;
          if (!reduced.matches) show(1);
          stop();
        };
        session.timeout = setTimeout(() => fail(session), 8000);
        // Keep play() in the click gesture, before scrolling or awaiting anything.
        const started = audio.play();
        // On a short screen, bring the lamp into view before the first strike.
        const rect = product.getBoundingClientRect();
        const rail = rect.top + rect.height * .55;
        const reposition = !reduced.matches && (rail > innerHeight - 36 || rail < 110);
        if (reposition) {
          window.scrollTo({ top: scrollY + rail - innerHeight * .6, behavior: 'smooth' });
        }
        try {
          await started;
        } catch (error) {
          if (playing !== session) return;
          if (error.name === 'NotAllowedError') throw error;
          audio.src = 'assets/sounds/preview.mp3?retry=1';
          await audio.play();
        }
        if (playing !== session) return;
        audio.onerror = () => fail(session);
        clearTimeout(session.timeout);
        session.timeout = setTimeout(() => fail(session), (events.at(-1).at + 3) * 1000);

        // A delayed start or dropped frame must never put the lamp ahead of the sound.
        let previous;
        function tick() {
          if (playing !== session || reduced.matches) return;
          const progress = progressAt(events, audio.currentTime);
          if (progress !== previous) show(progress);
          previous = progress;
          if (progress < 1) requestAnimationFrame(tick);
        }
        tick();
      } catch {
        fail(session);
      }
    }

    button.hidden = false;
    button.addEventListener('click', () => playing ? stop() : play());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stop();
    });
    compact.addEventListener('change', stop);
    reduced.addEventListener('change', stop);
    window.addEventListener('scroll', () => {
      if (!playing) return;
      const rect = product.parentElement.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= innerHeight) stop();
    }, { passive: true });
    return { get active() { return Boolean(playing); } };
  };
})();
