#!/usr/bin/env bash
# Idempotent cloud environment bootstrap for Ctrl++ (.agents/environment.json).
# Syncs Node.js from .nvmrc, installs OpenSpec + RTK (with global Antigravity hook), and runs npm ci.
# Override OPENSPEC_TOOLS (comma-separated, default: "antigravity") to target other agents.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
OPENSPEC_TOOLS="${OPENSPEC_TOOLS:-antigravity}"

# Locate nvm across cloud images (/opt/nvm) and standard user installs (~/.nvm).
NVM_DIR="${NVM_DIR:-}"
if [ -z "$NVM_DIR" ] || [ ! -s "$NVM_DIR/nvm.sh" ]; then
  if [ -s "/opt/nvm/nvm.sh" ]; then NVM_DIR="/opt/nvm"
  elif [ -s "$HOME/.nvm/nvm.sh" ]; then NVM_DIR="$HOME/.nvm"
  else NVM_DIR=""
  fi
fi
export NVM_DIR

# Prepend PATH to line 1 of ~/.bashrc (above any interactive early-return guard)
# so non-interactive agent subshells resolve ~/.local/bin and $NVM_DIR/current/bin
# without modifying or deleting existing .bashrc guards.
if [ -n "$NVM_DIR" ] && { [ -d "$NVM_DIR/current/bin" ] || [ "$NVM_DIR" = "/opt/nvm" ]; }; then
  PATH_LINE="export PATH=\"\$HOME/.local/bin:$NVM_DIR/current/bin:\$PATH\""
  EXTRA_PATH="$HOME/.local/bin:$NVM_DIR/current/bin"
else
  PATH_LINE='export PATH="$HOME/.local/bin:$PATH"'
  EXTRA_PATH="$HOME/.local/bin"
fi

if [ -f "$HOME/.bashrc" ] || [[ "${SHELL:-}" == */bash ]]; then
  if [ ! -f "$HOME/.bashrc" ]; then
    printf '%s\n' "$PATH_LINE" > "$HOME/.bashrc"
  elif [ "$(head -n 1 "$HOME/.bashrc")" != "$PATH_LINE" ]; then
    TMP_BASHRC="$(mktemp)"
    {
      printf '%s\n' "$PATH_LINE"
      grep -vxF "$PATH_LINE" "$HOME/.bashrc" || true
    } > "$TMP_BASHRC"
    cat "$TMP_BASHRC" > "$HOME/.bashrc"
    rm -f "$TMP_BASHRC"
  fi
fi
export PATH="$EXTRA_PATH:$PATH"

# Switch Node.js natively from .nvmrc.
# nvm.sh is not nounset-safe (set +u), and --no-use avoids switching to an old default first.
# Updating $NVM_DIR/current keeps subshells that skip nvm.sh on the synced Node binary.
cd "$REPO_DIR"
if [ -n "$NVM_DIR" ]; then
  set +u
  # shellcheck source=/dev/null
  . "$NVM_DIR/nvm.sh" --no-use
  nvm use >/dev/null 2>&1 || nvm install
  nvm alias default "$(nvm current)" >/dev/null
  NODE_PREFIX="$(dirname "$(dirname "$(nvm which current)")")"
  if [ -L "$NVM_DIR/current" ] || [ "$NVM_DIR" = "/opt/nvm" ]; then
    ln -sfn "$NODE_PREFIX" "$NVM_DIR/current"
  fi
  set -u
elif command -v fnm >/dev/null 2>&1; then
  eval "$(fnm env --shell bash)"
  fnm use --install-if-missing
else
  REQUIRED_NODE="$(grep -Ev '^[[:space:]]*(#|$)' "$REPO_DIR/.nvmrc" | head -n 1 | tr -d '[:space:]' | sed 's/^v//')"
  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    echo "env-setup: neither nvm/fnm nor node/npm is installed (need Node >= $REQUIRED_NODE from .nvmrc)." >&2
    exit 1
  fi
  ACTIVE_NODE="$(node -v | sed 's/^v//')"
  if ! node -e '
    const req = process.argv[1].split(".").map((n) => parseInt(n, 10));
    const cur = process.argv[2].split(".").map((n) => parseInt(n, 10));
    if (req.some(Number.isNaN) || cur.some(Number.isNaN)) process.exit(1);
    const [r1, r2, r3] = [req[0], req[1] ?? 0, req[2] ?? 0];
    const [c1, c2, c3] = [cur[0], cur[1] ?? 0, cur[2] ?? 0];
    const ok = req.length === 1
      ? c1 >= r1
      : c1 > r1 || (c1 === r1 && (c2 > r2 || (c2 === r2 && c3 >= r3)));
    process.exit(ok ? 0 : 1);
  ' "$REQUIRED_NODE" "$ACTIVE_NODE"; then
    echo "env-setup: system node v$ACTIVE_NODE does not satisfy .nvmrc ($REQUIRED_NODE) and neither nvm nor fnm is installed. Install nvm/fnm or Node >= $REQUIRED_NODE." >&2
    exit 1
  fi
