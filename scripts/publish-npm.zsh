#!/bin/zsh
set -euo pipefail

# Publish @pcific/sdk and pcific CLI to npm from macOS (Zsh).
#
# Usage:
#   ./scripts/publish-npm.zsh                 # build, test, and publish current package.json version (e.g. 0.3.0)
#   ./scripts/publish-npm.zsh --dry-run       # build, test, and run npm publish --dry-run (no upload)
#   ./scripts/publish-npm.zsh --otp 123456    # pass a 2FA one-time code to npm publish
#   ./scripts/publish-npm.zsh --allow-dirty   # allow running with uncommitted local edits

SCRIPT_DIR="${0:A:h}"
REPO_ROOT="${SCRIPT_DIR:h}"
SDK_DIR="${REPO_ROOT}/sdk"
CLI_DIR="${REPO_ROOT}/cli"

DRY_RUN=0
ALLOW_DIRTY=0
SKIP_TESTS=0
OTP_CODE=""

while (( $# > 0 )); do
  case "$1" in
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --allow-dirty)
      ALLOW_DIRTY=1
      shift
      ;;
    --skip-tests)
      SKIP_TESTS=1
      shift
      ;;
    --otp)
      if (( $# < 2 )); then
        print -u2 "Error: --otp requires a 6-digit code."
        exit 1
      fi
      OTP_CODE="$2"
      shift 2
      ;;
    --otp=*)
      OTP_CODE="${1#--otp=}"
      shift
      ;;
    -h|--help)
      print "Usage: $0 [--dry-run] [--otp <code>] [--allow-dirty] [--skip-tests]"
      exit 0
      ;;
    *)
      print -u2 "Unknown option: $1"
      print -u2 "Usage: $0 [--dry-run] [--otp <code>] [--allow-dirty] [--skip-tests]"
      exit 1
      ;;
  esac
done

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  print -u2 "Error: node and npm must be installed and on PATH."
  exit 1
fi

NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if (( NODE_MAJOR < 20 )); then
  print -u2 "Error: Node.js 20+ is required (found $(node -v))."
  exit 1
fi

SDK_VERSION="$(node -p "require('${SDK_DIR}/package.json').version")"
CLI_VERSION="$(node -p "require('${CLI_DIR}/package.json').version")"

if [[ "${SDK_VERSION}" != "${CLI_VERSION}" ]]; then
  print -u2 "Error: version mismatch between sdk/package.json (${SDK_VERSION}) and cli/package.json (${CLI_VERSION})."
  exit 1
fi

if (( ! ALLOW_DIRTY )); then
  if [[ -n "$(git -C "${REPO_ROOT}" status --porcelain)" ]]; then
    print -u2 "Error: working tree in ${REPO_ROOT} has uncommitted changes. Commit or stash them, or pass --allow-dirty."
    exit 1
  fi
fi

BRANCH="$(git -C "${REPO_ROOT}" rev-parse --abbrev-ref HEAD)"
SHA="$(git -C "${REPO_ROOT}" rev-parse --short HEAD)"
print "==> Preparing npm publish for version ${SDK_VERSION} (${BRANCH} @ ${SHA})"
if (( DRY_RUN )); then
  print "    Mode: DRY RUN (nothing will be uploaded to npm)"
fi

print ""
print "==> [1/4] Building and checking @pcific/sdk@${SDK_VERSION}"
(
  cd "${SDK_DIR}"
  npm ci
  npm run typecheck
  if (( ! SKIP_TESTS )); then
    npm test
  fi
  npm run build
)

print ""
print "==> [2/4] Building and checking pcific@${CLI_VERSION}"
(
  cd "${CLI_DIR}"
  npm ci
  npm run build
  npm run typecheck
  if (( ! SKIP_TESTS )); then
    npm test
  fi
)

if (( ! DRY_RUN )); then
  print ""
  print "==> [3/4] Checking npm authentication"
  if ! NPM_USER="$(npm whoami 2>/dev/null)"; then
    print "Not signed in to npm. Starting interactive npm login..."
    npm login
    NPM_USER="$(npm whoami)"
  fi
  print "Signed in to npm as: ${NPM_USER}"
else
  print ""
  print "==> [3/4] Skipping npm login check in --dry-run mode"
fi

publish_pkg() {
  local pkg_name="$1"
  local pkg_dir="$2"
  local pkg_version="$3"

  local existing=""
  existing="$(npm view "${pkg_name}@${pkg_version}" version 2>/dev/null || true)"
  if [[ "${existing}" == "${pkg_version}" ]]; then
    print "    Skipping ${pkg_name}@${pkg_version}: already published on npm."
    return 0
  fi

  local -a pub_args=(publish --access public)
  if (( DRY_RUN )); then
    pub_args+=(--dry-run)
  fi
  if [[ -n "${OTP_CODE}" ]]; then
    pub_args+=(--otp="${OTP_CODE}")
  fi

  print "    Publishing ${pkg_name}@${pkg_version}..."
  (
    cd "${pkg_dir}"
    npm "${pub_args[@]}"
  )
}

print ""
print "==> [4/4] Publishing packages to npm"
publish_pkg "@pcific/sdk" "${SDK_DIR}" "${SDK_VERSION}"
publish_pkg "pcific" "${CLI_DIR}" "${CLI_VERSION}"

print ""
if (( DRY_RUN )); then
  print "Dry run complete for @pcific/sdk@${SDK_VERSION} and pcific@${CLI_VERSION}."
  print "Run without --dry-run when ready to upload to npm."
else
  print "Published! Verifying live npm versions:"
  print "  @pcific/sdk: $(npm view @pcific/sdk version)"
  print "  pcific:      $(npm view pcific version)"
  print ""
  print "Note: do not push a v${SDK_VERSION} Git tag after publishing locally, because GitHub Actions also runs npm publish on v* tags."
fi
