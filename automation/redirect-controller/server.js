"use strict";

process.on("uncaughtException", (err) => {
  console.error("[FATAL]", err.stack || err.message || err);
  process.exit(1);
});
process.on("unhandledRejection", (reason) => {
  console.error("[FATAL] unhandledRejection", reason);
  process.exit(1);
});

console.log("[boot] node", process.version, "cwd", process.cwd());

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const express = require("express");

const PORT = Number(process.env.PORT || 10000);
const OCT_FRONT = process.env.OCT_FRONT || path.resolve(__dirname, "../..");
const DATA_DIR = process.env.REDIRECT_DATA_DIR || path.join(OCT_FRONT, "automation", "data");
const SCRIPTS = path.join(OCT_FRONT, "automation", "scripts");
const WEB_DIR = path.join(OCT_FRONT, "automation", "web");
const ADMIN_TOKEN = (process.env.ADMIN_TOKEN || "").trim();
const WEBHOOK_SECRET = (process.env.ROTATE_WEBHOOK_SECRET || "").trim();
const TICK_MS = Math.max(60, Number(process.env.TICK_INTERVAL_SECONDS || 300)) * 1000;

const SSH_DIR = path.join(DATA_DIR, ".ssh");

try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
} catch (err) {
  console.warn("[boot] DATA_DIR mkdir:", err.message);
}
console.log("[boot] OCT_FRONT=", OCT_FRONT, "DATA_DIR=", DATA_DIR, "WEB exists=", fs.existsSync(WEB_DIR));

function setupSshKey() {
  const raw = process.env.SSH_PRIVATE_KEY || "";
  if (!raw.trim()) {
    console.warn("[ssh] SSH_PRIVATE_KEY not set — Redis updates will fail.");
    return;
  }
  try {
    fs.mkdirSync(SSH_DIR, { recursive: true, mode: 0o700 });
    const keyPath = path.join(SSH_DIR, "id_ed25519");
    const body = raw.includes("BEGIN") ? raw : Buffer.from(raw, "base64").toString("utf8");
    fs.writeFileSync(keyPath, body.endsWith("\n") ? body : body + "\n", { mode: 0o600 });
    process.env.REDIRECT_SSH_KEY = keyPath;
    console.log("[ssh] Wrote private key to", keyPath);
  } catch (err) {
    console.error("[ssh] Could not write key (Redis SSH will fail):", err.message);
  }
}

setupSshKey();

let jobRunning = false;
let lastTickAt = null;
let lastTickError = null;
let lastRotateAt = null;
let lastRotateError = null;

function pythonEnv() {
  return {
    ...process.env,
    OCT_FRONT,
    REDIRECT_DATA_DIR: DATA_DIR,
    REDIRECT_SSH_KEY: process.env.REDIRECT_SSH_KEY || "",
    PYTHONUNBUFFERED: "1",
  };
}

