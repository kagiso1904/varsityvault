import { api } from "./api.js";
const feedback = document.querySelector("#feedback"),
  start = document.querySelector("#mfa-start"),
  enrolment = document.querySelector("#mfa-enrolment"),
  confirm = document.querySelector("#mfa-confirm"),
  recovery = document.querySelector("#recovery-section"),
  skip = document.querySelector("#mfa-skip"),
  signout = document.querySelector("#mfa-signout"),
  returnLink = document.querySelector("#mfa-return");
let csrf = "";
function clearSetup() {
  document.querySelector("#mfa-secret").textContent = "";
  document.querySelector("#mfa-uri").textContent = "";
  confirm.reset();
  start.reset();
}
function restartSetup() {
  clearSetup();
  enrolment.hidden = true;
  start.hidden = false;
  start.querySelector("input").focus();
}
const request = (path, body) =>
  api(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
    body: JSON.stringify(body),
  });
try {
  const session = await api("/api/me");
  if (session.user?.role !== "admin")
    throw new Error("Administrator role required.");
  csrf = session.csrf;
  start.hidden = false;
  skip.hidden = false;
  signout.hidden = false;
  returnLink.hidden = true;
} catch (error) {
  feedback.textContent =
    "Sign in as an administrator to set up multi-factor authentication.";
  start.hidden = true;
}
start.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  try {
    const result = await request(
      "/api/me/mfa/setup",
      Object.fromEntries(new FormData(start)),
    );
    document.querySelector("#mfa-secret").textContent = result.secret;
    document.querySelector("#mfa-uri").textContent = result.provisioningUri;
    start.reset();
    enrolment.hidden = false;
    start.hidden = true;
    confirm.querySelector("input").focus();
    feedback.textContent =
      "Add the key to your authenticator app, then enter its current code.";
  } catch (error) {
    feedback.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
confirm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  try {
    const result = await request(
      "/api/me/mfa/confirm",
      Object.fromEntries(new FormData(confirm)),
    );
    csrf = result.csrf;
    document.querySelector("#recovery-codes").textContent =
      result.recoveryCodes.join("\n");
    recovery.hidden = false;
    enrolment.hidden = true;
    skip.hidden = true;
    clearSetup();
    feedback.textContent = result.message;
    document.querySelector("#finish-mfa").focus();
  } catch (error) {
    feedback.textContent = error.message;
    if (error.status === 409 || /Start MFA setup again/i.test(error.message))
      restartSetup();
  } finally {
    button.disabled = false;
  }
});
document.querySelector("#mfa-restart").addEventListener("click", () => {
  restartSetup();
  feedback.textContent = "Enter your password again to create a new setup key.";
});
signout.addEventListener("click", async () => {
  signout.disabled = true;
  try {
    await request("/api/auth/logout", {});
  } catch (error) {
    if (error.status !== 401) {
      feedback.textContent = error.message;
      signout.disabled = false;
      return;
    }
  }
  clearSetup();
  document.querySelector("#recovery-codes").textContent = "";
  location.assign("/login.html");
});
document
  .querySelector("#finish-mfa")
  .addEventListener("click", () => location.assign("/admin/overview.html"));
