import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource/jetbrains-mono/400.css";
import * as I from "lucide-react";
import "./style.css";
import { themes, nextTheme } from "./themes.js";

const pages = {
  Overview: [I.LayoutDashboard],
  Console: [I.SquareTerminal, "console"],
  Players: [I.Users],
  "File manager": [I.FolderOpen, "files"],
  Backups: [I.DatabaseBackup, "backups"],
  Schedules: [I.CalendarClock, "schedules"],
  "Users & access": [I.ShieldCheck, "users"],
  "Activity log": [I.History, "activity"],
  Settings: [I.Settings, "settings"],
  Startup: [I.Rocket, "settings"],
  "Server properties": [I.SlidersHorizontal, "files"],
};
const clock = (t) => new Date(+t).toLocaleString();
const time = (t) => {
  const m = Math.floor((Date.now() - t) / 60000);
  return [
    m >= 1440 && Math.floor(m / 1440) + "d",
    m >= 60 && (Math.floor(m / 60) % 24) + "h",
    (m % 60) + "m",
  ]
    .filter(Boolean)
    .join(" ");
};
const palettes = [
  "402821 754631 e1a16d 483f75",
  "d1edf9 79bdd5 ffd4b4 387298",
  "402619 995129 e6a05d 36915d",
  "241833 51356d a476c4 e482fc",
  "301e1a 4c3226 c38561 504cc0",
  "936336 e8bb61 f8bc85 41799f",
  "11272a 2c6961 e3a476 2eb499",
];
function Face({ name, size = 32 }) {
  const ref = useRef();
  const index = [
    "Oakley",
    "LunaPixel",
    "CraftMaster",
    "EnderFox",
    "Steve",
    "BirchBoy",
    "admin",
  ].indexOf(name);
  const colors = (palettes[index] || palettes[name.length % 7])
    .split(" ")
    .concat(["fff", "bd7658", "713b32"]);
  useEffect(() => {
    const ctx = ref.current.getContext("2d");
    const rows = [
      "00100010",
      "01001100",
      index % 2 ? "11011001" : "01221120",
      "12222221",
      "24322342",
      "22255222",
      index === 4 ? "22000022" : "22266222",
      index === 4 ? "22000022" : "12222221",
    ];
    rows.forEach((row, y) =>
      [...row].forEach((n, x) => {
        ctx.fillStyle = "#" + colors[n];
        ctx.fillRect(x, y, 1, 1);
      }),
    );
  }, [name]);
  return (
    <canvas
      className="face"
      ref={ref}
      width="8"
      height="8"
      style={{ width: size, height: size }}
    />
  );
}
function Modal({ title, close, children }) {
  useEffect(() => {
    const key = (e) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <div
      className="shade"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <section role="dialog" aria-modal="true" aria-label={title}>
        <header>
          {title}
          <button className="icon" onClick={close}>
            <I.X />
          </button>
        </header>
        <div className="body">{children}</div>
      </section>
    </div>
  );
}
function Field({ label, name, value, options, ...props }) {
  return (
    <label>
      {label}
      {options ? (
        <select name={name} defaultValue={value} {...props}>
          {options.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      ) : (
        <input name={name} defaultValue={value} required {...props} />
      )}
    </label>
  );
}
function Graph({ data, color, index }) {
  const values = data.map((row) => row[index] || 0);
  const lower = [
    0,
    Math.max(0, Math.min(...values) - 0.6),
    Math.max(0, Math.min(...values) - 3),
    Math.max(0, Math.min(...values) - 0.32),
  ][index];
  const upper = Math.max(...values, lower + 0.1);
  const points = values
    .map((v, i) =>
      [
        (100 * i) / Math.max(1, values.length - 1),
        39 - ((v - lower) / (upper - lower)) * 32,
      ].join(","),
    )
    .join(" ");
  return (
    <svg className="graph" viewBox="0 0 100 42" preserveAspectRatio="none">
      <defs>
        <linearGradient id={"g" + index} x2="0" y2="1">
          <stop stopColor={color} stopOpacity=".33" />
          <stop offset="100%" stopColor={color} stopOpacity=".02" />
        </linearGradient>
      </defs>
      <polygon
        points={"0,44 " + points + " 100,44"}
        fill={"url(#g" + index + ")"}
      />
      <polyline
        points={points}
        fill="none"
        stroke={color}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeWidth="1.7"
      />
    </svg>
  );
}
function Metrics({ s }) {
  const [cpu, mem, , tps] =
    s.status === "Online" ? s.metrics.at(-1) || [] : [0, 0, 0, 0];
  return (
    <div className="metrics">
      {[
        [
          I.Cpu,
          "CPU usage",
          cpu == null ? "—" : Math.round(cpu) + "%",
          "",
          "#5ce5b0",
        ],
        [
          I.MemoryStick,
          "Memory",
          mem == null ? "—" : mem.toFixed(1),
          " / " + s.ram + " GB",
          "#a78bfa",
        ],
        [I.Users, "Players", s.players.length, " / " + s.max, "#62b0ff"],
        [
          I.Activity,
          "Server TPS",
          tps == null ? "—" : tps.toFixed(1),
          " / 20",
          "#ffb467",
        ],
      ].map(([Icon, title, value, suffix, color], i) => (
        <section key={title}>
          <div className="metricTitle">
            <Icon color={color} />
            {title}
          </div>
          <strong>{value}</strong>
          <span>{suffix}</span>
          <Graph data={s.metrics} index={i} color={color} />
        </section>
      ))}
    </div>
  );
}
function Console({ s, run, go, small }) {
  const [input, set] = useState(""),
    [query, filter] = useState(""),
    [paused, pause] = useState(false);
  const feed = useRef();
  const lines = s.logs || [];
  useEffect(() => {
    if (!paused) feed.current.scrollTop = feed.current.scrollHeight;
  }, [lines.at(-1)?.message, query, paused]);
  return (
    <section className={"console " + (small ? "compact" : "")}>
      <header>
        <I.Terminal />
        Live console
        <span className={"dot " + s.status} />
        <div className="spacer" />
        {!small && (
          <input
            placeholder="Filter logs"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
        )}
        <button
          title={paused ? "Follow output" : "Pause scrolling"}
          className="icon"
          onClick={() => pause(!paused)}
        >
          {paused ? <I.Play /> : <I.Pause />}
        </button>
        <button
          className="icon"
          title={small ? "Expand console" : "Overview"}
          onClick={() => go(small ? "Console" : "Overview")}
        >
          {small ? <I.Maximize2 /> : <I.Minimize2 />}
        </button>
      </header>
      <div ref={feed} className="feed">
        {lines
          .filter((l) => l.message.toLowerCase().includes(query.toLowerCase()))
          .map(({ time, level, message }, i) => (
            <div key={i}>
              <time>{time}</time> <b className={level}>[{level}]</b>{" "}
              <span
                className={message.includes("joined the game") ? "join" : ""}
              >
                {message}
              </span>
            </div>
          ))}
        {!s.logs && "Console access restricted"}
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (input.trim() && (await run("command", { value: input }))) set("");
        }}
      >
        <I.ChevronRight />
        <input
          disabled={s.status !== "Online" || !s.logs}
          value={input}
          onChange={(e) => set(e.target.value)}
          placeholder={
            s.status === "Online" ? "Enter a command..." : "Server offline"
          }
        />
        <button className="icon" title="Send command">
          <I.CornerDownLeft />
        </button>
      </form>
    </section>
  );
}
function PlayerList({ s, small, go, open }) {
  const [tab, select] = useState("Online"),
    [search, set] = useState("");
  const tabs = {
    Online: s.players,
    Whitelist: s.allowed,
    Banned: s.banned,
    Operators: s.ops,
  };
  const players = tabs[tab].filter((p) =>
    p.toLowerCase().includes(search.toLowerCase()),
  );
  const can = s.permissions.includes("players");
  return (
    <section className="players">
      <header>
        <I.Users />
        {small ? "Online players" : "Players"}
        <span className="count">{players.length}</span>
        <div className="spacer" />
        {small ? (
          <button className="link" onClick={() => go("Players")}>
            View all <I.ArrowUpRight />
          </button>
        ) : (
          can && (
            <button onClick={() => open("Player actions", { name: "" })}>
              <I.Plus />
              Manage player
            </button>
          )
        )}
      </header>
      {!small && (
        <div className="tools">
          {can &&
            Object.keys(tabs).map((t) => (
              <button
                key={t}
                className={t === tab ? "active" : ""}
                onClick={() => select(t)}
              >
                {t}
              </button>
            ))}
          <input
            placeholder="Find player"
            value={search}
            onChange={(e) => set(e.target.value)}
          />
        </div>
      )}
      <div className="roster">
        {players.slice(0, small ? 5 : undefined).map((name, i) => (
          <div key={name} className="person">
            <Face name={name} />
            {name}
            <div className="spacer" />
            {s.demo && tab === "Online" && (
              <small>
                {[24, 38, 56, 31, 42, 45][i % 6]} ms{" "}
                <I.Signal size={17} color="var(--green)" />
              </small>
            )}
            {can && (
              <button
                title={"Manage " + name}
                onClick={() => open("Player actions", { name })}
                className="icon"
              >
                <I.EllipsisVertical />
              </button>
            )}
          </div>
        ))}
        {!players.length && <p>No players found</p>}
      </div>
    </section>
  );
}
function Files({ request, run, initial = "" }) {
  const [path, setPath] = useState(""),
    [data, set] = useState({ items: [] }),
    [content, edit] = useState(""),
    [create, add] = useState(false);
  async function load(path) {
    const result = await request("files", { path });
    if (!result) return;
    set(result);
    edit(result.content || "");
    setPath(path);
    add(false);
  }
  useEffect(() => {
    load(initial);
  }, []);
  const parent = path.split("/").slice(0, -1).join("/");
  const join = (name) => (path ? path + "/" + name : name);
  return (
    <section>
      <header>
        {path && (
          <button onClick={() => load(parent)}>
            <I.ArrowLeft />
          </button>
        )}{" "}
        /{path}
        <div className="spacer" />
        {data.items ? (
          <button onClick={() => add(!create)}>New file</button>
        ) : (
          <button
            className="primary"
            onClick={() => run("write", { path, content }, "Saved")}
          >
            Save file
          </button>
        )}
      </header>
      {create && (
        <form
          className="tools"
          onSubmit={async (e) => {
            e.preventDefault();
            const p = join(e.target.filename.value);
            if (await run("write", { path: p, content: "", create: true }))
              load(p);
          }}
        >
          <input name="filename" placeholder="config.yml" required />
          <button>Create</button>
        </form>
      )}
      {data.items ? (
        <div className="body">
          {data.items.map((i) => (
            <button
              className="file"
              key={i.name}
              onClick={() => load(join(i.name))}
            >
              {i.folder ? <I.Folder color="#edba75" /> : <I.FileText />}
              {i.name}
            </button>
          ))}
          {!data.items.length && "Empty folder"}
        </div>
      ) : (
        <textarea
          spellCheck={false}
          value={content}
          onChange={(e) => edit(e.target.value)}
        />
      )}
    </section>
  );
}
const fields = {
  "max-players": "Player limit",
  gamemode: "Game mode",
  difficulty: "Difficulty",
  "white-list": "Whitelist",
  pvp: "PvP",
  "view-distance": "View distance",
};
function ServerIcon({ theme = "sunset" }) {
  return (
    <img
      className="serverIcon"
      src={theme === "sunset" ? "/block.png" : "/" + theme + "-icon.png"}
      alt=""
    />
  );
}
function bannerStyle(theme = "sunset") {
  return { "--banner": "url(/" + theme + ".png)" };
}
function ThemePicker({ initial }) {
  const [selected, select] = useState(initial);
  return (
    <fieldset className="themePicker">
      <legend>Server icon & banner</legend>
      <div className="bannerPreview" style={bannerStyle(selected)}>
        <ServerIcon theme={selected} />
        <strong>{themes[selected]}</strong>
      </div>
      <div className="themeOptions">
        {Object.entries(themes).map(([key, title]) => (
          <label key={key} title={title}>
            <input
              type="radio"
              name="theme"
              value={key}
              aria-label={title}
              checked={key === selected}
              onChange={() => select(key)}
            />
            <ServerIcon theme={key} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
function SoftwarePicker({ s, creating = false, advanced = false }) {
  const { versions, stale, refreshing } = s.catalog;
  const current = creating ? null : s.release;
  const [type, selectType] = useState(
    current?.type ?? (creating ? "Vanilla" : "Custom"),
  );
  const [version, selectVersion] = useState(
    current?.auto ? "latest" : (current?.version ?? versions[type]?.[0]),
  );
  const releases = versions[type] || [];
  const custom = type === "Custom";
  const latest = version === "latest";
  const selected = latest ? releases[0] : version;
  const java = selected?.startsWith("1.")
    ? selected.localeCompare("1.20.5", "en", { numeric: true }) < 0
      ? 17
      : 21
    : 25;
  const hints = [];
  if (!custom) {
    if (stale.includes(type))
      hints.push(refreshing ? "Checking releases…" : "Using cached releases");
    if (latest) hints.push("Auto-updates on start");
    if (!s.demo) {
      hints.push("Java " + java);
      if (type === "Spigot") hints.push("BuildTools needs Git and a JDK");
      if (type === "Paper")
        hints.push("Uses the newest available build if no stable build exists");
      if (
        !creating &&
        (current?.type !== type || (!latest && current?.version !== version))
      )
        hints.push(
          s.status === "Offline"
            ? "Installs on next start"
            : "Stop the server before switching",
        );
    }
  }
  return (
    <div className="softwarePicker">
      <label>
        Server software
        <select
          name="distribution"
          value={type}
          onChange={(event) => {
            const next = event.target.value;
            selectType(next);
            selectVersion((old) =>
              old === "latest" || versions[next]?.includes(old)
                ? old
                : versions[next]?.[0],
            );
          }}
        >
          {Object.keys(versions).map((name) => (
            <option key={name}>{name}</option>
          ))}
          {!creating && <option value="Custom">Custom JAR</option>}
        </select>
      </label>
      {custom ? (
        <Field label="Software label" name="software" value={s.software} />
      ) : (
        <label>
          Minecraft version
          <select
            name="minecraftVersion"
            required
            value={version}
            onChange={(e) => selectVersion(e.target.value)}
          >
            <option value="latest">Latest release ({releases[0]})</option>
            {version && !latest && !releases.includes(version) && (
              <option value={version}>{version} (current)</option>
            )}
            {releases.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      )}
      {!creating && (
        <div hidden={!custom || !advanced}>
          <Field label="Startup JAR" name="jar" value={s.jar} />
        </div>
      )}
      {hints.length > 0 && <small>{hints.join(" · ")}</small>}
    </div>
  );
}
function Settings({ s, run, advanced }) {
  return (
    <section>
      <header>
        <I.Settings />
        Server settings
      </header>
      <form
        className="body grid"
        onSubmit={(e) => {
          e.preventDefault();
          const values = Object.fromEntries(new FormData(e.target));
          run(
            "settings",
            {
              ...values,
              props: Object.fromEntries(
                Object.keys(fields).map((k) => [k, values[k]]),
              ),
            },
            "Saved · restart to apply game settings",
          );
        }}
      >
        <ThemePicker initial={s.theme} />
        <Field label="Server name" name="name" value={s.name} />
        <Field label="Public address" name="address" value={s.address} />
        <SoftwarePicker s={s} advanced={advanced} />
        {Object.keys(fields).map((k, i) => (
          <Field
            key={k}
            label={fields[k]}
            name={k}
            value={
              s.props[k] ?? [20, "survival", "normal", "false", "true", 10][i]
            }
            options={
              [
                null,
                ["survival", "creative", "adventure", "spectator"],
                ["peaceful", "easy", "normal", "hard"],
                ["true", "false"],
                ["true", "false"],
              ][i]
            }
          />
        ))}
        <div hidden={!advanced}>
          <Field
            label="Maximum memory (GB)"
            type="number"
            min="1"
            max="256"
            name="ram"
            value={s.ram}
          />
        </div>

        <footer>
          <button className="primary">Save changes</button>Game settings apply
          on restart
        </footer>
      </form>
    </section>
  );
}
function Management({ s, page, open, run }) {
  let rows = [],
    button;
  if (page === "Users & access") {
    button = "Add user";
    rows = s.users.map((u) => [
      u.name,
      u.role,
      u.name === s.me ? (
        "You"
      ) : (
        <button onClick={() => open("Edit user", u)}>Edit access</button>
      ),
    ]);
  } else if (page === "Backups") {
    button = "Create backup";
    rows = s.backups.map((id) => [
      clock(id),
      "Full server",
      <>
        <button onClick={() => open("Restore", { id })}>Restore</button>
        <button onClick={() => open("Delete backup", { id })}>
          <I.Trash2 />
        </button>
      </>,
    ]);
  } else if (page === "Schedules") {
    button = "New schedule";
    rows = s.jobs.map((j) => [
      j.action + " every " + j.hours + "h",
      "Next · " + clock(j.next),
      <button onClick={() => run("schedule", { remove: j.id })}>Remove</button>,
    ]);
  } else rows = s.history.map((h) => [h.message, h.user, clock(h.date)]);
  return (
    <section>
      <header>
        {page}
        <div className="spacer" />
        {button && (
          <button className="primary" onClick={() => open(button)}>
            <I.Plus />
            {button}
          </button>
        )}
      </header>
      <div className="body">
        {rows.map(([name, detail, action], i) => (
          <div className="row" key={i}>
            {name}
            <small>{detail}</small>
            <div className="spacer" />
            {action}
          </div>
        ))}
        {!rows.length && (
          <p>
            {page === "Activity log"
              ? "No activity yet"
              : "No " + page.toLowerCase() + " yet"}
          </p>
        )}
        {page === "Users & access" &&
          Object.entries(s.roles).map(([role, perms]) => (
            <p key={role}>
              <b>{role}</b> · Overview and player list
              {perms.length ? ", " + perms.join(", ") : ""}
            </p>
          ))}
      </div>
    </section>
  );
}
function NewServer({ s, busy, submit, cancel }) {
  const ports = new Set(s.servers.map((server) => server.port));
  ports.add(s.panelPort);
  let port = 25565;
  while (ports.has(port)) port++;
  return (
    <form
      className="setup"
      onSubmit={(event) => {
        event.preventDefault();
        submit(Object.fromEntries(new FormData(event.currentTarget)));
      }}
    >
      <ThemePicker initial={nextTheme(s.servers)} />
      <small>
        {s.demo
          ? "Demo server · Simulated gameplay with separate local files."
          : "Java Edition · Software installs on first start."}
      </small>
      <Field
        label="Server name"
        name="name"
        maxLength={48}
        autoFocus
        placeholder="My survival world"
      />
      <SoftwarePicker s={s} creating />
      <div className="setupFields">
        <Field
          label="Game mode"
          name="gamemode"
          options={["survival", "creative", "adventure", "spectator"]}
        />
        <Field
          label="Difficulty"
          name="difficulty"
          options={["peaceful", "easy", "normal", "hard"]}
          value="normal"
        />
        <Field
          label="Player limit"
          name="max"
          type="number"
          min={1}
          max={99999}
          value={20}
        />
        <Field
          label="Memory (GB)"
          name="ram"
          type="number"
          min={1}
          max={256}
          value={4}
        />
        <Field
          label="Server port"
          name="port"
          type="number"
          min={1024}
          max={65535}
          value={port}
        />
        <label className="check">
          <input type="checkbox" name="whitelist" />
          Whitelist only
        </label>
      </div>
      {!s.demo && (
        <label className="check">
          <input type="checkbox" name="eula" required />
          <span>
            I agree to the{" "}
            <a
              href="https://www.minecraft.net/eula"
              target="_blank"
              rel="noreferrer"
            >
              Minecraft EULA
            </a>
            .
          </span>
        </label>
      )}
      <footer>
        <button type="button" onClick={cancel}>
          Cancel
        </button>
        <button disabled={busy} className="primary">
          <I.Plus />
          Create server
        </button>
      </footer>
    </form>
  );
}
function App() {
  const [s, set] = useState(null),
    [page, setPage] = useState("Overview"),
    [modal, show] = useState(null),
    [toast, notify] = useState(""),
    [advanced, toggle] = useState(localStorage.advanced === "true"),
    [menu, expand] = useState(false),
    [busy, lock] = useState(false);
  const selected = useRef(sessionStorage.serverId || "main"),
    timer = useRef(),
    version = useRef(0);
  function say(message) {
    notify(message);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => notify(""), 3400);
  }
  function go(name) {
    setPage(name);
    show(null);
    expand(false);
    window.scrollTo(0, 0);
  }
  function open(title, data = {}) {
    show({ title, ...data });
  }
  async function request(action, body = {}) {
    try {
      const res = await fetch("/api/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-panel": "1" },
        body: JSON.stringify({ serverId: selected.current, ...body }),
      });
      const value = await res.json();
      if (res.status === 401) {
        set(value);
        show(null);
        return;
      }
      if (!res.ok) throw Error(value.error || "Request failed");
      return value;
    } catch (e) {
      say(e.message);
    }
  }
  function displayState(value) {
    if (value.serverId) {
      selected.current = value.serverId;
      sessionStorage.serverId = value.serverId;
    }
    set(value);
  }
  async function refresh() {
    const ticket = ++version.current;
    const value = await request("state", {
      loggedOut: !!localStorage.loggedOut,
    });
    if (value && ticket === version.current) displayState(value);
  }
  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 3000);
    return () => clearInterval(id);
  }, []);
  async function selectServer(serverId) {
    const value = await request("state", { serverId });
    if (!value) return;
    version.current++;
    displayState(value);
    go("Overview");
  }
  async function run(action, body = {}, success) {
    if (busy) return;
    lock(true);
    const result = await request(action, body);
    if (result) {
      show(null);
      if (action === "createServer") await selectServer(result.serverId);
      else if (action === "logout" || action === "login") {
        version.current++;
        if (action === "logout") localStorage.loggedOut = "1";
        else delete localStorage.loggedOut;
        displayState(result);
        go("Overview");
      } else await refresh();
      if (success) say(success);
    }
    lock(false);
    return !!result;
  }
  const notice = toast && (
    <div className="toast" role="status">
      {toast}
    </div>
  );
  const brand = (
    <div className="brand">
      <img src="/mark.svg" />
      Blockport
    </div>
  );
  if (!s) return brand;
  if (!s.me)
    return (
      <div className="login">
        {notice}
        <section>
          {brand}
          <form
            className="body"
            onSubmit={(e) => {
              e.preventDefault();
              run("login", Object.fromEntries(new FormData(e.target)));
            }}
          >
            <Field label="Username" name="name" />
            <Field label="Password" name="password" type="password" />
            <button className="primary">Sign in</button>
            {s.demo && (
              <button
                type="button"
                onClick={() => run("login", { demo: true })}
              >
                Open demo as owner
              </button>
            )}
          </form>
        </section>
      </div>
    );
  const can = (p) => !p || s.permissions.includes(p);
  const nav = (keys) =>
    keys
      .filter((key) => can(pages[key][1]))
      .map((key) => {
        const Icon = pages[key][0];
        return (
          <button
            key={key}
            className={page === key ? "active" : ""}
            onClick={() => go(key)}
          >
            <Icon />
            {key}
          </button>
        );
      });
  const all = Object.keys(pages);
  const title = modal?.title;
  const online = s.status === "Online";
  const confirm = (action, body, text) => (
    <>
      <p>{text}</p>
      <footer>
        <button onClick={() => show(null)}>Cancel</button>
        <button
          disabled={busy}
          className={
            ["Stop", "Delete backup", "Remove user"].includes(title)
              ? "danger"
              : "primary"
          }
          onClick={() => run(action, body, title + " requested")}
        >
          {title}
        </button>
      </footer>
    </>
  );
  const form = (action, children, data = {}) => (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          action,
          { ...data, ...Object.fromEntries(new FormData(e.target)) },
          "Saved",
        );
      }}
    >
      {children}
      <button disabled={busy} className="primary">
        Save
      </button>
    </form>
  );
  function dialog() {
    switch (title) {
      case "Restart":
      case "Stop":
        return confirm(
          "power",
          { value: title },
          title + " " + s.name + "? Connected players will be disconnected.",
        );
      case "Create backup":
        return confirm(
          "backup",
          {},
          s.demo
            ? "Copy the demo server files to a new snapshot?"
            : "Stop the server before creating a full snapshot.",
        );
      case "Delete backup":
        return confirm(
          "deleteBackup",
          { id: modal.id },
          "Permanently delete the backup from " + clock(modal.id) + "?",
        );
      case "Restore":
        return confirm(
          "restore",
          { id: modal.id },
          "Stop the server first. Replace files with the snapshot from " +
            clock(modal.id) +
            "? Current files will be backed up.",
        );
      case "New schedule":
        return form(
          "schedule",
          <>
            <Field
              label="Action"
              name="action"
              options={["Restart", "Start", "Stop", "Backup"]}
            />
            <Field
              name="hours"
              label="Repeat every (hours)"
              options={[1, 6, 12, 24, 168]}
            />
            <p>
              First run after one interval. Live backups require an offline
              server.
            </p>
          </>,
        );
      case "Remove user":
        return confirm(
          "user",
          { name: modal.name, remove: true },
          "Revoke all access for " + modal.name + "?",
        );
      case "Edit user":
      case "Add user":
        return form(
          "user",
          <>
            {s.demo && s.users.length === 1 && (
              <p>
                Adding a user ties demo owner access to this browser’s cookies.
                Other browsers will require sign-in.
              </p>
            )}
            <Field
              name="name"
              label="Username"
              value={modal.name}
              readOnly={!!modal.name}
            />
            <Field
              name="role"
              label="Role"
              value={modal.role || "Viewer"}
              options={["Viewer", "Moderator", "Administrator"]}
            />
            <Field
              label={
                modal.name
                  ? "New password (optional, 6+ characters)"
                  : "Password (6+ characters)"
              }
              type="password"
              minLength="6"
              autoComplete="new-password"
              name="password"
              required={!modal.name}
            />
            {modal.name && (
              <button
                type="button"
                className="danger"
                onClick={() => open("Remove user", { name: modal.name })}
              >
                Remove user
              </button>
            )}
          </>,
          { edit: !!modal.name },
        );
      case "Player actions":
        return form(
          "player",
          <>
            <Field
              label="Minecraft username"
              name="name"
              value={modal.name}
              pattern="\.?[A-Za-z0-9_]{1,16}"
            />
            <Field
              name="action"
              label="Action"
              options={[
                "whitelist add",
                "whitelist remove",
                "kick",
                "ban",
                "pardon",
                ...(can("console") ? ["op", "deop"] : []),
              ]}
            />
          </>,
        );
      case "Servers":
        return (
          <>
            {s.servers.map((server) => (
              <button
                key={server.id}
                className="server"
                onClick={() => selectServer(server.id)}
              >
                <ServerIcon theme={server.theme} />
                <div>
                  {server.name}
                  <small>
                    {server.software} · {server.status}
                  </small>
                </div>
                {server.id === s.serverId && <I.Check />}
              </button>
            ))}
            {can("users") && (
              <button className="primary" onClick={() => open("New server")}>
                <I.Plus />
                New server
              </button>
            )}
          </>
        );
      case "New server":
        return (
          <NewServer
            s={s}
            busy={busy}
            cancel={() => show(null)}
            submit={(body) =>
              run("createServer", body, "Server created · Ready to start")
            }
          />
        );
      case "Server details":
        return (
          <>
            <h3>{s.name}</h3>
            <p>
              {s.address} · {s.software}
            </p>
            <p>
              {s.demo
                ? "Demo server · Simulated activity and local files"
                : "Local Java server"}
            </p>
            {can("settings") && (
              <button onClick={() => go("Settings")}>Server settings</button>
            )}
          </>
        );
      case "Notifications":
        return (
          <>
            <p>
              {s.name} is {s.status.toLowerCase()}.
            </p>
            {s.history.slice(0, 5).map((h, i) => (
              <p key={i}>
                {h.message} · {h.user}
                <br />
                {clock(h.date)}
              </p>
            ))}
            {can("activity") && (
              <button onClick={() => go("Activity log")}>Activity log</button>
            )}
          </>
        );
      case "Account":
        return (
          <>
            <p>
              {s.me} · {s.role}
              {s.demo ? " · Demo environment" : ""}
            </p>
            <button onClick={() => run("logout")}>
              <I.LogOut /> Sign out
            </button>
          </>
        );
    }
  }
  if (!s.servers.length) {
    return (
      <>
        {notice}
        <div className="login">
          <section>
            {brand}
            <img className="welcomeBanner" src="/sunset.png" alt="" />
            <div className="body">
              <h2>No servers yet</h2>
              {can("users") ? (
                <button className="primary" onClick={() => open("New server")}>
                  <I.Plus /> Create your first server
                </button>
              ) : (
                <p>The panel owner can create a server here.</p>
              )}
              <button onClick={() => run("logout")}>
                <I.LogOut /> Sign out
              </button>
            </div>
          </section>
        </div>
        {modal && (
          <Modal title={title} close={() => show(null)}>
            {dialog()}
          </Modal>
        )}
      </>
    );
  }
  const consolePanel = (
    <Console s={s} run={run} go={go} small={page === "Overview"} />
  );
  const playerPanel = (
    <PlayerList s={s} open={open} go={go} small={page === "Overview"} />
  );
  return (
    <div className={menu ? "app menu" : "app"}>
      {notice}
      {menu && <div className="scrim" onClick={() => expand(false)} />}
      <aside>
        {brand}
        <button
          className="server"
          title="Switch server"
          onClick={() => open("Servers")}
        >
          <ServerIcon theme={s.theme} />
          <div>
            {s.name}
            <small>{s.software}</small>
          </div>
          <I.ChevronsUpDown />
        </button>
        <nav>
          <h5 className="serverHeading">
            Server
            {can("users") && (
              <button
                title="New server"
                aria-label="New server"
                onClick={() => open("New server")}
              >
                <I.Plus />
              </button>
            )}
          </h5>
          {nav(all.slice(0, 6))}
          {nav(all.slice(6, 9)).length > 0 && <h5>Administration</h5>}
          {nav(all.slice(6, 9))}
          {advanced && can("settings") && (
            <>
              <h5>Advanced</h5>
              {nav(all.slice(9))}
            </>
          )}
        </nav>
        <button className="profile" onClick={() => open("Account")}>
          <Face name={s.me} size={34} />
          <div>
            {s.me === "admin" ? "Admin" : s.me}
            <small>
              {s.role}
              {s.demo && " · Demo"}
            </small>
          </div>
          <I.Ellipsis />
        </button>
      </aside>
      <main>
        <div className="top">
          <button
            className="icon"
            title="Toggle sidebar"
            onClick={() => expand(!menu)}
          >
            <I.PanelLeft />
          </button>
          <i />
          <span className="crumb">{s.name}</span>
          <I.ChevronRight className="crumb" />
          <b>{page}</b>
          <div className="spacer" />
          {can("settings") && (
            <>
              <button
                className="mode"
                onClick={() => {
                  localStorage.advanced = !advanced;
                  toggle(!advanced);
                  if (advanced && all.slice(9).includes(page)) go("Overview");
                  if (!advanced && innerWidth <= 980) expand(true);
                }}
              >
                Advanced mode
                <span
                  className={advanced ? "on" : ""}
                  role="switch"
                  aria-checked={advanced}
                />
              </button>
              <i />
            </>
          )}
          <button
            title="Notifications"
            className="icon"
            onClick={() => open("Notifications")}
          >
            <I.Bell />
          </button>
        </div>
        <div className="workspace" key={s.serverId + page}>
          {page === "Overview" ? (
            <>
              <div className="hero" style={bannerStyle(s.theme)}>
                <div className="heading">
                  <h1>{s.name}</h1>
                  <span className={"status " + s.status}>
                    <em />
                    {s.status}
                  </span>
                </div>
                <button
                  className="address"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(s.address);
                      say("Server address copied");
                    } catch {
                      say(s.address);
                    }
                  }}
                >
                  {s.address}
                  <I.Copy />
                </button>
                <div className="meta">
                  <I.Box />
                  {s.software}
                  <i />
                  <I.Clock3 />
                  {online ? "Uptime " + time(s.started) : s.status}
                </div>
                {can("power") && (
                  <div className="power">
                    {online ? (
                      <>
                        <button
                          className="primary"
                          onClick={() => open("Restart")}
                        >
                          <I.RotateCw />
                          Restart
                        </button>
                        <button className="stop" onClick={() => open("Stop")}>
                          <I.Square fill="currentColor" />
                          Stop
                        </button>
                      </>
                    ) : (
                      <button
                        className="primary"
                        disabled={
                          s.status !== "Offline" && s.status !== "Starting"
                        }
                        onClick={() =>
                          s.status === "Starting"
                            ? open("Stop")
                            : run("power", { value: "Start" })
                        }
                      >
                        {s.status === "Starting"
                          ? "Stop"
                          : s.status === "Offline"
                            ? "Start server"
                            : s.status + "…"}
                      </button>
                    )}
                    <button
                      title="Server details"
                      onClick={() => open("Server details")}
                    >
                      <I.Ellipsis />
                    </button>
                  </div>
                )}
              </div>
              <Metrics s={s} />
              <div className="lower">
                {consolePanel}
                {playerPanel}
              </div>
            </>
          ) : page === "Console" ? (
            consolePanel
          ) : page === "Players" ? (
            playerPanel
          ) : ["Settings", "Startup"].includes(page) ? (
            <Settings s={s} run={run} advanced={advanced} />
          ) : ["File manager", "Server properties"].includes(page) ? (
            <Files
              run={run}
              request={request}
              initial={page === "Server properties" ? "server.properties" : ""}
            />
          ) : (
            <Management page={page} open={open} s={s} run={run} />
          )}
        </div>
      </main>
      {modal && (
        <Modal title={title} close={() => show(null)}>
          {dialog()}
        </Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
