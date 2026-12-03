// Setup
const areaInput = document.getElementById("area");
const calcBtn = document.getElementById("calculate");
const stopBtn = document.getElementById("stop");
const speedSlider = document.getElementById("speed");
const speedOut = document.getElementById("speed-out");
const logEl = document.getElementById("log");

const display = new RectDisplay("rect-display", { bounds: { width: 1, height: 1 } });

// Logger
function log(msg, level = "info") { // level: info | result | warn | error
  const row = document.createElement("div");
  row.className = level;
  // const t = document.createElement("span");
  // t.className = "t";
  // t.textContent = new Date().toLocaleTimeString() + " ";
  // row.append(t);
  row.append(String(msg));
  logEl.appendChild(row);
  logEl.scrollTop = logEl.scrollHeight;
}
document.getElementById("clear-log").addEventListener("click", () => (logEl.textContent = ""));

// Speed controls
function stepDelay() {
  const s = parseFloat(speedSlider.value);
  return s >= 100 ? 0 : Math.round(1500 * Math.pow(1 - s / 100, 2));
}
function showSpeed() {
  const d = stepDelay();
  speedOut.textContent = d === 0 ? "instant" : `${d} ms/step`;
}
speedSlider.addEventListener("input", showSpeed);
showSpeed();

// Algorithm Speed Limitng

let runId = 0;
class Cancelled extends Error {}
function makeApi(area, id) {
  const alive = () => { if (id !== runId) throw new Cancelled(); };

  let lastYield = performance.now();

  // Pause for the current speed setting. In instant mode, only yield to the browser about once per frame, so search isn't capped at 60 steps/s.
  const step = async () => {
    alive();
    const ms = stepDelay();
    if (ms) {
      await new Promise((r) => setTimeout(r, ms));
      lastYield = performance.now();
    } else if (performance.now() - lastYield > 12) {
      await new Promise((r) => requestAnimationFrame(r));
      lastYield = performance.now();
    }
    alive();
  };

  // Yield to the browser with no speed delay (keeps Stop and rendering responsive).
  const breathe = async () => {
    alive();
    await new Promise((r) => setTimeout(r));
    alive();
  };

  return {
    area,
    display,
    log,
    step,
    breathe,
    async place(rect) { alive(); const rid = display.add(rect); await step(); return rid; },
    async update(rid, patch) { alive(); display.update(rid, patch); await step(); },
    async remove(rid) { alive(); display.remove(rid); await step(); },
    clear() { alive(); display.clear(); },

    setBounds(w, h) { alive(); display.setBounds(w, h); },
  };
}

async function calculate() {
  const area = parseFloat(areaInput.value);
  if (!Number.isFinite(area) || area <= 0) {
    log(`Invalid area "${areaInput.value}": enter a number greater than 0.`, "error");
    return;
  }

  const id = ++runId;
  const api = makeApi(area, id);
  const side = Math.sqrt(area);

  display.clear();
  display.setBounds(side, side);
  display.fit();

  calcBtn.disabled = true;
  stopBtn.disabled = false;
  log(`Started: total area = ${area}`);
  const t0 = performance.now();

  try {
    const result = await runAlgorithm(area, api);
    log(`Finished in ${((performance.now() - t0) / 1000).toFixed(2)} s.`);
    if (result !== undefined) log(typeof result === "string" ? result : JSON.stringify(result), "result");
  } catch (err) {
    if (err instanceof Cancelled) log("Run stopped.", "warn");
    else { log(`${err.name}: ${err.message}`, "error"); console.error(err); }
  } finally {
    if (id === runId) { calcBtn.disabled = false; stopBtn.disabled = true; }
  }
}

calcBtn.addEventListener("click", calculate);
stopBtn.addEventListener("click", () => {
  runId++;
  calcBtn.disabled = false;
  stopBtn.disabled = true;
});

window.addEventListener("error", (e) => log(`Uncaught: ${e.message}`, "error"));
window.addEventListener("unhandledrejection", (e) => {
  if (!(e.reason instanceof Cancelled)) log(`Unhandled: ${e.reason}`, "error");
});

