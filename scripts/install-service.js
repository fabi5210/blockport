import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:net";
import { userInfo } from "node:os";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { createInterface } from "node:readline/promises";

const cwd = process.cwd();
const { username, homedir } = userInfo();
const node = process.execPath;
const mac = process.platform === "darwin";
const configFile = ".blockport/service.json";
const editing = process.argv[2] === "--edit";
if (editing && !fs.existsSync(configFile))
  throw Error("Run sh start.sh first to install Blockport");
const previous = fs.existsSync(configFile)
  ? JSON.parse(fs.readFileSync(configFile, "utf8"))
  : {};
const savedHost = previous.PANEL_HOST || "127.0.0.1";
const savedPort = Number(previous.PORT || 5173);

async function chooseHost(prompt) {
  if (process.env.PANEL_HOST !== undefined) {
    const host = process.env.PANEL_HOST || "127.0.0.1";
    if (!["127.0.0.1", "0.0.0.0"].includes(host))
      throw Error("PANEL_HOST must be 127.0.0.1 or 0.0.0.0");
    return host;
  }
  if (!prompt) return savedHost;
  console.log("Panel access\n  1  This machine only (127.0.0.1)\n  2  All IPv4 interfaces (0.0.0.0)");
  while (true) {
    const answer = (await prompt.question(`Choose 1 or 2 [${savedHost === "0.0.0.0" ? 2 : 1}]: `)).trim();
    if (!answer) return savedHost;
    if (answer === "1" || answer === "127.0.0.1") return "127.0.0.1";
    if (answer === "2" || answer === "0.0.0.0") return "0.0.0.0";
  }
}

function checkPort(host, port) {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(port, host, () => probe.close(resolve));
  });
}

async function choosePort(prompt, host) {
  const interactive = prompt && process.env.PORT === undefined;
  while (true) {
    const answer = interactive
      ? (await prompt.question(`Panel port [${savedPort}]: `)).trim()
      : process.env.PORT;
    const value = answer || (process.env.PORT === "" ? "5173" : String(savedPort));
    const port = Number(value);
    try {
      if (!/^\d+$/.test(value) || port < 1 || port > 65535)
        throw Error("Enter a port between 1 and 65535.");
      // The installed service may already be listening on its saved port.
      if (!fs.existsSync(configFile) || port !== savedPort)
        await checkPort(host, port);
      return port;
    } catch (error) {
      if (!interactive) throw error;
      console.error(error.code === "EADDRINUSE" ? `Port ${port} is already in use.` : error.message);
    }
  }
}

const config = { PANEL_MODE: "live" };
for (const key of ["MC_DIR", "PANEL_DATA", "JAVA_BIN"]) {
  const value = editing ? previous[key] : process.env[key] ?? previous[key];
  if (value) config[key] = value;
}
const prompt = process.stdin.isTTY
  ? createInterface({ input: process.stdin, output: process.stderr })
  : null;
if (editing && !prompt && process.env.PANEL_HOST === undefined && process.env.PORT === undefined)
  throw Error("Set PANEL_HOST or PORT when running edit.sh without a terminal");
try {
  if (editing && prompt)
    console.log("Changing the address or port restarts Blockport and stops running Minecraft servers.");
  config.PANEL_HOST = await chooseHost(prompt);
  config.PORT = String(await choosePort(prompt, config.PANEL_HOST));
} finally {
  prompt?.close();
}
const port = Number(config.PORT);
if (editing && config.PANEL_HOST === savedHost && port === savedPort) {
  console.log(`Panel already listens on ${savedHost}:${savedPort}`);
  process.exit(0);
}
const env = {
  HOME: homedir,
  PATH: path.dirname(node) + ":/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin",
  ...config,
};
let password = process.env.PANEL_PASSWORD;
delete process.env.PANEL_PASSWORD;
const db = path.resolve(config.PANEL_DATA || ".blockport", "live/state.json");
if (fs.existsSync(db)) {
  const savedRoot = JSON.parse(fs.readFileSync(db)).root;
  const root = config.MC_DIR ? fs.realpathSync(config.MC_DIR) : null;
  if (savedRoot && savedRoot !== root)
    throw Error("Set MC_DIR to the existing server directory or choose a separate PANEL_DATA directory");
} else {
  if (editing) throw Error("Run sh start.sh first to initialize the live database");
  if (!password) {
    if (!process.stdin.isTTY)
      throw Error("Set PANEL_PASSWORD for a non-interactive first installation");
    // Omit the output stream so terminal editing never echoes the password.
    const prompt = createInterface({ input: process.stdin, terminal: true });
    try {
      do {
        process.stderr.write("Choose a password for admin (6+ characters): ");
        password = await prompt.question("");
        process.stderr.write("\n");
      } while (password.length < 6);
    } finally {
      prompt.close();
    }
  }
  execFileSync(node, ["server.js", "--init-only"], {
    env: { ...env, PANEL_PASSWORD: password },
    stdio: "inherit",
  });
}