fi

# Install @fission-ai/openspec into ~/.local (independent of nvm Node version switches)
# and expose it inside $NVM_DIR/current/bin for subshells without ~/.bashrc.
mkdir -p "$HOME/.local/bin"
if [ ! -x "$HOME/.local/bin/openspec" ]; then
  npm install -g --no-audit --no-fund --prefix "$HOME/.local" @fission-ai/openspec@latest
fi
if [ -n "$NVM_DIR" ] && [ -d "$NVM_DIR/current/bin" ] && [ -w "$NVM_DIR/current/bin" ]; then
  ln -sfn "$HOME/.local/bin/openspec" "$NVM_DIR/current/bin/openspec"
fi

# Install global OpenSpec workflow skills (~/.agents/skills/) without altering tracked repo files.
openspec init --scope global --tools "$OPENSPEC_TOOLS" --no-animation "$REPO_DIR"

# Install RTK into ~/.local/bin (independent of nvm Node version switches) and expose it
# on non-interactive system PATH dirs ($NVM_DIR/current/bin, /opt/cargo/bin) so Antigravity's
# `sh -c` PreToolUse hook resolves `rtk` without sourcing ~/.bashrc.
if ! command -v rtk >/dev/null 2>&1 && [ ! -x "$HOME/.local/bin/rtk" ]; then
  if ! (curl -fsSL https://raw.githubusercontent.com/rtk-ai/rtk/refs/heads/master/install.sh \
    | RTK_INSTALL_DIR="$HOME/.local/bin" sh); then
    echo "env-setup: warning: rtk install failed; continuing without rtk" >&2
  fi
fi
if [ -x "$HOME/.local/bin/rtk" ]; then
  RTK_BIN="$HOME/.local/bin/rtk"
else
  RTK_BIN="$(command -v rtk 2>/dev/null || true)"
fi
if [ -n "$RTK_BIN" ] && [ -x "$RTK_BIN" ]; then
  for sys_bin in "${NVM_DIR:+$NVM_DIR/current/bin}" /opt/cargo/bin; do
    if [ -n "$sys_bin" ] && [ -d "$sys_bin" ] && [ -w "$sys_bin" ] && [ "$RTK_BIN" != "$sys_bin/rtk" ]; then
      ln -sfn "$RTK_BIN" "$sys_bin/rtk"
    fi
  done
  case ",${OPENSPEC_TOOLS//[[:space:]]/}," in
    *,antigravity,*)
      if ! "$RTK_BIN" init -g --agent antigravity >/dev/null 2>&1; then
        echo "env-setup: warning: rtk antigravity hook setup failed; continuing" >&2
      fi
      ;;
  esac
fi

# Install all dependencies (including dev tools) when node_modules is missing,
# stale vs package-lock.json, or missing dev binaries (e.g. from a prior --omit=dev run).
if [ -f "$REPO_DIR/package-lock.json" ]; then
  if [ ! -f "$REPO_DIR/node_modules/.package-lock.json" ] \
    || [ "$REPO_DIR/package-lock.json" -nt "$REPO_DIR/node_modules/.package-lock.json" ] \
    || [ ! -x "$REPO_DIR/node_modules/.bin/eslint" ] \
    || [ ! -x "$REPO_DIR/node_modules/.bin/tsc" ] \
    || [ ! -x "$REPO_DIR/node_modules/.bin/vitest" ] \
    || [ ! -x "$REPO_DIR/node_modules/.bin/vite" ]; then
    npm --prefix "$REPO_DIR" ci --include=dev --no-audit --no-fund
  fi
fi

RTK_STATUS="skipped"
if [ -n "${RTK_BIN:-}" ] && [ -x "$RTK_BIN" ]; then
  RTK_VER="$("$RTK_BIN" --version 2>/dev/null || printf 'installed')"
  RTK_STATUS="${RTK_VER#rtk }"
fi
echo "env-setup: ready (node $(node -v), npm $(npm -v), openspec $(openspec --version), rtk $RTK_STATUS)"