const MIN_RECTS = 7;
const MIN_AREA_FOR_7_SHAPES = 120;   // smallest number with >= 13 divisors (d(120) = 16 -> 8 shapes)
const ANIMATE_SEARCH = true;         // true: show every placement and backtrack. false: search silently, then replay the solution.

function divisorsOf(n) {             // ascending
  const small = [], large = [];
  for (let i = 1; i * i <= n; i++) {
    if (n % i === 0) {
      small.push(i);
      if (i !== n / i) large.push(n / i);
    }
  }
  return small.concat(large.reverse());
}

function shapesOf(a) {
  return divisorsOf(a).filter((w) => w * w <= a).map((w) => ({ w, h: a / w }));
}

/**
 * Tile a P x Q rectangle (P <= Q) with n pairwise-different shapes, all of equal area.
 * Search space: x runs along P, y along Q. Each step fills the lowest-leftmost empty
 * cell, whose covering piece must have its corner exactly there, so every tiling is
 * reachable and nothing is tried twice. Pieces are drawn transposed (x <-> y) so the
 * long side is horizontal.
 */
async function searchTiling(P, Q, shapes, n, api) {
  const top = new Array(P).fill(0);              // filled height of each column
  const used = new Array(shapes.length).fill(false);
  const placed = [];                             // display rects of the current partial tiling
  let nodes = 0;
  let lastBreath = performance.now();

  async function rec() {
    let x0 = 0;                                  // lowest column, leftmost on ties
    for (let i = 1; i < P; i++) if (top[i] < top[x0]) x0 = i;
    const y0 = top[x0];
    if (y0 === Q) return true;                   // every column full: tiled (areas add up exactly)

    let run = 1;                                 // width of the flat gap starting at x0
    while (x0 + run < P && top[x0 + run] === y0) run++;

    for (let s = 0; s < shapes.length; s++) {
      if (used[s]) continue;
      const { w, h } = shapes[s];
      const orientations = w === h ? [[w, h]] : [[w, h], [h, w]];

      for (const [cw, ch] of orientations) {     // cw across P, ch along Q
        if (cw > run || y0 + ch > Q) continue;

        const rect = {
          x: y0, y: x0,                          // transposed for display
          width: { v: ch, exact: String(ch) },
          height: { v: cw, exact: String(cw) },
          color: `hsl(${Math.round((360 * s) / shapes.length)} 70% 60%)`,
        };

        for (let i = x0; i < x0 + cw; i++) top[i] += ch;
        used[s] = true;
        placed.push(rect);
        nodes++;

        let id = null;
        if (ANIMATE_SEARCH) id = await api.place(rect);
        else if ((nodes & 1023) === 0 && performance.now() - lastBreath > 30) {
          await api.breathe();
          lastBreath = performance.now();
        }
        if (nodes % 500000 === 0) api.log(`  ...${nodes.toLocaleString()} placements tried`);

        if (await rec()) return true;            // solution

        placed.pop();                            // backtrack
        used[s] = false;
        for (let i = x0; i < x0 + cw; i++) top[i] -= ch;
        if (ANIMATE_SEARCH) await api.remove(id);
      }
    }
    return false;
  }

  const found = await rec();
  return { found, placed: found ? placed.map((r) => ({ ...r })) : null, nodes };
}