function runPython(scriptName, args = []) {
  return new Promise((resolve, reject) => {
    const script = path.join(SCRIPTS, scriptName);
    const child = spawn("python3", [script, ...args], {
      cwd: OCT_FRONT,
      env: pythonEnv(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => {
      out += d.toString();
      process.stdout.write(`[${scriptName}] ${d}`);
    });
    child.stderr.on("data", (d) => {
      err += d.toString();
      process.stderr.write(`[${scriptName}] ${d}`);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve({ code, out, err });
      else reject(new Error(`${scriptName} exited ${code}: ${err || out}`));
    });
  });
}

function readJson(name) {
  const p = path.join(DATA_DIR, name);
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function writeJson(name, data) {
  const p = path.join(DATA_DIR, name);
  fs.writeFileSync(p, JSON.stringify(data, null, 2) + "\n");
}

function schedulePath() {
  return path.join(DATA_DIR, "schedule.json");
}

function registryPath() {
  return path.join(DATA_DIR, "sites-registry.json");
}

function loadSchedule() {
  try {
    return JSON.parse(fs.readFileSync(schedulePath(), "utf8"));
  } catch {
    return null;
  }
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function requireAdmin(req, res, next) {
  if (!ADMIN_TOKEN) {
    return res.status(503).json({ error: "ADMIN_TOKEN not configured on server" });
  }
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token || !safeEqual(token, ADMIN_TOKEN)) {
    return res.status(401).json({ error: "unauthorized" });
  }
  next();
}

function assertJobFree() {
  if (jobRunning) {
    const e = new Error("job_already_running");
    e.status = 409;
    throw e;
  }
}

function startBackgroundJob(label, fn) {
  assertJobFree();
  jobRunning = true;
  setImmediate(async () => {
    try {
      await fn();
    } catch (e) {
      console.error(`[job:${label}]`, e.message);
      lastRotateError = e.message;
    } finally {
      jobRunning = false;
    }
  });
}

async function doRotate(extraArgs = []) {
  lastRotateError = null;
  try {
    await runPython("rotate.py", extraArgs);
    await runPython("cleanup.py");
    lastRotateAt = new Date().toISOString();
    return { ok: true };
  } catch (e) {
    lastRotateError = e.message;
    throw e;
  }
}

async function schedulerTick() {
  lastTickAt = new Date().toISOString();
  lastTickError = null;
  try {
    await runPython("scheduler_tick.py");
  } catch (e) {
    lastTickError = e.message;
    console.error("[tick]", e.message);
  }
}

async function saveScheduleBody(body, runBootstrap) {
  const merged = saveScheduleBodySync(body);

  if (runBootstrap && merged.enabled) {
    await runPython("cleanup.py");
    const args = [];
    if (merged.github_repo) {
      args.push("--repo", merged.github_repo, "--branch", merged.branch, "--build-command", merged.build_command, "--publish-path", merged.publish_path);
    }
    appendScheduleServerArgs(args, merged);
    await doRotate(args);
    await runPython("finish_schedule_after_rotate.py");
  }
  return merged;
}

function resolveServerRepo(serverName) {
  const sched = loadSchedule() || {};
  const servers = JSON.parse(
    fs.readFileSync(path.join(OCT_FRONT, "automation/config/servers.json"), "utf8")
  );
  let repo = sched.github_repo || "";
  for (const s of servers.servers || []) {
    if (s.name === serverName) {
      repo = s.rotate_github_repo || repo;
      break;
    }
  }
  return repo;
}

const app = express();
app.disable("x-powered-by");

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: "64kb" }));

function healthPayload() {
  return {
    ok: true,
    jobRunning,
    lastTickAt,
    lastTickError,
    lastRotateAt,
    lastRotateError,
    dataDir: DATA_DIR,
  };
}

app.get("/health", (_req, res) => {
  res.json(healthPayload());
});

app.get("/healthz", (_req, res) => {
  res.json(healthPayload());
});

app.get("/api/status", requireAdmin, (_req, res) => {
  res.json({
    jobRunning,
    lastTickAt,
    lastTickError,
    lastRotateAt,
    lastRotateError,
    tickIntervalSeconds: TICK_MS / 1000,
  });
});

app.get("/api/schedule", requireAdmin, (_req, res) => {
  res.json(loadSchedule() || {});
});

app.get("/api/registry", requireAdmin, (_req, res) => {
  try {
    const reg = JSON.parse(fs.readFileSync(registryPath(), "utf8"));
    const sched = loadSchedule() || {};
    const lifetimeMin = Math.max(10, Number(sched.delete_lifetime_minutes || 10));
    reg.delete_lifetime_minutes = lifetimeMin;
    res.json(reg);
  } catch {
    res.json({ active_url: null, active_service_id: null, sites: [], delete_lifetime_minutes: 10 });
  }
});

app.get("/api/servers", requireAdmin, (_req, res) => {
  const configPath = path.join(OCT_FRONT, "automation/config/servers.json");
  try {
    const data = JSON.parse(fs.readFileSync(configPath, "utf8"));
    const servers = (data.servers || [])
      .filter((s) => s.redis_key)
      .map((s) => ({
        name: s.name,
        domain: s.domain || "",
        host: s.host,
        redis_key: s.redis_key,
      }));
    res.json({ servers });
  } catch (e) {
    res.status(500).json({ error: e.message || "servers.json missing" });
  }
});

