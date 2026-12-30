/**
 * Edit controllerUrl after you deploy redirect-controller on Render.
 * ADMIN_TOKEN goes in the UI only (browser localStorage).
 */
window.REDIRECT_CONFIG = {
  /** HTTPS URL of your redirect-controller web service (no trailing slash) */
  controllerUrl: "https://redirect-automation.onrender.com",
  /** GitHub repo Render builds for ephemeral static sites (owner/name) */
  sourceRepo: "airvivu/redirect-automation",
  branch: "main",
  buildCommand: "echo Static HTML — no build step",
  publishPath: ".",
  createIntervalMinutes: "5",
  deleteLifetimeMinutes: "10",
  autoEnabled: "false",
};
