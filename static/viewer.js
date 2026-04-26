const mapTitle = document.getElementById("mapTitle");
const mapStatus = document.getElementById("mapStatus");
const canvas = document.getElementById("mapCanvas");
const ctx = canvas.getContext("2d");
const coordStatus = document.getElementById("coordStatus");

const basePixelsPerMeter = 24;
let zoomLevel = 1;

const colors = {
  house: { fill: "#e5eaee", stroke: "#c7cfd8" },
  industrial: { fill: "#e7c4c9", stroke: "#caa5aa" },
  parking: { fill: "#e5eaee", stroke: "#c7cfd8" },
  field: { fill: "#e7ddc6", stroke: "#d0c4a6" },
  forest: { fill: "#cfe8b8", stroke: "#b2d299" },
  park: { fill: "#c7e4b2", stroke: "#a3cb90" },
  water: { fill: "#c5ddf4", stroke: "#a7c4df" },
  road: { fill: "#c1c9d3", stroke: "#f6f7f8" },
  highway: { fill: "#b0bac7", stroke: "#f2f4f7" },
  trail: { fill: "#c8c1b5", stroke: "#c8c1b5" },
  tree: { fill: "#cfe8b8", stroke: "#cfe8b8" },
};

const mapId = window.location.pathname.split("/").pop();

const roadTypes = new Set(["road", "highway", "trail"]);

let panOffset = { x: 0, y: 0 };
let isPanning = false;
let panStart = null;
let currentMap = null;

function getPixelsPerMeter() {
  return basePixelsPerMeter * zoomLevel;
}

function getMapCenter() {
  const width = currentMap?.settings?.width || 60;
  const height = currentMap?.settings?.height || 40;
  return { x: width / 2, y: height / 2 };
}

function getOrigin() {
  return currentMap?.settings?.origin || { x: 0, y: 0 };
}

function getPolygonCenter(points) {
  if (!points.length) {
    return { x: 0, y: 0 };
  }
  const sum = points.reduce(
    (acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }),
    { x: 0, y: 0 }
  );
  return { x: sum.x / points.length, y: sum.y / points.length };
}

function getPolylineMidpoint(points) {
  if (points.length < 2) {
    return points[0] || { x: 0, y: 0 };
  }
  let total = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  }
  let half = total / 2;
  for (let i = 0; i < points.length - 1; i += 1) {
    const segment = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    if (segment >= half) {
      const t = segment === 0 ? 0 : half / segment;
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * t,
        y: points[i].y + (points[i + 1].y - points[i].y) * t,
      };
    }
    half -= segment;
  }
  return points[points.length - 1];
}

function drawLabel(text, center) {
  if (!text) {
    return;
  }
  const canvasPoint = toCanvas(center);
  ctx.save();
  ctx.font = "600 13px Space Grotesk, Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(35, 36, 38, 0.85)";
  ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
  ctx.lineWidth = 3;
  ctx.strokeText(text, canvasPoint.x, canvasPoint.y);
  ctx.fillText(text, canvasPoint.x, canvasPoint.y);
  ctx.restore();
}

function updateCoordStatus(worldPoint) {
  if (!currentMap) {
    return;
  }
  const width = currentMap.settings?.width || 60;
  const height = currentMap.settings?.height || 40;
  if (worldPoint.x < 0 || worldPoint.y < 0 || worldPoint.x >= width || worldPoint.y >= height) {
    coordStatus.textContent = "Outside map";
    return;
  }
  const cellX = Math.floor(worldPoint.x);
  const cellY = Math.floor(worldPoint.y);
  const center = getMapCenter();
  const origin = getOrigin();
  const coordX = Math.round(cellX - center.x + origin.x);
  const coordY = Math.round(cellY - center.y + origin.y);
  coordStatus.textContent = `Cell ${cellX}, ${cellY} | Coord ${coordX}, ${coordY}`;
}

function toCanvas(point) {
  const ppm = getPixelsPerMeter();
  return {
    x: (point.x + panOffset.x) * ppm,
    y: (point.y + panOffset.y) * ppm,
  };
}

function toWorld(point) {
  const ppm = getPixelsPerMeter();
  return {
    x: point.x / ppm - panOffset.x,
    y: point.y / ppm - panOffset.y,
  };
}

function drawGrid() {
  const width = canvas.width;
  const height = canvas.height;
  const ppm = getPixelsPerMeter();
  ctx.save();
  ctx.strokeStyle = "rgba(27, 26, 24, 0.08)";
  ctx.lineWidth = 1;

  const offsetX = (panOffset.x * ppm) % ppm;
  const offsetY = (panOffset.y * ppm) % ppm;

  for (let x = offsetX; x <= width; x += ppm) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }

  for (let y = offsetY; y <= height; y += ppm) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  ctx.restore();
}

