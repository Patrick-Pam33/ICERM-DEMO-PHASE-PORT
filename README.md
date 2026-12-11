# Phase portrait explorer

Static site (HTML, CSS, vanilla JS, no build step) for GitHub Pages.

- `index.html` – page
- `style.css` – styles (light and dark)
- `ode.js` – systems and integrators (Euler, semi-implicit Euler, RK4); no DOM, also loads in Node
- `app.js` – canvas drawing, controls, drift report

Systems: harmonic oscillator (x′ = y, y′ = −x) and Van der Pol (x′ = y, y′ = μ(1 − x²)y − x).
Link to one directly with `#harmonic` or `#van-der-pol`.

To deploy: put these files at the repo root (or `/docs`) and enable GitHub Pages for that branch/folder.
