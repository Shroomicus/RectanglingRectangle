const sqrt19 = Math.sqrt(19);
// Rectangles in the irrational solution (unit square)
const irrDim = [
  { width: (sqrt19 + 1)/15, height: (5 * sqrt19 - 5)/42}, // 1
  { width: (sqrt19 - 1)/15, height: (5 * sqrt19 + 5)/42}, // 2
  { width: 3/5, height: 5/21}, // 3
  { width: (8 - sqrt19)/15, height: (sqrt19 + 8)/21}, // 4
  { width: (sqrt19 + 7)/15, height: (7 - sqrt19)/14}, // 5
  { width: (7 - sqrt19)/15, height: (sqrt19 + 7)/14}, // 6
  { width: (sqrt19 + 8)/15, height: (8- sqrt19)/21}, // 7
]

const irrationalRectangles = [
  { x: 0, y: 0, ...irrDim[3], color: "red" }, // 4
  { x: irrDim[3].width, y: 0, ...irrDim[4], color: "orange" }, // 5
  { x: irrDim[3].width, y: irrDim[4].height, ...irrDim[0], color: "yellow" }, // 1
  { x: irrDim[3].width + irrDim[0].width, y: irrDim[4].height, ...irrDim[1], color: "green" }, // 2
  { x: irrDim[3].width + irrDim[0].width + irrDim[1].width, y: irrDim[4].height, ...irrDim[5], color: "blue" }, // 6
  { x: 0, y: irrDim[3].height, ...irrDim[2], color: "indigo" }, // 3
  { x: 0, y: irrDim[3].height + irrDim[2].height, ...irrDim[6], color: "violet" }, // 7
]

drawRectangles(irrationalRectangles);