(function () {
  const LS_SECRET = "redirect_admin_secret";
  const mins = [10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60];
  const createEvery = document.getElementById("createEvery");
  const deleteAfter = document.getElementById("deleteAfter");
  mins.forEach((m) => {
    createEvery.append(new Option(`${m} min`, String(m)));
    deleteAfter.append(new Option(`${m} min`, String(m)));
  });

  function secret() {
    return document.getElementById("secret").value.trim() || localStorage.getItem(LS_SECRET) || "";
  }

  function headers() {
    const s = secret();
    if (!s) throw new Error("Save admin secret first");
    return { "Content-Type": "application/json", "X-Admin-Secret": s };
  }

  function toast(msg, kind) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.className = "toast show " + (kind || "");
    el.hidden = false;
  }

  function setLive(state, title, detail) {
    document.getElementById("liveDot").className = "dot " + (state || "idle");
    document.getElementById("liveTitle").textContent = title;
    document.getElementById("liveDetail").textContent = detail || "";
  }

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  }

  function fmt(iso) {
    try { return new Date(iso).toLocaleString(); } catch { return iso; }
  }

  function renderState(data) {
    const sched = data.schedule;
    const reg = data.registry;
    createEvery.value = String(sched.create_interval_minutes || 15);
    deleteAfter.value = String(sched.delete_lifetime_minutes || 15);
    document.getElementById("enabled").value = sched.enabled ? "true" : "false";

    const pills = document.getElementById("pills");
    pills.innerHTML = "";
    const add = (k, v) => {
      const s = document.createElement("span");
      s.className = "pill";
      s.innerHTML = `<b>${k}</b> ${esc(v)}`;
      pills.appendChild(s);
    };
    add("Auto", sched.enabled ? "ON" : "OFF");
    if (sched.next_create_at) add("Next", fmt(sched.next_create_at));
    if (reg.active_url) add("Redis", reg.active_url.replace(/^https:\/\//, ""));

    if (reg.active_url) {
      document.getElementById("activeBanner").hidden = false;
      const a = document.getElementById("activeUrl");
      a.href = reg.active_url;
      a.textContent = reg.active_url;
    } else document.getElementById("activeBanner").hidden = true;

    const hist = document.getElementById("history");
    const sites = [...(reg.sites || [])].reverse();
    if (!sites.length) {
      hist.innerHTML = '<p class="muted">No sites yet.</p>';
      return;
    }
    hist.innerHTML = sites
      .map((s) => {
        const active = s.service_id === reg.active_service_id;
        return `<article class="hist ${active ? "active" : ""}">
          <span class="hist-name">${esc(s.name)}${active ? '<span class="badge">LIVE</span>' : ""}</span>
          <a class="hist-url" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url)}</a>
          <div class="hist-meta">${esc(fmt(s.created_at))}</div>
          <button type="button" class="btn danger" data-id="${esc(s.service_id)}">Delete</button>
        </article>`;
      })
      .join("");
    hist.querySelectorAll("[data-id]").forEach((btn) => {
      btn.onclick = () => del(btn.getAttribute("data-id"));
    });

    if (data.busy) setLive("run", "Job running", data.lastJob?.type || "…");
    else if (data.lastJob?.ok === true) setLive("ok", "Last job OK", data.lastJob.type);
    else if (data.lastJob?.ok === false) setLive("err", "Last job failed", String(data.lastJob.detail));
  }

  async function load() {
    const res = await fetch("/api/state", { headers: headers() });
    if (!res.ok) throw new Error(await res.text());
    renderState(await res.json());
  }

  async function del(id) {
    if (!confirm("Delete this Render site?")) return;
    setLive("run", "Deleting…", id);
    const res = await fetch(`/api/sites/${encodeURIComponent(id)}`, { method: "DELETE", headers: headers() });
    if (!res.ok) throw new Error(await res.text());
    toast("Deleted.", "ok");
    await load();
  }

  document.getElementById("btnSaveSecret").onclick = () => {
    const s = document.getElementById("secret").value.trim();
    if (!s) return toast("Enter secret", "err");
    localStorage.setItem(LS_SECRET, s);
    document.getElementById("secret").value = "";
    document.getElementById("secret").placeholder = "••••••••";
    toast("Secret saved.", "ok");
    load().catch((e) => toast(e.message, "err"));
  };

  document.getElementById("btnRefresh").onclick = () =>
    load().catch((e) => toast(e.message, "err"));

  document.getElementById("btnRotate").onclick = async () => {
    try {
      setLive("run", "Rotating…", "Render + Redis");
      const res = await fetch("/api/rotate", { method: "POST", headers: headers() });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || res.statusText);
      toast("Rotated: " + body.url, "ok");
      await load();
    } catch (e) {
      toast(e.message, "err");
      setLive("err", "Failed", e.message);
    }
  };

  document.getElementById("btnSave").onclick = async () => {
    try {
      setLive("run", "Saving schedule…", "");
      const res = await fetch("/api/schedule", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          enabled: document.getElementById("enabled").value === "true",
          create_interval_minutes: createEvery.value,
          delete_lifetime_minutes: deleteAfter.value,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || res.statusText);
      toast(body.immediate_rotate ? "Auto ON + rotated." : "Schedule saved.", "ok");
      await load();
    } catch (e) {
      toast(e.message, "err");
    }
  };

  if (localStorage.getItem(LS_SECRET)) {
    document.getElementById("secret").placeholder = "••••••••";
    load().catch(() => setLive("idle", "Ready", "Refresh after saving secret."));
  }

  setInterval(() => {
    if (!localStorage.getItem(LS_SECRET)) return;
    load().catch(() => {});
  }, 8000);
})();
