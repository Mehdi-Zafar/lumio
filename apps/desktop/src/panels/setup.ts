import { el, followSystemTheme } from "./panel-api";

followSystemTheme();

const params = new URLSearchParams(window.location.search);
const unreachable = params.get("reason") === "unreachable";
const failedServer = params.get("server");

const input = el("input", { id: "server", name: "server", type: "text", autocomplete: "off", spellcheck: "false", placeholder: "meet.example.com", "aria-describedby": "hint error" });
const error = el("div", { class: "error", id: "error", role: "alert" });
const submit = el("button", { class: "btn accent", type: "submit" }, "Continue");
const retry = el("button", { class: "btn", type: "button" }, "Try again");
retry.addEventListener("click", () => window.lumioPanel.retry());

const form = el(
  "form",
  { novalidate: "" },
  el("h1", {}, unreachable ? "Can’t reach your server" : "Connect to your Lumio server"),
  el(
    "p",
    { id: "hint" },
    unreachable
      ? `Lumio could not load ${failedServer ?? "the server"}. Check your connection, or choose a different address.`
      : "Enter the address your organisation uses for Lumio.",
  ),
  el("label", { for: "server" }, "Server address"),
  input,
  error,
  el("div", { class: "row" }, ...(unreachable ? [retry] : []), submit),
);

form.addEventListener("submit", (event) => {
  event.preventDefault();
  error.textContent = "";
  submit.disabled = true;
  void window.lumioPanel
    .saveServer(input.value)
    .then((result) => {
      if (!result.ok) {
        error.textContent = result.error ?? "That did not work. Try again.";
        submit.disabled = false;
        input.focus();
      }
      // On success the app restarts with the new server.
    })
    .catch(() => {
      error.textContent = "That did not work. Try again.";
      submit.disabled = false;
    });
});

document.body.append(el("main", { class: "setup" }, form));
void window.lumioPanel.setupInfo().then((info) => {
  if (info?.server && input.value === "") {
    input.value = info.server;
  }
  input.focus();
  input.select();
});
