/* Redirect control — GitHub Actions + registry (loaded by index.html) */
(function () {
  const CFG = window.REDIRECT_CONFIG || {};
  const mins = [10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60];
  const LS = { pat: "redirect_pat", overrides: "redirect_overrides_v1" };
  const WORKFLOW_ROTATE = "redirect-rotate-once.yml";
  const WORKFLOW_DELETE = "redirect-delete-render-site.yml";
  const WORKFLOW_SCHEDULE = "redirect-save-schedule.yml";
  const REGISTRY_PATH = "automation/sites-registry.json";
  const SCHEDULE_PATH = "automation/schedule.json";

  let pollTimer = null;
  let workflowIds = {};
  /** Latest schedule.json from GitHub (source of truth for Auto on/off). */
  let remoteSchedule = null;

  const createEvery = document.getElementById("createEvery");
  const deleteAfter = document.getElementById("deleteAfter");
  mins.forEach((m) => {
    createEvery.append(new Option(`${m} min`, String(m)));
    deleteAfter.append(new Option(`${m} min`, String(m)));
  });

  function overrides() {
    try {
      return JSON.parse(localStorage.getItem(LS.overrides) || "{}");
    } catch {
      return {};
    }
  }

  function val(key, fallback) {
    if (remoteSchedule) {
      const s = remoteSchedule;
      const map = {
        autoEnabled: s.enabled === true ? "true" : s.enabled === false ? "false" : null,
        createIntervalMinutes: s.create_interval_minutes,
        deleteLifetimeMinutes: s.delete_lifetime_minutes,
        branch: s.branch,
        buildCommand: s.build_command,
        publishPath: s.publish_path,
        sourceRepo: s.github_repo,
      };
      if (map[key] != null && String(map[key]).trim() !== "") return String(map[key]).trim();
    }
    const o = overrides();
    if (o[key] != null && String(o[key]).trim() !== "") return String(o[key]).trim();
    if (CFG[key] != null && String(CFG[key]).trim() !== "") return String(CFG[key]).trim();
    return fallback;
  }

  function repoParts() {
    const repo = readForm().automationRepo;
    if (!repo.includes("/")) throw new Error("Set automationRepo in config.js");
    const [owner, name] = repo.split("/");
    return { owner, name, full: repo };
  }

  function applyToForm() {
    document.getElementById("automationRepo").value = val("automationRepo", "");
    document.getElementById("ghRepo").value = val("sourceRepo", val("automationRepo", ""));
    document.getElementById("branch").value = val("branch", "main");
    document.getElementById("build").value = val("buildCommand", "echo Static HTML — no build step");
    document.getElementById("publish").value = val("publishPath", ".");
    createEvery.value = val("createIntervalMinutes", "15");
    deleteAfter.value = val("deleteLifetimeMinutes", "15");
    document.getElementById("enabled").value = val("autoEnabled", "false");

    const pills = document.getElementById("configPills");
    pills.innerHTML = "";
    const add = (k, v) => {
      if (!v) return;
      const s = document.createElement("span");
      s.className = "pill";
      s.innerHTML = `<strong>${k}</strong> ${escapeHtml(v)}`;
      pills.appendChild(s);
    };
    add("Actions", val("automationRepo", ""));
    add("Render", document.getElementById("ghRepo").value);
    add("Publish", val("publishPath", "."));
    if (remoteSchedule) {
      add("Auto", remoteSchedule.enabled ? "ON" : "OFF");
      if (remoteSchedule.enabled && remoteSchedule.next_create_at) {
        add("Next", formatTime(remoteSchedule.next_create_at));
      }
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  }

  function setStatus(msg, kind) {
    const el = document.getElementById("status");
    el.textContent = msg;
    el.className = "status show " + (kind || "info");
  }

  function setLive(state, title, detail) {
    const card = document.getElementById("liveCard");
    const dot = document.getElementById("liveDot");
    const t = document.getElementById("liveTitle");
    const d = document.getElementById("liveDetail");
    card.hidden = false;
    dot.className = "live-dot " + (state || "idle");
    t.textContent = title || "Idle";
    d.textContent = detail || "";
  }

  function refreshAuthUi() {
    const has = !!localStorage.getItem(LS.pat);
    document.getElementById("authOk").hidden = !has;
    if (has) document.getElementById("pat").placeholder = "•••••••• (saved)";
  }

  function token() {
    const t = document.getElementById("pat").value.trim() || localStorage.getItem(LS.pat) || "";
    if (!t) throw new Error("Save a GitHub PAT first (Actions + Contents read/write).");
    return t;
  }

  function readForm() {
    return {
      automationRepo: document.getElementById("automationRepo").value.trim(),
      sourceRepo: document.getElementById("ghRepo").value.trim(),
      branch: document.getElementById("branch").value.trim(),
      buildCommand: document.getElementById("build").value.trim(),
      publishPath: document.getElementById("publish").value.trim(),
    };
  }

  async function ghFetch(path, opts = {}) {
    const { owner, name } = repoParts();
    const url = path.startsWith("http") ? path : `https://api.github.com/repos/${owner}/${name}${path}`;
    const res = await fetch(url, {
      ...opts,
      headers: {
        Authorization: "Bearer " + token(),
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(opts.headers || {}),
      },
    });
    if (!res.ok) throw new Error(await res.text());
    if (res.status === 204) return null;
    return res.json();
  }

  async function getWorkflowId(filename) {
    if (workflowIds[filename]) return workflowIds[filename];
    const data = await ghFetch(`/actions/workflows/${filename}`);
    workflowIds[filename] = data.id;
    return data.id;
  }

  async function dispatch(workflowFile, inputs) {
    const ref = val("actionsRef", "main");
    await ghFetch(`/actions/workflows/${workflowFile}/dispatches`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref, inputs }),
    });
  }

  async function fetchSchedule() {
    const ref = val("actionsRef", "main");
    try {
      const file = await ghFetch(`/contents/${SCHEDULE_PATH}?ref=${encodeURIComponent(ref)}`);
      remoteSchedule = JSON.parse(atob(file.content.replace(/\n/g, "")));
      applyToForm();
      if (remoteSchedule.enabled) {
        const next = remoteSchedule.next_create_at
          ? `Next auto rotate ~ ${formatTime(remoteSchedule.next_create_at)}`
          : "Auto ON — cron checks every 5 min";
        setLive("idle", "Auto scheduler ON", next);
      }
    } catch (e) {
      remoteSchedule = null;
    }
  }

  async function loadBackend() {
    await fetchSchedule();
    await fetchRegistry();
  }

  async function fetchRegistry() {
    const ref = val("actionsRef", "main");
    try {
      const file = await ghFetch(`/contents/${REGISTRY_PATH}?ref=${encodeURIComponent(ref)}`);
      const json = JSON.parse(atob(file.content.replace(/\n/g, "")));
      renderHistory(json);
      if (json.active_url) {
        document.getElementById("activeUrl").textContent = json.active_url;
        document.getElementById("activeUrl").href = json.active_url;
        document.getElementById("activeBanner").hidden = false;
      } else {
        document.getElementById("activeBanner").hidden = true;
      }
    } catch (e) {
      document.getElementById("historyList").innerHTML =
        `<p class="muted">Could not load history. Save PAT and ensure registry exists on GitHub.</p>`;
    }
  }

  function formatTime(iso) {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return iso;
    }
  }

  function renderHistory(reg) {
    const list = document.getElementById("historyList");
    const sites = [...(reg.sites || [])].reverse();
    const activeId = reg.active_service_id;
    if (!sites.length) {
      list.innerHTML = `<p class="muted">No sites yet. Run a one-time rotate.</p>`;
      return;
    }
    list.innerHTML = sites
      .map((s) => {
        const isActive = s.service_id === activeId;
        return `<article class="hist-item ${isActive ? "active" : ""}">
          <div class="hist-top">
            <span class="hist-name">${escapeHtml(s.name || "site")}</span>
            ${isActive ? '<span class="badge">Live in Redis</span>' : ""}
          </div>
          <a class="hist-url" href="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.url)}</a>
          <div class="hist-meta">${escapeHtml(formatTime(s.created_at))} · <code>${escapeHtml(s.service_id)}</code></div>
          <button type="button" class="btn-sm danger" data-delete="${escapeHtml(s.service_id)}" ${isActive ? 'title="Deletes Render site; pick another active URL if this was live"' : ""}>
            Delete on Render
          </button>
        </article>`;
      })
      .join("");

    list.querySelectorAll("[data-delete]").forEach((btn) => {
      btn.onclick = () => deleteSite(btn.getAttribute("data-delete"), btn);
    });
  }

  async function deleteSite(serviceId, btn) {
    if (!confirm("Delete this Render static site and remove from registry?")) return;
    try {
      btn.disabled = true;
      setLive("running", "Deleting…", serviceId);
      await dispatch(WORKFLOW_DELETE, { service_id: serviceId });
      await sleep(1500);
      startPolling(WORKFLOW_DELETE, "Delete");
    } catch (e) {
      setStatus(e.message, "err");
      btn.disabled = false;
    }
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function simplifyStep(jobs) {
    if (!jobs?.length) return "Starting…";
    const job = jobs[0];
    if (job.status === "queued") return "Queued";
    const steps = job.steps || [];
    const running = steps.find((s) => s.status === "in_progress");
    if (running) return running.name;
    const pending = steps.find((s) => s.status === "queued" || s.status === "pending");
    if (pending) return pending.name;
    return job.status === "completed" ? "Finishing" : "Working…";
  }

  async function startPolling(workflowFile, label) {
    if (pollTimer) clearInterval(pollTimer);
    const wfId = await getWorkflowId(workflowFile);
    setLive("running", `${label} in progress`, "Talking to GitHub…");

    const tick = async () => {
      try {
        const runs = await ghFetch(`/actions/workflows/${wfId}/runs?per_page=1`);
        const run = runs.workflow_runs?.[0];
        if (!run) return;
        const jobs = await ghFetch(`/actions/runs/${run.id}/jobs`);
        const step = simplifyStep(jobs.jobs);

        if (run.status === "completed") {
          clearInterval(pollTimer);
          pollTimer = null;
          if (run.conclusion === "success") {
            setLive("ok", label + " succeeded", workflowFile === WORKFLOW_ROTATE ? "Redis should point at the newest URL." : "Registry updated.");
            setStatus("Done.", "ok");
            await loadBackend();
            document.getElementById("runOnce").disabled = false;
          } else {
            setLive("err", label + " failed", run.conclusion || "See Actions log");
            setStatus("Workflow failed — open GitHub Actions for details.", "err");
            document.getElementById("runOnce").disabled = false;
          }
          return;
        }
        setLive("running", label + " running", step);
      } catch (e) {
        /* keep polling */
      }
    };

    await tick();
    pollTimer = setInterval(tick, 4000);
  }

  document.getElementById("savePat").onclick = () => {
    const t = document.getElementById("pat").value.trim();
    if (!t) {
      setStatus("Paste a token first.", "err");
      return;
    }
    localStorage.setItem(LS.pat, t);
    document.getElementById("pat").value = "";
    refreshAuthUi();
    setStatus("Token saved.", "ok");
    loadBackend();
  };

  document.getElementById("saveOverrides").onclick = () => {
    const f = readForm();
    localStorage.setItem(
      LS.overrides,
      JSON.stringify({
        automationRepo: f.automationRepo,
        sourceRepo: f.sourceRepo,
        branch: f.branch,
        buildCommand: f.buildCommand,
        publishPath: f.publishPath,
        createIntervalMinutes: createEvery.value,
        deleteLifetimeMinutes: deleteAfter.value,
        autoEnabled: document.getElementById("enabled").value,
      })
    );
    applyToForm();
    setStatus("Overrides saved.", "ok");
  };

  document.getElementById("refreshHistory").onclick = () => loadBackend();

  document.getElementById("runOnce").onclick = async () => {
    try {
      document.getElementById("runOnce").disabled = true;
      setStatus("Triggering workflow…", "info");
      const f = readForm();
      await dispatch(WORKFLOW_ROTATE, {
        github_repo: f.sourceRepo,
        branch: f.branch,
        build_command: f.buildCommand,
        publish_path: f.publishPath,
      });
      setStatus("Workflow queued.", "info");
      await sleep(2000);
      startPolling(WORKFLOW_ROTATE, "Rotate");
    } catch (e) {
      setStatus(e.message, "err");
      document.getElementById("runOnce").disabled = false;
    }
  };

  document.getElementById("saveSchedule").onclick = async () => {
    try {
      const on = document.getElementById("enabled").value === "true";
      setStatus(on ? "Saving schedule + first rotate now…" : "Saving schedule…", "info");
      if (on) setLive("running", "Auto starting", "Cleanup → rotate → Redis (same as Rotate now)");
      const f = readForm();
      await dispatch(WORKFLOW_SCHEDULE, {
        github_repo: f.sourceRepo,
        branch: f.branch,
        build_command: f.buildCommand,
        publish_path: f.publishPath,
        create_interval_minutes: createEvery.value,
        delete_lifetime_minutes: deleteAfter.value,
        enabled: document.getElementById("enabled").value,
      });
      await sleep(2000);
      startPolling(WORKFLOW_SCHEDULE, on ? "Auto schedule" : "Save schedule");
    } catch (e) {
      setStatus(e.message, "err");
    }
  };

  applyToForm();
  refreshAuthUi();
  if (localStorage.getItem(LS.pat)) {
    loadBackend();
  } else {
    setLive("idle", "Ready", "Save PAT to load schedule + history from GitHub.");
  }
})();
