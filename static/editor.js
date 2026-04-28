const mapTitle = document.getElementById("mapTitle");
const mapStatus = document.getElementById("mapStatus");
const mapNameInput = document.getElementById("mapName");
const mapWidthInput = document.getElementById("mapWidth");
const mapHeightInput = document.getElementById("mapHeight");
const originXInput = document.getElementById("originX");
const originYInput = document.getElementById("originY");
const resizeButton = document.getElementById("resizeButton");
const saveButton = document.getElementById("saveButton");
const viewLink = document.getElementById("viewLink");
const toolList = document.getElementById("toolList");
const toolStatus = document.getElementById("toolStatus");
const roadWidthInput = document.getElementById("roadWidth");
const treeRadiusInput = document.getElementById("treeRadius");
const objectNameInput = document.getElementById("objectName");
const deleteObjectButton = document.getElementById("deleteObject");
const clearToolButton = document.getElementById("clearTool");
const finishObjectButton = document.getElementById("finishObject");
const finishStatus = document.getElementById("finishStatus");
const coordStatus = document.getElementById("coordStatus");
const zoomIndicator = document.getElementById("zoomIndicator");
const centerMapButton = document.getElementById("centerMap");
const canvas = document.getElementById("mapCanvas");
const ctx = canvas.getContext("2d");
const canvasWrap = canvas.parentElement;

const STORAGE_KEY = "mapsitePassword";
const basePixelsPerMeter = 24;
let zoomLevel = 1;
const MAP_SIZE = 5000;

const colors = {
  house: { fill: "#e5eaee", stroke: "#c7cfd8" },
  industrial: { fill: "#e7c4c9", stroke: "#caa5aa" },
  parking: { fill: "#e5eaee", stroke: "#c7cfd8" },
  field: { fill: "#efe2c8", stroke: "#d7c6a8" },
  forest: { fill: "#cfe8b8", stroke: "#b2d299" },
  park: { fill: "#c7e4b2", stroke: "#a3cb90" },
  water: { fill: "#c5ddf4", stroke: "#a7c4df" },
  road: { fill: "#c1c9d3", stroke: "#f6f7f8" },
  highway: { fill: "#f5b67e", stroke: "#e28f3f" },
  trail: { fill: "#c8c1b5", stroke: "#c8c1b5" },
  tree: { fill: "#cfe8b8", stroke: "#cfe8b8" },
};

const mapId = window.location.pathname.split("/").pop();
viewLink.href = `/maps/${mapId}`;

let mapData = null;
let currentTool = "select";
let drawingPoints = [];
let roadStart = null;
let roadEnd = null;
let roadPreviewEnd = null;
let roadPreviewStart = null;
let selectedIndex = null;
let dragState = null;
let isPanning = false;
let panStart = null;
let panOffset = { x: 0, y: 0 };
let savedFlash = false;
let savedFlashTimer = null;
let draftName = "";
let roadAxis = null;

const roadTypes = new Set(["road", "highway", "trail"]);

const polygonTypes = new Set([
  "house",
  "industrial",
  "field",
  "forest",
  "park",
  "water",
]);

function getRoadWidth() {
  const value = Number(roadWidthInput.value || 3);
  const width = Math.max(1, Math.round(value));
  roadWidthInput.value = String(width);
  return width;
}

function getRoadAxis(start, end) {
  const dx = Math.abs(end.x - start.x);
  const dy = Math.abs(end.y - start.y);
  return dx >= dy ? "h" : "v";
}

function snapRoadCorner(point, axis) {
  if (axis === "h") {
    return { x: Math.floor(point.x), y: Math.floor(point.y) };
  }
  return { x: Math.floor(point.x), y: Math.ceil(point.y) };
}

function snapRoadStart(point) {
  return { x: point.x, y: point.y };
}

function snapRoadEnd(start, point) {
  const axis = getRoadAxis(start, point);
  if (axis === "h") {
    return {
      start: snapRoadCorner(start, "h"),
      end: { x: Math.floor(point.x), y: Math.floor(start.y) },
      axis,
    };
  }
  return {
    start: snapRoadCorner(start, "v"),
    end: { x: Math.floor(start.x), y: Math.ceil(point.y) },
    axis,
  };
}

