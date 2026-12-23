#!/usr/bin/env bash
set -euo pipefail

# Installer for opencode-agy-plugin (OpenCode V2 plugin for Google Antigravity CLI)
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/eddy-lau/opencode-agy-plugin/main/install.sh | bash
#   curl -fsSL https://raw.githubusercontent.com/eddy-lau/opencode-agy-plugin/main/install.sh | bash -s -- --with-file-viewer

AGY_PLUGIN_NAME="opencode-agy-plugin"
AGY_PLUGIN_REPO="${AGY_PLUGIN_REPO:-eddy-lau/opencode-agy-plugin}"
FILE_VIEWER_NAME="opencode-file-viewer"
FILE_VIEWER_REPO="${FILE_VIEWER_REPO:-eddy-lau/opencode-file-viewer}"

METHOD="auto"
REF=""
WITH_FILE_VIEWER=0
NO_RESTART=0
UNINSTALL=0

OPENCODE_CONFIG_DIR="${OPENCODE_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode}"
OPENCODE_PLUGINS_DIR="${OPENCODE_PLUGINS_DIR:-$OPENCODE_CONFIG_DIR/plugins}"

# TTY-aware styling (respects NO_COLOR)
if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  C_RESET=$'\033[0m'
  C_BOLD=$'\033[1m'
  C_DIM=$'\033[2m'
  C_GREEN=$'\033[32m'
  C_YELLOW=$'\033[33m'
  C_RED=$'\033[31m'
  C_CYAN=$'\033[36m'
else
  C_RESET=""
  C_BOLD=""
  C_DIM=""
  C_GREEN=""
  C_YELLOW=""
  C_RED=""
  C_CYAN=""
fi

info()  { printf '%s▸%s %s\n' "$C_CYAN" "$C_RESET" "$*"; }
ok()    { printf '%s✓%s %s\n' "$C_GREEN" "$C_RESET" "$*"; }
warn()  { printf '%s!%s %s\n' "$C_YELLOW" "$C_RESET" "$*" >&2; }
err()   { printf '%s✗%s %s\n' "$C_RED" "$C_RESET" "$*" >&2; }
die()   { err "$*"; exit 1; }

usage() {
  cat <<'EOF'
opencode-agy-plugin installer

Usage:
  curl -fsSL https://raw.githubusercontent.com/eddy-lau/opencode-agy-plugin/main/install.sh | bash
  curl -fsSL https://raw.githubusercontent.com/eddy-lau/opencode-agy-plugin/main/install.sh | bash -s -- [options]

Options:
  --with-file-viewer        Also install companion plugin opencode-file-viewer for rich /artifact rendering
  --method <auto|opencode|dir>
                            Install method (default: auto)
                              auto     Update existing managed dir, else use `opencode plugin add`, else clone to plugins dir
                              opencode Install via `opencode plugin add github:...`
                              dir      Clone directly into ~/.config/opencode/plugins/ + `bun install --production`
  --ref <branch|tag>        Git branch or tag to install (default: repository default branch)
  --no-restart              Do not run `opencode service restart` after install/uninstall
  --uninstall               Remove opencode-agy-plugin (and opencode-file-viewer if --with-file-viewer is passed)
  -h, --help                Show this help message

Environment:
  OPENCODE_CONFIG_DIR       Override OpenCode config directory (default: ~/.config/opencode)
  OPENCODE_PLUGINS_DIR      Override OpenCode plugins directory (default: $OPENCODE_CONFIG_DIR/plugins)
EOF
}

parse_args() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --with-file-viewer)
        WITH_FILE_VIEWER=1
        ;;
      --method)
        [ $# -ge 2 ] || die "--method requires an argument: auto, opencode, or dir"
        METHOD="$2"
        shift
        ;;
      --method=*)
        METHOD="${1#--method=}"
        ;;
      --ref)
        [ $# -ge 2 ] || die "--ref requires a branch or tag name"
        REF="$2"
        shift
        ;;
      --ref=*)
        REF="${1#--ref=}"
        ;;
      --no-restart)
        NO_RESTART=1
        ;;
      --uninstall)
        UNINSTALL=1
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      *)
        die "Unknown option: $1 (run with --help for usage)"
        ;;
    esac
    shift
  done

  case "$METHOD" in
    auto|opencode|dir) ;;
    *) die "Invalid --method '$METHOD' (expected auto, opencode, or dir)" ;;
  esac
}

