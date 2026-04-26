const logoutButton = document.getElementById("logoutButton");
const mapList = document.getElementById("mapList");
const createForm = document.getElementById("createForm");
const mapNameInput = document.getElementById("mapName");

const STORAGE_KEY = "mapsitePassword";

function getPassword() {
  return localStorage.getItem(STORAGE_KEY) || "";
}

function clearPassword() {
  localStorage.removeItem(STORAGE_KEY);
}

function ensurePassword() {
  if (!getPassword()) {
    const next = encodeURIComponent(window.location.pathname);
    window.location.href = `/login?next=${next}`;
  }
}

async function apiRequest(path, options = {}) {
  const headers = Object.assign(
    {
      "Content-Type": "application/json",
      "X-Edit-Password": getPassword(),
    },
    options.headers || {}
  );

  const response = await fetch(path, {
    ...options,
    headers,
  });

  if (response.status === 401) {
    clearPassword();
    const next = encodeURIComponent(window.location.pathname);
    window.location.href = `/login?next=${next}`;
    throw new Error("Unauthorized");
  }

  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || "Request failed");
  }

  if (response.status === 204) {
    return null;
  }

  return response.json();
}

async function loadMaps() {
  mapList.innerHTML = "";
  try {
    const maps = await apiRequest("/api/admin/maps");
    if (!maps.length) {
      mapList.innerHTML = "<p class=\"status\">No maps yet.</p>";
      return;
    }

    maps.forEach((map) => {
      const card = document.createElement("div");
      card.className = "map-card";

      const info = document.createElement("div");
      info.innerHTML = `<strong>${map.name}</strong><div class=\"meta\">Updated ${map.updated_at}</div>`;

      const actions = document.createElement("div");
      actions.className = "actions";

      const editLink = document.createElement("a");
      editLink.href = `/editor/${map.id}`;
      editLink.textContent = "Edit";
      editLink.className = "secondary";

      const viewLink = document.createElement("a");
      viewLink.href = `/maps/${map.id}`;
      viewLink.textContent = "View";
      viewLink.className = "secondary";
      viewLink.target = "_blank";

      const copyButton = document.createElement("button");
      copyButton.textContent = "Copy link";
      copyButton.className = "secondary";
      copyButton.addEventListener("click", async () => {
        const url = `${window.location.origin}/maps/${map.id}`;
        await navigator.clipboard.writeText(url);
        copyButton.textContent = "Copied";
        setTimeout(() => (copyButton.textContent = "Copy link"), 1500);
      });

      const deleteButton = document.createElement("button");
      deleteButton.textContent = "Delete";
      deleteButton.className = "secondary";
      deleteButton.addEventListener("click", async () => {
        if (!confirm(`Delete ${map.name}?`)) {
          return;
        }
        await apiRequest(`/api/admin/maps/${map.id}`, { method: "DELETE" });
        loadMaps();
      });

      actions.append(editLink, viewLink, copyButton, deleteButton);
      card.append(info, actions);
      mapList.appendChild(card);
    });
  } catch (error) {
    mapList.innerHTML = `<p class=\"status\">${error.message}</p>`;
  }
}

logoutButton.addEventListener("click", () => {
  clearPassword();
  window.location.href = "/login";
});

createForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = mapNameInput.value.trim() || "Untitled map";
  const data = {
    version: 1,
    settings: {
      gridSize: 1,
      width: 60,
      height: 40,
    },
    objects: [],
  };

  try {
    const result = await apiRequest("/api/admin/maps", {
      method: "POST",
      body: JSON.stringify({ name, data }),
    });
    mapNameInput.value = "";
    loadMaps();
    window.location.href = `/editor/${result.id}`;
  } catch (error) {
    mapList.innerHTML = `<p class="status">${error.message}</p>`;
  }
});
ensurePassword();
loadMaps();
