#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
OPENSPEC_TOOLS="${OPENSPEC_TOOLS:-antigravity}"

detect_nvm_dir() {
  if [ -n "${NVM_DIR:-}" ] && [ -s "$NVM_DIR/nvm.sh" ]; then
    printf '%s' "$NVM_DIR"
  elif [ -s "/opt/nvm/nvm.sh" ]; then
    printf '%s' "/opt/nvm"
  elif [ -s "$HOME/.nvm/nvm.sh" ]; then
    printf '%s' "$HOME/.nvm"
  fi
}

NVM_DIR="$(detect_nvm_dir)"
export NVM_DIR

# 1. Configure ~/.bashrc portably so non-interactive shells see ~/.local/bin (and nvm current if present)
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
      if sed '/case \$- in/,/esac/d' "$HOME/.bashrc" > "$TMP_BASHRC"; then
        mv "$TMP_BASHRC" "$HOME/.bashrc"
      else
        rm -f "$TMP_BASHRC"
      fi
    fi
  else
    touch "$HOME/.bashrc"
  fi
  grep -qxF "$PATH_LINE" "$HOME/.bashrc" || echo "$PATH_LINE" >> "$HOME/.bashrc"
fi
export PATH="$EXTRA_PATH:$PATH"

# 2. Install/refresh portable sync-node helper in ~/.local/bin
mkdir -p "$HOME/.local/bin"
cat <<'EOF' > "$HOME/.local/bin/sync-node"
#!/usr/bin/env bash
set -euo pipefail

LATEST=0
REPO_DIR=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --latest)
      LATEST=1
      shift
      ;;
    -h|--help)
      echo "Usage: sync-node [--latest] [repo_dir]"
      exit 0
      ;;
    -*)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
    *)
      REPO_DIR="$1"
      shift
      ;;
  esac
done

has_node_spec() {
  local dir="$1"
  [ -f "$dir/.nvmrc" ] || [ -f "$dir/.node-version" ] || [ -f "$dir/package.json" ]
}

if [ -z "$REPO_DIR" ]; then
  if has_node_spec "$PWD"; then
    REPO_DIR="$PWD"
  elif GIT_ROOT="$(git rev-parse --show-toplevel 2>/dev/null || true)" && [ -n "$GIT_ROOT" ] && has_node_spec "$GIT_ROOT"; then
    REPO_DIR="$GIT_ROOT"
  else
    echo "sync-node: no repo_dir specified and no .nvmrc, .node-version, or package.json found in \$PWD or git root" >&2
    exit 1
  fi
fi

if [ ! -d "$REPO_DIR" ]; then
  echo "sync-node: repository directory not found: $REPO_DIR" >&2
  exit 1
fi

detect_nvm_dir() {
  if [ -n "${NVM_DIR:-}" ] && [ -s "$NVM_DIR/nvm.sh" ]; then
    printf '%s' "$NVM_DIR"
  elif [ -s "/opt/nvm/nvm.sh" ]; then
    printf '%s' "/opt/nvm"
  elif [ -s "$HOME/.nvm/nvm.sh" ]; then
    printf '%s' "$HOME/.nvm"
  fi
}

DETECTED_NVM_DIR="$(detect_nvm_dir)"

NODE_BIN_FOR_PARSE=""
if [ -n "$DETECTED_NVM_DIR" ] && [ -x "$DETECTED_NVM_DIR/current/bin/node" ]; then
  NODE_BIN_FOR_PARSE="$DETECTED_NVM_DIR/current/bin/node"
elif command -v node >/dev/null 2>&1; then
  NODE_BIN_FOR_PARSE="$(command -v node)"
fi

if [ -z "$NODE_BIN_FOR_PARSE" ]; then
  echo "sync-node: node executable not found to parse version spec" >&2
  exit 1
fi

RAW_SPEC=""
SPEC_SOURCE=""
if [ -f "$REPO_DIR/.nvmrc" ]; then
  RAW_SPEC="$(grep -Ev '^[[:space:]]*(#|$)' "$REPO_DIR/.nvmrc" | head -n 1 | sed 's/[[:space:]]*#.*$//' | xargs || true)"
  SPEC_SOURCE="$REPO_DIR/.nvmrc"
