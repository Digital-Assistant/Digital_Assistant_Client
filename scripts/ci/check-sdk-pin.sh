#!/usr/bin/env bash
# Guard for the SDK pin: the Client may only ship @udan/digital-assistant-sdk as an exact version
# from registry.npmjs.org. A PROD release must also be a non-prerelease, signed version.
#
# Fails (exit 1, one `FAIL:` line per problem, every problem printed before the exit) when:
#   1. the package.json spec is not an exact MAJOR.MINOR.PATCH (optional -prerelease suffix); ranges,
#      tags, file:, link:, git, github:, http(s):, paths and npm: aliases are refused;
#   2. the lock (or build-info) version differs from the package.json spec (package.json mode only);
#   3. `resolved` does not start with https://registry.npmjs.org/@udan/digital-assistant-sdk/-/;
#   4. UDAN_SDK_PATH is set and non-empty (the local-checkout alias must never reach a release);
#   5. tier prod: the version has a -prerelease suffix (tier test may use a -dev. prerelease);
#   6. --verify-signatures fails (see below).
#
# Sources:
#   default          package.json (`dependencies`) for the spec, package-lock.json
#                    (`packages["node_modules/@udan/digital-assistant-sdk"]`) for version and resolved.
#   --build-info F   `sdk.version`, `sdk.resolved` (and `sdk.integrity`) of the build-info.json of a
#                    built extension. The shipped build is the truth; package.json is not read.
#
# --verify-signatures needs the network:
#   package.json mode  `npm audit signatures`, run in --root (needs `npm ci --ignore-scripts` first).
#   --build-info mode  `npm view <pkg>@<version> dist.integrity` must equal sdk.integrity, and
#                      `npm view <pkg>@<version> dist.attestations --json` must not be empty (npm
#                      provenance). Needs only Node and npm, no install: the release workflow checks out
#                      dev, not the commit of the shipped build.
#
# Usage:
#   scripts/ci/check-sdk-pin.sh --tier test|prod [--build-info <file>] [--verify-signatures] [--root <dir>]
# Exit codes: 0 pass, 1 a check failed, 2 wrong usage.
# Prints no secret and no URL other than the npm registry URL; a bad spec or resolved value is not echoed.
set -euo pipefail

PKG="@udan/digital-assistant-sdk"
REGISTRY="https://registry.npmjs.org/"
RESOLVED_PREFIX="${REGISTRY}${PKG}/-/"
# MAJOR.MINOR.PATCH with an optional -prerelease suffix (no build metadata).
VERSION_RE='^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$'

usage() {
  echo "usage: $0 --tier test|prod [--build-info <file>] [--verify-signatures] [--root <dir>]" >&2
}
die_usage() {
  echo "error: $*" >&2
  usage
  exit 2
}

tier=""
build_info=""
verify=false
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

while (( $# )); do
  case "$1" in
    --tier) (( $# >= 2 )) || die_usage "--tier needs test or prod"; tier="$2"; shift 2 ;;
    --build-info) (( $# >= 2 )) || die_usage "--build-info needs a file"; build_info="$2"; shift 2 ;;
    --root) (( $# >= 2 )) || die_usage "--root needs a directory"; root="$2"; shift 2 ;;
    --verify-signatures) verify=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die_usage "unknown argument: $1" ;;
  esac
done

case "$tier" in
  test|prod) ;;
  "") die_usage "--tier is required" ;;
  *) die_usage "--tier must be test or prod" ;;
esac
[[ -d "$root" ]] || die_usage "--root is not a directory"
root="$(cd "$root" && pwd)"

failures=0
fail() {
  echo "FAIL: $*"
  failures=$((failures + 1))
}

# Prints a value only when it is short and made of version-like characters, so a spec that holds a
# URL with a credential is never echoed.
safe() {
  local safe_re='^[-A-Za-z0-9.^~*<>=|+ ]{1,40}$'
  if [[ "$1" =~ $safe_re ]]; then
    printf '%s' "$1"
  else
    printf '<not shown>'
  fi
}

# json_get FILE 'JSON-ARRAY-OF-KEYS': prints the string at that path, or nothing. Exit 3: no valid JSON.
json_get() {
  node -e '
const fs = require("node:fs");
let v;
try { v = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); } catch { process.exit(3); }
for (const k of JSON.parse(process.argv[2])) v = v == null ? undefined : v[k];
process.stdout.write(typeof v === "string" ? v : "");
' "$1" "$2"
}

# read_field FILE KEYS: sets $field (empty when absent); returns 1 if the file is not valid JSON.
field=""
read_field() {
  local file="$1" keys="$2" rc=0
  field=""
  field="$(json_get "$file" "$keys")" || rc=$?
  if (( rc != 0 )); then
    field=""
    return 1
  fi
  return 0
}

spec=""
version=""
resolved=""
integrity=""

if [[ -n "$build_info" ]]; then
  src="build-info.json"
  if [[ ! -f "$build_info" ]]; then
    fail "$src not found"
  elif read_field "$build_info" '[]'; then
    read_field "$build_info" '["sdk","version"]' && version="$field"
    read_field "$build_info" '["sdk","resolved"]' && resolved="$field"
    read_field "$build_info" '["sdk","integrity"]' && integrity="$field"
    [[ -n "$version" ]] || fail "$src has no sdk.version"
    [[ -n "$resolved" ]] || fail "$src has no sdk.resolved"
  else
    fail "$src is not valid JSON"
  fi
