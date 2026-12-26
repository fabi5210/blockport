import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const mojang =
  "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const paper = "https://fill.papermc.io/v3/projects/paper";
const fabric = "https://meta.fabricmc.net/v2/versions";
const forge = "https://maven.minecraftforge.net/net/minecraftforge/forge";
const spigot = "https://hub.spigotmc.org";
const purpur = "https://api.purpurmc.org/v2/purpur";
const agent = "Blockport/1.0 (https://github.com/fabi5210/blockport)";

async function get(url, timeout = 12000) {
  const response = await fetch(url, {
    headers: { "User-Agent": agent },
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok)
    throw Error(new URL(url).hostname + " returned HTTP " + response.status);
  return response;
}
async function json(url) {
  return (await get(url)).json();
}
async function forgeBuilds() {
  const xml = await (await get(forge + "/maven-metadata.xml")).text();
  return [...xml.matchAll(/<version>([\d.]+)-([\d.]+)<\/version>/g)].map(
    (match) => match[1] + "-" + match[2],
  );
}
const sources = {
  Vanilla: async () =>
    (await json(mojang)).versions
      .filter((v) => v.type === "release")
      .map((v) => v.id),
  Paper: async () => Object.values((await json(paper)).versions).flat(),
  Fabric: async () =>
    (await json(fabric + "/game"))
      .filter((v) => v.stable)
      .map((v) => v.version),
  Forge: async () => (await forgeBuilds()).map((build) => build.split("-")[0]),
  Spigot: async () => {
    const index = await (await get(spigot + "/versions/")).text();
    return [...index.matchAll(/href="([\d.]+)\.json"/g)].map(
      (match) => match[1],
    );
  },
  Purpur: async () => (await json(purpur)).versions,
};
const newest = (a, b) => b.localeCompare(a, "en", { numeric: true });
export async function fetchVersions(previous = {}) {
  const versions = {};
  const stale = [];
  await Promise.all(
    Object.entries(sources).map(async ([name, load]) => {
      try {
        const releases = [...new Set(await load())].filter(
          (v) => /^\d+\.\d+(?:\.\d+)?$/.test(v) && newest(v, "1.18") <= 0,
        );
        if (!releases.length) throw Error("Empty release list");
        versions[name] = releases.sort(newest);
      } catch (error) {
        console.warn(name + " releases: " + error.message);
        versions[name] = previous[name] || [];
        stale.push(name);
      }
    }),
  );
  return {
    versions: Object.fromEntries(
      Object.keys(sources).map((name) => [name, versions[name]]),
    ),
    stale,
  };
}

export function releaseCatalog(data) {
  const cache = path.join(data, "versions.json");
  let versions = JSON.parse(
    fs.readFileSync(new URL("./versions.json", import.meta.url)),
  );
  if (fs.existsSync(cache)) versions = JSON.parse(fs.readFileSync(cache));
  let stale = Object.keys(sources);
  let pending;
  function refresh() {
    if (!pending)
      pending = fetchVersions(versions)
        .then((result) => {
          versions = result.versions;
          stale = result.stale;
          fs.writeFileSync(cache + ".tmp", JSON.stringify(versions));
          fs.renameSync(cache + ".tmp", cache);
        })
        .catch((error) => console.warn("Version cache: " + error.message))
        .finally(() => {
          pending = null;
        });
    return pending;
  }
  refresh();
  setInterval(refresh, 3600000).unref();
  return {
    snapshot: () => ({ versions, stale, refreshing: !!pending }),
    async latest(type, current) {
      await pending;
      const next = versions[type][0];
      return !stale.includes(type) && next && newest(next, current) < 0
        ? next
        : current;
    },
  };
}

async function download(url, filename, algorithm, checksum) {
  if (new URL(url).protocol !== "https:")
    throw Error("Expected an HTTPS download");
  const response = await get(url, 180000);
  const digest = algorithm && createHash(algorithm);
  const stream = fs.createWriteStream(filename, { flags: "wx" });
  await pipeline(
    response.body,
    async function* (bytes) {
      for await (const chunk of bytes) {
        digest?.update(chunk);
        yield chunk;
      }
    },
    stream,
  );
  if (digest && digest.digest("hex") !== checksum)
    throw Error("Server download failed checksum verification");
  const fd = fs.openSync(filename, "r");
  const header = Buffer.alloc(2);
  try {
    fs.readSync(fd, header);
  } finally {
    fs.closeSync(fd);
  }
  if (header.toString() !== "PK") throw Error("Download is not a JAR");
}

function javaTool(java, args, cwd, log, signal) {
  return new Promise((resolve, reject) => {
    const proc = spawn(java, args, {
      cwd,
      signal,
      timeout: 1800000,
      env: Object.fromEntries(
        Object.entries(process.env).filter(
          ([key]) => !key.startsWith("PANEL_"),
        ),
      ),
    });
    for (const input of [proc.stdout, proc.stderr])
      createInterface({ input }).on("line", (line) => log(line));
    proc.on("error", reject);
    proc.on("close", (code) =>
      code === 0
        ? resolve()
        : reject(
            Error("Java installer failed. Check the console and Java version."),
          ),
    );
  });
}

async function serverJar(type, version, jar, work, java, log, signal) {
  switch (type) {
    case "Vanilla": {
      const release = (await json(mojang)).versions.find(
        (v) => v.id === version && v.type === "release",
      );
      if (!release) throw Error("Minecraft release unavailable");
      const server = (await json(release.url)).downloads.server;
      return download(server.url, jar, "sha1", server.sha1);
    }
    case "Paper": {
      const builds = await json(paper + "/versions/" + version + "/builds");
      const available = builds
        .filter((b) => b.downloads["server:default"])
        .sort((a, b) => b.id - a.id);
      const build =
        available.find((b) => b.channel === "STABLE") || available[0];
      if (!build) throw Error("No Paper build available");
      log("Paper build " + build.id + " · " + build.channel);
      const server = build.downloads["server:default"];
      return download(server.url, jar, "sha256", server.checksums.sha256);
    }
    case "Fabric": {
      const loaders = await json(fabric + "/loader/" + version);
      const loader = loaders.find((v) => v.loader.stable)?.loader.version;
      const installer = (await json(fabric + "/installer")).find(
        (v) => v.stable,
      )?.version;
      if (!loader || !installer)
        throw Error("No stable Fabric loader or installer");
      return download(
        [fabric, "loader", version, loader, installer, "server/jar"].join("/"),
        jar,
      );
    }
    case "Purpur": {
      const build = await json(purpur + "/" + version + "/latest");
      return download(
        purpur + "/" + version + "/" + build.build + "/download",
        jar,
        "md5",
        build.md5,
      );
    }
    case "Spigot": {
      const tool = path.join(work, "BuildTools.jar");
      await download(
        spigot +
          "/jenkins/job/BuildTools/lastSuccessfulBuild/artifact/target/BuildTools.jar",
        tool,
      );
      log("Compiling Spigot with BuildTools. This can take several minutes.");
      await javaTool(
        java,
        ["-jar", tool, "--rev", version, "--compile", "SPIGOT"],
        work,
        log,
        signal,
      );
      fs.renameSync(path.join(work, "spigot-" + version + ".jar"), jar);
      return;
    }
    default:
      throw Error("Unknown server software");
  }
}

export async function installRelease({
  type,
  version,
  root,
  java,
  log,
  signal,
}) {
  const work = fs.mkdtempSync(path.join(root, ".blockport-install-"));
  try {
    log("Installing " + type + " " + version);
    const jar = path.join(work, "server.jar");
    if (type === "Forge") {
      const build = (await forgeBuilds())
        .filter((b) => b.startsWith(version + "-"))
        .sort(newest)[0];
      if (!build) throw Error("Forge installer unavailable");
      const url = forge + "/" + build + "/forge-" + build + "-installer.jar";
      const checksum = (await (await get(url + ".sha1")).text()).trim();
      await download(url, jar, "sha1", checksum);
      await javaTool(java, ["-jar", jar, "--installServer"], root, log, signal);
      const args =
        "libraries/net/minecraftforge/forge/" + build + "/unix_args.txt";
      if (!fs.existsSync(path.join(root, args)))
        throw Error("Forge launch arguments missing");
      return args;
    }
    await serverJar(type, version, jar, work, java, log, signal);
    signal.throwIfAborted();
    const name = "blockport-" + type.toLowerCase() + "-" + version + ".jar";
    fs.renameSync(jar, path.join(root, name));
    return name;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
