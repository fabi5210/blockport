import express from "express";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import pidusage from "pidusage";

const env = process.env,
  demo = !env.MC_DIR;
const data = path.resolve(
  env.PANEL_DATA || ".blockport",
  demo ? "demo" : "live",
);
const root = demo ? path.join(data, "server") : fs.realpathSync(env.MC_DIR);
const backups = path.join(data, "backups"),
  db = path.join(data, "state.json");
if (data.startsWith(root + "/") || data === root)
  throw Error("Keep PANEL_DATA outside MC_DIR");
fs.mkdirSync(backups, { recursive: true, mode: 0o700 });
if (
  !demo &&
  (root === "/" ||
    fs.realpathSync(backups).startsWith(root + "/") ||
    fs.realpathSync(backups) === root)
)
  throw Error("Keep backups outside the server directory");
const token = () => randomBytes(24).toString("hex");
function hash(password, salt = token()) {
  return salt + ":" + scryptSync(password, salt, 64).toString("hex");
}
const roles = {
  Owner: [
    "power",
    "console",
    "players",
    "files",
    "backups",
    "settings",
    "users",
    "schedules",
    "activity",
  ],
  Administrator: [
    "power",
    "console",
    "players",
    "files",
    "backups",
    "settings",
    "schedules",
    "activity",
  ],
  Moderator: ["players", "activity"],
  Viewer: [],
};
const names = [
  "Oakley",
  "LunaPixel",
  "CraftMaster",
  "EnderFox",
  "Steve",
  "BirchBoy",
  "Echo",
  "Juniper",
  "RedstoneRay",
  "Mochi",
  "Ash",
  "Finn",
];
if (!fs.existsSync(db) && !demo && !(env.PANEL_PASSWORD?.length >= 12))
  throw Error(
    "Set PANEL_PASSWORD to at least 12 characters for initial admin sign-in",
  );
if (demo && !fs.existsSync(root)) {
  fs.mkdirSync(path.join(root, "plugins"), { recursive: true });
  fs.mkdirSync(path.join(root, "world"));
  fs.writeFileSync(
    path.join(root, "server.properties"),
    "motd=Willow SMP\nmax-players=40\ndifficulty=normal\ngamemode=survival\npvp=true\nwhite-list=false\nview-distance=10\nserver-port=25565\n",
  );
  fs.writeFileSync(path.join(root, "whitelist.json"), "[]");
  fs.writeFileSync(path.join(root, "ops.json"), "[]");
  fs.writeFileSync(
    path.join(root, "plugins", "config.yml"),
    'chat-format: "<player> message"\n',
  );
}
const state = fs.existsSync(db)
  ? JSON.parse(fs.readFileSync(db))
  : {
      root,
      name: demo ? "Willow SMP" : "Minecraft Server",
      address: demo ? "play.willowsmp.net" : "localhost:25565",
      software: demo ? "Paper 1.21.4" : "Java Edition",
      ram: demo ? 8 : 4,
      jar: "server.jar",
      users: [
        {
          name: "admin",
          role: "Owner",
          password: hash(demo ? token() : env.PANEL_PASSWORD),
        },
      ],
      jobs: [],
      audit: [],
      online: true,
      started: Date.now() - 3.6e6 * 38.42,
      banned: [],
      allowed: [],
      ops: [],
    };
if (!demo && state.root && state.root !== root)
  throw Error("Choose a separate PANEL_DATA directory for each server");
