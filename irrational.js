const S = Math.sqrt(19);

// Exact length (a + b·√19)/c: numeric value `v` plus its printable form `exact`
function exact(a, b, c) {
  const root = b === 0 ? "" : (Math.abs(b) === 1 ? "" : Math.abs(b)) + "√19";
  let n;
  if (b === 0) n = String(a);
  else if (a === 0) n = (b < 0 ? "−" : "") + root;
  else if (b < 0 && a > 0) n = `${a}−${root}`;
  else n = `${b < 0 ? "−" : ""}${root}${a < 0 ? "−" : "+"}${Math.abs(a)}`;
  if (b !== 0 && a !== 0) n = `(${n})`;
  return c === 1 ? n : `${n}/${c}`;
}
const q = (a, b, c) => ({ v: (a + b * S) / c, exact: exact(a, b, c) });

const irrDim = [
  { width: q(1, 1, 15),  height: q(-5, 5, 42) }, // 1
  { width: q(-1, 1, 15), height: q(5, 5, 42) },  // 2
  { width: q(3, 0, 5),   height: q(5, 0, 21) },  // 3
  { width: q(8, -1, 15), height: q(8, 1, 21) },  // 4
  { width: q(7, 1, 15),  height: q(7, -1, 14) }, // 5
  { width: q(7, -1, 15), height: q(7, 1, 14) },  // 6
  { width: q(8, 1, 15),  height: q(8, -1, 21) }, // 7
];

const d = irrDim;
const irrationalRectangles = [
  { x: 0, y: 0, ...d[3], color: "red" },
  { x: d[3].width.v, y: 0, ...d[4], color: "orange" },
  { x: d[3].width.v, y: d[4].height.v, ...d[0], color: "yellow" },
  { x: d[3].width.v + d[0].width.v, y: d[4].height.v, ...d[1], color: "green" },
  { x: d[3].width.v + d[0].width.v + d[1].width.v, y: d[4].height.v, ...d[5], color: "blue" },
  { x: 0, y: d[3].height.v, ...d[2], color: "indigo" },
  { x: 0, y: d[3].height.v + d[2].height.v, ...d[6], color: "violet" },
];

// Display the rectangles
const display = new RectDisplay("rect-display", { bounds: { width: 1, height: 1 } });
display.setRects(irrationalRectangles);

// Bind controls to display
const state = { x: 1, y: 1 };
const decBox = document.getElementById("show-dec");

function bindAxis(axis) {
  const slider = document.getElementById(`scale-${axis}`);
  const field = document.getElementById(`num-${axis}`);

  slider.addEventListener("input", () => {
    state[axis] = parseFloat(slider.value);
    field.value = state[axis];
    display.setScale(state.x, state.y);
  });

  field.addEventListener("input", () => {
    const v = parseFloat(field.value);
    if (!Number.isFinite(v) || v <= 0) return;
    state[axis] = v;
    slider.value = v;
    display.setScale(state.x, state.y);
  });

  field.addEventListener("blur", () => { field.value = state[axis]; });
}

bindAxis("x");
bindAxis("y");
decBox.addEventListener("change", () => display.setShowDecimals(decBox.checked));

document.getElementById("zoom-in").addEventListener("click", () => display.zoomBy(1.25));
document.getElementById("zoom-out").addEventListener("click", () => display.zoomBy(1 / 1.25));
document.getElementById("fit-view").addEventListener("click", () => display.fit());