else
  pkg_file="$root/package.json"
  lock_file="$root/package-lock.json"
  if [[ ! -f "$pkg_file" ]]; then
    fail "package.json not found"
  elif read_field "$pkg_file" "[\"dependencies\",\"$PKG\"]"; then
    spec="$field"
    [[ -n "$spec" ]] || fail "package.json has no dependency on $PKG"
  else
    fail "package.json is not valid JSON"
  fi
  if [[ ! -f "$lock_file" ]]; then
    fail "package-lock.json not found"
  elif read_field "$lock_file" '[]'; then
    read_field "$lock_file" "[\"packages\",\"node_modules/$PKG\",\"version\"]" && version="$field"
    read_field "$lock_file" "[\"packages\",\"node_modules/$PKG\",\"resolved\"]" && resolved="$field"
    if [[ -z "$version" ]]; then
      fail "package-lock.json has no entry for $PKG"
    elif [[ -z "$resolved" ]]; then
      fail "package-lock.json has no resolved URL for $PKG"
    fi
  else
    fail "package-lock.json is not valid JSON"
  fi
fi

# 1. exact version.
version_ok=false
if [[ -n "$build_info" ]]; then
  if [[ -n "$version" ]]; then
    if [[ "$version" =~ $VERSION_RE ]]; then
      version_ok=true
    else
      fail "build-info sdk.version '$(safe "$version")' is not an exact MAJOR.MINOR.PATCH version"
    fi
  fi
else
  if [[ -n "$spec" ]]; then
    if [[ "$spec" =~ $VERSION_RE ]]; then
      version_ok=true
    else
      fail "package.json spec '$(safe "$spec")' for $PKG is not an exact MAJOR.MINOR.PATCH version (no ranges, tags, paths, git, URLs or aliases)"
    fi
  fi
  # 2. the lock must agree with the spec.
  if [[ -n "$spec" && -n "$version" && "$spec" != "$version" ]]; then
    fail "package-lock.json version '$(safe "$version")' differs from the package.json spec '$(safe "$spec")'"
    version_ok=false
  fi
fi

# 3. only registry.npmjs.org.
if [[ -n "$resolved" && "$resolved" != "$RESOLVED_PREFIX"* ]]; then
  fail "resolved URL does not start with ${RESOLVED_PREFIX} (the SDK must come from registry.npmjs.org)"
fi

# 4. the local alias must be off.
if [[ -n "${UDAN_SDK_PATH:-}" ]]; then
  fail "UDAN_SDK_PATH is set (the local SDK alias is for development builds only)"
fi

# 5. no prerelease at tier prod.
if [[ "$tier" == prod ]]; then
  for v in "$spec" "$version"; do
    if [[ "$v" == *-* ]]; then
      fail "tier prod refuses a prerelease SDK version ('$(safe "$v")'); ship an exact release version"
      break
    fi
  done
fi

# 6. signatures and provenance (network).
if [[ "$verify" == true ]]; then
  if [[ -n "$build_info" ]]; then
    if [[ "$version_ok" != true ]]; then
      fail "signature check skipped: no exact SDK version to look up"
    else
      ref="${PKG}@${version}"
      rc=0
      reg_integrity="$(npm view "$ref" dist.integrity --registry "$REGISTRY" 2>/dev/null)" || rc=$?
      reg_integrity="$(printf '%s' "$reg_integrity" | tr -d '[:space:]')"
      if (( rc != 0 || ${#reg_integrity} == 0 )); then
        fail "npm view could not read dist.integrity of $ref"
      elif [[ -z "$integrity" ]]; then
        fail "build-info.json has no sdk.integrity to compare with the registry"
      elif [[ "$reg_integrity" != "$integrity" ]]; then
        fail "sdk.integrity in build-info.json differs from the registry integrity of $ref"
      fi
      rc=0
      attest="$(npm view "$ref" dist.attestations --json --registry "$REGISTRY" 2>/dev/null)" || rc=$?
      attest="$(printf '%s' "$attest" | tr -d '[:space:]')"
      case "$attest" in
        ""|"null"|"{}"|"undefined"|'""')
          fail "$ref has no npm provenance attestations (dist.attestations is empty)" ;;
        *)
          if (( rc != 0 )); then
            fail "npm view could not read dist.attestations of $ref"
          fi ;;
      esac
    fi
  else
    rc=0
    audit_out="$(cd "$root" && npm audit signatures 2>&1)" || rc=$?
    if (( rc != 0 )); then
      fail "npm audit signatures failed (exit $rc)"
      printf '%s\n' "$audit_out" | head -n 20 | sed 's/^/      /'
    fi
  fi
fi

if (( failures > 0 )); then
  echo "check-sdk-pin: ${failures} problem(s) for ${PKG} (${tier})" >&2
  exit 1
fi

echo "PASS: ${PKG}@${version} (${tier})"
