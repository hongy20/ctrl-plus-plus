#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
OPENSPEC_TOOLS="${OPENSPEC_TOOLS:-antigravity}"

NVM_DIR="${NVM_DIR:-}"
if [ -z "$NVM_DIR" ] || [ ! -s "$NVM_DIR/nvm.sh" ]; then
  if [ -s "/opt/nvm/nvm.sh" ]; then NVM_DIR="/opt/nvm"
  elif [ -s "$HOME/.nvm/nvm.sh" ]; then NVM_DIR="$HOME/.nvm"
  else NVM_DIR=""
  fi
fi
export NVM_DIR

if [ -n "$NVM_DIR" ] && { [ -d "$NVM_DIR/current/bin" ] || [ "$NVM_DIR" = "/opt/nvm" ]; }; then
  PATH_LINE="export PATH=\"\$HOME/.local/bin:$NVM_DIR/current/bin:\$PATH\""
  EXTRA_PATH="$HOME/.local/bin:$NVM_DIR/current/bin"
else
  PATH_LINE='export PATH="$HOME/.local/bin:$PATH"'
  EXTRA_PATH="$HOME/.local/bin"
fi

if [ -f "$HOME/.bashrc" ] || [[ "${SHELL:-}" == */bash ]]; then
  if [ -f "$HOME/.bashrc" ]; then
    if sed --version >/dev/null 2>&1; then
      sed -i '/case \$- in/,/esac/d' "$HOME/.bashrc" 2>/dev/null || true
    else
      TMP_BASHRC="$(mktemp)"
      sed '/case \$- in/,/esac/d' "$HOME/.bashrc" > "$TMP_BASHRC" && mv "$TMP_BASHRC" "$HOME/.bashrc" || rm -f "$TMP_BASHRC"
    fi
  else
    touch "$HOME/.bashrc"
  fi
  grep -qxF "$PATH_LINE" "$HOME/.bashrc" || echo "$PATH_LINE" >> "$HOME/.bashrc"
fi
export PATH="$EXTRA_PATH:$PATH"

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
fi

mkdir -p "$HOME/.local/bin"
if [ ! -x "$HOME/.local/bin/openspec" ]; then
  npm install -g --no-audit --no-fund --prefix "$HOME/.local" @fission-ai/openspec@latest
fi
if [ -n "$NVM_DIR" ] && [ -d "$NVM_DIR/current/bin" ] && [ -w "$NVM_DIR/current/bin" ]; then
  ln -sfn "$HOME/.local/bin/openspec" "$NVM_DIR/current/bin/openspec"
fi

openspec init --scope global --tools "$OPENSPEC_TOOLS" --no-animation "$REPO_DIR"

if [ -f "$REPO_DIR/package-lock.json" ]; then
  if [ ! -f "$REPO_DIR/node_modules/.package-lock.json" ] || [ "$REPO_DIR/package-lock.json" -nt "$REPO_DIR/node_modules/.package-lock.json" ]; then
    npm --prefix "$REPO_DIR" ci --no-audit --no-fund
  fi
fi

echo "env-setup: ready (node $(node -v), npm $(npm -v), openspec $(openspec --version))"