has_cmd() {
  command -v "$1" >/dev/null 2>&1
}

check_duplicate_config() {
  local name="$1"
  local cfg
  for cfg in "$OPENCODE_CONFIG_DIR/opencode.json" "$OPENCODE_CONFIG_DIR/opencode.jsonc"; do
    if [ -f "$cfg" ] && grep -q "$name" "$cfg" 2>/dev/null; then
      warn "Detected '$name' in $cfg while also installed in $OPENCODE_PLUGINS_DIR/$name."
      warn "Remove one of them to avoid a duplicate plugin ID conflict in OpenCode."
    fi
  done
}

install_via_dir() {
  local name="$1"
  local repo="$2"
  local ref="$3"
  local target="$OPENCODE_PLUGINS_DIR/$name"
  local url="https://github.com/$repo.git"

  has_cmd git || die "git is required for directory install (install git or install OpenCode CLI first)"
  has_cmd bun || die "bun is required for directory install (https://bun.sh)"

  mkdir -p "$OPENCODE_PLUGINS_DIR"

  if [ -L "$target" ]; then
    local link_dest
    link_dest="$(readlink "$target" || true)"
    ok "$name is already linked at $target -> $link_dest (leaving local dev symlink untouched)"
    return 0
  fi

  if [ -d "$target/.git" ]; then
    info "Updating existing checkout in $target..."
    if [ -n "$ref" ]; then
      git -C "$target" fetch --depth 1 origin "$ref"
      git -C "$target" checkout -q FETCH_HEAD
    else
      git -C "$target" pull --ff-only -q
    fi
  elif [ -e "$target" ]; then
    die "$target already exists and is not a git repository; remove it manually or use --method opencode"
  else
    info "Cloning $repo into $target..."
    if [ -n "$ref" ]; then
      git clone --depth 1 --branch "$ref" "$url" "$target"
    else
      git clone --depth 1 "$url" "$target"
    fi
  fi

  info "Installing production dependencies for $name..."
  (cd "$target" && bun install --production)
  ok "Installed $name to $target"
  check_duplicate_config "$name"
}

install_via_opencode() {
  local name="$1"
  local repo="$2"
  local ref="$3"
  local spec="github:$repo"
  if [ -n "$ref" ]; then
    spec="${spec}#${ref}"
  fi

  info "Installing $name via opencode plugin add $spec..."
  if opencode plugin add "$spec"; then
    ok "Installed $name via OpenCode plugin manager ($spec)"
    return 0
  fi
  return 1
}

install_plugin() {
  local name="$1"
  local repo="$2"
  local ref="$3"
  local target="$OPENCODE_PLUGINS_DIR/$name"

  case "$METHOD" in
    dir)
      install_via_dir "$name" "$repo" "$ref"
      ;;
    opencode)
      has_cmd opencode || die "opencode CLI not found on PATH (use --method dir to install into $OPENCODE_PLUGINS_DIR)"
      if [ -e "$target" ] || [ -L "$target" ]; then
        warn "$target already exists; remove it before using --method opencode to avoid duplicate plugin loading."
      fi
      install_via_opencode "$name" "$repo" "$ref" || die "opencode plugin add failed for $name"
      ;;
    auto)
      if [ -L "$target" ]; then
        local link_dest
        link_dest="$(readlink "$target" || true)"
        ok "$name is already symlinked at $target -> $link_dest (leaving local dev checkout untouched)"
        return 0
      fi
      if [ -d "$target/.git" ]; then
        install_via_dir "$name" "$repo" "$ref"
        return 0
      fi
      if has_cmd opencode; then
        if install_via_opencode "$name" "$repo" "$ref"; then
          return 0
        fi
        warn "opencode plugin add did not succeed; falling back to directory install in $OPENCODE_PLUGINS_DIR..."
      else
        warn "opencode CLI not found on PATH; installing into $OPENCODE_PLUGINS_DIR..."
      fi
      install_via_dir "$name" "$repo" "$ref"
      ;;
  esac
}

