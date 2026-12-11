{
  'use strict';
  const { systems, methods, integrate, compare } = ODE;
  const $ = id => document.getElementById(id);
  const plane = $('plane'), chart = $('chart');
  const inp = { sys: $('sys'), x0: $('x0'), y0: $('y0'), h: $('h'), T: $('T'), method: $('method') };
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const MAX_TRAJ = 14;
  const COLORS = { euler: '--accent', symplectic: '--blue', rk4: '--ink' };

  const state = { sys: 'harmonic', p: {}, trajs: [], report: null, raf: 0, hover: null };

  // Resolve a CSS colour variable (which may use light-dark()) to a concrete colour for canvas.
  const probe = document.createElement('span');
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const cssVar = n => { probe.style.color = `var(${n})`; return getComputedStyle(probe).color; };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 2.6e-7 -> "2.60 × 10⁻⁷"
  const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  function fmt(v, digits = 3) {
    if (v === null || v === undefined || Number.isNaN(v)) return '–';
    if (!Number.isFinite(v)) return 'diverged';
    if (v === 0) return '0';
    const a = Math.abs(v);
    if (a >= 1e-3 && a < 1e5) return Number(v.toPrecision(digits)).toString();
    const [m, e] = v.toExponential(digits - 1).split('e');
    return m + ' × 10' + String(+e).replace(/./g, c => SUP[c]);
  }

  // ---------- canvas helpers ----------
  function fit(c) {
    const r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    const w = Math.round(r.width * d), h = Math.round(r.height * d);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext('2d');
    g.setTransform(d, 0, 0, d, 0, 0);
    return { g, w: r.width, h: r.height };
  }

  function mapping(w, h) {
    const L = systems[state.sys].range;
    return {
      L,
      sx: x => (x + L) / (2 * L) * w,
      sy: y => (L - y) / (2 * L) * h,
      inv: (px, py) => [px / w * 2 * L - L, L - py / h * 2 * L],
    };
  }

  function drawPlane() {
    const { g, w, h } = fit(plane);
    const { L, sx, sy } = mapping(w, h);
    const sys = systems[state.sys];
    g.clearRect(0, 0, w, h);

    // grid + axes
    g.lineWidth = 1;
    g.strokeStyle = cssVar('--grid');
    g.beginPath();
    for (let k = -L; k <= L; k++) {
      g.moveTo(sx(k), 0); g.lineTo(sx(k), h);
      g.moveTo(0, sy(k)); g.lineTo(w, sy(k));
    }
    g.stroke();
    g.strokeStyle = cssVar('--line');
    g.beginPath();
    g.moveTo(sx(0), 0); g.lineTo(sx(0), h);
    g.moveTo(0, sy(0)); g.lineTo(w, sy(0));
    g.stroke();
    g.fillStyle = cssVar('--muted');
    g.font = '13px Inter, system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'top';
    for (let k = -L + 1; k < L; k++) if (k) g.fillText(k, sx(k), sy(0) + 4);
    g.textAlign = 'right'; g.textBaseline = 'middle';
    for (let k = -L + 1; k < L; k++) if (k) g.fillText(k, sx(0) - 5, sy(k));
    g.textAlign = 'right'; g.textBaseline = 'bottom';
    g.fillText('x', w - 6, sy(0) - 4);
    g.textAlign = 'left'; g.textBaseline = 'top';
    g.fillText('y', sx(0) + 6, 6);

    // direction field
    const N = w < 420 ? 13 : 19, cell = w / N;
    g.strokeStyle = cssVar('--field');
    g.lineWidth = 1.2;
    g.beginPath();
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const px = (i + 0.5) * cell, py = (j + 0.5) * (h / N);
      const x = px / w * 2 * L - L, y = L - py / h * 2 * L;
      const [u, v] = sys.f(x, y, state.p);
      const m = Math.hypot(u, v);
      if (m < 1e-9) continue;
      const len = cell * 0.36, dx = u / m * len, dy = -v / m * len;
      const x1 = px - dx / 2, y1 = py - dy / 2, x2 = px + dx / 2, y2 = py + dy / 2;
      g.moveTo(x1, y1); g.lineTo(x2, y2);
      const a = Math.atan2(dy, dx), hl = len * 0.35;
      g.moveTo(x2, y2); g.lineTo(x2 - hl * Math.cos(a - 0.5), y2 - hl * Math.sin(a - 0.5));
      g.moveTo(x2, y2); g.lineTo(x2 - hl * Math.cos(a + 0.5), y2 - hl * Math.sin(a + 0.5));
    }
    g.stroke();

    // trajectories, newest on top in the accent colour
    const accent = cssVar('--accent'), old = cssVar('--old');
    state.trajs.forEach((t, k) => {
      const latest = t.batch === state.batch;
      g.strokeStyle = latest ? accent : old;
      g.lineWidth = latest ? 2.4 : 1.6;
      g.lineJoin = 'round';
      g.beginPath();
      const end = Math.min(t.shown, t.n);
      for (let i = 0; i <= end; i++) {
        const X = sx(t.x[i]), Y = sy(t.y[i]);
        i ? g.lineTo(X, Y) : g.moveTo(X, Y);
      }
      g.stroke();
      // start ring and moving head
      g.lineWidth = 2;
      g.beginPath(); g.arc(sx(t.x[0]), sy(t.y[0]), 5, 0, 7); g.stroke();
      if (latest) {
        g.fillStyle = accent;
        g.beginPath(); g.arc(sx(t.x[end]), sy(t.y[end]), 4.5, 0, 7); g.fill();
      }
    });

    // hover crosshair point
    if (state.hover) {
      g.fillStyle = cssVar('--ink');
      g.beginPath(); g.arc(sx(state.hover[0]), sy(state.hover[1]), 3, 0, 7); g.fill();
    }
  }

  function drawChart() {
    const { g, w, h } = fit(chart);
    g.clearRect(0, 0, w, h);
    const r = state.report;
    if (!r || r.r0 === 0) return;
    const padL = 46, padR = 8, padT = 8, padB = 24;
    const pw = w - padL - padR, ph = h - padT - padB;
    // log10 |drift| range in whole decades
    let hi = -16;
    r.rows.forEach(row => { if (row.maxRel > 0) hi = Math.max(hi, Math.log10(row.maxRel)); });
    hi = Math.min(Math.ceil(hi), 8);
    const lo = Math.max(-16, Math.min(hi - 4, -12));
    const X = t => padL + t / r.T * pw;
    const Y = lv => padT + (hi - lv) / (hi - lo) * ph;

    g.font = '12px Inter, system-ui, sans-serif';
    g.fillStyle = cssVar('--muted');
    g.strokeStyle = cssVar('--grid');
    g.lineWidth = 1;
    g.textAlign = 'right'; g.textBaseline = 'middle';
    const stepD = Math.max(1, Math.ceil((hi - lo) / 5));
    for (let d = hi; d >= lo; d -= stepD) {
      g.beginPath(); g.moveTo(padL, Y(d)); g.lineTo(w - padR, Y(d)); g.stroke();
      g.fillText('1e' + d, padL - 6, Y(d));
    }
    g.textAlign = 'center'; g.textBaseline = 'top';
    [0, 0.5, 1].forEach(f => g.fillText('t = ' + fmt(r.T * f, 3), Math.min(Math.max(X(r.T * f), padL + 20), w - padR - 24), h - padB + 6));

    // each series: max |drift| per pixel column so oscillations show as an envelope
    r.rows.forEach(row => {
      g.strokeStyle = cssVar(COLORS[row.key]);
      g.lineWidth = row.key === 'rk4' ? 2.2 : 1.6;
      g.beginPath();
      const cols = Math.max(2, Math.floor(pw));
      const per = (row.rel.length - 1) / cols;
      let started = false;
      for (let c = 0; c <= cols; c++) {
        const a = Math.floor(c * per), b = Math.max(a + 1, Math.floor((c + 1) * per));
        let m = 0;
        for (let i = a; i < b && i < row.rel.length; i++) m = Math.max(m, Math.abs(row.rel[i]));
        if (a >= row.rel.length) break;
        const lv = Math.max(lo, Math.log10(Math.max(m, 1e-300)));
        const px = X(a * r.h), py = Y(Math.min(hi, lv));
        started ? g.lineTo(px, py) : (g.moveTo(px, py), started = true);
      }
      g.stroke();
    });
  }

  function draw() { drawPlane(); drawChart(); }

  // ---------- report ----------
  function renderReport() {
    const r = state.report, sys = systems[state.sys];
    const big = $('big'), lab = $('bigLabel'), note = $('note');
    $('legend').innerHTML = Object.keys(methods).map(k =>
      `<span style="--c:var(${COLORS[k]})">${esc(methods[k].label)}</span>`).join('');
    if (!r) { big.textContent = '–'; lab.textContent = ''; $('tbody').innerHTML = ''; note.textContent = ''; return; }
    const chosen = r.rows.find(row => row.key === inp.method.value);
    $('dq').textContent = sys.conserved ? 'Does x² + y² stay constant?' : 'How accurate is the integrator?';
    big.classList.remove('bad');
    if (r.r0 === 0) {
      big.textContent = '0';
      lab.textContent = 'The origin is an equilibrium, so the trajectory never moves.';
    } else if (sys.conserved) {
      big.textContent = fmt(chosen.maxRel, 3);
      big.classList.toggle('bad', chosen.maxRel > 1e-2);
      lab.textContent = `Largest relative drift of x² + y² with ${chosen.label}, h = ${fmt(r.h)}, over ${r.n.toLocaleString()} steps to t = ${fmt(r.T, 4)}.`;
    } else {
      big.textContent = fmt(chosen.err, 3);
      big.classList.toggle('bad', !(chosen.err < 1e-2));
      lab.textContent = `Distance at t = ${fmt(r.T, 4)} between ${chosen.label} and the ${r.refLabel}. x² + y² is not conserved here, so this is the error measure.`;
    }
    const head = ['Integrator', 'r²(T) / r²(0)', 'Theory', 'Max drift', 'Endpoint error'];
    $('tbody').innerHTML = r.rows.map(row => {
      const cells = [
        esc(row.label),
        fmt(row.ratio, 8),
        row.predicted === null ? (sys.conserved ? 'bounded' : '') : fmt(row.predicted, 8),
        fmt(row.maxRel, 3),
        fmt(row.err, 3),
      ];
      const bad = row.diverged || row.maxRel > 1e-2 && sys.conserved;
      return '<tr>' + cells.map((c, i) => `<td data-l="${esc(head[i])}"${bad && i === 3 ? ' class="bad"' : ''}>${c}</td>`).join('') + '</tr>';
    }).join('');
    const parts = [`Started at (${fmt(r.x0, 4)}, ${fmt(r.y0, 4)}). Endpoint error is measured against the ${r.refLabel}.`];
    if (r.rows.some(row => row.diverged)) parts.push('A run marked diverged blew past 10⁸ and was stopped; try a smaller step.');
    note.textContent = parts.join(' ');
  }

  // ---------- running ----------
  function readNumber(el, name, lo, hi) {
    const v = parseFloat(el.value);
    if (!Number.isFinite(v)) throw new Error(`${name} must be a number.`);
    if (v < lo || v > hi) throw new Error(`${name} must be between ${lo} and ${hi}.`);
    return v;
  }

  function settings() {
    const h = readNumber(inp.h, 'Step h', 0.001, 0.5);
    const T = readNumber(inp.T, 'Duration T', 0.1, 500);
    if (T / h > 200000) throw new Error('T / h is over 200,000 steps; use a larger step or a shorter run.');
    return { h, T, method: inp.method.value };
  }

  function run(points) {
    const err = $('formErr');
    let s;
    try { s = settings(); err.textContent = ''; } catch (e) { err.textContent = e.message; return; }
    state.batch = (state.batch || 0) + 1;
    for (const [x0, y0] of points) {
      const t = integrate(state.sys, s.method, x0, y0, s.h, s.T, state.p);
      t.shown = 0; t.batch = state.batch;
      state.trajs.push(t);
    }
    while (state.trajs.length > MAX_TRAJ) state.trajs.shift();
    const [lx, ly] = points[points.length - 1];
    state.report = compare(state.sys, lx, ly, s.h, s.T, state.p);
    renderReport();
    animate();
  }

  function animate() {
    cancelAnimationFrame(state.raf);
    const live = state.trajs.filter(t => t.batch === state.batch);
    state.trajs.forEach(t => { if (t.batch !== state.batch) t.shown = t.n; });
    if (reduceMotion.matches) { live.forEach(t => t.shown = t.n); draw(); return; }
    const t0 = performance.now(), dur = 1600;
    const frame = now => {
      const f = Math.min(1, (now - t0) / dur);
      live.forEach(t => t.shown = Math.floor(t.n * f));
      draw();
      if (f < 1) state.raf = requestAnimationFrame(frame);
    };
    state.raf = requestAnimationFrame(frame);
  }

  function runFromInputs() {
    const x0 = parseFloat(inp.x0.value), y0 = parseFloat(inp.y0.value);
    if (!Number.isFinite(x0) || !Number.isFinite(y0)) { $('formErr').textContent = 'Start point needs numbers for x₀ and y₀.'; return; }
    run([[x0, y0]]);
  }

  // ---------- system switching ----------
  function renderParams() {
    const sys = systems[state.sys];
    state.p = {};
    $('params').innerHTML = sys.params.map(p =>
      `<label>${esc(p.label)}<span class="range"><input type="range" id="p-${p.id}" min="${p.min}" max="${p.max}" step="${p.step}" value="${p.value}"><input type="number" id="pn-${p.id}" min="${p.min}" max="${p.max}" step="${p.step}" value="${p.value}" aria-label="${esc(p.label)} value"></span></label>`).join('');
    sys.params.forEach(p => {
      state.p[p.id] = p.value;
      const r = $('p-' + p.id), n = $('pn-' + p.id);
      const set = v => {
        v = Math.min(p.max, Math.max(p.min, parseFloat(v)));
        if (!Number.isFinite(v)) return;
        state.p[p.id] = v; r.value = v; n.value = v;
        // parameter change invalidates old curves
        state.trajs = [];
        if (state.report) runFromInputs(); else draw();
      };
      r.addEventListener('input', () => set(r.value));
      n.addEventListener('change', () => set(n.value));
    });
  }

  function setSystem(key, fromHash) {
    if (!systems[key]) key = 'harmonic';
    state.sys = key;
    inp.sys.value = key;
    $('eq').textContent = systems[key].eq;
    if (!fromHash && location.hash.slice(1) !== key) history.replaceState(null, '', '#' + key);
    state.trajs = [];
    renderParams();
    runFromInputs();
  }

  // ---------- events ----------
  function eventPoint(e) {
    const r = plane.getBoundingClientRect();
    return mapping(r.width, r.height).inv(e.clientX - r.left, e.clientY - r.top);
  }
  const round = v => Math.round(v * 100) / 100;

  plane.addEventListener('click', e => {
    const [x, y] = eventPoint(e).map(round);
    inp.x0.value = x; inp.y0.value = y;
    run([[x, y]]);
  });
  plane.addEventListener('pointermove', e => {
    const [x, y] = eventPoint(e);
    state.hover = [x, y];
    $('coords').textContent = `x = ${x.toFixed(2)}, y = ${y.toFixed(2)}. Click to start here.`;
    drawPlane();
  });
  plane.addEventListener('pointerleave', () => {
    state.hover = null;
    $('coords').textContent = 'Click anywhere on the plane to start a trajectory.';
    drawPlane();
  });
  plane.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); runFromInputs(); }
  });

  $('controls').addEventListener('submit', e => { e.preventDefault(); runFromInputs(); });
  inp.sys.addEventListener('change', () => setSystem(inp.sys.value));
  inp.method.addEventListener('change', runFromInputs);
  $('clear').addEventListener('click', () => { state.trajs = []; state.report = null; renderReport(); draw(); });
  $('family').addEventListener('click', () => {
    const pts = systems[state.sys].family;
    run(pts);
    inp.x0.value = pts[pts.length - 1][0]; inp.y0.value = pts[pts.length - 1][1];
  });
  addEventListener('hashchange', () => setSystem(location.hash.slice(1), true));

  const ro = new ResizeObserver(() => draw());
  ro.observe(plane);
  ro.observe(chart);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
  new MutationObserver(draw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  setSystem(location.hash.slice(1) || 'harmonic', true);
}