function drawPolygon(points, style) {
  if (!points.length) {
    return;
  }

  ctx.save();
  ctx.beginPath();
  points.forEach((point, index) => {
    const canvasPoint = toCanvas(point);
    if (index === 0) {
      ctx.moveTo(canvasPoint.x, canvasPoint.y);
    } else {
      ctx.lineTo(canvasPoint.x, canvasPoint.y);
    }
  });
  ctx.closePath();
  ctx.fillStyle = style.fill;
  ctx.fill();
  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function normalizeRoadObject(object) {
  if (!object.points && object.start && object.end) {
    object.points = [object.start, object.end];
  }
  if (!object.width) {
    object.width = 3;
  }
  return object.points || [];
}

function drawRoadSegment(start, end, width, type) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (!length) {
    return;
  }

  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  const half = width / 2;

  const corners = [
    { x: start.x + nx * half, y: start.y + ny * half },
    { x: end.x + nx * half, y: end.y + ny * half },
    { x: end.x - nx * half, y: end.y - ny * half },
    { x: start.x - nx * half, y: start.y - ny * half },
  ];

  drawPolygon(corners, colors[type]);
}

function drawRoadPolyline(object) {
  const points = normalizeRoadObject(object);
  if (points.length < 2) {
    return;
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    drawRoadSegment(points[i], points[i + 1], object.width, object.type);
  }
}

function drawTree(object) {
  ctx.save();
  const ppm = getPixelsPerMeter();
  const center = toCanvas(object.center);
  ctx.beginPath();
  ctx.arc(center.x, center.y, object.radius * ppm, 0, Math.PI * 2);
  ctx.fillStyle = colors.tree.fill;
  ctx.fill();
  ctx.restore();
}

function draw(map) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  map.objects.forEach((object) => {
    if (roadTypes.has(object.type)) {
      const points = normalizeRoadObject(object);
      drawRoadPolyline(object);
      drawLabel(object.name, getPolylineMidpoint(points));
    } else if (object.type === "tree") {
      drawTree(object);
      drawLabel(object.name, object.center);
    } else {
      drawPolygon(object.points, colors[object.type]);
      drawLabel(object.name, getPolygonCenter(object.points));
    }
  });
}

canvas.addEventListener("mousedown", (event) => {
  if (event.button !== 1) {
    return;
  }
  isPanning = true;
  panStart = {
    x: event.clientX,
    y: event.clientY,
    origin: { ...panOffset },
  };
  canvas.style.cursor = "grabbing";
  event.preventDefault();
});

canvas.addEventListener("mousemove", (event) => {
  if (!isPanning || !panStart) {
    const rect = canvas.getBoundingClientRect();
    const point = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
    updateCoordStatus(toWorld(point));
    return;
  }
  const ppm = getPixelsPerMeter();
  const dx = (event.clientX - panStart.x) / ppm;
  const dy = (event.clientY - panStart.y) / ppm;
  panOffset = {
    x: panStart.origin.x + dx,
    y: panStart.origin.y + dy,
  };
  if (currentMap) {
    draw(currentMap);
  }
});

canvas.addEventListener(
  "wheel",
  (event) => {
    if (!currentMap) {
      return;
    }
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mouse = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
    const ppmBefore = getPixelsPerMeter();
    const worldBefore = {
      x: mouse.x / ppmBefore - panOffset.x,
      y: mouse.y / ppmBefore - panOffset.y,
    };
    const direction = event.deltaY < 0 ? 1 : -1;
    zoomLevel = Math.min(2.5, Math.max(0.5, zoomLevel + direction * 0.1));
    const ppmAfter = getPixelsPerMeter();
    panOffset = {
      x: mouse.x / ppmAfter - worldBefore.x,
      y: mouse.y / ppmAfter - worldBefore.y,
    };
    canvas.width = (currentMap.settings?.width || 60) * ppmAfter;
    canvas.height = (currentMap.settings?.height || 40) * ppmAfter;
    draw(currentMap);
  },
  { passive: false }
);

canvas.addEventListener("mouseup", () => {
  if (isPanning) {
    isPanning = false;
    canvas.style.cursor = "default";
  }
});

canvas.addEventListener("mouseleave", () => {
  if (isPanning) {
    isPanning = false;
    canvas.style.cursor = "default";
  }
});

canvas.addEventListener("contextmenu", (event) => {
  event.preventDefault();
});

async function loadMap() {
  try {
    const response = await fetch(`/api/maps/${mapId}`);
    if (!response.ok) {
      throw new Error("Failed to load map");
    }
    const payload = await response.json();
    const data = payload.data || {
      settings: { width: 60, height: 40, origin: { x: 0, y: 0 } },
      objects: [],
    };
    data.settings = data.settings || {};
    data.settings.origin = data.settings.origin || { x: 0, y: 0 };
    data.objects = data.objects || [];
    data.objects.forEach((object) => {
      if (roadTypes.has(object.type)) {
        normalizeRoadObject(object);
      }
    });
    currentMap = data;
    mapTitle.textContent = payload.name;
    mapStatus.textContent = "Ready";

    const ppm = getPixelsPerMeter();
    canvas.width = (data.settings?.width || 60) * ppm;
    canvas.height = (data.settings?.height || 40) * ppm;
    draw(data);
  } catch (error) {
    mapStatus.textContent = error.message;
  }
}

loadMap();