function getObjectName() {
  const value = objectNameInput.value.trim();
  draftName = value;
  return value;
}

function getPassword() {
  return localStorage.getItem(STORAGE_KEY) || "";
}

function getPixelsPerMeter() {
  return basePixelsPerMeter * zoomLevel;
}

function updateZoomIndicator() {
  if (zoomIndicator) {
    zoomIndicator.textContent = `${Math.round(zoomLevel * 100)}%`;
  }
}

function getMapCenter() {
  const width = Number(mapWidthInput.value || 60);
  const height = Number(mapHeightInput.value || 40);
  return { x: width / 2, y: height / 2 };
}

function getOrigin() {
  return mapData?.settings?.origin || { x: 0, y: 0 };
}

function updateOriginFromInputs() {
  if (!mapData) {
    return;
  }
  const x = Number(originXInput.value || 0);
  const y = Number(originYInput.value || 0);
  mapData.settings = mapData.settings || {};
  mapData.settings.origin = { x, y };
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
  if (!mapData) {
    return;
  }
  const width = Number(mapWidthInput.value || 60);
  const height = Number(mapHeightInput.value || 40);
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

function ensurePassword() {
  if (!getPassword()) {
    const next = encodeURIComponent(window.location.pathname);
    window.location.href = `/login?next=${next}`;
  }
}

function applyFixedMapSize() {
  mapWidthInput.value = MAP_SIZE;
  mapHeightInput.value = MAP_SIZE;
  mapWidthInput.disabled = true;
  mapHeightInput.disabled = true;
  resizeButton.disabled = true;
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

function snapPoint(point) {
  return {
    x: Math.round(point.x),
    y: Math.round(point.y),
  };
}

function snapTreeCenter(point) {
  return {
    x: Math.floor(point.x) + 0.5,
    y: Math.floor(point.y) + 0.5,
  };
}

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  const point = {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
  return toWorld(point);
}

function canvasPixelPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function setTool(tool) {
  currentTool = tool;
  toolStatus.textContent = `Active tool: ${tool}`;
  toolList.querySelectorAll("button").forEach((button) => {
    button.classList.toggle("active", button.dataset.tool === tool);
  });
  if (tool !== "select") {
    selectedIndex = null;
    objectNameInput.value = draftName;
  }
}

function resizeCanvas() {
  const rect = canvasWrap.getBoundingClientRect();
  canvas.width = Math.max(1, Math.floor(rect.width));
  canvas.height = Math.max(1, Math.floor(rect.height));
  clampPanOffset();
  draw();
}

function clampPanOffset() {
  const ppm = getPixelsPerMeter();
  const viewWidth = canvas.width / ppm;
  const viewHeight = canvas.height / ppm;
  const minX = Math.min(0, viewWidth - MAP_SIZE);
  const minY = Math.min(0, viewHeight - MAP_SIZE);
  panOffset.x = Math.min(0, Math.max(minX, panOffset.x));
  panOffset.y = Math.min(0, Math.max(minY, panOffset.y));
}

function centerMap() {
  const ppm = getPixelsPerMeter();
  const viewWidth = canvas.width / ppm;
  const viewHeight = canvas.height / ppm;
  panOffset = {
    x: (viewWidth - MAP_SIZE) / 2,
    y: (viewHeight - MAP_SIZE) / 2,
  };
  clampPanOffset();
  draw();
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

function drawPolygon(points, style, highlight = false) {
  if (!points.length) {
    return;
  }

  ctx.save();
  if (highlight) {
    ctx.shadowColor = "rgba(46, 92, 128, 0.35)";
    ctx.shadowBlur = 18;
  }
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
  ctx.strokeStyle = highlight ? "rgba(46, 92, 128, 0.8)" : style.stroke;
  ctx.lineWidth = highlight ? 3 : 2;
  ctx.stroke();
  ctx.restore();
}

function normalizeRoadObject(object) {
  if (object.points && object.points.length >= 2) {
    object.start = object.points[0];
    object.end = object.points[object.points.length - 1];
    delete object.points;
  }
  if (!object.width) {
    object.width = getRoadWidth();
  }
  if (object.start && object.end && object.anchor !== "corner") {
    const axis = getRoadAxis(object.start, object.end);
    const offset = object.width / 2;
    if (axis === "h") {
      object.start = { x: object.start.x, y: object.start.y - offset };
      object.end = { x: object.end.x, y: object.end.y - offset };
    } else {
      object.start = { x: object.start.x - offset, y: object.start.y };
      object.end = { x: object.end.x - offset, y: object.end.y };
    }
    object.anchor = "corner";
  }
}

function getRoadBounds(start, end, width) {
  const axis = getRoadAxis(start, end);
  if (axis === "h") {
    const minX = Math.min(start.x, end.x);
    const maxX = Math.max(start.x, end.x);
    const minY = Math.min(start.y, end.y);
    return { minX, maxX, minY, maxY: minY + width, axis };
  }
  const minY = Math.min(start.y, end.y);
  const maxY = Math.max(start.y, end.y);
  const minX = Math.min(start.x, end.x);
  return { minX, maxX: minX + width, minY, maxY, axis };
}

function drawRoadSegment(start, end, width, type, highlight = false) {
  const bounds = getRoadBounds(start, end, width);
  if (bounds.minX === bounds.maxX || bounds.minY === bounds.maxY) {
    return;
  }

  const corners = [
    { x: bounds.minX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.maxY },
    { x: bounds.minX, y: bounds.maxY },
  ];

  const style = highlight ? colors[type] : { ...colors[type], stroke: colors[type].fill };
  drawPolygon(corners, style, highlight);

  if (highlight) {
    const ppm = getPixelsPerMeter();
    const center = {
      x: (bounds.minX + bounds.maxX) / 2,
      y: (bounds.minY + bounds.maxY) / 2,
    };
    const lineStart = bounds.axis === "h" ? { x: bounds.minX, y: center.y } : { x: center.x, y: bounds.minY };
    const lineEnd = bounds.axis === "h" ? { x: bounds.maxX, y: center.y } : { x: center.x, y: bounds.maxY };
    const canvasStart = toCanvas(lineStart);
    const canvasEnd = toCanvas(lineEnd);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(canvasStart.x, canvasStart.y);
    ctx.lineTo(canvasEnd.x, canvasEnd.y);
    ctx.strokeStyle = "rgba(255, 214, 0, 0.95)";
    ctx.lineWidth = Math.max(4, width * ppm * 0.25);
    ctx.lineCap = "round";
    ctx.shadowColor = "rgba(255, 214, 0, 0.4)";
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.restore();
  }
}

function drawTree(object, highlight = false) {
  ctx.save();
  const ppm = getPixelsPerMeter();
  const center = toCanvas(object.center);
  ctx.beginPath();
  ctx.arc(center.x, center.y, object.radius * ppm, 0, Math.PI * 2);
  ctx.fillStyle = colors.tree.fill;
  ctx.fill();
  if (highlight) {
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(46, 92, 128, 0.8)";
    ctx.shadowColor = "rgba(46, 92, 128, 0.35)";
    ctx.shadowBlur = 18;
    ctx.stroke();
  }
  ctx.restore();
}

function drawHandles(points) {
  ctx.save();
  ctx.fillStyle = "rgba(46, 92, 128, 0.85)";
  points.forEach((point) => {
    const canvasPoint = toCanvas(point);
    ctx.fillRect(canvasPoint.x - 4, canvasPoint.y - 4, 8, 8);
  });
  ctx.restore();
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  if (!mapData) {
    return;
  }

  mapData.objects.forEach((object, index) => {
    const isSelected = index === selectedIndex;
    if (roadTypes.has(object.type)) {
      normalizeRoadObject(object);
      drawRoadSegment(object.start, object.end, object.width, object.type, false);
      if (!isSelected) {
        const bounds = getRoadBounds(object.start, object.end, object.width);
        drawLabel(object.name, { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 });
      }
    } else if (object.type === "tree") {
      drawTree(object, false);
      if (!isSelected) {
        drawLabel(object.name, object.center);
      }
    } else {
      drawPolygon(object.points, colors[object.type], false);
      if (!isSelected) {
        drawLabel(object.name, getPolygonCenter(object.points));
      }
    }
  });

  if (selectedIndex !== null && mapData.objects[selectedIndex]) {
    const object = mapData.objects[selectedIndex];
    if (roadTypes.has(object.type)) {
      normalizeRoadObject(object);
      drawRoadSegment(object.start, object.end, object.width, object.type, true);
      drawHandles([object.start, object.end]);
      const bounds = getRoadBounds(object.start, object.end, object.width);
      drawLabel(object.name, { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 });
    } else if (object.type === "tree") {
      drawTree(object, true);
      drawLabel(object.name, object.center);
    } else {
      drawPolygon(object.points, colors[object.type], true);
      drawHandles(object.points);
      drawLabel(object.name, getPolygonCenter(object.points));
    }
  }

  if (drawingPoints.length) {
    drawPolygon(drawingPoints, colors[currentTool]);
  }

  if (roadStart && roadPreviewStart && roadPreviewEnd) {
    drawRoadSegment(roadPreviewStart, roadPreviewEnd, getRoadWidth(), currentTool, true);
    drawHandles([roadPreviewStart, roadPreviewEnd]);
  }
}

function hitTest(point) {
  if (!mapData) {
    return null;
  }

  for (let i = mapData.objects.length - 1; i >= 0; i -= 1) {
    const object = mapData.objects[i];
    if (object.type === "tree") {
      const dx = point.x - object.center.x;
      const dy = point.y - object.center.y;
      if (Math.hypot(dx, dy) <= object.radius) {
        return i;
      }
    } else if (roadTypes.has(object.type)) {
      normalizeRoadObject(object);
      const bounds = getRoadBounds(object.start, object.end, object.width);
      if (
        point.x >= bounds.minX &&
        point.x <= bounds.maxX &&
        point.y >= bounds.minY &&
        point.y <= bounds.maxY
      ) {
        return i;
      }
    } else if (pointInPolygon(point, object.points)) {
      return i;
    }
  }

  return null;
}

function pointInPolygon(point, vertices) {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const xi = vertices[i].x;
    const yi = vertices[i].y;
    const xj = vertices[j].x;
    const yj = vertices[j].y;

    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi + 0.00001) + xi;
    if (intersect) {
      inside = !inside;
    }
  }
  return inside;
}

function distanceToSegment(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    return Math.hypot(point.x - start.x, point.y - start.y);
  }
  let t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t));
  const proj = { x: start.x + t * dx, y: start.y + t * dy };
  return Math.hypot(point.x - proj.x, point.y - proj.y);
}

