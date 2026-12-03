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
const MIN_AREA_FOR_7_SHAPES = 120; // smallest number with >= 13 divisors (d(120) = 16 -> 8 shapes)
const ANIMATE_SEARCH = true; // true: show every placement and backtrack. false: search silently, then replay the solution.

function divisorsOf(n) { // ascending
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

// Every (piece, orientation) that fits the outer rectangle, at all. 
function buildOptions(pieces, P, Q) {
  const options = [];
  pieces.forEach(({ w, h }, piece) => {
    if (w <= P && h <= Q) options.push({ piece, cw: w, ch: h });
    if (w !== h && h <= P && w <= Q) options.push({ piece, cw: h, ch: w });
  });
  return options;
}

/**
 * Tile a P x Q rectangle (P <= Q) with n pairwise-different shapes, all of equal area.
 * Search space: x runs along P, y along Q. Each step fills the lowest-leftmost empty
 * cell, whose covering piece must have its corner exactly there, so every tiling is
 * reachable and nothing is tried twice. Pieces are drawn transposed (x <-> y) so the
 * long side is horizontal.
 */
async function searchTiling(P, Q, shapes, n, api) {
  const DEAD = 0, ALIVE = 1, SOLVED = 2;

  // Organizing by longest pieces
  const orgShapes = shapes.map(({w, h}) => ({w, h})).sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h));
  const minSide = orgShapes.map((s) => Math.min(s.w, s.h))
  const options = buildOptions(orgShapes, P, Q); // every (piece, orientation) that fits the outer rectangle

  // Build search state
  const skyline = new Int32Array(P); // filled height of each column
  const used = new Uint8Array(shapes.length); // which pieces have been used
  const placed = []; // display rects of the current partial tiling
  const frames = Array.from({ length: n+1 }, makeFrame); // search state at each depth

  let nodes = 0;
  let cornerPiece = -1; // piece in bottom left corner
  let lastBreath = performance.now();

  let found = false;
  const start = findGap(frames[0]);
  
  if (start == SOLVED) {
    found = true;
  } else if (start == ALIVE) {
    found = await search();
  }

  return { found, placed: found ? placed.map((r) => ({ ...r })) : null, nodes };

  // Iterative depth-first search
  async function search() {
    let depth = 0;

    while (depth >= 0) {
      const frame = frames[depth];
      if (frame.piece) await retract(frame); // remove previous attempt

      const option = nextOption(frame, depth);
      if (!option) { depth--; continue; } // backtrack

      await place(frame, option, depth);

      const status = findGap(frames[depth + 1]);
      if (status === SOLVED) return true;
      if (status === ALIVE) depth++;
      // DEAD: next iteration will retract and try again
    }
    return false;
  }

  // First untried option that fits the current gap, or null.
  function nextOption(frame, depth) {
    for (let i = frame.nextOption; i < options.length; i++) {
      const option = options[i];
      const fits = !used[option.piece] && option.cw <= frame.gapWidth && frame.gapY + option.ch <= Q;
      if (!fits || isMirrorImage(option, frame, depth)) continue;

      frame.nextOption = i + 1;
      return option;
    }
    return null;
  }

  // checks for mirror-image solutions and rejects them, just like corner-piece
  function isMirrorImage(option, frame, depth) {
    if (depth === 0) return false; // corner piece is already checked
    if (option.piece >= cornerPiece) return false;

    const atLeft = frame.gapX === 0;
    const atBottom = frame.gapY === 0;
    const atRight = frame.gapX + option.cw === P;
    const atTop = frame.gapY + option.ch === Q;

    const inAnotherCorner = (atLeft && atTop) || (atRight && atBottom) || (atRight && atTop);
    return inAnotherCorner;
  }

  async function place(frame, option, depth) {
    raiseSkyline(frame.gapX, option.cw, option.ch);
    used[option.piece] = 1;
    frame.piece = option;
    if (depth === 0) cornerPiece = option.piece;

    const rect = toDisplayRect(option, frame);
    placed.push(rect);
    nodes++;

    if (ANIMATE_SEARCH) {
      frame.drawId = await api.place(rect);
    } else if ((nodes & 1023) === 0 && performance.now() - lastBreath > 30) {
      await api.breathe();                          // let the UI stay responsive
      lastBreath = performance.now();
    }
    if (nodes % 500000 === 0) api.log(`  ...${nodes.toLocaleString()} placements tried`);
  }

  async function retract(frame) {
    const { piece } = frame;
    raiseSkyline(frame.gapX, piece.cw, -piece.ch);
    used[piece.piece] = 0;
    placed.pop();
    if (ANIMATE_SEARCH) await api.remove(frame.drawId);
    frame.piece = null;
  }

  function raiseSkyline(x, w, amount) {
    for (let i = x; i < x + w; i++) skyline[i] += amount;
  }

  // finds the lowest leftmost gap and rejects dead pits that cannot be filled by any remaining piece.
  function findGap(frame) {
    const narrowest = narrowestUnused();
    let best = { x: -1, y: Q, width: 0 };

    for (let i = 0; i < P; ) {
      const height = skyline[i];
      let end = i + 1;
      while (end < P && skyline[end] === height) end++;
      const width = end - i;
      if (height < Q) {
        // reject pit with walls on both sides and that is too narrow
        const wallLeft = i === 0 || skyline[i - 1] > height;
        const wallRight = end === P || skyline[end] > height;
        if (wallLeft && wallRight && width < narrowest) return DEAD;
        if (height < best.y || (height === best.y && width < best.width)) {
          best = { x: i, y: height, width };
        }
      }
      i = end;
    }
    if (best.x < 0) return SOLVED; // no gaps found
    frame.gapX = best.x;
    frame.gapY = best.y;
    frame.gapWidth = best.width;
    frame.nextOption = 0;
    return ALIVE;
  }
    

  function narrowestUnused() {
    let min = Infinity;
    for (let i = 0; i < used.length; i++) {
      if (!used[i]) min = Math.min(min, minSide[i]);
    }
    return min;
  }

  function toDisplayRect(option, frame) {
    return { x: frame.gapY, y: frame.gapX, width: { v: option.ch, exact: String(option.ch) }, height: { v: option.cw, exact: String(option.cw) }, color: `hsl(${Math.round((360 * option.piece) / orgShapes.length)} 70% 60%)`};
  }
}

// Search state at given depth
function makeFrame() {
  return { gapX: 0, gapY: 0, gapWidth: 0, nextOption: 0, piece: null, drawId: null };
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