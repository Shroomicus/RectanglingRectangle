// Convert length to a standard format
const asLen = (l) => (typeof l === "number" ? { v: l } : l);
// Convert a number to a string with 3 decimal places.
const num = (k) => String(+k.toFixed(3));

class RectDisplay {
  constructor(container, options = {}) {
    this.container = typeof container === "string" ? document.getElementById(container) : container;
    this.o = {
      bounds: { width: 1, height: 1 },
      showDecimals: false,
      outerLabels: true,
      base: 1000,
      margin: 70,
      fontFamily: "sans-serif",
      fontMax: 14, fontMin: 9,
      zoomMin: 0.1, zoomMax: 100,
      ...options,
    };

    this.scale = { x: 1, y: 1 };
    // Tracks the rectangles and their Konva nodes. Each entry is { rect, node }.
    this.entries = new Map();
    this.nextId = 1;
    this.userMoved = false;
    this._pending = false;
    // Saves the measured width and line count of each label string, to avoid repeated measurements.
    this._textCache = new Map();
    this.LH = 1.15;

    Konva.hitOnDragEnabled = true;
    this.stage = new Konva.Stage({
      container: this.container,
      width: this.container.clientWidth,
      height: this.container.clientHeight,
      draggable: true,
    });
    this.layer = new Konva.Layer();
    this.shapes = new Konva.Group();
    this.labels = new Konva.Group();
    this.layer.add(this.shapes, this.labels);
    this.stage.add(this.layer);
    this.meter = new Konva.Text({ fontSize: 100, fontFamily: this.o.fontFamily, wrap: "none" });

    this._geometry();
    this._bindInput();
    this._fitCamera();

    this._observer = new ResizeObserver(() => this.resize());
    this._observer.observe(this.container);
  }

  // Add a rectangle to display and return id.
  add(rect) {
    const id = rect.id ?? this.nextId++;
    if (this.entries.has(id)) return this.update(id, rect), id;
    const node = new Konva.Rect({
      stroke: "black", strokeWidth: 1,
      strokeScaleEnabled: false,   // outline stays 1px at any zoom
    });
    this.shapes.add(node);
    const entry = { rect: { ...rect, id }, node };
    this.entries.set(id, entry);
    this._place(entry);
    this._scheduleLabels();
    return id;
  }

  // Update rectangle using id
  update(id, patch) {
    const e = this.entries.get(id);
    if (!e) return;
    Object.assign(e.rect, patch);
    this._place(e);
    this._scheduleLabels();
  }

  // Remove rectangle using id
  remove(id) {
    const e = this.entries.get(id);
    if (!e) return;
    e.node.destroy();
    this.entries.delete(id);
    this._scheduleLabels();
  }

  // Remove all rectangles and labels
  clear() {
    this.shapes.destroyChildren();
    this.entries.clear();
    this._scheduleLabels();
  }

  // Replace all rectangles with a new list
  setRects(list) {
    this.clear();
    list.forEach((r) => this.add(r));
  }

  // Set the display scale factors, multiplied into labels.
  setScale(x, y) {
    this.scale = { x, y };
    this._geometry();
    this.entries.forEach((e) => this._place(e));
    if (this.userMoved) this._scheduleLabels(); else this._fitCamera();
  }

  // Size of outer rectangle in model units;
  setBounds(width, height) {
    this.o.bounds = { width, height };
    this.setScale(this.scale.x, this.scale.y);
  }

  // Show or hide decimal approximations in labels. (Used for irrational display)
  setShowDecimals(on) {
    this.o.showDecimals = !!on;
    this._scheduleLabels();
  }

  // Reset camera
  fit() {
    this.userMoved = false;
    this._fitCamera();
  }

  zoomBy(factor) {
    this._zoomAt({ x: this.stage.width() / 2, y: this.stage.height() / 2 }, factor);
  }

  resize() {
    this.stage.size({ width: this.container.clientWidth, height: this.container.clientHeight });
    if (this.userMoved) this._scheduleLabels(); else this._fitCamera();
  }

  destroy() {
    this._observer.disconnect();
    this.stage.destroy();
  }

  _geometry() {
    const { bounds, base } = this.o;
    const bw = bounds.width * this.scale.x;
    const bh = bounds.height * this.scale.y;
    const m = Math.max(bw, bh);
    this.W = base * bw / m;               // world size of the outer rectangle
    this.H = base * bh / m;
    this.ux = this.W / bounds.width;      // world units per model unit
    this.uy = this.H / bounds.height;
  }

  // Helper function to place rectangle
  _place({ rect, node }) {
    node.setAttrs({
      x: rect.x * this.ux,
      y: rect.y * this.uy,
      width: asLen(rect.width).v * this.ux,
      height: asLen(rect.height).v * this.uy,
      fill: rect.color || "#cccccc",
      opacity: rect.opacity ?? 0.75,
    });
  }

  // Candidate labels, most informative first; the first that fits is used.
  _variants(len, k) {
    const decimal = (len.v * k).toFixed(3);
    // If the length is exact, show it; otherwise show only the decimal approximation.
    if (!len.exact) return [decimal];
    // Otherwise, show the exact length, optionally with the decimal approximation.
    const ex = k === 1 ? len.exact : `${num(k)}×${len.exact}`;
    if(this.o.showDecimals){
      return [`${ex}\n≈ ${decimal}`, `${ex} ≈ ${decimal}`, ex, `≈ ${decimal}`];
    }
    return [ex, `≈ ${decimal}`];
  }

