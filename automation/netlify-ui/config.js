/**
 * Edit once, then drag this whole folder to Netlify Drop.
 * Do not put your GitHub PAT here (use the UI — saved in this browser only).
 */
window.REDIRECT_CONFIG = {
  /** Repo that contains .github/workflows (Actions) */
  automationRepo: "airvivu/redirect-automation",
  /** Repo Render builds (landing HTML on GitHub) */
  sourceRepo: "airvivu/redirect-automation",
  /** Branch Render deploys */
  branch: "main",
  /** Git branch used to trigger Actions (usually same as branch) */
  actionsRef: "main",
  buildCommand: "echo Static HTML — no build step",
  publishPath: ".",
  createIntervalMinutes: "10",
  deleteLifetimeMinutes: "15",
  autoEnabled: "false",
};
