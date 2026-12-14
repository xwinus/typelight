// One lamp on a continuous wooden surface. Scroll shifts the grain and steers
// the light between the sheet, the drawer and the desktop offer.
(() => {
  const clamp = n => Math.max(-1, Math.min(1, n));
  function lightAt(stops, y) {
    if (!stops.length || !Number.isFinite(y)) return .5;
    let [start, x] = stops[0];
    for (const [end, target] of stops.slice(1)) {
      if (end > y && end > start) {
        const t = Math.max(0, (y - start) / (end - start));
        return x + (target - x) * t * t * (3 - 2 * t);
      }
      start = end;
      x = target;
    }
    return x;
  }
  const unit = n => Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
  function cameraAt(progress, reduced, width) {
    const t = reduced || !Number.isFinite(width) || width <= 900 ? 0 : unit(progress);
    const reveal = t * t * (3 - 2 * t);
    return { reveal, zoom: 1 + reveal * 1.6, x: 0 - reveal * .2, y: 0 - reveal * .14 };
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { lightAt, cameraAt };
    return;
  }

  const vertex = 'attribute vec2 p; void main(){gl_Position=vec4(p,0.,1.);}';
  const fragment = window.typelightMaterial;
  async function renderer(canvas) {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false });
    if (!gl) return null;
    const program = gl.createProgram();
    function attach(type, code) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    attach(gl.VERTEX_SHADER, vertex);
    attach(gl.FRAGMENT_SHADER, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    const uniform = key => gl.getUniformLocation(program, key);
    const u = Object.fromEntries(['size', 'viewport', 'lamp', 'scroll', 'power',
      'day', 'scene', 'zoom', 'tick'].map(key => [key, uniform(key)]));
    const sources = ['assets/img/desk.webp', '../textures/desk-normal.jpg'];
    await Promise.all(sources.map(async (src, unit) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(uniform(['wood', 'relief'][unit]), unit);
    }));
    if (gl.getError() !== gl.NO_ERROR) throw Error('Could not prepare the desk textures');
    return (x, y, offset, settings) => {
      const scale = Math.min(devicePixelRatio, 2, Math.sqrt(2200000 / (innerWidth * innerHeight)));
      const w = Math.round(innerWidth * scale), h = Math.round(innerHeight * scale);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
      gl.uniform2f(u.size, w, h);
      gl.uniform2f(u.viewport, innerWidth, innerHeight);
      gl.uniform2f(u.lamp, x, y);
      gl.uniform1f(u.scroll, offset);
      for (const [key, value] of Object.entries(settings)) gl.uniform1f(u[key], value);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
  }

  const get = selector => document.querySelector(selector);
  const canvas = get('.wood'), sequence = get('.sequence'), hero = get('.hero');
  const camera = get('.camera');
  const sections = [...document.querySelectorAll('[data-lamp]')];
  const layers = [...document.querySelectorAll('[data-depth]')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const lighting = get('[data-light]');
  const printLine = window.typelightLine?.(get('.product'), wake);
  let draw, frame, px = 0, py = 0, tx = 0, ty = 0, day = 0, targetDay = 0;
  let previous = 0, start, writing = 0;
  function paint(now) {
    frame = 0;
    start ??= now;
    const still = reduced.matches;
    const elapsed = (now - start) / 1000;
    const ease = still ? 1 : 1 - Math.exp(-Math.min(50, now - previous) / 115);
    previous = now;
    const composing = Number(document.body.classList.contains('composing'));
    px += ((still ? 0 : tx) - px) * ease;
    py += ((still ? 0 : ty) - py) * ease;
    day += (targetDay - day) * ease;
    writing += (composing - writing) * ease;
    const center = innerHeight / 2;
    const rect = hero.getBoundingClientRect();
    const stops = [[rect.top + rect.height / 2, .39], ...sections.map(el => {
      const bounds = el.getBoundingClientRect();
      return [bounds.top + bounds.height / 2, Number(el.dataset.lamp)];
    })];
    const shot = cameraAt(scrollY / rect.height, still || composing, innerWidth);
    const power = still ? 1 : unit(elapsed * 1.75);
    const zoom = shot.zoom;
    const scene = unit((rect.bottom - 40) / (rect.height * .64)) * (1 - writing) * (1 - shot.reveal ** 2 * .84);
    const x = lightAt(stops, center) + px * .18 + shot.reveal * .23;
    const y = .37 + py * .14;
    const pan = shot.x * Math.min(innerWidth, 940);
    camera.style.transform = shot.reveal ? 'translate(' + pan + 'px,' + shot.y * rect.height + 'px) scale(' + zoom + ')' : '';
    sequence.classList.toggle('moving', shot.reveal > 0);
    const inert = shot.reveal > .46 && !composing;
    if (hero.inert !== inert) hero.inert = inert;
    sequence.style.setProperty('--reveal', shot.reveal);
    document.documentElement.style.setProperty('--shine', (48 + px * 36) + '%');
    if (draw) {
      draw(x, y, still ? 0 : scrollY / innerHeight * .17,
        { power, day, zoom, scene, tick: still ? 0 : Math.min(elapsed, 2) });
      if (canvas.hidden) canvas.hidden = false;
    }
    for (const layer of layers) {
      const bounds = layer.parentElement.getBoundingClientRect();
      const depth = clamp((bounds.top + bounds.height / 2 - center) / center);
      layer.style.setProperty('--depth', (still ? 0 : depth * -42 + py * 5) + 'px');
      layer.style.setProperty('--tilt', (still ? 0 : depth * 8 + px * 3) + 'deg');
    }
    window.typelightFillDrawer?.(still);
    const sentence = window.typelightTools?.(wake, still, px, py);
    const printing = printLine?.(still, ease, sentence);
    const delta = Math.abs(px - tx) + Math.abs(py - ty) + Math.abs(day - targetDay) + Math.abs(writing - composing);
    if (!still && (elapsed < 2 || delta > .002 || printing)) wake();
  }
  function wake() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(paint);
  }
  lighting.addEventListener('click', () => {
    targetDay = 1 - targetDay;
    lighting.setAttribute('aria-pressed', String(Boolean(targetDay)));
    lighting.querySelector('span').textContent = targetDay ? 'Daylight on' : 'Daylight';
    document.body.classList.toggle('day', Boolean(targetDay));
    wake();
  });
  addEventListener('pointermove', e => {
    if (reduced.matches || e.pointerType !== 'mouse') return;
    tx = clamp(e.clientX / innerWidth * 2 - 1);
    ty = clamp(e.clientY / innerHeight * 2 - 1);
    wake();
  });
  addEventListener('scroll', wake, { passive: true });
  addEventListener('resize', wake);
  addEventListener('writingchange', wake);
  reduced.addEventListener('change', wake);
  document.addEventListener('visibilitychange', wake);
  function fallback() {
    draw = null;
    canvas.hidden = true;
  }
  function init() {
    renderer(canvas).then(fn => {
      if (!fn) return;
      draw = fn;
      wake();
    }).catch(error => { console.warn(error); fallback(); });
  }
  fallback();
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); fallback(); });
  canvas.addEventListener('webglcontextrestored', init);
  wake();
  init();
})();