  // Measure the width and line count of a label string. Uses saved measurements to avoid repeated work.
  _measure(str) {
    let m = this._textCache.get(str);
    if (!m) {
      this.meter.text(str);
      m = { w: this.meter.getTextWidth() / 100, lines: str.split("\n").length };
      this._textCache.set(str, m);
    }
    return m;
  }

  _pick(options, along, across) {
    const { fontMax, fontMin } = this.o;
    for (const text of options) {
      const m = this._measure(text);
      const fs = Math.min(fontMax, (along - 12) / (m.w + 2 * this.LH * m.lines));
      if (fs >= fontMin && fs * this.LH * m.lines <= across) return { text, fs };
    }
    return null;
  }

  _text(l, attrs, z) {
    return new Konva.Text({
      text: l.text, fontSize: l.fs / z,
      fontFamily: this.o.fontFamily, lineHeight: this.LH,
      fill: "black", wrap: "none", listening: false, ...attrs,
    });
  }

  _scheduleLabels() {
    if (this._pending) return;
    this._pending = true;
    requestAnimationFrame(() => { this._pending = false; this._layoutLabels(); });
  }

  _layoutLabels() {
    const z = this.stage.scaleX();
    const { x: kx, y: ky } = this.scale;
    this.labels.destroyChildren();

    // Layout labels for each rectangle. The label is placed along the width and height of the rectangle, if it fits.
    this.entries.forEach(({ rect }) => {
      if (rect.labels === false) return;
      const x = rect.x * this.ux, y = rect.y * this.uy;
      const wl = asLen(rect.width), hl = asLen(rect.height);
      const w = wl.v * this.ux, h = hl.v * this.uy;

      const a = this._pick(this._variants(wl, kx), w * z, h * z * 0.45);
      if (a) this.labels.add(this._text(a, { x, y: y + 4 / z, width: w, align: "center" }, z));

      const b = this._pick(this._variants(hl, ky), h * z, w * z * 0.45);
      if (b) this.labels.add(this._text(b,
        { x: x + 4 / z, y: y + h, width: h, align: "center", rotation: -90 }, z));
    });

    // Layout outer labels for the width and height of the outer rectangle.
    if (this.o.outerLabels) {
      const off = (14 * this.LH + 8) / z;
      const { bounds } = this.o;
      this.labels.add(this._text({ text: `width = ${num(bounds.width * kx)}`, fs: 14 },
        { x: 0, y: -off, width: this.W, align: "center", fontStyle: "bold" }, z));
      this.labels.add(this._text({ text: `height = ${num(bounds.height * ky)}`, fs: 14 },
        { x: -off, y: this.H, width: this.H, align: "center", rotation: -90, fontStyle: "bold" }, z));
    }
    this.layer.batchDraw();
  }

  // Camera controls
  _fitCamera() {
    const { margin } = this.o;
    const z = Math.min(
      (this.stage.width() - 2 * margin) / this.W,
      (this.stage.height() - 2 * margin) / this.H
    );
    this.stage.scale({ x: z, y: z });
    this.stage.position({
      x: (this.stage.width() - this.W * z) / 2,
      y: (this.stage.height() - this.H * z) / 2,
    });
    this._layoutLabels();
  }

  _zoomAt(point, factor) {
    const s = this.stage;
    const old = s.scaleX();
    const next = Math.min(this.o.zoomMax, Math.max(this.o.zoomMin, old * factor));
    if (next === old) return;
    const anchor = { x: (point.x - s.x()) / old, y: (point.y - s.y()) / old };
    s.scale({ x: next, y: next });
    s.position({ x: point.x - anchor.x * next, y: point.y - anchor.y * next });
    this.userMoved = true;
    this._scheduleLabels();
  }

  _bindInput() {
    const s = this.stage;

    s.on("wheel", (e) => {
      e.evt.preventDefault();
      const dy = e.evt.deltaY * (e.evt.deltaMode === 1 ? 33 : 1);
      this._zoomAt(s.getPointerPosition(), Math.exp(-dy * (e.evt.ctrlKey ? 0.01 : 0.0015)));
    });

    s.on("dragstart", () => { this.userMoved = true; });

    let lastDist = 0, lastCenter = null;
    s.on("touchmove", (e) => {
      const t = e.evt.touches;
      if (t.length !== 2) return;
      e.evt.preventDefault();
      if (s.isDragging()) s.stopDrag();

      const box = this.container.getBoundingClientRect();
      const p1 = { x: t[0].clientX - box.left, y: t[0].clientY - box.top };
      const p2 = { x: t[1].clientX - box.left, y: t[1].clientY - box.top };
      const center = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);

      if (lastDist) {
        this._zoomAt(center, dist / lastDist);
        s.position({ x: s.x() + center.x - lastCenter.x, y: s.y() + center.y - lastCenter.y });
      }
      lastDist = dist;
      lastCenter = center;
    });
    s.on("touchend", () => { lastDist = 0; lastCenter = null; });
  }
}