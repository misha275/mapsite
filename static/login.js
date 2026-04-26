const form = document.getElementById("loginForm");
const passwordInput = document.getElementById("password");
const loginStatus = document.getElementById("loginStatus");

const STORAGE_KEY = "mapsitePassword";

function getNextPath() {
  const params = new URLSearchParams(window.location.search);
  return params.get("next") || "/";
}

function showStatus(message, isError = false) {
  loginStatus.style.display = "block";
  loginStatus.textContent = message;
  loginStatus.style.background = isError ? "#f8d7da" : "#eef3f0";
  loginStatus.style.color = isError ? "#842029" : "#35554b";
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const value = passwordInput.value.trim();
  if (!value) {
    showStatus("Please enter the password.", true);
    return;
  }
  localStorage.setItem(STORAGE_KEY, value);
  window.location.href = getNextPath();
});
