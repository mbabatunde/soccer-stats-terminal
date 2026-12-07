#!/bin/sh
# Installs the `soccer` command on macOS and Linux:
#   curl -fsSL https://raw.githubusercontent.com/mbabatunde/soccer-stats-terminal/main/install.sh | sh
# Options (environment): SOCCER_VERSION=v1.0.0 to pin a release, SOCCER_INSTALL_DIR=/somewhere/bin.
set -eu

REPO="mbabatunde/soccer-stats-terminal"
VERSION="${SOCCER_VERSION:-latest}"

say() { printf '%s\n' "$*"; }
fail() { printf 'error: %s\n' "$*" >&2; exit 1; }

case "$(uname -s)" in
  Darwin) os="darwin" ;;
  Linux) os="linux" ;;
  MINGW* | MSYS* | CYGWIN*) fail "on Windows, run in PowerShell: irm https://raw.githubusercontent.com/$REPO/main/install.ps1 | iex" ;;
  *) fail "unsupported system: $(uname -s)" ;;
esac

case "$(uname -m)" in
  x86_64 | amd64) arch="x64" ;;
  arm64 | aarch64) arch="arm64" ;;
  *) fail "unsupported processor: $(uname -m)" ;;
esac

# Rosetta reports x86_64 on Apple silicon: prefer the native build.
if [ "$os" = "darwin" ] && [ "$arch" = "x64" ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = "1" ]; then
  arch="arm64"
fi

# Alpine and other musl distros need the musl build.
libc=""
if [ "$os" = "linux" ]; then
  if [ -f /etc/alpine-release ] || (ldd --version 2>&1 | grep -qi musl); then libc="-musl"; fi
fi

asset="soccer-$os-$arch$libc"
if [ "$VERSION" = "latest" ]; then
  url="https://github.com/$REPO/releases/latest/download/$asset"
else
  url="https://github.com/$REPO/releases/download/$VERSION/$asset"
fi

# Where to put it: an explicit dir, a writable /usr/local/bin, or ~/.local/bin.
if [ -n "${SOCCER_INSTALL_DIR:-}" ]; then
  dir="$SOCCER_INSTALL_DIR"
elif [ -w /usr/local/bin ]; then
  dir="/usr/local/bin"
else
  dir="$HOME/.local/bin"
fi
mkdir -p "$dir"

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
say "Downloading $asset ($VERSION)…"
if command -v curl >/dev/null 2>&1; then
  curl -fL --progress-bar "$url" -o "$tmp" || fail "download failed: $url"
elif command -v wget >/dev/null 2>&1; then
  wget -q --show-progress -O "$tmp" "$url" || fail "download failed: $url"
else
  fail "curl or wget is needed"
fi

chmod +x "$tmp"
mv "$tmp" "$dir/soccer"
trap - EXIT
if [ "$os" = "darwin" ]; then xattr -d com.apple.quarantine "$dir/soccer" 2>/dev/null || true; fi

say "Installed $("$dir/soccer" --version 2>/dev/null || echo soccer) to $dir/soccer"
case ":$PATH:" in
  *":$dir:"*) say "Run: soccer   (update later with: soccer update)" ;;
  *)
    say ""
    say "$dir isn't on your PATH yet. Add this to your shell profile (~/.zshrc, ~/.bashrc…):"
    say "  export PATH=\"$dir:\$PATH\""
    ;;
esac
