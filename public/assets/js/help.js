document.addEventListener("DOMContentLoaded", async () => {
  window.lucide?.createIcons();
  try {
    const response = await fetch("/api/public-config", {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return;
    const { supportEmail, publicRegistration, documentUploads } =
      await response.json();
    const registration = document.querySelector("[data-registration-status]");
    if (registration)
      registration.textContent = publicRegistration
        ? "Learners at participating schools may register if their school is listed."
        : "Public registration is currently disabled. Ask your institution for an account.";
    const uploads = document.querySelector("[data-upload-status]");
    if (uploads)
      uploads.textContent = documentUploads
        ? "If your account allows document uploads, follow the checklist and verification requirements."
        : "Self-service uploads are currently disabled. Ask your educator how to provide documents securely.";
    if (!supportEmail) return;
    const address = document.querySelector("[data-support-email]");
    const copy = document.querySelector("[data-support-copy]");
    if (address && copy) {
      address.href = `mailto:${supportEmail}`;
      address.textContent = supportEmail;
      address.hidden = false;
      copy.textContent = "Email Varsity Vault support at ";
      document
        .querySelector("[data-support-fallback]")
        ?.setAttribute("hidden", "");
    }
  } catch {}
});