function unit() {
  // systemd expands specifiers even in quoted values.
  const escape = value => value.replaceAll("%", "%%");
  const quote = value => escape(JSON.stringify(value));
  return `[Unit]
Description=Blockport Minecraft control panel
After=network.target

[Service]
User=${username}
WorkingDirectory=${escape(cwd)}
ExecStart=${quote(node).replaceAll("$", "$$$$")} server.js
${Object.entries(env).map(([k,v]) => "Environment=" + quote(k + "=" + v)).join("\n")}
Restart=on-failure
RestartSec=5
KillMode=mixed
TimeoutStopSec=120
UMask=0077

[Install]
WantedBy=multi-user.target
`;
}

const label = "com.blockport.panel";
function plist() {
  const xml = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>UserName</key><string>${xml(username)}</string>
<key>WorkingDirectory</key><string>${xml(cwd)}</string>
<key>ProgramArguments</key><array><string>${xml(node)}</string><string>server.js</string></array>
<key>EnvironmentVariables</key><dict>
${Object.entries(env).map(([k,v]) => `<key>${k}</key><string>${xml(v)}</string>`).join("\n")}
</dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ExitTimeOut</key><integer>120</integer>
<key>StandardOutPath</key><string>/var/log/blockport.log</string>
<key>StandardErrorPath</key><string>/var/log/blockport.log</string>
</dict></plist>
`;
}

if ([cwd, node, username, ...Object.values(env)].some(v => /[\r\n]/.test(v)))
  throw Error("Service paths and settings must be single lines");
const file = mac ? `${label}.plist` : "blockport.service";
const source = path.join(cwd, ".blockport", file);
const target = path.join(mac ? "/Library/LaunchDaemons" : "/etc/systemd/system", file);
fs.writeFileSync(source, mac ? plist() : unit());
const sudo = (...args) => execFileSync("sudo", args, { stdio: "inherit" });
if (mac) execFileSync("plutil", ["-lint", source], { stdio: "inherit" });
sudo("install", "-o", "root", "-g", mac ? "wheel" : "root", "-m", "644", source, target);
if (mac) {
  const service = "system/" + label;
  let loaded = true;
  try {
    execFileSync("sudo", ["launchctl", "print", service], { stdio: "ignore" });
  } catch {
    loaded = false;
  }
  if (loaded) sudo("launchctl", "bootout", service);
  sudo("launchctl", "enable", service);
  sudo("launchctl", "bootstrap", "system", target);
} else {
  sudo("systemctl", "daemon-reload");
  sudo("systemctl", "enable", file);
  sudo("systemctl", "restart", file);
}
fs.writeFileSync(configFile, JSON.stringify(config, null, 2) + "\n");
const url = "http://127.0.0.1:" + port;
for (let i = 0; i < 30; i++) {
  await delay(500);
  const response = await fetch(url, { signal: AbortSignal.timeout(1000) }).catch(() => null);
  if (response?.ok && (await response.text()).includes("Blockport")) {
    if (mac) {
      const status = execFileSync("sudo", ["launchctl", "print", "system/" + label], { encoding: "utf8" });
      if (!status.includes("state = running")) continue;
    } else {
      sudo("systemctl", "is-active", file);
    }
    console.log(`Blockport listening on ${config.PANEL_HOST}:${port} in live mode. Open ${url} on this machine.`);
    if (config.PANEL_HOST === "0.0.0.0")
      console.log(`On another device, use http://<server-ip>:${port}.`);
    process.exit(0);
  }
}
throw Error("Panel did not respond. Check " + (mac ? "/var/log/blockport.log" : "journalctl -u blockport"));
