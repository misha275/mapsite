use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::get,
    Json, Router,
};
use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    env,
    fs,
    net::SocketAddr,
    path::{Path as FsPath, PathBuf},
};
use tower_http::services::ServeDir;

const ADMIN_HTML: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/static/admin.html"));
const EDITOR_HTML: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/static/editor.html"));
const VIEWER_HTML: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/static/viewer.html"));
const LOGIN_HTML: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/static/login.html"));

#[derive(Clone)]
struct AppState {
    db_path: PathBuf,
    edit_password: String,
}

#[derive(Debug, Serialize)]
struct MapSummary {
    id: i64,
    name: String,
    updated_at: String,
}

#[derive(Debug, Serialize)]
struct MapDetail {
    id: i64,
    name: String,
    data: Value,
    updated_at: String,
}

#[derive(Debug, Deserialize)]
struct MapUpsert {
    name: String,
    data: Value,
}

#[tokio::main]
async fn main() {
    let db_path = PathBuf::from("data/mapsite.db");
    if let Some(parent) = db_path.parent() {
        if let Err(err) = fs::create_dir_all(parent) {
            eprintln!("Failed to create data directory: {err}");
            return;
        }
    }

    if let Err(err) = init_db(&db_path) {
        eprintln!("Failed to init database: {err}");
        return;
    }

    let edit_password = env::var("MAPSITE_PASSWORD").unwrap_or_else(|_| "admin".to_string());

    let state = AppState {
        db_path,
        edit_password,
    };

    let app = Router::new()
        .route("/", get(admin_page))
        .route("/login", get(login_page))
        .route("/editor/:id", get(editor_page))
        .route("/maps/:id", get(viewer_page))
        .route("/api/maps/:id", get(get_public_map))
        .route("/api/admin/maps", get(list_maps).post(create_map))
        .route(
            "/api/admin/maps/:id",
            get(get_admin_map).put(update_map).delete(delete_map),
        )
        .nest_service("/static", ServeDir::new("static"))
        .with_state(state);

    let addr: SocketAddr = "127.0.0.1:3000".parse().expect("valid address");
    println!("Map editor running at http://{addr}");

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("bind failed");
    axum::serve(listener, app).await.expect("server failed");
}

fn init_db(db_path: &FsPath) -> Result<(), rusqlite::Error> {
    let conn = Connection::open(db_path)?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS maps (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            data TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );",
    )?;
    Ok(())
}

fn admin_auth(state: &AppState, headers: &HeaderMap) -> Option<Response> {
    if state.edit_password.is_empty() {
        return None;
    }

    let provided = headers
        .get("x-edit-password")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("");

    if provided == state.edit_password {
        None
    } else {
        Some((StatusCode::UNAUTHORIZED, "Invalid password").into_response())
    }
}

async fn admin_page() -> Html<&'static str> {
    Html(ADMIN_HTML)
}

async fn editor_page() -> Html<&'static str> {
    Html(EDITOR_HTML)
}

async fn viewer_page() -> Html<&'static str> {
    Html(VIEWER_HTML)
}

async fn login_page() -> Html<&'static str> {
    Html(LOGIN_HTML)
}