function findHandle(point, object) {
  const handleRadius = 0.35;
  if (roadTypes.has(object.type)) {
    normalizeRoadObject(object);
    if (Math.hypot(point.x - object.start.x, point.y - object.start.y) <= handleRadius) {
      return { type: "road", index: 0 };
    }
    if (Math.hypot(point.x - object.end.x, point.y - object.end.y) <= handleRadius) {
      return { type: "road", index: 1 };
    }
  }
  if (object.type === "tree") {
    return null;
  }
  for (let i = 0; i < object.points.length; i += 1) {
    const vertex = object.points[i];
    if (Math.hypot(point.x - vertex.x, point.y - vertex.y) <= handleRadius) {
      return { type: "point", index: i };
    }
  }
  return null;
}

function startDrag(point) {
  if (selectedIndex === null) {
    return;
  }
  const object = mapData.objects[selectedIndex];
  const handle = findHandle(point, object);
  if (handle) {
    dragState = { mode: "handle", handle };
    return;
  }
  dragState = { mode: "move", origin: point, snapshot: JSON.parse(JSON.stringify(object)) };
}

function updateDrag(point) {
  if (!dragState || selectedIndex === null) {
    return;
  }
  const object = mapData.objects[selectedIndex];

  if (dragState.mode === "handle") {
    if (roadTypes.has(object.type)) {
      normalizeRoadObject(object);
      const width = object.width || getRoadWidth();
      const start = dragState.handle.index === 0 ? point : object.start;
      const end = dragState.handle.index === 0 ? object.end : point;
      const aligned = snapRoadEnd(start, end);
      object.start = aligned.start;
      object.end = aligned.end;
    } else if (object.type !== "tree") {
      const snapped = snapPoint(point);
      object.points[dragState.handle.index] = snapped;
    }
    draw();
    return;
  }

  if (dragState.mode === "move") {
    const dx = point.x - dragState.origin.x;
    const dy = point.y - dragState.origin.y;
    if (object.type === "tree") {
      object.center = snapTreeCenter({
        x: dragState.snapshot.center.x + dx,
        y: dragState.snapshot.center.y + dy,
      });
    } else if (roadTypes.has(object.type)) {
      normalizeRoadObject(dragState.snapshot);
      const width = dragState.snapshot.width || getRoadWidth();
      const start = { x: dragState.snapshot.start.x + dx, y: dragState.snapshot.start.y + dy };
      const end = { x: dragState.snapshot.end.x + dx, y: dragState.snapshot.end.y + dy };
      const aligned = snapRoadEnd(start, end);
      object.start = aligned.start;
      object.end = aligned.end;
    } else {
      object.points = dragState.snapshot.points.map((vertex) =>
        snapPoint({ x: vertex.x + dx, y: vertex.y + dy })
      );
    }
    draw();
  }
}

