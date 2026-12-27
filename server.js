import express from "express";
import { releaseCatalog, installRelease } from "./releases.js";
import { themes, nextTheme } from "./themes.js";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { isUtf8 } from "node:buffer";
import { pipeline } from "node:stream/promises";
import fs from "node:fs";
import path from "node:path";
import pidusage from "pidusage";

const env = process.env,
  demo = !env.MC_DIR && env.PANEL_MODE !== "live";
const panelPort = Number(env.PORT || 5173);
const data = path.resolve(
  env.PANEL_DATA || ".blockport",
  demo ? "demo" : "live",
);
const root = demo
  ? path.join(data, "server")
  : env.MC_DIR
    ? fs.realpathSync(env.MC_DIR)
    : null;
const backups = path.join(data, "backups"),
  db = path.join(data, "state.json");
if (root && (data.startsWith(root + "/") || data === root))
  throw Error("Keep PANEL_DATA outside MC_DIR");
fs.mkdirSync(root ? backups : data, { recursive: true, mode: 0o700 });
if (
  env.MC_DIR &&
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
if (!fs.existsSync(db) && !demo && !(env.PANEL_PASSWORD?.length >= 6))
  throw Error(
    "Set PANEL_PASSWORD to at least 6 characters for initial admin sign-in",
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
const fields = {
  "max-players": /^[1-9]\d{0,4}$/,
  difficulty: /^(easy|peaceful|normal|hard)$/,
  gamemode: /^(survival|creative|adventure|spectator)$/,
  pvp: /^(true|false)$/,
  "white-list": /^(true|false)$/,
  "view-distance": /^([3-9]|[12]\d|3[012])$/,
};

const panel = state;
const servers = new Map();
const instancesDir = path.join(data, "instances");
const catalog = releaseCatalog(data);
function selection(input, current) {
  if (input.distribution === undefined) return current;
  if (input.distribution === "Custom") return null;
  const type = input.distribution;
  const { versions } = catalog.snapshot();
  check(
    typeof type === "string" && Object.hasOwn(versions, type),
    "Select available server software",
  );
  const auto = input.minecraftVersion === "latest";
  let version = auto ? versions[type][0] : input.minecraftVersion;
  if (auto && current?.type === type) version = current.version;
  check(
    versions[type].includes(version) ||
      (current?.type === type && current.version === version),
    "Version unavailable for " + type,
  );
  return { type, version, auto };
}
function releaseName(release) {
  return release.type + " " + release.version;
}
function createRuntime(id, state, root, backups) {
  if (demo && state.release === undefined) {
    const [type, version] = state.software.split(" ");
    const versions = catalog.snapshot().versions;
    if (Object.hasOwn(versions, type) && versions[type].includes(version))
      state.release = { type, version, auto: false };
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
  function entry(name) {
    const p = file(name);
    check(p !== root, "Choose a file or folder");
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
  function writeProperties(values) {
    const p = propsFile();
    let lines = fs.existsSync(p)
      ? fs.readFileSync(p, "utf8").split(/\r?\n/)
      : [];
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
    players = id === "main" && status === "Online" ? [...names] : [],
    logs = [],
    tps = null,
    polls = 0;
  function log(message, level = "INFO", age = 0) {
    logs.push({
      time: new Date(Date.now() - age * 1000).toTimeString().slice(0, 8),
      level,
      message,
    });
    logs = logs.slice(-300);
  }
  if (id === "main" && demo && state.online) {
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
  // Plugins can replace /list, so ask for the built-in one where they exist.
  function pollPlayers() {
    polls++;
    child.stdin.write(
      /paper|spigot|purpur/i.test(state.software)
        ? "minecraft:list\n"
        : "list\n",
    );
  }
  function parse(line) {
    const text = line.replace(/\x1b\[[0-9;]*m|§./g, "").replace(/^.*?\]: /, "");
    if (/Done \([\d.]+s\)/.test(text) && status === "Starting") {
      status = "Online";
      pollPlayers();
    }
    // Plugins often rewrite join messages; the login and disconnect lines stay.
    const joined = text.match(
      /^(\.?\w+)(?:\[.*\] logged in with entity id| (?:\(formerly known as \w+\) )?joined the game)/,
    );
    const left = text.match(/^(\.?\w+) (?:left the game|lost connection:)/);
    if (joined) players = [...new Set([...players, joined[1]])];
    if (left) players = players.filter((n) => n !== left[1]);
    const list = text.match(
      /^There are \d+ of a max (?:of )?\d+ players online:(.*)/,
    );
    if (list) {
      players = list[1]
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      if (polls) return void polls--;
    }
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
  let installing;
  const controller = new AbortController();
  function start() {
    check(status === "Offline", "Server is busy");
    if (!state.release) return launch(["-jar", file(state.jar)]);
    status = "Preparing";
    installing = prepare()
      .catch((error) => {
        status = "Offline";
        log(error.message, "ERROR");
        audit("Installer", "Startup failed · " + error.message);
      })
      .finally(() => {
        installing = null;
      });
  }
  async function prepare() {
    const release = { ...state.release };
    if (release.auto)
      release.version = await catalog.latest(release.type, release.version);
    const name = releaseName(release);
    const signal = controller.signal;
    signal.throwIfAborted();
    if (!demo) {
      let entry = state.installed?.entry;
      if (
        state.installed?.name !== name ||
        !entry ||
        !fs.existsSync(file(entry))
      ) {
        if (
          state.previousRuntime ||
          state.installed ||
          fs.existsSync(file(state.jar)) ||
          fs.existsSync(file("world"))
        ) {
          log("Backing up before installing " + name);
          snapshot();
        }
        status = "Installing";
        entry = await installRelease({
          ...release,
          root,
          java: env.JAVA_BIN || "java",
          log,
          signal,
        });
        signal.throwIfAborted();
        state.installed = { name, entry };
        log("Installed " + name);
      }
    }
    state.release = release;
    state.software = name;
    delete state.previousRuntime;
    if (status === "Installing") audit("Installer", "Installed " + name);
    else save();
    const entry = state.installed?.entry;
    launch(
      demo
        ? []
        : release.type === "Forge"
          ? ["@" + entry]
          : ["-jar", file(entry)],
    );
  }
  function launch(args) {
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
    if (args[0] === "-jar" && !fs.existsSync(args[1])) {
      status = "Offline";
      check(false, "JAR missing. Check Advanced settings.");
    }
    const proc = spawn(
      env.JAVA_BIN || "java",
      ["-Xmx" + state.ram + "G", ...args, "nogui"],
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
    polls = 0;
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
      typeof value === "string" &&
        value.length <= 512 &&
        !/[\r\n\0]/.test(value),
    );
    const cmd = value.trim().replace(/^\//, "");
    if (cmd === "stop") return power("Stop");
    log("> " + cmd, "CMD");
    // A list typed by the user must show up in the console.
    if (/^(minecraft:)?list\b/.test(cmd)) polls = 0;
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
      check(/^\.?\w{1,16}$/.test(target || ""));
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
    } else
      log("Unknown demo command. Type help for available commands.", "WARN");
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
  if (id === "main" && demo && state.online)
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
  const sampling = setInterval(sample, 4000);
  const polling = setInterval(() => {
    if (
      !demo &&
      status === "Online" &&
      /paper|spigot|purpur/i.test(state.software)
    )
      child.stdin.write("tps\n");
  }, 30000);
  const roster = setInterval(() => {
    if (!demo && status === "Online") pollPlayers();
  }, 10000);
  function playerList(key) {
    if (demo) return state[key];
    try {
      return JSON.parse(
        fs.readFileSync(
          file(
            { allowed: "whitelist", banned: "banned-players", ops: "ops" }[
              key
            ] + ".json",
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
    snapshot();
  }
  function runtimeConfig() {
    const { release, software, installed, jar } = state;
    return { release, software, installed, jar };
  }
  function saveRuntime(id) {
    state.backupVersions ??= {};
    state.backupVersions[id] = state.previousRuntime ?? runtimeConfig();
    save();
  }
  function snapshot() {
    const id = String(Date.now()),
      tmp = path.join(backups, id + ".tmp");
    fs.cpSync(root, tmp, {
      recursive: true,
      filter: (p) => !fs.lstatSync(p).isSymbolicLink(),
    });
    fs.renameSync(tmp, path.join(backups, id));
    saveRuntime(id);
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
    const previous = String(Date.now());
    fs.renameSync(old, path.join(backups, previous));
    saveRuntime(previous);
    const prior = state.backupVersions[id];
    delete state.previousRuntime;
    if (prior) {
      state.release = prior.release ? { ...prior.release, auto: false } : null;
      state.software = prior.software;
      state.jar = prior.jar;
      state.installed = prior.installed;
    } else state.installed = null;
  }
  const scheduler = setInterval(() => {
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
  function handle(
    { action, b, user, permissions, can, need, cookie, demoKey },
    res,
  ) {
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
        users = panel.users,
      } = state;
      const props = properties();
      return res.json({
        demo,
        serverId: id,
        panelPort,
        theme: state.theme,
        servers: Array.from(servers.values(), (server) => server.summary()),
        catalog: can("settings") ? catalog.snapshot() : undefined,
        release: state.release,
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
    if (
      installing &&
      [
        "write",
        "mkdir",
        "rename",
        "delete",
        "settings",
        "restore",
        "backup",
        "deleteBackup",
      ].includes(action)
    )
      check(false, "Wait for server preparation to finish");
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
            /^\.?\w{1,16}$/.test(b.name),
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
        let account = panel.users.find((u) => u.name === b.name);
        if (b.remove) {
          check(account);
          panel.users = panel.users.filter((u) => u !== account);
        } else {
          check(Object.hasOwn(roles, b.role) && b.role !== "Owner");
          check(
            Boolean(account) === Boolean(b.edit),
            "Username already taken or account no longer exists",
          );
          if (!account || b.password)
            check(
              typeof b.password === "string" && b.password.length >= 6,
              "Use at least 6 characters",
            );
          if (!account) {
            if (demo && !panel.demoKey) {
              check(demoKey, "Reload the panel before adding users");
              panel.demoKey = demoKey;
              for (const [key, s] of sessions)
                if (s.name === user.name && key !== cookie)
                  sessions.delete(key);
            }
            account = { name: b.name };
            panel.users.push(account);
          }
          account.role = b.role;
          if (b.password) account.password = hash(b.password);
        }
        for (const [id, s] of sessions)
          if (s.name === b.name) sessions.delete(id);
        message = b.remove
          ? "Removed " + b.name
          : b.name + " assigned " + b.role;
        break;
      }
      case "settings": {
        need("settings");
        const release = selection(b, state.release);
        if (release) b.software = releaseName(release);
        const changeRuntime =
          state.release?.type !== release?.type ||
          state.release?.version !== release?.version;
        if (!demo && changeRuntime)
          check(
            status === "Offline",
            "Stop the server before switching software or version",
          );
        for (const k of ["name", "address", "software", "jar"])
          check(typeof b[k] === "string" && b[k].trim() && b[k].length < 100);
        check(
          /^[\w.-]+\.jar$/.test(b.jar) &&
            Number.isInteger(+b.ram) &&
            +b.ram >= 1 &&
            +b.ram <= 256,
          "Check RAM and JAR filename",
        );
        const theme = b.theme ?? state.theme;
        check(
          typeof theme === "string" && Object.hasOwn(themes, theme),
          "Unknown server theme",
        );
        writeProperties(b.props);
        if (!demo && changeRuntime && release)
          state.previousRuntime ??= runtimeConfig();
        if (!release) {
          delete state.previousRuntime;
          delete state.installed;
        }
        state.theme = theme;
        state.release = release;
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
              .flatMap((i) => {
                // A running server can remove files while they are listed.
                const info = fs.statSync(path.join(p, i.name), {
                  throwIfNoEntry: false,
                });
                return info
                  ? {
                      name: i.name,
                      folder: i.isDirectory(),
                      size: info.size,
                      modified: info.mtimeMs,
                    }
                  : [];
              })
              .sort(
                (a, b) => b.folder - a.folder || a.name.localeCompare(b.name),
              ),
          });
        check(
          fs.statSync(p).size <= 1048576,
          "Files over 1 MB cannot be edited here. Download it instead.",
        );
        const content = fs.readFileSync(p);
        check(
          isUtf8(content) && !content.includes(0),
          "This is not a text file. Download it instead.",
        );
        return res.json({ content: content.toString("utf8") });
      }
      case "write": {
        need("files");
        check(
          typeof b.content === "string" &&
            Buffer.byteLength(b.content) <= 1048576,
          "Text files can be up to 1 MB",
        );
        fs.writeFileSync(entry(b.path), b.content, {
          flag: b.create ? "wx" : "w",
        });
        message = "Saved " + b.path;
        break;
      }
      case "mkdir":
        need("files");
        fs.mkdirSync(entry(b.path));
        message = "Created folder " + b.path;
        break;
      case "rename": {
        need("files");
        const from = entry(b.path),
          to = entry(b.to);
        check(!fs.existsSync(to), "Something with that name already exists");
        fs.renameSync(from, to);
        message = "Moved " + b.path + " to " + b.to;
        break;
      }
      case "delete": {
        need("files");
        check(Array.isArray(b.paths) && b.paths.length, "Nothing selected");
        // Validate everything first so a bad path deletes nothing.
        for (const target of b.paths.map(entry))
          fs.rmSync(target, { recursive: true, force: true });
        message =
          b.paths.length > 1
            ? "Deleted " + b.paths.length + " items"
            : "Deleted " + b.paths[0];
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
        if (state.backupVersions) delete state.backupVersions[b.id];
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
  }
  function summary() {
    return {
      id,
      name: state.name,
      theme: state.theme,
      software: state.software,
      status,
      port: Number(properties()["server-port"] || 25565),
    };
  }
  function shutdown() {
    clearInterval(sampling);
    clearInterval(polling);
    clearInterval(roster);
    clearInterval(scheduler);
    restarting = false;
    controller.abort();
    if (!child) return installing;
    return new Promise((resolve) => {
      child.once("close", resolve);
      child.stdin.write("stop\n");
    });
  }
  const preparing = () => Boolean(installing);
  return { handle, summary, shutdown, audit, file, entry, preparing };
}

if (root) {
  panel.theme ??= "sunset";
  servers.set("main", createRuntime("main", panel, root, backups));
}
panel.instances ??= {};
function loadInstance(id, config) {
  const dir = path.join(instancesDir, id);
  return createRuntime(
    id,
    config,
    path.join(dir, "server"),
    path.join(dir, "backups"),
  );
}
const configuredServers = Object.values(panel.instances);
if (root) configuredServers.unshift(panel);
for (const [id, config] of Object.entries(panel.instances)) {
  config.theme ??= nextTheme(configuredServers);
  servers.set(id, loadInstance(id, config));
}

function createServer(input, user) {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const ram = Number(input.ram),
    port = Number(input.port),
    max = Number(input.max);
  check(
    name && name.length <= 48 && !/[\r\n\0]/.test(name),
    "Enter a server name up to 48 characters",
  );
  check(
    Number.isInteger(port) && port >= 1024 && port <= 65535,
    "Choose a port from 1024 to 65535",
  );
  check(port !== panelPort, "That port is used by the control panel");
  check(
    Number.isInteger(ram) && ram >= 1 && ram <= 256,
    "Choose 1 to 256 GB of memory",
  );
  check(
    Number.isInteger(max) && max >= 1 && max <= 99999,
    "Check the player limit",
  );
  check(
    typeof input.gamemode === "string" &&
      fields.gamemode.test(input.gamemode) &&
      typeof input.difficulty === "string" &&
      fields.difficulty.test(input.difficulty),
    "Invalid game settings",
  );
  for (const server of servers.values()) {
    const existing = server.summary();
    check(
      existing.name.toLowerCase() !== name.toLowerCase(),
      "A server already has that name",
    );
    check(
      existing.port !== port,
      "That port is already in use by another server",
    );
  }
  const theme =
    input.theme ??
    nextTheme(Array.from(servers.values(), (server) => server.summary()));
  check(
    typeof theme === "string" && Object.hasOwn(themes, theme),
    "Unknown server theme",
  );
  const release = selection(input, null);
  check(
    input.distribution !== "Custom" && (root || release),
    "Select a distribution for this server",
  );
  const software = release
    ? releaseName(release)
    : demo
      ? input.software
      : panel.software;
  if (demo && !release)
    check(
      ["Paper 1.21.4", "Vanilla 1.21.4"].includes(software),
      "Choose server software",
    );
  if (!demo)
    check(
      input.eula === "on",
      "Accept the Minecraft EULA to create this server",
    );
  const id = token();
  const dir = path.join(instancesDir, id);
  const target = path.join(dir, "server");
  const config = {
    name,
    theme,
    release,
    software,
    ram,
    jar: "server.jar",
    address: "localhost:" + port,
    started: 0,
    online: false,
    jobs: [],
    banned: [],
    allowed: [],
    ops: [],
    audit: [{ user, message: "Created server", date: Date.now() }],
  };
  fs.mkdirSync(instancesDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(dir, { mode: 0o700 });
  let runtime;
  try {
    fs.mkdirSync(target);
    fs.mkdirSync(path.join(dir, "backups"));
    if (!demo) {
      if (!release) {
        const jar = servers.get("main").file(panel.jar);
        check(
          fs.statSync(jar, { throwIfNoEntry: false })?.isFile(),
          "Configure the primary server JAR in Startup first",
        );
        fs.copyFileSync(jar, path.join(target, config.jar));
      }
      fs.writeFileSync(path.join(target, "eula.txt"), "eula=true\n");
    }
    const props = {
      "server-port": port,
      "max-players": max,
      gamemode: input.gamemode,
      difficulty: input.difficulty,
      pvp: true,
      "view-distance": 10,
      "white-list": input.whitelist === "on",
    };
    fs.writeFileSync(
      path.join(target, "server.properties"),
      Object.entries(props)
        .map(([k, v]) => k + "=" + v + "\n")
        .join(""),
    );
    runtime = loadInstance(id, config);
    panel.instances[id] = config;
    save();
    servers.set(id, runtime);
    return id;
  } catch (error) {
    runtime?.shutdown();
    delete panel.instances[id];
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}
const app = express(),
  sessions = new Map();
setInterval(() => {
  for (const [key, session] of sessions)
    if (session.expires < Date.now()) sessions.delete(key);
}, 60000);
app.use(express.static("dist"));
app.use(express.json({ limit: "2mb" }));
let attempts = [];
function sameOrigin(req) {
  check(
    req.get("x-panel") === "1" &&
      (!req.get("origin") ||
        new URL(req.get("origin")).host === req.get("host")),
    "Invalid origin",
    403,
  );
}
function fileAccess(req) {
  const cookie = req.headers.cookie?.match(/(?:^|; )bp=([a-f0-9]+)/)?.[1];
  const session = sessions.get(cookie);
  const user = state.users.find(
    (u) => u.name === session?.name && session.expires > Date.now(),
  );
  check(user, "Sign in again", 401);
  check(roles[user.role].includes("files"), "Access denied", 403);
  const server = servers.get(req.query.serverId || "main");
  check(server, "Server unavailable", 404);
  return { user, server };
}

app.get("/api/download", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const { user, server } = fileAccess(req);
  const paths = [req.query.path ?? ""].flat();
  const targets = paths.map(server.file);
  const stats = targets.map((p) => fs.statSync(p));
  server.audit(user.name, "Downloaded " + (paths.join(", ") || "all files"));
  if (targets.length === 1 && stats[0].isFile())
    return res.download(targets[0], { dotfiles: "allow" });
  const parent =
    targets.length === 1 ? path.dirname(targets[0]) : commonParent(targets);
  const single = targets.length === 1 && paths[0];
  res.attachment(
    (single ? path.basename(targets[0]) : "server-files") + ".tar.gz",
  );
  // The "./" prefix stops tar reading names such as "@x" or "-x" as options.
  const tar = spawn("tar", [
    "-czf",
    "-",
    "-C",
    parent,
    ...targets.map((p) => "./" + path.relative(parent, p)),
  ]);
  tar.stderr.resume();
  tar.on("error", () => res.destroy());
  // Exit code 1 means a running server changed a file while it was read.
  tar.on("close", (code) =>
    code === 0 || code === 1 ? res.end() : res.destroy(),
  );
  res.on("close", () => tar.kill());
  tar.stdout.pipe(res, { end: false });
});
function commonParent(targets) {
  let parent = path.dirname(targets[0]);
  while (!targets.every((p) => p.startsWith(parent + path.sep)))
    parent = path.dirname(parent);
  return parent;
}

app.put("/api/upload", async (req, res) => {
  sameOrigin(req);
  const { user, server } = fileAccess(req);
  check(!server.preparing(), "Wait for server preparation to finish");
  const name = req.query.path,
    overwrite = req.query.overwrite === "1";
  const target = server.entry(name);
  function checkTarget() {
    const existing = fs.statSync(target, { throwIfNoEntry: false });
    check(!existing?.isDirectory(), "A folder has that name", 409);
    check(!existing || overwrite, "File already exists", 409);
  }
  checkTarget();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  // Write beside the target so a failed upload never leaves a partial file.
  const partial = path.join(path.dirname(target), ".upload-" + token());
  try {
    await pipeline(req, fs.createWriteStream(partial, { flags: "wx" }));
    checkTarget();
    fs.renameSync(partial, target);
  } finally {
    fs.rmSync(partial, { force: true });
  }
  server.audit(user.name, "Uploaded " + name);
  res.json({ ok: true });
});

app.post("/api/:action", (req, res) => {
  const { action } = req.params,
    b = req.body;
  sameOrigin(req);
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
      servers.values().next().value?.audit(user.name, "Signed in");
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

  if (action === "createServer") {
    need("users");
    return res.json({ serverId: createServer(b, user.name) });
  }
  let server = servers.get(b.serverId ?? "main");
  if (!server && (action === "state" || action === "login")) {
    server = servers.values().next().value;
    if (!server)
      return res.json({
        demo,
        me: user.name,
        role: user.role,
        permissions,
        servers: [],
        panelPort,
        catalog: can("settings") ? catalog.snapshot() : undefined,
      });
  }
  check(server, "Server unavailable", 404);
  return server.handle(
    { action, b, user, permissions, can, need, cookie, demoKey },
    res,
  );
});
app.use((e, req, res, next) =>
  res
    .status(e.status || 400)
    .json({ error: e.code === "EEXIST" ? "File already exists" : e.message }),
);

async function shutdown() {
  await Promise.all(
    Array.from(servers.values(), (server) => server.shutdown()),
  );
  process.exit();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
const host = !demo && env.PANEL_HOST === "0.0.0.0" ? "0.0.0.0" : "127.0.0.1";
const listener = app.listen(panelPort, host, () =>
  console.log(`Blockport listening on ${host}:${panelPort}`),
);
// Node stops requests after five minutes, which cuts off large uploads.
listener.requestTimeout = 6 * 3600000;
