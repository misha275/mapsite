# Mapsite

Mapsite is a small web app for creating and viewing custom map layouts. It includes an editor with object tools, a public viewer, and an admin workspace protected by a password. The data is stored in a local SQLite database.

## Features

- Admin workspace with map list, create/delete, and public share links.
- Editor with grid snapping, object tools, and save button.
- Public viewer with pan/zoom and legend.
- Objects support naming; labels render at object centers.
- Roads and trails are polylines with user-defined points.
- Coordinate system: cell coordinates and configurable origin.
- Data stored in SQLite under data/mapsite.db.

## Quick Start

1) Install Rust.
2) From the project root, run:

```bash
cargo run
```

3) Open http://127.0.0.1:3000.

The default edit password is `admin`.

## Configuration

Set the password for edit access:

```bash
MAPSITE_PASSWORD=your_password cargo run
```

## Pages

- Login: /login
- Admin: /
- Editor: /editor/:id
- Public map: /maps/:id

## Data Model

Maps are stored as JSON in SQLite with this structure:

```json
{
  "version": 1,
  "settings": {
    "gridSize": 1,
    "width": 60,
    "height": 40,
    "origin": { "x": 0, "y": 0 }
  },
  "objects": []
}
```

### Settings

- `gridSize`: grid step in meters. Always 1.
- `width`, `height`: map size in meters (grid cells).
- `origin`: coordinates of the map center, used for the displayed coordinate system.

### Objects

Each object has a `type` and shape data:

- Polygon objects: `house`, `industrial`, `field`, `forest`, `park`, `water`
  - `points`: array of `{ x, y }`
- Tree: `tree`
  - `center`: `{ x, y }`
  - `radius`
- Roads/Trails: `road`, `highway`, `trail`
  - `points`: polyline array of `{ x, y }`
  - `width`: integer
- Common optional fields:
  - `name`: string rendered at the object center

Legacy maps using `start` + `end` for roads are normalized into `points` automatically.

## Editor Workflow

### Tools

- **Selection**: click an object to edit or drag.
- **Polygons**: click to place points, then use "Finish object" to save.
- **Roads and trails**: click to place points, then use "Finish object" to save.
- **Tree**: click to place a tree at the center of a grid cell.

### Controls

- Pan: middle mouse button drag.
- Zoom: mouse wheel.
- Grid snapping: all points snap to grid borders; trees snap to cell centers.
- Names: set in the "Object name" field; labels appear in the object center.

### Coordinate System

- Hover the map to see both the grid cell and the coordinate value.
- Coordinates are computed relative to the map center plus the `origin` offset.

## Public Viewer

- Read-only map view with pan/zoom.
- Legend for object types.
- Coordinate hover display.

## API Endpoints

All JSON APIs are served by [src/main.rs](src/main.rs):

- `GET /api/maps/:id` Public map data
- `GET /api/admin/maps` List maps (requires password)
- `POST /api/admin/maps` Create map (requires password)
- `GET /api/admin/maps/:id` Fetch map (requires password)
- `PUT /api/admin/maps/:id` Update map (requires password)
- `DELETE /api/admin/maps/:id` Delete map (requires password)

Admin requests must include `X-Edit-Password` header.

## Storage

- SQLite file: data/mapsite.db
- Static assets: [static](static)
- Server entry: [src/main.rs](src/main.rs)

## Troubleshooting

- **Login loop**: verify `MAPSITE_PASSWORD` and clear local storage key `mapsitePassword`.
- **Blank map**: ensure width/height are set and saved.
- **Old road data**: any `start`/`end` road is normalized on load.

## Development Notes

- Front-end files live in [static](static).
- Editor logic: [static/editor.js](static/editor.js)
- Viewer logic: [static/viewer.js](static/viewer.js)
- Styles: [static/styles.css](static/styles.css)