function stopDrag() {
  dragState = null;
}

function clearDrawing() {
  drawingPoints = [];
  roadStart = null;
  roadEnd = null;
  roadPreviewEnd = null;
  roadPreviewStart = null;
  savedFlash = false;
  setFinishState();
  draw();
}

function setFinishState() {
  const hasPolygon = polygonTypes.has(currentTool) && drawingPoints.length >= 3;
  const hasRoad = roadTypes.has(currentTool) && roadStart && roadEnd;
  const hasDraft = drawingPoints.length > 0 || roadStart;
  const isPolygonTool = polygonTypes.has(currentTool);
  const isRoadTool = roadTypes.has(currentTool);

  finishObjectButton.disabled = !(hasPolygon || hasRoad);
  finishObjectButton.classList.remove("pending", "ready");
  if (savedFlash) {
    finishObjectButton.classList.add("ready");
    finishStatus.textContent = "Object saved.";
    return;
  }
  if (isRoadTool && roadStart && !roadEnd) {
    finishStatus.textContent = "Pick the road end point.";
    return;
  }
  if (hasDraft) {
    finishObjectButton.classList.add("pending");
    finishStatus.textContent = "Object not saved.";
  } else {
    finishStatus.textContent = "No unsaved object.";
  }
}

function finalizeObject() {
  if (!mapData) {
    return;
  }
  if (polygonTypes.has(currentTool)) {
    if (drawingPoints.length >= 3) {
      mapData.objects.push({
        type: currentTool,
        points: drawingPoints,
        name: getObjectName(),
      });
      drawingPoints = [];
      showSavedFlash();
      draw();
    }
    setFinishState();
    return;
  }
  if (roadTypes.has(currentTool) && roadStart && roadEnd) {
    mapData.objects.push({
      type: currentTool,
      start: roadPreviewStart || roadStart,
      end: roadPreviewEnd || roadEnd,
      width: getRoadWidth(),
      name: getObjectName(),
      anchor: "corner",
    });
    roadStart = null;
    roadEnd = null;
    roadPreviewEnd = null;
    roadPreviewStart = null;
    showSavedFlash();
    draw();
    setFinishState();
  }
}