uninstall_plugin() {
  local name="$1"
  local repo="$2"
  local target="$OPENCODE_PLUGINS_DIR/$name"
  local removed=0

  if [ -L "$target" ]; then
    rm -f "$target"
    ok "Removed plugin symlink $target (target checkout left untouched)"
    removed=1
  elif [ -d "$target" ]; then
    rm -rf "$target"
    ok "Removed plugin directory $target"
    removed=1
  fi

  if has_cmd opencode; then
    if opencode plugin remove "github:$repo" >/dev/null 2>&1 || opencode plugin remove "$name" >/dev/null 2>&1; then
      ok "Removed $name from OpenCode global plugin configuration"
      removed=1
    fi
  fi

  if [ "$removed" -eq 0 ]; then
    info "$name was not found in $OPENCODE_PLUGINS_DIR or OpenCode global config"
  fi
}

restart_opencode_if_needed() {
  if [ "$NO_RESTART" -eq 1 ]; then
    info "Skipping OpenCode restart (--no-restart). Run 'opencode service restart' or '/reload' in OpenCode."
    return 0
  fi

  if ! has_cmd opencode; then
    return 0
  fi

  info "Restarting OpenCode background service..."
  if opencode service restart >/dev/null 2>&1; then
    ok "OpenCode service restarted"
  else
    info "OpenCode background service is not running (or restart skipped). Start OpenCode or run /reload to load the plugin."
  fi
}

check_agy_cli() {
  if has_cmd agy; then
    local ver
    ver="$(agy --version 2>/dev/null | head -n 1 || true)"
    ok "Found Antigravity CLI (agy ${ver:-installed})"
  else
    warn "Antigravity CLI ('agy') was not found on PATH."
    warn "Install 'agy' and sign in via 'agy acp --login' (or '/agy-login' inside OpenCode)."
  fi
}

main() {
  parse_args "$@"

  if [ "$UNINSTALL" -eq 1 ]; then
    printf '\n%sUninstalling %s%s\n\n' "$C_BOLD" "$AGY_PLUGIN_NAME" "$C_RESET"
    uninstall_plugin "$AGY_PLUGIN_NAME" "$AGY_PLUGIN_REPO"
    if [ "$WITH_FILE_VIEWER" -eq 1 ]; then
      uninstall_plugin "$FILE_VIEWER_NAME" "$FILE_VIEWER_REPO"
    fi
    restart_opencode_if_needed
    printf '\n%sDone.%s\n' "$C_GREEN$C_BOLD" "$C_RESET"
    return 0
  fi

  printf '\n%sInstalling %s%s\n\n' "$C_BOLD" "$AGY_PLUGIN_NAME" "$C_RESET"

  install_plugin "$AGY_PLUGIN_NAME" "$AGY_PLUGIN_REPO" "$REF"

  if [ "$WITH_FILE_VIEWER" -eq 1 ]; then
    install_plugin "$FILE_VIEWER_NAME" "$FILE_VIEWER_REPO" ""
  fi

  check_agy_cli
  restart_opencode_if_needed

  printf '\n%sReady!%s Next steps inside OpenCode:\n' "$C_GREEN$C_BOLD" "$C_RESET"
  printf '  %s1.%s Run %s/models%s and choose %sagy/default%s (or run %s/agy new%s)\n' "$C_DIM" "$C_RESET" "$C_BOLD" "$C_RESET" "$C_CYAN" "$C_RESET" "$C_BOLD" "$C_RESET"
  printf '  %s2.%s Run %s/agy%s to resume saved Antigravity CLI sessions\n' "$C_DIM" "$C_RESET" "$C_BOLD" "$C_RESET"
  printf '  %s3.%s Run %s/artifact%s to view plans, walkthroughs, and artifacts\n' "$C_DIM" "$C_RESET" "$C_BOLD" "$C_RESET"
  if [ "$WITH_FILE_VIEWER" -eq 0 ]; then
    printf '\n%sTip:%s Re-run with %s--with-file-viewer%s to auto-enable rich Markdown/PNG/PDF/Office rendering in /artifact.\n' "$C_DIM" "$C_RESET" "$C_BOLD" "$C_RESET"
  fi
  printf '\n'
}

main "$@"
