/* Redirect control — Render redirect-controller API */
(function () {
  const CFG = window.REDIRECT_CONFIG || {};
  const createMins = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60];
  const deleteMins = [10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60];
  const LS = {
    token: "redirect_admin_token",
    overrides: "redirect_overrides_v1",
    rotateTarget: "redirect_rotate_target",
  };

  let pollTimer = null;
  let remoteSchedule = null;

  const createEvery = document.getElementById("createEvery");
  const deleteAfter = document.getElementById("deleteAfter");
  createMins.forEach((m) => createEvery.append(new Option(`${m} min`, String(m))));
  deleteMins.forEach((m) => deleteAfter.append(new Option(`${m} min`, String(m))));

  function controllerUrl() {
    const o = overrides();
    let base = (o.controllerUrl || CFG.controllerUrl || "").trim().replace(/\/$/, "");
    if (!base && window.location.protocol.startsWith("http")) {
      base = window.location.origin;
    }
    if (!base) {
      throw new Error("Set Controller URL (or open this page from your Render service).");
    }
    return base;
  }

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

  function applyToForm() {
    document.getElementById("automationRepo").value = val("controllerUrl", val("automationRepo", ""));
    document.getElementById("ghRepo").value = val("sourceRepo", "");
    document.getElementById("branch").value = val("branch", "main");
    document.getElementById("build").value = val("buildCommand", "echo Static HTML — no build step");
    document.getElementById("publish").value = val("publishPath", ".");
    createEvery.value = val("createIntervalMinutes", "5");
    deleteAfter.value = val("deleteLifetimeMinutes", "10");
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
    try {
      add("Controller", controllerUrl().replace(/^https?:\/\//, ""));
    } catch {
      /* config.js not set yet */
    }
    add("Render src", document.getElementById("ghRepo").value);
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
    const dot = document.getElementById("liveDot");
    const t = document.getElementById("liveTitle");
    const d = document.getElementById("liveDetail");
    document.getElementById("liveCard").hidden = false;
    dot.className = "live-dot " + (state || "idle");
    t.textContent = title || "Idle";
    d.textContent = detail || "";
  }

  function refreshAuthUi() {
    const has = !!localStorage.getItem(LS.token);
    document.getElementById("authOk").hidden = !has;
    if (has) document.getElementById("pat").placeholder = "•••••••• (saved)";
  }

  function adminToken() {
    const t = document.getElementById("pat").value.trim() || localStorage.getItem(LS.token) || "";
    if (!t) throw new Error("Save your controller ADMIN_TOKEN first.");
    return t;
  }

  function readForm() {
    return {
      controllerUrl: document.getElementById("automationRepo").value.trim(),
      sourceRepo: document.getElementById("ghRepo").value.trim(),
      branch: document.getElementById("branch").value.trim(),
      buildCommand: document.getElementById("build").value.trim(),
      publishPath: document.getElementById("publish").value.trim(),
    };
  }

  async function apiFetch(path, opts = {}) {
    const base = controllerUrl();
    const url = base + path;
    let res;
    try {
      res = await fetch(url, {
        ...opts,
        headers: {
          Authorization: "Bearer " + adminToken(),
          Accept: "application/json",
          ...(opts.body ? { "Content-Type": "application/json" } : {}),
          ...(opts.headers || {}),
        },
      });
    } catch (err) {
      const hint =
        base !== window.location.origin
          ? ` Controller URL is ${base} but you are on ${window.location.origin} — fix the URL field or clear saved overrides.`
          : " Check the service is up and ADMIN_TOKEN matches Render.";
      throw new Error((err.message || "Failed to fetch") + hint);
    }
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }
    if (!res.ok) throw new Error(data?.error || text || res.statusText);
    return data;
  }

  async function fetchSchedule() {
    try {
      remoteSchedule = await apiFetch("/api/schedule");
      applyToForm();
      if (remoteSchedule.enabled) {
        const target =
          remoteSchedule.redis_update_all !== false && !remoteSchedule.server_name
            ? "Redis → all servers"
            : remoteSchedule.redis_update_all === false && remoteSchedule.server_name
              ? `Redis → ${remoteSchedule.server_name} only`
              : "Redis → all servers";
        const next = remoteSchedule.next_create_at
          ? `Next auto rotate ~ ${formatTime(remoteSchedule.next_create_at)}`
          : "Auto ON — ticks every 5 min on controller";
        setLive("idle", "Auto scheduler ON", `${next} · ${target}`);
      }
    } catch {
      remoteSchedule = null;
    }
  }

  function resolveRotateTargetSelectValue() {
    const fromLs = localStorage.getItem(LS.rotateTarget);
    if (fromLs) return fromLs;
    const sn = remoteSchedule?.server_name;
    if (sn == null || sn === "" || sn === "__all__") return "__all__";
    return sn;
  }

  async function fetchServers() {
    const sel = document.getElementById("rotateTarget");
    const previous = sel.value || localStorage.getItem(LS.rotateTarget);
    try {
      const data = await apiFetch("/api/servers");
      const servers = data.servers || [];
      const saved = resolveRotateTargetSelectValue();
      sel.innerHTML = "";
      const all = document.createElement("option");
      all.value = "__all__";
      all.textContent = "All servers with Redis key";
      sel.appendChild(all);
      for (const s of servers) {
        const opt = document.createElement("option");
        opt.value = s.name;
        opt.textContent = `${s.name} (${s.domain || s.host})`;
        sel.appendChild(opt);
      }
      if ([...sel.options].some((o) => o.value === saved)) {
        sel.value = saved;
      } else if (previous && [...sel.options].some((o) => o.value === previous)) {
        sel.value = previous;
      } else if ([...sel.options].some((o) => o.value === "__all__")) {
        sel.value = "__all__";
      }
      localStorage.setItem(LS.rotateTarget, sel.value);
      sel.onchange = () => localStorage.setItem(LS.rotateTarget, sel.value);
    } catch {
      sel.innerHTML = '<option value="__all__">All servers (save token to load list)</option>';
    }
  }

  async function loadBackend() {
    await fetchSchedule();
    await fetchServers();
    await fetchRegistry();
    await fetchControllerStatus();
  }

  async function fetchControllerStatus() {
    try {
      const st = await apiFetch("/api/status");
      if (st.lastTickError && remoteSchedule?.enabled) {
        const short = String(st.lastTickError).split("\n")[0].slice(0, 140);
        setLive("err", "Auto scheduler error (last tick)", short);
      }
    } catch {
      /* ignore */
    }
  }

  async function fetchRegistry() {
    try {
      const json = await apiFetch("/api/registry");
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
        `<p class="muted">Could not load history. Check controller URL + token.</p>`;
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

  function inactiveBaseIso(site, sitesChrono, activeId) {
    if (site.service_id === activeId) return null;
    if (site.inactive_at) return site.inactive_at;
    const idx = sitesChrono.findIndex((s) => s.service_id === site.service_id);
    if (idx >= 0 && idx + 1 < sitesChrono.length) {
      return sitesChrono[idx + 1].created_at;
    }
    return site.created_at;
  }

  function scheduledDeleteAt(site, sitesChrono, activeId, lifetimeMin) {
    if (!lifetimeMin || site.service_id === activeId) return null;
    const baseIso = inactiveBaseIso(site, sitesChrono, activeId);
    if (!baseIso) return null;
    const baseMs = new Date(baseIso).getTime();
    if (Number.isNaN(baseMs)) return null;
    return new Date(baseMs + lifetimeMin * 60 * 1000);
  }

  function formatDeleteLabel(at, nowMs) {
    if (!at) return "";
    if (at.getTime() <= nowMs) {
      return "Eligible for auto-delete (next controller tick)";
    }
    return `Auto-delete ~ ${formatTime(at.toISOString())}`;
  }

  function renderHistory(reg) {
    const list = document.getElementById("historyList");
    const sitesChrono = [...(reg.sites || [])];
    const sites = [...sitesChrono].reverse();
    const activeId = reg.active_service_id;
    const lifetimeMin =
      Number(reg.delete_lifetime_minutes) ||
      Number(remoteSchedule?.delete_lifetime_minutes) ||
      Number(deleteAfter.value) ||
      10;
    const nowMs = Date.now();
    if (!sites.length) {
      list.innerHTML = `<p class="muted">No sites yet. Run a one-time rotate.</p>`;
      return;
    }
    list.innerHTML = sites
      .map((s) => {
        const isActive = s.service_id === activeId;
        const deleteAt = scheduledDeleteAt(s, sitesChrono, activeId, lifetimeMin);
        const deleteLine = isActive
          ? `<span class="hist-delete muted">Removed ${lifetimeMin} min after replaced</span>`
          : `<span class="hist-delete">${escapeHtml(formatDeleteLabel(deleteAt, nowMs))}</span>`;
        return `<article class="hist-item ${isActive ? "active" : ""}">
          <div class="hist-top">
            <span class="hist-name">${escapeHtml(s.name || "site")}</span>
            ${isActive ? '<span class="badge">Live in Redis</span>' : ""}
          </div>
          <a class="hist-url" href="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.url)}</a>
          <div class="hist-meta">Created ${escapeHtml(formatTime(s.created_at))} · <code>${escapeHtml(s.service_id)}</code></div>
          <div class="hist-meta">${deleteLine}</div>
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
      await apiFetch(`/api/sites/${encodeURIComponent(serviceId)}`, { method: "DELETE" });
      setLive("ok", "Deleted", serviceId);
      setStatus("Site removed.", "ok");
      await loadBackend();
    } catch (e) {
      setStatus(e.message, "err");
      setLive("err", "Delete failed", e.message);
    } finally {
      btn.disabled = false;
    }
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function pollStatus(label) {
    if (pollTimer) clearInterval(pollTimer);
    setLive("running", label, "Working on Render controller…");
    const tick = async () => {
      try {
        const st = await apiFetch("/api/status");
        if (st.jobRunning) {
          setLive("running", label, "Job in progress…");
          return;
        }
        clearInterval(pollTimer);
        pollTimer = null;
        setLive("ok", label + " done", "Redis should point at the newest URL.");
        setStatus("Done.", "ok");
        await loadBackend();
        document.getElementById("runOnce").disabled = false;
        document.getElementById("saveSchedule").disabled = false;
      } catch {
        /* keep polling */
      }
    };
    await tick();
    pollTimer = setInterval(tick, 3000);
  }

  document.getElementById("savePat").onclick = () => {
    const t = document.getElementById("pat").value.trim();
    if (!t) {
      setStatus("Paste ADMIN_TOKEN first.", "err");
      return;
    }
    localStorage.setItem(LS.token, t);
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
        controllerUrl: f.controllerUrl,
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

  document.getElementById("syncRedis").onclick = async () => {
    try {
      document.getElementById("syncRedis").disabled = true;
      setStatus("Syncing registry live URL to all VPS Redis keys…", "info");
      setLive("running", "Redis sync", "Using active URL from site history…");
      await apiFetch("/api/redis/sync", { method: "POST", body: "{}" });
      pollStatus("Redis sync");
    } catch (e) {
      setStatus(e.message, "err");
      setLive("err", "Redis sync failed", e.message);
    } finally {
      document.getElementById("syncRedis").disabled = false;
    }
  };

  document.getElementById("runOnce").onclick = async () => {
    try {
      document.getElementById("runOnce").disabled = true;
      setStatus("Starting rotate on controller…", "info");
      const f = readForm();
      const target = document.getElementById("rotateTarget").value;
      localStorage.setItem(LS.rotateTarget, target);
      const body = {
        github_repo: f.sourceRepo,
        branch: f.branch,
        build_command: f.buildCommand,
        publish_path: f.publishPath,
        all_servers: target === "__all__",
      };
      if (target && target !== "__all__") {
        body.server_name = target;
      }
      await apiFetch("/api/rotate", {
        method: "POST",
        body: JSON.stringify(body),
      });
      pollStatus(target && target !== "__all__" ? `Rotate (${target})` : "Rotate");
    } catch (e) {
      setStatus(e.message, "err");
      document.getElementById("runOnce").disabled = false;
    }
  };

  document.getElementById("saveSchedule").onclick = async () => {
    try {
      const on = document.getElementById("enabled").value === "true";
      document.getElementById("saveSchedule").disabled = true;
      setStatus(on ? "Saving + first rotate…" : "Saving schedule…", "info");
      if (on) setLive("running", "Auto starting", "Cleanup → rotate → Redis");
      const f = readForm();
      const target = document.getElementById("rotateTarget").value;
      const payload = {
        enabled: on,
        github_repo: f.sourceRepo,
        branch: f.branch,
        build_command: f.buildCommand,
        publish_path: f.publishPath,
        create_interval_minutes: Number(createEvery.value),
        delete_lifetime_minutes: Number(deleteAfter.value),
      };
      localStorage.setItem(LS.rotateTarget, target);
      payload.server_name = target === "__all__" ? null : target;
      payload.redis_update_all = target === "__all__";
      await apiFetch("/api/schedule", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      pollStatus(on ? "Auto schedule" : "Save schedule");
    } catch (e) {
      setStatus(e.message, "err");
      document.getElementById("saveSchedule").disabled = false;
    }
  };

  try {
    applyToForm();
  } catch {
    /* controllerUrl missing until config.js set */
  }
  refreshAuthUi();
  if (localStorage.getItem(LS.token)) {
    loadBackend().catch(() => setLive("idle", "Ready", "Check controller URL in config.js"));
  } else {
    setLive("idle", "Ready", "Save ADMIN_TOKEN to connect to Render controller.");
  }
})();