function showSavedFlash() {
  savedFlash = true;
  if (savedFlashTimer) {
    clearTimeout(savedFlashTimer);
  }
  savedFlashTimer = setTimeout(() => {
    savedFlash = false;
    setFinishState();
  }, 1200);
}

async function loadMap() {
  try {
    const response = await fetch(`/api/maps/${mapId}`);
    if (!response.ok) {
      throw new Error("Failed to load map");
    }
    const payload = await response.json();
    mapData = payload.data || {
      version: 1,
      settings: { gridSize: 1, width: MAP_SIZE, height: MAP_SIZE, origin: { x: 0, y: 0 } },
      objects: [],
    };
    mapData.objects = mapData.objects || [];
    mapData.objects.forEach((object) => {
      if (roadTypes.has(object.type)) {
        normalizeRoadObject(object);
        if (object.start && object.end) {
          const width = object.width || getRoadWidth();
          const aligned = snapRoadEnd(object.start, object.end);
          object.start = aligned.start;
          object.end = aligned.end;
        }
      }
    });
    mapTitle.textContent = payload.name;
    mapNameInput.value = payload.name;
    mapData.settings = mapData.settings || {};
    mapData.settings.width = MAP_SIZE;
    mapData.settings.height = MAP_SIZE;
    applyFixedMapSize();
    mapData.settings.origin = mapData.settings.origin || { x: 0, y: 0 };
    originXInput.value = mapData.settings.origin.x;
    originYInput.value = mapData.settings.origin.y;
    resizeCanvas();
    mapStatus.textContent = "Ready";
    draw();
  } catch (error) {
    mapStatus.textContent = error.message;
  }
}