state.root = root;
function save() {
  fs.writeFileSync(db + ".tmp", JSON.stringify(state), { mode: 0o600 });
  fs.renameSync(db + ".tmp", db);
}
save();
if (process.argv[2] === "--init-only") process.exit(0);
function check(condition, message = "Invalid input", status = 400) {
  if (!condition) throw Object.assign(Error(message), { status });
}
function file(name) {
  check(typeof name === "string" && !name.includes("\0"));
  let p = root;
  for (const part of name.split("/").filter(Boolean)) {
    check(part !== "." && part !== ".." && !part.includes("\\"));
    p = path.join(p, part);
    check(
      !fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink(),
      "Links are unavailable",
    );
  }
  return p;
}
const propsFile = () => file("server.properties");
function properties() {
  const p = propsFile();
  return Object.fromEntries(
    (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "")
      .split(/\r?\n/)
      .filter((l) => /^[\w-]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
  );
}
const fields = {
  "max-players": /^[1-9]\d{0,4}$/,
  difficulty: /^(easy|peaceful|normal|hard)$/,
  gamemode: /^(survival|creative|adventure|spectator)$/,
  pvp: /^(true|false)$/,
  "white-list": /^(true|false)$/,
  "view-distance": /^([3-9]|[12]\d|3[012])$/,
};
function writeProperties(values) {
  const p = propsFile();
  let lines = fs.existsSync(p) ? fs.readFileSync(p, "utf8").split(/\r?\n/) : [];
  for (const [key, value] of Object.entries(values)) {
    check(Object.hasOwn(fields, key) && fields[key].test(value));
    lines = lines.filter((line) => !line.startsWith(key + "="));
    lines.push(key + "=" + value);
  }
  fs.writeFileSync(p, lines.join("\n"));
}
let status = demo && state.online ? "Online" : "Offline",
  child,
  restarting = false,
  players = status === "Online" ? [...names] : [],
  logs = [],
  tps = null;
function log(message, level = "INFO", age = 0) {
  logs.push({
    time: new Date(Date.now() - age * 1000).toTimeString().slice(0, 8),
    level,
    message,
  });
  logs = logs.slice(-300);
}
if (demo && state.online) {
  log("Preparing spawn area: 100%", "INFO", 398);
  log('Done (8.462s)! For help, type "help"', "INFO", 386);
  log("Oakley joined the game", "INFO", 344);
  log("LunaPixel joined the game", "INFO", 290);
  log("<Oakley> anyone got spare diamonds?", "CHAT", 249);
  log("CraftMaster has made the advancement [Stone Age]", "INFO", 168);
  log("Saving the game (this may take a moment!)", "INFO", 67);
  log("Saved the game", "INFO", 65);
  log("EnderFox joined the game", "INFO", 24);
}
function parse(line) {
  const text = line.replace(/\x1b\[[0-9;]*m/g, "").replace(/^.*?\]: /, "");
  if (/Done \([\d.]+s\)/.test(text) && status === "Starting") {
    status = "Online";
    child.stdin.write("list\n");
  }
  const match = text.match(/^(\w+) (joined|left) the game/);
  if (match)
    players =
      match[2] === "joined"
        ? [...new Set([...players, match[1]])]
        : players.filter((n) => n !== match[1]);
  if (/^There are \d+ of a max of \d+ players online:/.test(text))
    players = text
      .split(":")
      .at(-1)
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
  const ticks = text.match(/TPS from last .*?: [*]?([\d.]+)/);
  if (ticks) tps = Number(ticks[1]);
  log(
    text,
    /ERROR/.test(line)
      ? "ERROR"
      : /WARN/.test(line)
        ? "WARN"
        : text.startsWith("<")
          ? "CHAT"
          : "INFO",
  );
}
function start() {
  check(status === "Offline", "Server is busy");
  status = "Starting";
  log("Starting " + state.name);
  if (demo) {
    setTimeout(() => {
      status = "Online";
      state.online = true;
      state.started = Date.now();
      save();
      log('Done! For help, type "help"');
    }, 1400);
    return;
  }
  let jar;
  try {
    jar = file(state.jar);
  } catch (e) {
    status = "Offline";
    throw e;
  }
  if (!fs.existsSync(jar)) {
    status = "Offline";
    check(false, "JAR missing. Check Advanced settings.");
  }
  const proc = spawn(
    env.JAVA_BIN || "java",
    ["-Xmx" + state.ram + "G", "-jar", jar, "nogui"],
    {
      cwd: root,
      env: Object.fromEntries(
        Object.entries(env).filter(([k]) => !k.startsWith("PANEL_")),
      ),
    },
  );
  child = proc;
  state.started = Date.now();
  proc.stdin.on("error", (e) => log(e.message, "ERROR"));
  for (const input of [proc.stdout, proc.stderr])
    createInterface({ input }).on("line", parse);
  proc.on("error", (err) => log(err.message, "ERROR"));
  proc.on("close", () => {
    child = null;
    stopped();
  });
}
function stopped() {
  status = "Offline";
  players = [];
  tps = null;
  state.online = false;
  save();
  log("Server stopped");
  if (restarting) {
    restarting = false;
    try {
      start();
    } catch (e) {
      status = "Offline";
      log(e.message, "ERROR");
    }
  }
}
function power(action) {
  if (action === "Start") return start();
  check(
    ["Stop", "Restart"].includes(action) &&
      ["Online", "Starting"].includes(status) &&
      (child || status === "Online"),
    "Server is busy",
  );
  restarting = action === "Restart";
  status = restarting ? "Restarting" : "Stopping";
  log("Stopping server");
  if (demo) setTimeout(stopped, 1000);
  else child.stdin.write("stop\n");
}
function command(value) {
  check(status === "Online", "Server offline");
  check(
    typeof value === "string" && value.length <= 512 && !/[\r\n\0]/.test(value),
  );
  const cmd = value.trim().replace(/^\//, "");
  if (cmd === "stop") return power("Stop");
  log("> " + cmd, "CMD");
  if (!demo) return child.stdin.write(cmd + "\n");
  const [action, name, entry] = cmd.split(" ");
  if (action === "list") log(players.join(", ") || "No players online");
  else if (action === "say") log("[Server] " + cmd.slice(4), "CHAT");
  else if (action === "tps") log("TPS: 20.0");
  else if (action === "save-all") log("Saved the game");
  else if (action === "help")
    log(
      "Demo commands: list, say, tps, save-all, kick, ban, pardon, op, deop, whitelist add/remove, stop",
    );
  else if (
    ["kick", "ban", "pardon", "op", "deop", "whitelist"].includes(action)
  ) {
    const target = action === "whitelist" ? entry : name;
    check(/^\w{1,16}$/.test(target || ""));
    if (["kick", "ban"].includes(action))
      players = players.filter((p) => p !== target);
    const list =
      action === "whitelist"
        ? "allowed"
        : ["op", "deop"].includes(action)
          ? "ops"
          : "banned";
    if (action !== "kick")
      state[list] =
        ["ban", "op"].includes(action) || name === "add"
          ? [...new Set([...state[list], target])]
          : state[list].filter((n) => n !== target);
    log("Applied " + cmd);
    save();
  } else log("Unknown demo command. Type help for available commands.", "WARN");
}
function audit(user, message) {
  state.audit.unshift({ user, message, date: Date.now() });
  state.audit.length = Math.min(300, state.audit.length);
  save();
}
let metrics = [];
function record(cpu, memory, ticks) {
  metrics.push([cpu, memory, players.length, ticks]);
  metrics = metrics.slice(-60);
}
if (demo && state.online)
  for (let i = 0; i < 60; i++)
    metrics.push([
      22 + Math.random() * 14 + Math.sin(i / 3) * 6 + (i % 13 === 0 ? 18 : 0),
      3.7 + i * 0.012 + Math.random() * 0.25 + Math.sin(i / 5) * 0.16,
      Math.min(12, 6 + Math.floor(i / 9) + Math.round(Math.sin(i / 3))),
      20 - (i % 11 === 0 ? 0.34 : Math.random() * 0.06),
    ]);
async function sample() {
  if (status !== "Online") return record(0, 0, 0);
  if (demo) {
    const phase = Date.now() / 16000;
    return record(
      Math.round(30 + Math.sin(phase) * 5 + Math.random() * 9),
      state.ram * (0.55 + Math.sin(phase / 2) * 0.036 + Math.random() * 0.02),
      Math.random() < 0.13 ? 19.8 : 20,
    );
  }
  try {
    const stats = await pidusage(child.pid);
    record(stats.cpu, stats.memory / 2 ** 30, tps);
  } catch {}
}
sample();
setInterval(sample, 4000);
setInterval(() => {
  if (
    !demo &&
    status === "Online" &&
    /paper|spigot|purpur/i.test(state.software)
  )
    child.stdin.write("tps\n");
}, 30000);
function playerList(key) {
  if (demo) return state[key];
  try {
    return JSON.parse(
      fs.readFileSync(
        file(
          { allowed: "whitelist", banned: "banned-players", ops: "ops" }[key] +
            ".json",
        ),
      ),
    ).map((p) => p.name);
  } catch {
    return [];
  }
}
function backup() {
  check(
    status === "Offline" || demo,
    "Stop the server for a consistent backup",
  );
  const id = String(Date.now()),
    tmp = path.join(backups, id + ".tmp");
  fs.cpSync(root, tmp, {
    recursive: true,
    filter: (p) => !fs.lstatSync(p).isSymbolicLink(),
  });
  fs.renameSync(tmp, path.join(backups, id));
}
function snapshotId(id) {
  check(
    /^\d{13}$/.test(id) && fs.existsSync(path.join(backups, id)),
    "Backup unavailable",
  );
  return path.join(backups, id);
}
function restore(id) {
  check(status === "Offline", "Stop the server before restoring");
  const from = snapshotId(id),
    tmp = root + ".restore",
    old = root + ".previous";
  check(
    !fs.existsSync(tmp) && !fs.existsSync(old),
    "Review existing restore folders first",
  );
  check(
    fs.statSync(root).dev === fs.statSync(backups).dev,
    "Restore requires backup storage on the same filesystem as the server",
  );
  fs.cpSync(from, tmp, { recursive: true });
  fs.renameSync(root, old);
  try {
    fs.renameSync(tmp, root);
  } catch (error) {
    fs.renameSync(old, root);
    throw error;
  }
  fs.renameSync(old, path.join(backups, String(Date.now())));
}
setInterval(() => {
  for (const job of state.jobs)
    if (job.next <= Date.now()) {
      job.next = Date.now() + job.hours * 3600000;
      try {
        if (job.action === "Backup") backup();
        else power(job.action);
        audit("Scheduler", job.action);
      } catch (e) {
        audit("Scheduler", job.action + " failed — " + e.message);
      }
    }
}, 10000);
const app = express(),
  sessions = new Map();
setInterval(() => {
  for (const [key, session] of sessions)
    if (session.expires < Date.now()) sessions.delete(key);
}, 60000);
app.use(express.static("dist"));
app.use(express.json({ limit: "2mb" }));
let attempts = [];
app.post("/api/:action", (req, res) => {
  const { action } = req.params,
    b = req.body;
  check(
    req.get("x-panel") === "1" &&
      (!req.get("origin") ||
        new URL(req.get("origin")).host === req.get("host")),
    "Invalid origin",
    403,
  );
  res.set("Cache-Control", "no-store");
  const cookie = req.headers.cookie?.match(/(?:^|; )bp=([a-f0-9]+)/)?.[1];
  const demoKey = req.headers.cookie?.match(/(?:^|; )bpowner=([a-f0-9]+)/)?.[1];
  const demoAccess = demo && (!state.demoKey || state.demoKey === demoKey);
  const session = sessions.get(cookie);
  let user = state.users.find(
    (u) => u.name === session?.name && session.expires > Date.now(),
  );
  function signIn(account) {
    if (demo && account.role === "Owner" && !demoKey) {
      res.cookie("bpowner", token(), {
        httpOnly: true,
        sameSite: "strict",
        maxAge: 31536000000,
      });
    }
    const key = token();
    sessions.set(key, { name: account.name, expires: Date.now() + 86400000 });
    res.cookie("bp", key, {
      httpOnly: true,
      sameSite: "strict",
      maxAge: 86400000,
      secure: req.get("x-forwarded-proto") === "https",
    });
    user = account;
  }
  if (action === "login") {
    if (demoAccess && b.demo) signIn(state.users[0]);
    else {
      attempts = attempts.filter((t) => Date.now() - t < 60000);
      check(attempts.length < 20, "Try again in one minute", 429);
      attempts.push(Date.now());
      const account = state.users.find((u) => u.name === b.name);
      check(
        account &&
          typeof b.password === "string" &&
          timingSafeEqual(
            Buffer.from(account.password),
            Buffer.from(hash(b.password, account.password.split(":")[0])),
          ),
        "Invalid username or password",
      );
      signIn(account);
      audit(user.name, "Signed in");
    }
  }
  if (action === "logout") {
    sessions.delete(cookie);
    res.clearCookie("bp");
    return res.json({ demo });
  }
  if (!user && demoAccess && action === "state" && !cookie && !b.loggedOut)
    signIn(state.users[0]);
  if (!user) return res.status(401).json({ demo: demoAccess });
  const permissions = roles[user.role],
    can = (p) => permissions.includes(p);
  function need(p) {
    check(can(p), "Access denied", 403);
  }
  if (["state", "login"].includes(action)) {
    const {
      name,
      address,
      software,
      ram,
      jar,
      started,
      jobs,
      audit: history,
      users,
    } = state;
    const props = properties();
    return res.json({
      demo,
      name,
      address,
      software,
      ram,
      started,
      status,
      metrics,
      players,
      me: user.name,
      role: user.role,
      permissions,
      max: props["max-players"] || 20,
      logs: can("console") ? logs : undefined,
      jar: can("settings") ? jar : undefined,
      props: can("settings")
        ? Object.fromEntries(Object.keys(fields).map((k) => [k, props[k]]))
        : undefined,
      allowed: can("players") ? playerList("allowed") : [],
      ops: can("players") ? playerList("ops") : [],
      banned: can("players") ? playerList("banned") : [],
      jobs: can("schedules") ? jobs : [],
      history: can("activity") ? history : [],
      users: can("users")
        ? users.map(({ name, role }) => ({ name, role }))
        : [],
      roles: can("users") ? roles : {},
      backups: can("backups")
        ? fs
            .readdirSync(backups)
            .filter((id) => /^\d+$/.test(id))
            .sort()
            .reverse()
        : [],
    });
  }
  let message = action;
  switch (action) {
    case "power":
      need("power");
      power(b.value);
      message = b.value + " server";
      break;
    case "command":
      need("console");
      command(b.value);
      message = "Ran console command";
      break;
    case "player": {
      need("players");
      check(
        [
          "kick",
          "ban",
          "pardon",
          "whitelist add",
          "whitelist remove",
          "op",
          "deop",
        ].includes(b.action) &&
          typeof b.name === "string" &&
          /^\w{1,16}$/.test(b.name),
      );
      if (["op", "deop"].includes(b.action)) need("console");
      message = b.action + " " + b.name;
      command(message);
      break;
    }
    case "user": {
      need("users");
      check(
        typeof b.name === "string" &&
          /^[\w.-]{2,32}$/.test(b.name) &&
          b.name !== user.name,
        "Choose another username",
      );
      let account = state.users.find((u) => u.name === b.name);
      if (b.remove) {
        check(account);
        state.users = state.users.filter((u) => u !== account);
      } else {
        check(Object.hasOwn(roles, b.role) && b.role !== "Owner");
        check(
          Boolean(account) === Boolean(b.edit),
          "Username already taken or account no longer exists",
        );
        if (!account || b.password)
          check(
            typeof b.password === "string" && b.password.length >= 12,
            "Use at least 12 characters",
          );
        if (!account) {
          if (demo && !state.demoKey) {
            check(demoKey, "Reload the panel before adding users");
            state.demoKey = demoKey;
            for (const [key, s] of sessions)
              if (s.name === user.name && key !== cookie) sessions.delete(key);
          }
          account = { name: b.name };
          state.users.push(account);
        }
        account.role = b.role;
        if (b.password) account.password = hash(b.password);
      }
      for (const [id, s] of sessions)
        if (s.name === b.name) sessions.delete(id);
      message = b.remove ? "Removed " + b.name : b.name + " assigned " + b.role;
      break;
    }
    case "settings": {
      need("settings");
      for (const k of ["name", "address", "software", "jar"])
        check(typeof b[k] === "string" && b[k].trim() && b[k].length < 100);
      check(
        /^[\w.-]+\.jar$/.test(b.jar) &&
          Number.isInteger(+b.ram) &&
          +b.ram >= 1 &&
          +b.ram <= 256,
        "Check RAM and JAR filename",
      );
      writeProperties(b.props);
      for (const k of ["name", "address", "software", "jar"]) state[k] = b[k];
      state.ram = +b.ram;
      message = "Changed server settings";
      break;
    }
    case "files": {
      need("files");
      const p = file(b.path);
      if (fs.statSync(p).isDirectory())
        return res.json({
          items: fs
            .readdirSync(p, { withFileTypes: true })
            .filter((i) => i.isFile() || i.isDirectory())
            .map((i) => ({ name: i.name, folder: i.isDirectory() })),
        });
      check(fs.statSync(p).size <= 1048576, "File exceeds 1 MB");
      const content = fs.readFileSync(p, "utf8");
      check(!content.includes("\0") && !content.includes("�"), "Binary file");
      return res.json({ content });
    }
    case "write": {
      need("files");
      check(
        /\.(txt|json|yml|yaml|properties|toml|conf|cfg)$/i.test(b.path) &&
          typeof b.content === "string" &&
          Buffer.byteLength(b.content) <= 1048576,
        "Choose a text configuration file up to 1 MB",
      );
      fs.writeFileSync(file(b.path), b.content, {
        flag: b.create ? "wx" : "w",
      });
      message = "Saved " + b.path;
      break;
    }
    case "backup":
      need("backups");
      backup();
      message = "Created backup";
      break;
    case "restore":
      need("backups");
      restore(b.id);
      message = "Restored backup";
      break;
    case "deleteBackup":
      need("backups");
      fs.rmSync(snapshotId(b.id), { recursive: true });
      message = "Deleted backup";
      break;
    case "schedule": {
      need("schedules");
      if (b.remove) state.jobs = state.jobs.filter((j) => j.id !== b.remove);
      else {
        check(
          ["Start", "Stop", "Restart", "Backup"].includes(b.action) &&
            [1, 6, 12, 24, 168].includes(+b.hours),
        );
        state.jobs.push({
          action: b.action,
          hours: +b.hours,
          next: Date.now() + b.hours * 3600000,
          id: token(),
        });
      }
      message = "Updated schedule";
      break;
    }
    default:
      check(false, "Unknown action");
  }
  audit(user.name, message);
  res.json({ ok: true });
});
app.use((e, req, res, next) =>
  res
    .status(e.status || 400)
    .json({ error: e.code === "EEXIST" ? "File already exists" : e.message }),
);
function shutdown() {
  restarting = false;
  if (!child) process.exit();
  child.once("close", () => process.exit());
  child.stdin.write("stop\n");
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
app.listen(Number(env.PORT || 5173), "127.0.0.1", () =>
  console.log("Blockport running at http://127.0.0.1:" + (env.PORT || 5173)),
);
