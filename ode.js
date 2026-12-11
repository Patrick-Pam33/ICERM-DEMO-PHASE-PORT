// Numerics for the phase portrait explorer. No DOM here, so it also runs in Node for tests.
(function (root) {
  'use strict';

  // Each system: x' = f(x, y)[0], y' = f(x, y)[1].
  const systems = {
    harmonic: {
      name: 'Harmonic oscillator',
      eq: 'x′ = y,  y′ = −x',
      range: 3,
      conserved: true,
      params: [],
      f: (x, y) => [y, -x],
      // Exact solution: rotation clockwise by angle t.
      exact: (x0, y0, t) => [x0 * Math.cos(t) + y0 * Math.sin(t), -x0 * Math.sin(t) + y0 * Math.cos(t)],
      family: [[0.5, 0], [1, 0], [1.5, 0], [2, 0], [2.5, 0]],
    },
    'van-der-pol': {
      name: 'Van der Pol oscillator',
      eq: 'x′ = y,  y′ = μ(1 − x²)y − x',
      range: 4,
      conserved: false,
      params: [{ id: 'mu', label: 'Damping μ', min: 0, max: 4, step: 0.1, value: 1 }],
      f: (x, y, p) => [y, p.mu * (1 - x * x) * y - x],
      exact: null,
      family: [[0.1, 0], [-0.1, 0], [3.5, 3], [-3.5, -3], [1, -3.5], [-1, 3.5]],
    },
  };

  const methods = {
    euler: {
      label: 'Explicit Euler',
      step(f, x, y, h, p) {
        const k = f(x, y, p);
        return [x + h * k[0], y + h * k[1]];
      },
    },
    symplectic: {
      // Semi-implicit (symplectic) Euler: update y first, then x with the new y.
      label: 'Semi-implicit Euler',
      step(f, x, y, h, p) {
        const y1 = y + h * f(x, y, p)[1];
        const x1 = x + h * f(x, y1, p)[0];
        return [x1, y1];
      },
    },
    rk4: {
      label: 'Runge–Kutta 4',
      step(f, x, y, h, p) {
        const a = f(x, y, p);
        const b = f(x + h / 2 * a[0], y + h / 2 * a[1], p);
        const c = f(x + h / 2 * b[0], y + h / 2 * b[1], p);
        const d = f(x + h * c[0], y + h * c[1], p);
        return [x + h / 6 * (a[0] + 2 * b[0] + 2 * c[0] + d[0]), y + h / 6 * (a[1] + 2 * b[1] + 2 * c[1] + d[1])];
      },
    },
  };

  const LIMIT = 1e8; // stop a run that has blown up

  function integrate(sysKey, methodKey, x0, y0, h, T, p) {
    const sys = systems[sysKey], m = methods[methodKey];
    const n = Math.max(1, Math.round(T / h));
    const xs = new Float64Array(n + 1), ys = new Float64Array(n + 1);
    xs[0] = x0; ys[0] = y0;
    let x = x0, y = y0, last = n, diverged = false;
    for (let i = 1; i <= n; i++) {
      [x, y] = m.step(sys.f, x, y, h, p);
      if (!(Math.abs(x) < LIMIT && Math.abs(y) < LIMIT)) { last = i - 1; diverged = true; break; }
      xs[i] = x; ys[i] = y;
    }
    return { x: xs.subarray(0, last + 1), y: ys.subarray(0, last + 1), h, n: last, diverged };
  }

  // Predicted ratio r²(T)/r²(0) for the harmonic oscillator, from each method's amplification factor.
  // Euler: |1 + ih|² = 1 + h². RK4: |1 + z + z²/2 + z³/6 + z⁴/24|² at z = ih = 1 − h⁶/72 + h⁸/576.
  // Semi-implicit Euler has determinant 1 (area-preserving) but does not conserve r² exactly, so no single ratio.
  function predictedRatio(methodKey, h, n) {
    if (methodKey === 'euler') return Math.pow(1 + h * h, n);
    if (methodKey === 'rk4') {
      const re = 1 - h * h / 2 + h ** 4 / 24, im = h - h ** 3 / 6;
      return Math.pow(re * re + im * im, n);
    }
    return null;
  }

  // Compare all integrators from one starting point.
  function compare(sysKey, x0, y0, h, T, p) {
    const sys = systems[sysKey];
    const r0 = x0 * x0 + y0 * y0;
    const n = Math.max(1, Math.round(T / h));
    const Tn = n * h;
    let ref, refLabel;
    if (sys.exact) {
      ref = sys.exact(x0, y0, Tn);
      refLabel = 'exact solution';
    } else {
      const sub = 20;
      const fine = integrate(sysKey, 'rk4', x0, y0, h / sub, Tn, p);
      ref = [fine.x[fine.n], fine.y[fine.n]];
      refLabel = 'RK4 with step h/' + sub;
    }
    const rows = Object.keys(methods).map(key => {
      const tr = integrate(sysKey, key, x0, y0, h, Tn, p);
      const rel = new Float64Array(tr.n + 1);
      let maxRel = 0;
      for (let i = 0; i <= tr.n; i++) {
        const r = tr.x[i] * tr.x[i] + tr.y[i] * tr.y[i];
        rel[i] = r0 > 0 ? r / r0 - 1 : 0;
        if (Math.abs(rel[i]) > maxRel) maxRel = Math.abs(rel[i]);
      }
      const xe = tr.x[tr.n], ye = tr.y[tr.n];
      return {
        key, label: methods[key].label, traj: tr, rel, maxRel,
        ratio: r0 > 0 ? (xe * xe + ye * ye) / r0 : NaN,
        predicted: sys.conserved ? predictedRatio(key, h, n) : null,
        err: tr.diverged ? Infinity : Math.hypot(xe - ref[0], ye - ref[1]),
        diverged: tr.diverged,
      };
    });
    return { sysKey, x0, y0, h, T: Tn, n, r0, ref, refLabel, rows };
  }

  const api = { systems, methods, integrate, compare, predictedRatio };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ODE = api;
})(typeof self !== 'undefined' ? self : this);
