const scale = 500;

const stage = new Konva.Stage({
  container: "rect-display",
  width: 500,
  height: 500,
});

const layer = new Konva.Layer();
stage.add(layer);

function drawRectangles(rectangles) {
  layer.destroyChildren();
  rectangles.forEach((rect) => {
    // Draw rectangles
    const konvaRect = new Konva.Rect({
      x: rect.x * scale,
      y: rect.y * scale,
      width: rect.width * scale,
      height: rect.height * scale,
      fill: rect.color,
      stroke: "black",
      strokeWidth: 1,
    });
    layer.add(konvaRect);
  });
  layer.draw();
}