async function saveMap() {
  if (!mapData) {
    return;
  }
  updateOriginFromInputs();
  mapStatus.textContent = "Saving...";
  const name = mapNameInput.value.trim() || "Untitled map";
  const data = {
    version: 1,
    settings: {
      gridSize: 1,
      width: MAP_SIZE,
      height: MAP_SIZE,
      origin: getOrigin(),
    },
    objects: mapData.objects,
  };

  try {
    const response = await fetch(`/api/admin/maps/${mapId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "X-Edit-Password": getPassword(),
      },
      body: JSON.stringify({ name, data }),
    });
    if (!response.ok) {
      if (response.status === 401) {
        const next = encodeURIComponent(window.location.pathname);
        window.location.href = `/login?next=${next}`;
        return;
      }
      throw new Error("Save failed. Check password.");
    }
    mapTitle.textContent = name;
    mapStatus.textContent = "Saved";
  } catch (error) {
    mapStatus.textContent = error.message;
  }
}

canvas.addEventListener("mousedown", (event) => {
  if (event.button === 1) {
    isPanning = true;
    panStart = {
      x: event.clientX,
      y: event.clientY,
      origin: { ...panOffset },
    };
    canvas.style.cursor = "grabbing";
    event.preventDefault();
    return;
  }
  if (event.button !== 0) {
    return;
  }
  if (!mapData) {
    return;
  }
  const point = canvasPoint(event);

  if (currentTool === "select") {
    const hitIndex = hitTest(point);
    selectedIndex = hitIndex;
    if (selectedIndex !== null) {
      const object = mapData.objects[selectedIndex];
      if (roadTypes.has(object.type)) {
        object.width = object.width || getRoadWidth();
        roadWidthInput.value = object.width;
        normalizeRoadObject(object);
      }
      if (object.type === "tree") {
        treeRadiusInput.value = object.radius;
      }
      objectNameInput.value = object.name || "";
      startDrag(point);
    } else {
      objectNameInput.value = draftName;
    }
    draw();
    return;
  }

  selectedIndex = null;
  objectNameInput.value = draftName;

  if (currentTool === "tree") {
    const center = snapTreeCenter(point);
    mapData.objects.push({
      type: "tree",
      center,
      radius: Number(treeRadiusInput.value || 1),
      name: getObjectName(),
    });
    draw();
    return;
  }

  if (roadTypes.has(currentTool)) {
    if (!roadStart) {
      roadStart = snapRoadStart(point);
      roadPreviewStart = snapRoadCorner(point, "h");
      roadPreviewEnd = roadPreviewStart;
    } else if (!roadEnd) {
      const snapped = snapRoadEnd(roadStart, point);
      roadEnd = snapped.end;
      roadAxis = snapped.axis;
      roadPreviewStart = snapped.start;
      roadPreviewEnd = roadEnd;
      mapData.objects.push({
        type: currentTool,
        start: snapped.start,
        end: roadEnd,
        width: getRoadWidth(),
        name: getObjectName(),
        anchor: "corner",
      });
      roadStart = null;
      roadEnd = null;
      roadPreviewEnd = null;
      roadPreviewStart = null;
      roadAxis = null;
      showSavedFlash();
    }
    draw();
    setFinishState();
    return;
  }

  if (polygonTypes.has(currentTool)) {
    const snapped = snapPoint(point);
    drawingPoints.push(snapped);
    draw();
    setFinishState();
  }
});

canvas.addEventListener("mousemove", (event) => {
  if (isPanning && panStart) {
    const ppm = getPixelsPerMeter();
    const dx = (event.clientX - panStart.x) / ppm;
    const dy = (event.clientY - panStart.y) / ppm;
    panOffset = {
      x: panStart.origin.x + dx,
      y: panStart.origin.y + dy,
    };
    clampPanOffset();
    draw();
    return;
  }
  const point = canvasPoint(event);
  if (dragState) {
    updateDrag(point);
    updateCoordStatus(point);
    return;
  }

  if (roadTypes.has(currentTool) && roadStart && !roadEnd) {
    const snapped = snapRoadEnd(roadStart, point);
    roadPreviewStart = snapped.start;
    roadPreviewEnd = snapped.end;
    roadAxis = snapped.axis;
    draw();
    setFinishState();
  }
  updateCoordStatus(point);
});

canvas.addEventListener(
  "wheel",
  (event) => {
    if (!mapData) {
      return;
    }
    event.preventDefault();
    const mouse = canvasPixelPoint(event);
    const worldBefore = toWorld(mouse);
    const direction = event.deltaY < 0 ? 1 : -1;
    zoomLevel = clamp(zoomLevel + direction * 0.1, 0.5, 2.5);
    const ppm = getPixelsPerMeter();
    panOffset = {
      x: mouse.x / ppm - worldBefore.x,
      y: mouse.y / ppm - worldBefore.y,
    };
    clampPanOffset();
    updateZoomIndicator();
    draw();
  },
  { passive: false }
);

canvas.addEventListener("mouseup", () => {
  if (isPanning) {
    isPanning = false;
    canvas.style.cursor = "default";
  }
  stopDrag();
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

roadWidthInput.addEventListener("change", () => {
  if (selectedIndex !== null) {
    const object = mapData.objects[selectedIndex];
    if (roadTypes.has(object.type)) {
      object.width = getRoadWidth();
      draw();
    }
  }
});

treeRadiusInput.addEventListener("change", () => {
  if (selectedIndex !== null) {
    const object = mapData.objects[selectedIndex];
    if (object.type === "tree") {
      object.radius = Number(treeRadiusInput.value || 1);
      draw();
    }
  }
});

objectNameInput.addEventListener("input", () => {
  const value = objectNameInput.value.trim();
  if (selectedIndex !== null && mapData) {
    mapData.objects[selectedIndex].name = value;
    draw();
  } else {
    draftName = value;
  }
});

deleteObjectButton.addEventListener("click", () => {
  if (selectedIndex === null || !mapData) {
    return;
  }
  mapData.objects.splice(selectedIndex, 1);
  selectedIndex = null;
  objectNameInput.value = draftName;
  draw();
});

clearToolButton.addEventListener("click", () => {
  clearDrawing();
});

finishObjectButton.addEventListener("click", () => {
  finalizeObject();
});

resizeButton.addEventListener("click", () => {
  resizeCanvas();
});

originXInput.addEventListener("change", () => {
  updateOriginFromInputs();
  draw();
});

originYInput.addEventListener("change", () => {
  updateOriginFromInputs();
  draw();
});

saveButton.addEventListener("click", () => {
  saveMap();
});

centerMapButton.addEventListener("click", () => {
  centerMap();
});

toolList.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) {
    return;
  }
  setTool(button.dataset.tool);
  clearDrawing();
  setFinishState();
});

ensurePassword();
loadMap();
setTool("select");
setFinishState();
updateZoomIndicator();
centerMap();
window.addEventListener("resize", () => {
  resizeCanvas();
});