fi
if [ -z "$RAW_SPEC" ] && [ -f "$REPO_DIR/.node-version" ]; then
  RAW_SPEC="$(grep -Ev '^[[:space:]]*(#|$)' "$REPO_DIR/.node-version" | head -n 1 | sed 's/[[:space:]]*#.*$//' | xargs || true)"
  SPEC_SOURCE="$REPO_DIR/.node-version"
fi
if [ -z "$RAW_SPEC" ] && [ -f "$REPO_DIR/package.json" ]; then
  RAW_SPEC="$("$NODE_BIN_FOR_PARSE" -e '
    const fs = require("fs");
    const pkg = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    process.stdout.write(String((pkg.engines && pkg.engines.node) || "").trim());
  ' "$REPO_DIR/package.json")"
  SPEC_SOURCE="$REPO_DIR/package.json (.engines.node)"
fi

if [ -z "$RAW_SPEC" ]; then
  echo "sync-node: no .nvmrc, .node-version, or package.json engines.node found in $REPO_DIR" >&2
  exit 1
fi

PARSED="$("$NODE_BIN_FOR_PARSE" -e '
  const raw = (process.argv[1] || "").trim();
  const branch = raw.split("||")[0].trim();
  let target = branch;
  let min = "0.0.0";
  let constraint = "any"; // exact | tilde | caret | gte | any

  let m = branch.match(/^(?:=\s*)?v?(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    target = `${m[1]}.${m[2]}.${m[3]}`;
    min = target;
    constraint = "exact";
  } else if (
    (m = branch.match(/^~v?(\d+)\.(\d+)(?:\.(\d+))?$/)) ||
    (m = branch.match(/^v?(\d+)\.(\d+)\.(?:x|\*)$/i)) ||
    (m = branch.match(/^v?(\d+)\.(\d+)$/))
  ) {
    target = `${m[1]}.${m[2]}`;
    min = `${m[1]}.${m[2]}.${m[3] || 0}`;
    constraint = "tilde";
  } else if ((m = branch.match(/^(\^)?\s*v?(\d+)(?:\.(\d+)(?:\.(\d+))?)?(?:\.(?:x|\*))*$/i))) {
    target = `${m[2]}`;
    min = `${m[2]}.${m[3] || 0}.${m[4] || 0}`;
    constraint = "caret";
  } else if ((m = branch.match(/^>=\s*v?(\d+)(?:\.(\d+)(?:\.(\d+))?)?$/))) {
    target = `${m[1]}`;
    min = `${m[1]}.${m[2] || 0}.${m[3] || 0}`;
    constraint = "gte";
  } else {
    // Compound range such as ">=26.0.0 <27" or ">=26.1 <27.0.0"
    const lb = branch.match(/(?:>=|\^|~)\s*v?(\d+)(?:\.(\d+)(?:\.(\d+))?)?/);
    const ub = branch.match(/<\s*=?\s*v?(\d+)(?:\.(\d+)(?:\.(\d+))?)?/);
    if (lb) {
      target = `${lb[1]}`;
      min = `${lb[1]}.${lb[2] || 0}.${lb[3] || 0}`;
      if (branch.includes("^")) {
        constraint = "caret";
      } else if (branch.includes("~")) {
        target = `${lb[1]}.${lb[2] || 0}`;
        constraint = "tilde";
      } else if (ub && Number(ub[1]) === Number(lb[1]) + 1 && Number(ub[2] || 0) === 0 && Number(ub[3] || 0) === 0) {
        constraint = "caret";
      } else {
        constraint = "gte";
      }
    }
  }

  process.stdout.write(`${target}\t${min}\t${constraint}`);
' "$RAW_SPEC")"

IFS=$'\t' read -r NODE_TARGET MIN_VERSION CONSTRAINT <<< "$PARSED"
echo "sync-node: spec '$RAW_SPEC' from $SPEC_SOURCE -> target '$NODE_TARGET' (min $MIN_VERSION, $CONSTRAINT)"

if [ -n "$DETECTED_NVM_DIR" ]; then
  export NVM_DIR="$DETECTED_NVM_DIR"
  set +u
  # shellcheck source=/dev/null
  . "$NVM_DIR/nvm.sh"

  INSTALLED="$(nvm version "$NODE_TARGET" 2>/dev/null || true)"
  NEEDS_INSTALL=0

  if [ "$LATEST" -eq 1 ] || [ -z "$INSTALLED" ] || [ "$INSTALLED" = "N/A" ]; then
    NEEDS_INSTALL=1
  else
    IS_OK="$("$NODE_BIN_FOR_PARSE" -e '
      const parse = (v) => v.replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
      const [a1, a2, a3] = parse(process.argv[1]);
      const [b1, b2, b3] = parse(process.argv[2]);
      const ok = a1 > b1 || (a1 === b1 && (a2 > b2 || (a2 === b2 && a3 >= b3)));
      process.stdout.write(ok ? "1" : "0");
    ' "$INSTALLED" "$MIN_VERSION")"
    if [ "$IS_OK" != "1" ]; then
      NEEDS_INSTALL=1
    fi
  fi

  if [ "$NEEDS_INSTALL" -eq 1 ]; then
    nvm install "$NODE_TARGET"
  fi

  nvm alias default "$NODE_TARGET" >/dev/null
  nvm use "$NODE_TARGET" >/dev/null

  NODE_BIN="$(nvm which "$NODE_TARGET")"
  NODE_PREFIX="$(dirname "$(dirname "$NODE_BIN")")"
  if [ -L "$NVM_DIR/current" ] || [ "$NVM_DIR" = "/opt/nvm" ]; then
    ln -sfn "$NODE_PREFIX" "$NVM_DIR/current"
  fi

  if [ -d "$NVM_DIR/current/bin" ] && [ -w "$NVM_DIR/current/bin" ]; then
    ln -sfn "$HOME/.local/bin/sync-node" "$NVM_DIR/current/bin/sync-node"
    if [ -x "$HOME/.local/bin/openspec" ]; then
      ln -sfn "$HOME/.local/bin/openspec" "$NVM_DIR/current/bin/openspec"
    fi
  fi

  set -u
  echo "sync-node: active node $(node -v), npm $(npm -v)"
else
  ACTIVE_NODE="$("$NODE_BIN_FOR_PARSE" -v)"
  IS_SATISFIED="$("$NODE_BIN_FOR_PARSE" -e '
    const parse = (v) => v.replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
    const [a1, a2, a3] = parse(process.argv[1]);
    const [b1, b2, b3] = parse(process.argv[2]);
    const constraint = process.argv[3];
    const gte = a1 > b1 || (a1 === b1 && (a2 > b2 || (a2 === b2 && a3 >= b3)));
    let ok = gte;
    if (constraint === "exact") ok = a1 === b1 && a2 === b2 && a3 === b3;
    else if (constraint === "tilde") ok = gte && a1 === b1 && a2 === b2;
    else if (constraint === "caret") ok = gte && a1 === b1;
    process.stdout.write(ok ? "1" : "0");
  ' "$ACTIVE_NODE" "$MIN_VERSION" "$CONSTRAINT")"

  if [ "$IS_SATISFIED" = "1" ]; then
    echo "sync-node: system node $ACTIVE_NODE satisfies '$RAW_SPEC' (nvm not installed)"
  else
    echo "sync-node: nvm is not installed and system node $ACTIVE_NODE does not satisfy '$RAW_SPEC' (need >= $MIN_VERSION). Install nvm or Node $NODE_TARGET and re-run." >&2
    exit 1
  fi
fi
EOF
chmod +x "$HOME/.local/bin/sync-node"

# 3. Sync Node.js to repository target
"$HOME/.local/bin/sync-node" "$REPO_DIR"

# 4. Install @fission-ai/openspec CLI in Node-version-independent prefix (~/.local)
if [ ! -x "$HOME/.local/bin/openspec" ]; then
  npm install -g --no-audit --no-fund --prefix "$HOME/.local" @fission-ai/openspec@latest
fi
if [ -n "$NVM_DIR" ] && [ -d "$NVM_DIR/current/bin" ] && [ -w "$NVM_DIR/current/bin" ]; then
  ln -sfn "$HOME/.local/bin/openspec" "$NVM_DIR/current/bin/openspec"
fi

# 5. Install global OpenSpec skills without modifying tracked repository files
openspec init --scope global --tools "$OPENSPEC_TOOLS" --no-animation "$REPO_DIR"

# 6. Install repository npm dependencies idempotently
if [ -f "$REPO_DIR/package-lock.json" ]; then
  if [ ! -f "$REPO_DIR/node_modules/.package-lock.json" ] || [ "$REPO_DIR/package-lock.json" -nt "$REPO_DIR/node_modules/.package-lock.json" ]; then
    npm --prefix "$REPO_DIR" ci --no-audit --no-fund
  fi
fi
