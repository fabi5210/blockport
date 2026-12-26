#!/bin/sh
# Keep shell options, traps and environment changes out of the sourcing shell.
(
  set -eu
  cd -P .
  if [ ! -f scripts/install-service.js ]; then
    echo "Run . start.sh from the Blockport checkout." >&2
    exit 1
  fi
  if [ "$(id -u)" = 0 ]; then
    echo "Run as the regular account that will run Blockport. The installer uses sudo for service registration." >&2
    exit 1
  fi
  case "$(uname -s)" in
    Linux) os=linux
      if [ ! -d /run/systemd/system ]; then
        echo "This installer requires systemd on Linux." >&2
        exit 1
      fi ;;
    Darwin) os=darwin ;;
    *) echo "Supported systems are Linux with systemd and macOS." >&2; exit 1 ;;
  esac
  command -v sudo >/dev/null || { echo "Install sudo first." >&2; exit 1; }
  umask 077
  mkdir -p .blockport
  PATH="$PWD/.blockport/node/bin:$PATH"
  export PATH
  if ! node -e 'process.exit(process.versions.node.split(".")[0] === "24" ? 0 : 1)' 2>/dev/null || ! command -v npm >/dev/null; then
    case "$(uname -m)" in
      x86_64|amd64) arch=x64 ;;
      arm64|aarch64) arch=arm64 ;;
      *) echo "Install Node.js 24 and npm for this architecture first." >&2; exit 1 ;;
    esac
    echo "Installing Node.js 24 in .blockport/node"
    tmp=$(mktemp -d "$PWD/.blockport/download.XXXXXXXX")
    trap 'rm -rf "$tmp"' EXIT
    (
      cd "$tmp"
      url=https://nodejs.org/dist/latest-v24.x
      curl -fsSLO "$url/SHASUMS256.txt"
      awk -v suffix="-$os-$arch.tar.gz" 'index($2,suffix) && /^[a-f0-9][a-f0-9]*  node-v24\./' SHASUMS256.txt > checksum
      archive=$(awk '{print $2}' checksum)
      test -n "$archive"
      curl -fsSLo "$archive" "$url/$archive"
      if command -v sha256sum >/dev/null; then
        sha256sum -c checksum
      else
        shasum -a 256 -c checksum
      fi
      mkdir runtime
      tar -xzf "$archive" --strip-components=1 -C runtime
      mv runtime ../node
    )
    hash -r
  fi
  # Only the initialization step needs the first admin password.
  password=${PANEL_PASSWORD-}
  unset PANEL_PASSWORD
  npm ci --cache .blockport/npm-cache --no-audit --no-fund
  npm run build
  echo "Setting up Blockport in live mode"
  PANEL_PASSWORD="$password" node scripts/install-service.js
)