app.post("/api/schedule", requireAdmin, (req, res) => {
  try {
    assertJobFree();
    const body = req.body || {};
    res.status(202).json({ ok: true, started: true });
    startBackgroundJob("schedule", async () => {
      await saveScheduleBody(body, true);
      lastRotateAt = new Date().toISOString();
    });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.put("/api/schedule", requireAdmin, (req, res) => {
  try {
    const result = saveScheduleBodySync(req.body || {});
    res.json({ ok: true, schedule: result });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

function appendScheduleServerArgs(args, sched) {
  if (sched?.redis_update_all !== false) return args;
  const sn = sched?.server_name;
  if (sn && sn !== "__all__") {
    const names = Array.isArray(sn) ? sn : [sn];
    for (const n of names) {
      if (n) args.push("--server-name", String(n));
    }
  }
  return args;
}

function saveScheduleBodySync(body) {
  const current = loadSchedule() || {};
  let serverName = body.server_name ?? current.server_name ?? null;
  if (serverName === "__all__" || serverName === "") serverName = null;
  let redisUpdateAll = body.redis_update_all;
  if (redisUpdateAll === undefined) {
    redisUpdateAll =
      current.redis_update_all !== undefined
        ? !!current.redis_update_all
        : serverName == null;
  } else {
    redisUpdateAll = !!redisUpdateAll;
  }
  const merged = {
    enabled: !!body.enabled,
    github_repo: String(body.github_repo ?? current.github_repo ?? "").trim(),
    branch: String(body.branch ?? current.branch ?? "main").trim(),
    build_command: String(
      body.build_command ?? current.build_command ?? "echo Static HTML — no build step"
    ).trim(),
    publish_path: String(body.publish_path ?? current.publish_path ?? ".").trim(),
    create_interval_minutes: Math.max(
      5,
      Number(body.create_interval_minutes ?? current.create_interval_minutes ?? 5)
    ),
    delete_lifetime_minutes: Math.max(
      10,
      Number(body.delete_lifetime_minutes ?? current.delete_lifetime_minutes ?? 10)
    ),
    server_name: serverName,
    redis_update_all: redisUpdateAll,
    last_create_at: current.last_create_at ?? null,
    next_create_at: current.next_create_at ?? null,
  };
  writeJson("schedule.json", merged);
  return merged;
}

app.post("/api/redis/sync", requireAdmin, (_req, res) => {
  try {
    assertJobFree();
    res.status(202).json({ ok: true, started: true });
    startBackgroundJob("redis-sync", async () => {
      await runPython("sync_redis.py");
      lastRotateAt = new Date().toISOString();
    });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.post("/api/rotate", requireAdmin, (req, res) => {
  try {
    assertJobFree();
    const body = req.body || {};
    res.status(202).json({ ok: true, started: true });
    startBackgroundJob("rotate", async () => {
      const sched = loadSchedule() || {};
      const args = [];
      const repo = body.github_repo || sched.github_repo;
      if (repo) {
        args.push("--repo", repo);
        args.push("--branch", body.branch || sched.branch || "main");
        args.push(
          "--build-command",
          body.build_command || sched.build_command || "echo Static HTML — no build step"
        );
        args.push("--publish-path", body.publish_path || sched.publish_path || ".");
      }
      const limitRedisToOne =
        body.all_servers !== true &&
        body.server_name &&
        body.server_name !== "__all__";
      if (limitRedisToOne) {
        const names = Array.isArray(body.server_name) ? body.server_name : [body.server_name];
        for (const n of names) {
          if (n && n !== "__all__") args.push("--server-name", n);
        }
      }
      await doRotate(args);
    });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.delete("/api/sites/:serviceId", requireAdmin, (req, res) => {
  try {
    assertJobFree();
    const sid = req.params.serviceId;
    res.status(202).json({ ok: true, started: true });
    startBackgroundJob("delete", async () => {
      await runPython("delete_site.py", ["--service-id", sid]);
    });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

/** VPS threshold rotate (replaces GitHub repository_dispatch). */
app.post("/api/webhook/threshold", async (req, res) => {
  if (WEBHOOK_SECRET) {
    const got = req.headers["x-rotate-secret"] || "";
    if (!safeEqual(got, WEBHOOK_SECRET)) {
      return res.status(401).json({ error: "unauthorized" });
    }
  }
  const serverName = req.body?.server_name;
  if (!serverName) {
    return res.status(400).json({ error: "server_name required" });
  }
  try {
    assertJobFree();
    res.status(202).json({ ok: true, started: true, server_name: serverName });
    startBackgroundJob("threshold", async () => {
      const repo = resolveServerRepo(serverName);
      if (!repo) throw new Error("No github_repo in schedule or rotate_github_repo for server");
      await doRotate(["--repo", repo, "--server-name", serverName]);
    });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.use(express.static(WEB_DIR));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`[redirect-controller] listening on 0.0.0.0:${PORT} data=${DATA_DIR}`);
  // First tick after deploy — avoid competing with health checks during startup.
  setTimeout(() => {
    setInterval(() => {
      schedulerTick().catch((e) => console.error("[tick]", e));
    }, TICK_MS);
    schedulerTick().catch((e) => console.error("[tick]", e));
  }, 45_000);
});