async fn list_maps(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Some(response) = admin_auth(&state, &headers) {
        return response;
    }

    let db_path = state.db_path.clone();
    let result = tokio::task::spawn_blocking(move || -> Result<Vec<MapSummary>, rusqlite::Error> {
        let conn = Connection::open(db_path)?;
        let mut stmt = conn.prepare("SELECT id, name, updated_at FROM maps ORDER BY id DESC")?;
        let rows = stmt.query_map([], |row| {
            Ok(MapSummary {
                id: row.get(0)?,
                name: row.get(1)?,
                updated_at: row.get(2)?,
            })
        })?;

        let mut maps = Vec::new();
        for row in rows {
            maps.push(row?);
        }

        Ok(maps)
    })
    .await;

    match result {
        Ok(Ok(maps)) => Json(maps).into_response(),
        _ => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

async fn create_map(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<MapUpsert>,
) -> Response {
    if let Some(response) = admin_auth(&state, &headers) {
        return response;
    }

    let db_path = state.db_path.clone();
    let now = Utc::now().to_rfc3339();
    let data = match serde_json::to_string(&payload.data) {
        Ok(value) => value,
        Err(_) => return StatusCode::BAD_REQUEST.into_response(),
    };
    let name = payload.name;

    let result = tokio::task::spawn_blocking(move || -> Result<i64, rusqlite::Error> {
        let conn = Connection::open(db_path)?;
        conn.execute(
            "INSERT INTO maps (name, data, updated_at) VALUES (?1, ?2, ?3)",
            params![name, data, now],
        )?;
        Ok(conn.last_insert_rowid())
    })
    .await;

    match result {
        Ok(Ok(id)) => Json(serde_json::json!({ "id": id })).into_response(),
        _ => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

async fn get_admin_map(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Response {
    if let Some(response) = admin_auth(&state, &headers) {
        return response;
    }

    get_map_by_id(state.db_path.clone(), id).await
}

async fn get_public_map(State(state): State<AppState>, Path(id): Path<i64>) -> Response {
    get_map_by_id(state.db_path.clone(), id).await
}

async fn get_map_by_id(db_path: PathBuf, id: i64) -> Response {
    let result = tokio::task::spawn_blocking(move || -> Result<MapDetail, rusqlite::Error> {
        let conn = Connection::open(db_path)?;
        let mut stmt = conn.prepare("SELECT id, name, data, updated_at FROM maps WHERE id = ?1")?;
        let row = stmt.query_row([id], |row| {
            let data_str: String = row.get(2)?;
            let data: Value = serde_json::from_str(&data_str).unwrap_or(Value::Null);
            Ok(MapDetail {
                id: row.get(0)?,
                name: row.get(1)?,
                data,
                updated_at: row.get(3)?,
            })
        });

        row
    })
    .await;

    match result {
        Ok(Ok(map)) => Json(map).into_response(),
        Ok(Err(rusqlite::Error::QueryReturnedNoRows)) => StatusCode::NOT_FOUND.into_response(),
        _ => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

async fn update_map(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(payload): Json<MapUpsert>,
) -> Response {
    if let Some(response) = admin_auth(&state, &headers) {
        return response;
    }

    let db_path = state.db_path.clone();
    let now = Utc::now().to_rfc3339();
    let data = match serde_json::to_string(&payload.data) {
        Ok(value) => value,
        Err(_) => return StatusCode::BAD_REQUEST.into_response(),
    };
    let name = payload.name;

    let result = tokio::task::spawn_blocking(move || -> Result<usize, rusqlite::Error> {
        let conn = Connection::open(db_path)?;
        let updated = conn.execute(
            "UPDATE maps SET name = ?1, data = ?2, updated_at = ?3 WHERE id = ?4",
            params![name, data, now, id],
        )?;
        Ok(updated)
    })
    .await;

    match result {
        Ok(Ok(0)) => StatusCode::NOT_FOUND.into_response(),
        Ok(Ok(_)) => StatusCode::NO_CONTENT.into_response(),
        _ => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

async fn delete_map(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Response {
    if let Some(response) = admin_auth(&state, &headers) {
        return response;
    }

    let db_path = state.db_path.clone();
    let result = tokio::task::spawn_blocking(move || -> Result<usize, rusqlite::Error> {
        let conn = Connection::open(db_path)?;
        let deleted = conn.execute("DELETE FROM maps WHERE id = ?1", params![id])?;
        Ok(deleted)
    })
    .await;

    match result {
        Ok(Ok(0)) => StatusCode::NOT_FOUND.into_response(),
        Ok(Ok(_)) => StatusCode::NO_CONTENT.into_response(),
        _ => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}
