# Blockport

Use Node.js 24 and run `npm ci` followed by `npm run dev`. Open http://127.0.0.1:5173. The dev command builds the frontend and launches the local panel. After a build, `npm start` launches it again.

## Demo

Without `MC_DIR` the panel simulates a server. Files and users persist under `.blockport/demo`. Adding the first user binds demo owner access to the current browser's cookies. Sign in from a separate browser profile to test other roles. A fresh `PANEL_DATA` folder creates a fresh demo.

## Manage a local Java Edition server

Use an existing, stopped server with its Java runtime installed. Blockport starts the process itself. Stop the demo first. In zsh, run these commands from the panel directory after building.

```zsh
export MC_DIR="/absolute/path/to/your/server"
read -rs 'PANEL_PASSWORD?Initial admin password (12+ characters): '
PANEL_PASSWORD="$PANEL_PASSWORD" npm start
```

Sign in as `admin`. The initial password is used only when creating the live database. On later starts, set `MC_DIR` and run `npm start`. Set `JAVA_BIN` if Java is outside PATH. Advanced mode → Startup controls the JAR filename and maximum heap, initially `server.jar` and 4 GB. Set the public address and software label in Settings. Paper, Spigot and Purpur labels enable polling the server's TPS command. Player and TPS detection use English console output.

The owner manages panel accounts. Administrators have full server access including files and commands. Moderators can manage players and see activity. Viewers can monitor the overview and player roster. Advanced mode changes navigation and exposes additional controls within the current role.

The panel listens on loopback. `PORT` defaults to 5173. `PANEL_DATA` defaults to `.blockport`. Use a separate data folder per server, outside the server directory on the same filesystem. Live backups are offline directory copies that skip symbolic links. Restoring retains the previous directory as a snapshot. Jobs run while the panel is running. Stop the Java server before scheduling a backup or schedule the stop separately.
