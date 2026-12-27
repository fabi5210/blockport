# Blockport

## Install as a system service

On Linux with systemd or macOS with launchd, use a regular account with sudo access. In Bash run

```bash
git clone https://github.com/fabi5210/blockport.git
cd blockport
. start.sh
```

In zsh use `. ./start.sh`. You can also run `sh start.sh` from either shell. The installer uses Node.js 24 and npm if available. Otherwise it downloads and checksum-verifies Node 24 under `.blockport/node` on x64 or ARM64 using curl and tar. It installs dependencies, builds the panel, and uses sudo to register and start a boot service that runs as your account. Keep the checkout in place and accessible at boot.

The service starts in **live mode**. On the first run, choose a password of at least six characters for `admin`. For unattended setup, supply `PANEL_PASSWORD` in the environment. Later runs reuse the live accounts. Demo accounts and data stay separate.

During setup, choose **1** for access from this machine only (`127.0.0.1`) or **2** to listen on all IPv4 interfaces (`0.0.0.0`). Then enter the panel port. Press Enter at either prompt to keep the displayed value. Fresh installs default to local access on port 5173.

Open the URL printed by the installer and sign in as `admin`. With option 2, other devices can use `http://<server-ip>:<panel-port>`. You can leave the panel empty and return later. Select **Create your first server** when ready. Each new server gets its own directory, and the first one defaults to port 25565. Install Java before starting a Minecraft server.

To change the panel address or port later, run `sh edit.sh` from the checkout as the installing user. Changing either setting restarts the panel service and stops running Minecraft servers. Start them again from the dashboard. For unattended installs or edits, set `PANEL_HOST` to `127.0.0.1` or `0.0.0.0` and use `PORT` to set the panel port. For example, `PORT=8080 sh edit.sh` changes the port to 8080.

To manage an existing server directory as well, stop that server and set `MC_DIR` before running the installer.

```bash
export MC_DIR="/absolute/path/to/your/server"
. start.sh
```

The installer uses the initial password only to create the live database. It remembers `MC_DIR`, `PANEL_DATA`, `PANEL_HOST`, `PORT`, and `JAVA_BIN` in `.blockport/service.json`. Use an absolute path for Java if it is outside the service PATH. Set a variable to an empty string to clear a saved value. Stop any running Minecraft servers before updating, then run `git pull` and `. start.sh` again to rebuild and restart the panel.

| Task | Linux | macOS |
| --- | --- | --- |
| Status | `systemctl status blockport` | `sudo launchctl print system/com.blockport.panel` |
| Logs | `journalctl -u blockport -f` | `sudo tail -f /var/log/blockport.log` |

To remove the service while keeping the checkout and data, on Linux run

```sh
sudo systemctl disable --now blockport
sudo rm /etc/systemd/system/blockport.service
sudo systemctl daemon-reload
```

On macOS run

```sh
sudo launchctl bootout system/com.blockport.panel
sudo rm /Library/LaunchDaemons/com.blockport.panel.plist
```

## Local development

Use Node.js 24 and run `npm ci` followed by `npm run dev`. Open http://127.0.0.1:5173. The dev command builds the frontend and launches the local panel. After a build, `npm start` launches it again.

## Demo

Direct development runs with `npm start` or `npm run dev` simulate a server when both `MC_DIR` and `PANEL_MODE` are unset. For an empty live panel without a system service, set `PANEL_MODE=live` and supply `PANEL_PASSWORD` on first run. Files and users persist under `.blockport/demo`. Adding the first user binds demo owner access to the current browser's cookies. Sign in from a separate browser profile to test other roles. A fresh `PANEL_DATA` folder creates a fresh demo.

## Manage a local Java Edition server

Use an existing, stopped server with its Java runtime installed. Blockport starts the process itself. Stop the demo first. In zsh, run these commands from the panel directory after building.

```zsh
export MC_DIR="/absolute/path/to/your/server"
read -rs 'PANEL_PASSWORD?Initial admin password (6+ characters): '
PANEL_PASSWORD="$PANEL_PASSWORD" npm start
```

Sign in as `admin`. The initial password is used only when creating the live database. On later starts, set `MC_DIR` and run `npm start`. Set `JAVA_BIN` if Java is outside PATH. Advanced mode → Startup controls the JAR filename and maximum heap, initially `server.jar` and 4 GB. Set the public address in Settings. Paper, Spigot and Purpur labels enable polling the server's TPS command. Player and TPS detection use English console output.

The owner manages panel accounts. Administrators have full server access including files and commands. Moderators can manage players and see activity. Viewers can monitor the overview and player roster. Advanced mode changes navigation and exposes additional controls within the current role.

The panel defaults to loopback. `PORT` defaults to 5173. `PANEL_DATA` defaults to `.blockport`. Use a separate data folder per server, outside the server directory on the same filesystem. Live backups are offline directory copies that skip symbolic links. Restoring retains the previous directory as a snapshot. Jobs run while the panel is running. Stop the Java server before scheduling a backup or schedule the stop separately.


## File manager

Owners and administrators can browse each server's directory, upload files or whole folders (or drag files onto the list), download, rename or move, and delete. Folders and multiple selections download as `.tar.gz`, which needs `tar` on the host. Text files up to 1 MB can be edited in the browser. A reverse proxy in front of the panel may need a higher upload size limit. Stop the server before replacing or deleting world files or JARs.

## Server software and versions

Open **New server** or **Settings** to choose Vanilla, Paper, Fabric, Forge, Spigot or Purpur. Blockport checks the providers’ release feeds at startup and hourly. The selectors show published Minecraft releases from 1.18 onward. If a feed is unavailable, the panel uses its last saved list.

Select a version to pin it, or choose **Latest release** to follow new Minecraft versions for that distribution on start or restart. New servers default to a specific version. Existing live servers use **Custom JAR** until you select a managed distribution. Stop a live server before switching distributions or pinned versions.

The first live start installs the selected software. Check the console for progress. Java must support the selected Minecraft version. Spigot compiles locally using BuildTools, Git and a JDK. Forge runs its installer. Paper prefers stable builds and falls back to the newest available build for that Minecraft version. Automatic updates track changes to the Minecraft version. Mods, plugins and Java are managed separately.

Blockport takes an offline backup before replacing an existing installation. Restoring a versioned backup pins the restored version. Check world and plugin compatibility before changing versions.