async function runAlgorithm(area, api) {
  if (!Number.isInteger(area)) throw new Error(`Area must be a natural number: ${area}`);

  const divs = divisorsOf(area);
  api.log(`Area ${area} has ${divs.length} divisors: ${divs.join(", ")}`);

  // Each small rectangle needs >= 7 distinct shapes, so its area has >= 13 divisors, so it is >= 120.
  // With >= 7 rectangles, the total is therefore >= 840.
  const minTotal = MIN_RECTS * MIN_AREA_FOR_7_SHAPES;
  if (area < minTotal) {
    api.log(`The smallest possible total area is ${MIN_RECTS} x ${MIN_AREA_FOR_7_SHAPES} = ${minTotal}.`, "warn");
    throw new Error(`Area ${area} is too small: ${area} / ${MIN_RECTS} = ${(area / MIN_RECTS).toFixed(2)} < ${MIN_AREA_FOR_7_SHAPES}.`);
  }

  // Candidates: n rectangles of area a = area/n, inside an outer P x Q (P <= Q).
  // Need n distinct shapes of area a that each fit inside P x Q.
  const cands = [];
  for (const n of divs) {
    if (n < MIN_RECTS) continue;
    const a = area / n;
    const all = shapesOf(a);
    if (all.length < n) continue;
    for (const P of divs) {
      if (P * P > area) break;
      const Q = area / P;
      const fit = all.filter((s) => s.w <= P && s.h <= Q);
      if (fit.length >= n) cands.push({ n, a, P, Q, shapes: fit });
    }
  }
  cands.sort((x, y) => x.n - y.n || y.P - x.P);   // fewest pieces first, squarest outer shape first

  if (!cands.length) {
    throw new Error(`No valid setup for area ${area}: no divisor n >= ${MIN_RECTS} gives a piece area with >= n distinct shapes that fit an outer rectangle.`);
  }
  api.log(`${cands.length} candidate setup(s) to search.`);

  for (const c of cands) {
    api.log(`Trying ${c.Q} x ${c.P}: ${c.n} rectangles of area ${c.a}, ${c.shapes.length} shapes available (${c.shapes.map((s) => `${s.w}x${s.h}`).join(", ")})`);
    api.clear();
    api.setBounds(c.Q, c.P);                      // width = long side, height = short side
    await api.step();

    const t0 = performance.now();
    const { found, placed, nodes } = await searchTiling(c.P, c.Q, c.shapes, c.n, api);
    const secs = ((performance.now() - t0) / 1000).toFixed(2);

    if (!found) {
      api.log(`  No tiling (exhaustive): ${nodes.toLocaleString()} placements, ${secs} s.`, "warn");
      continue;
    }

    if (!ANIMATE_SEARCH) {                        // search was silent, so draw the solution now
      api.clear();
      for (const r of placed) await api.place(r);
    }
    return `Tiling found: ${c.Q} x ${c.P} outer (area ${area}), ${c.n} rectangles of area ${c.a}, `
      + `${nodes.toLocaleString()} placements tried.\n`
      + placed.map((r) => `  ${r.width.v} x ${r.height.v} at (${r.x}, ${r.y})`).join("\n");
  }

  api.log(`No tiling exists for area ${area} with ${MIN_RECTS}+ pairwise-different integer rectangles of equal area.`, "warn");
}

// Set up input arrows to step to the next valid area (>= 840) with >= 7 distinct shapes.
function isValidArea(area) {
  const divs = divisorsOf(area);
  if (divs.length < MIN_RECTS) return false;
  const minTotal = MIN_RECTS * MIN_AREA_FOR_7_SHAPES;
  if (area < minTotal) return false;
  const cands = [];
  for (const n of divs) {
    if (n < MIN_RECTS) continue;
    const a = area / n;
    const all = shapesOf(a);
    if (all.length < n) continue;
    for (const P of divs) {
      if (P * P > area) break;
      const Q = area / P;
      const fit = all.filter((s) => s.w <= P && s.h <= Q);
      if (fit.length >= n) cands.push({ n, a, P, Q, shapes: fit });
    }
  }
  if (cands.length === 0) return false;
  return true;
}

const input = document.getElementById("area");

document.getElementById("area-prev").addEventListener("click", () => {
  let a = parseInt(input.value, 10);
  if (isNaN(a) || a <= MIN_RECTS * MIN_AREA_FOR_7_SHAPES) {
    a = MIN_RECTS * MIN_AREA_FOR_7_SHAPES;
  } else {
    a--;
    while (isValidArea(a) === false) {
      a--;
    }
  }
  input.value = a;
});

document.getElementById("area-next").addEventListener("click", () => {
  let a = parseInt(input.value, 10);
  if (isNaN(a) || a < MIN_RECTS * MIN_AREA_FOR_7_SHAPES) {
    a = MIN_RECTS * MIN_AREA_FOR_7_SHAPES;
  } else {
    a++;
    while (isValidArea(a) === false) {
      a++;
    }
  }
  input.value = a;
});