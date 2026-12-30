import { NUMBERS } from "./board-input.js";

// --- HEATMAP AUF DER DARTSCHEIBE ---
// Zeichnet Darts als Lage in Millimetern ab dem Bull. Je heller, desto öfter.

const RADIUS = 186; // sichtbarer Ausschnitt in Millimetern, samt Zahlenring
const SPREAD = 7; // so weit strahlt ein Dart aus
const FAINT = 0.06; // darunter bleibt die Scheibe frei
const COLORS = [
  [74, 52, 16],
  [168, 116, 32],
  [240, 200, 96],
  [255, 246, 216],
];
const FACE = { light: "#2c2922", dark: "#14130f", red: "#4a2220", green: "#1f3a2c" };
const FONT = '600 15px "Barlow Condensed"';

function drawFace(ctx) {
  ctx.fillStyle = "#0b0a08";
  ctx.beginPath();
  ctx.arc(0, 0, RADIUS, 0, 2 * Math.PI);
  ctx.fill();
  ctx.strokeStyle = "#4b4538";
  ctx.lineWidth = 0.7;
  const step = Math.PI / 10;
  const ring = (inner, outer, even, odd) => {
    for (let i = 0; i < 20; i++) {
      const from = (i - 0.5) * step - Math.PI / 2;
      ctx.beginPath();
      ctx.arc(0, 0, outer, from, from + step);
      ctx.arc(0, 0, inner, from + step, from, true);
      ctx.closePath();
      ctx.fillStyle = i % 2 ? odd : even;
      ctx.fill();
      ctx.stroke();
    }
  };
  ring(16, 170, FACE.dark, FACE.light);
  ring(99, 107, FACE.red, FACE.green);
  ring(162, 170, FACE.red, FACE.green);
  [
    [16, FACE.green],
    [6.35, FACE.red],
  ].forEach(([radius, color]) => {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
  });
}

function drawLines(ctx) {
  ctx.strokeStyle = "rgba(255, 235, 190, 0.28)";
  ctx.lineWidth = 0.6;
  [16, 99, 107, 162, 170].forEach((radius) => {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, 2 * Math.PI);
    ctx.stroke();
  });
  ctx.fillStyle = "#cbc4b3";
  ctx.font = FONT;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  NUMBERS.forEach((number, i) => {
    const angle = (i * Math.PI) / 10;
    ctx.fillText(number, 178.5 * Math.sin(angle), -178.5 * Math.cos(angle));
  });
}

// Zählt die Darts in einem Raster und zeichnet es weich, erst quer, dann hoch
function density(positions, size) {
  const scale = size / 2 / RADIUS;
  let grid = new Float32Array(size * size);
  positions.forEach(([x, y]) => {
    const column = Math.floor(size / 2 + x * scale);
    const row = Math.floor(size / 2 - y * scale);
    if (column < 0 || row < 0 || column >= size || row >= size) return;
    grid[row * size + column]++;
  });
  const sigma = SPREAD * scale;
  const reach = Math.ceil(sigma * 3);
  const weights = Array.from({ length: 2 * reach + 1 }, (_, i) =>
    Math.exp(-((i - reach) ** 2) / (2 * sigma ** 2)),
  );
  [1, size].forEach((step) => {
    const next = new Float32Array(size * size);
    grid.forEach((value, index) => {
      if (value === 0) return;
      const place = step === 1 ? index % size : Math.floor(index / size);
      const from = Math.max(-reach, -place);
      const to = Math.min(reach, size - 1 - place);
      for (let k = from; k <= to; k++) {
        next[index + k * step] += value * weights[k + reach];
      }
    });
    grid = next;
  });
  return grid;
}

function drawHeat(ctx, positions, width) {
  const size = Math.round(width / 2);
  const grid = density(positions, size);
  const highest = grid.reduce((max, value) => Math.max(max, value), 0);
  if (highest === 0) return;
  const layer = document.createElement("canvas");
  layer.width = layer.height = size;
  const layerCtx = layer.getContext("2d");
  const image = layerCtx.createImageData(size, size);
  grid.forEach((value, i) => {
    const share = (value / highest) ** 0.6;
    if (share < FAINT) return;
    const place = Math.min(COLORS.length - 1.001, share * (COLORS.length - 1));
    const index = Math.floor(place);
    COLORS[index].forEach((channel, c) => {
      image.data[i * 4 + c] =
        channel + (COLORS[index + 1][c] - channel) * (place - index);
    });
    image.data[i * 4 + 3] = Math.min(235, (share - FAINT) * 620);
  });
  layerCtx.putImageData(image, 0, 0);
  ctx.drawImage(layer, 0, 0, width, width);
}

export function drawHeatmap(canvas, positions) {
  const { width } = canvas;
  const ctx = canvas.getContext("2d");
  const onBoard = (draw) => {
    ctx.save();
    ctx.translate(width / 2, width / 2);
    ctx.scale(width / 2 / RADIUS, width / 2 / RADIUS);
    draw(ctx);
    ctx.restore();
  };
  const draw = () => {
    ctx.clearRect(0, 0, width, width);
    onBoard(drawFace);
    ctx.save();
    ctx.beginPath();
    ctx.arc(width / 2, width / 2, width / 2, 0, 2 * Math.PI);
    ctx.clip();
    drawHeat(ctx, positions, width);
    ctx.restore();
    onBoard(drawLines);
  };
  draw();
  // Die Schrift der Zahlen ist beim ersten Mal vielleicht noch nicht geladen
  if (!document.fonts.check(FONT)) document.fonts.load(FONT).then(draw, () => {});
}
