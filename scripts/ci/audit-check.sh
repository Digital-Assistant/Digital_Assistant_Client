#!/usr/bin/env bash
# Ratcheted production dependency vulnerability check (`npm audit --omit=dev --audit-level=high --json`)
# against `scripts/ci/audit-baseline.json`.
#
# Fails non-zero if:
#   - `npm audit` errors or returns invalid/incomplete output (never a silent pass),
#   - any HIGH or CRITICAL production advisory is not in `allowlist`, or
#   - any allowlist entry matching a finding is missing an expiry or past its `expiry` (YYYY-MM-DD).
#
# Usage:
#   scripts/ci/audit-check.sh [--input <audit.json>] [--baseline <baseline.json>] [--today YYYY-MM-DD]
#   scripts/ci/audit-check.sh --self-test
set -euo pipefail
cd "$(dirname "$0")/../.."

baseline="scripts/ci/audit-baseline.json"
input_file=""
today="$(date -u +%Y-%m-%d)"
self_test=false

while (( $# )); do
  case "$1" in
    --input) input_file="${2:?--input needs a path}"; shift 2 ;;
    --baseline) baseline="${2:?--baseline needs a path}"; shift 2 ;;
    --today) today="${2:?--today needs YYYY-MM-DD}"; shift 2 ;;
    --self-test) self_test=true; shift ;;
    -h|--help)
      echo "usage: $0 [--input <audit.json>] [--baseline <baseline.json>] [--today YYYY-MM-DD] [--self-test]"
      exit 0
      ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

evaluate_audit() {
  local audit_json="$1"
  local baseline_json="$2"
  local eval_date="$3"

  AUDIT_JSON="$audit_json" BASELINE_JSON="$baseline_json" EVAL_DATE="$eval_date" node <<'EOF'
const fs = require("node:fs");

const auditPath = process.env.AUDIT_JSON;
const baselinePath = process.env.BASELINE_JSON;
const today = process.env.EVAL_DATE;

if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) {
  console.error(`Invalid evaluation date: ${today}`);
  process.exit(2);
}

let audit;
try {
  audit = JSON.parse(fs.readFileSync(auditPath, "utf8"));
} catch (err) {
  console.error(`Failed to parse npm audit JSON (${auditPath}): ${err.message}`);
  process.exit(2);
}

if (!audit || typeof audit !== "object" || audit.error || (!audit.vulnerabilities && !audit.advisories && !audit.metadata)) {
  const msg = audit?.error?.summary || audit?.error?.detail || audit?.message || "unexpected npm audit response";
  console.error(`npm audit did not return a valid report: ${msg}`);
  process.exit(2);
}

let baseline;
try {
  baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8"));
} catch (err) {
  console.error(`Failed to parse baseline JSON (${baselinePath}): ${err.message}`);
  process.exit(2);
}

const allowlist = Array.isArray(baseline.allowlist) ? baseline.allowlist : [];

function extractGhsa(url) {
  if (typeof url !== "string") return "";
  const m = /GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}/i.exec(url);
  return m ? m[0].toUpperCase() : "";
}

const findingsMap = new Map();
function addFinding(id, pkg, severity, title) {
  const sev = String(severity || "").toLowerCase();
  if (sev !== "high" && sev !== "critical") return;
  const normId = String(id || "").trim();
  const key = `${normId}::${pkg}`;
  if (!findingsMap.has(key)) {
    findingsMap.set(key, { id: normId, package: pkg, severity: sev, title: title || "" });
  }
}

// npm v7+ format: `vulnerabilities` map
if (audit.vulnerabilities && typeof audit.vulnerabilities === "object") {
  const vulns = audit.vulnerabilities;
  for (const [pkgName, entry] of Object.entries(vulns)) {
    if (!entry || typeof entry !== "object") continue;
    const viaList = Array.isArray(entry.via) ? entry.via : [];
    let hadDirectObject = false;
    for (const via of viaList) {
      if (via && typeof via === "object") {
        hadDirectObject = true;
        const id = extractGhsa(via.url) || (via.source !== undefined ? `npm:${via.source}` : `pkg:${via.name || pkgName}`);
        addFinding(id, via.name || pkgName, via.severity || entry.severity, via.title || "");
      }
    }
    if (!hadDirectObject && (entry.severity === "high" || entry.severity === "critical")) {
      const hasKnownUpstream = viaList.some((v) => typeof v === "string" && Object.prototype.hasOwnProperty.call(vulns, v));
      if (!hasKnownUpstream) {
        addFinding(`pkg:${pkgName}`, pkgName, entry.severity, "Direct vulnerability without advisory metadata");
      }
    }
  }
}

// npm v6 / legacy `advisories` map
if (audit.advisories && typeof audit.advisories === "object") {
  for (const adv of Object.values(audit.advisories)) {
    if (!adv || typeof adv !== "object") continue;
    const id = adv.github_advisory_id || extractGhsa(adv.url) || `npm:${adv.id}`;
    addFinding(id, adv.module_name || "unknown", adv.severity, adv.title || "");
  }
}

const findings = [...findingsMap.values()].sort((a, b) => a.id.localeCompare(b.id) || a.package.localeCompare(b.package));
const highCount = findings.filter((f) => f.severity === "high").length;
const criticalCount = findings.filter((f) => f.severity === "critical").length;

// Mode A: Temporary aggregate baseline_counts ceiling when allowlist is still empty.
// Once any explicit entry is added to `allowlist`, `baseline_counts` is ignored and
// exact per-GHSA allowlist matching is enforced.
if (allowlist.length === 0 && baseline.baseline_counts && typeof baseline.baseline_counts === "object") {
  const bc = baseline.baseline_counts;
  const exp = String(bc.expiry || "");
  const maxHigh = Number(bc.high);
  const maxCrit = Number(bc.critical);
  const expiredBaseline = !/^\d{4}-\d{2}-\d{2}$/.test(exp) || exp < today;
  const invalidLimits = !Number.isFinite(maxHigh) || !Number.isFinite(maxCrit) || maxHigh < 0 || maxCrit < 0;
  const exceeded = !invalidLimits && (highCount > maxHigh || criticalCount > maxCrit);

  console.log(
    `npm audit (--omit=dev, high/critical): ${highCount} high, ${criticalCount} critical ` +
    `(baseline_counts ceiling: high<=${maxHigh}, critical<=${maxCrit}, expires ${exp || "missing"})`
  );
  for (const f of findings) {
    console.log(`  INFO  ${f.severity.toUpperCase()} ${f.id} (${f.package})${f.title ? ` - ${f.title}` : ""}`);
  }
  if (invalidLimits) {
    console.error("  FAIL  baseline_counts has invalid high/critical limits");
  }
  if (expiredBaseline) {
    console.error(`  FAIL  baseline_counts expired or missing expiry (${exp || "missing"} < ${today})`);
  }
  if (exceeded) {
    console.error(`  FAIL  findings exceed baseline_counts ceiling (high ${highCount}>${maxHigh} or critical ${criticalCount}>${maxCrit})`);
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      "### Production Dependency Audit (`npm audit --omit=dev --audit-level=high`)",
      "",
      `- Findings: **${highCount}** high, **${criticalCount}** critical`,
      `- Mode: **baseline_counts** (high <= ${maxHigh}, critical <= ${maxCrit}, expires \`${exp || "missing"}\`)`,
    ];
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  }

  if (invalidLimits || expiredBaseline || exceeded) {
    process.exit(1);
  }
  process.exit(0);
}

// Mode B: Exact per-GHSA allowlist enforcement.
const allowed = [];
const expired = [];
const unallowlisted = [];

for (const f of findings) {
  const match = allowlist.find(
    (a) =>
      a &&
      typeof a === "object" &&
      String(a.id || "").toUpperCase() === f.id.toUpperCase() &&
      (!a.package || a.package === f.package),
  );
  if (!match) {
    unallowlisted.push(f);
    continue;
  }
  const exp = String(match.expiry || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exp) || exp < today) {
    expired.push({ ...f, expiry: exp || "missing", reason: match.reason || "" });
    continue;
  }
  allowed.push({ ...f, expiry: exp, reason: match.reason || "" });
}

console.log(`npm audit (--omit=dev, high/critical): ${findings.length} finding(s) (${allowed.length} allowlisted, ${expired.length} expired, ${unallowlisted.length} new/unallowlisted)`);
for (const a of allowed) {
  console.log(`  ALLOW ${a.severity.toUpperCase()} ${a.id} (${a.package}) expires ${a.expiry}`);
}
for (const e of expired) {
  console.error(`  FAIL  EXPIRED allowlist entry: ${e.severity.toUpperCase()} ${e.id} (${e.package}), expired ${e.expiry}`);
}
for (const u of unallowlisted) {
  console.error(`  FAIL  UNALLOWLISTED ${u.severity.toUpperCase()} ${u.id} (${u.package})${u.title ? ` - ${u.title}` : ""}`);
}

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    "### Production Dependency Audit (`npm audit --omit=dev --audit-level=high`)",
    "",
    `- Findings (high/critical): **${findings.length}**`,
    `- Allowlisted (active): **${allowed.length}**`,
    `- Expired allowlist entries: **${expired.length}**`,
    `- New / unallowlisted: **${unallowlisted.length}**`,
  ];
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}

if (expired.length > 0 || unallowlisted.length > 0) {
  process.exit(1);
}
EOF
}

if [[ "$self_test" == true ]]; then
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT

  pass=0
  failed=0
  expect_rc() {
    local want="$1" label="$2"
    shift 2
    local rc=0
    "$@" >"$tmp/out.log" 2>&1 || rc=$?
    if (( rc == want )); then
      pass=$((pass + 1))
      echo "ok    ${label}"
    else
      failed=$((failed + 1))
      echo "FAIL  ${label} (got rc=${rc}, want rc=${want})"
      sed 's/^/      /' "$tmp/out.log"
    fi
  }

  cat >"$tmp/base-empty.json" <<'EOF'
{"schema_version":1,"allowlist":[]}
EOF
  cat >"$tmp/base-allow.json" <<'EOF'
{
  "schema_version": 1,
  "allowlist": [
    {"id": "GHSA-1111-2222-3333", "package": "pkg-a", "severity": "high", "reason": "tracked", "expiry": "2026-12-24"},
    {"id": "GHSA-9999-8888-7777", "package": "pkg-old", "severity": "critical", "reason": "expired", "expiry": "2026-01-01"}
  ]
}
EOF

  cat >"$tmp/clean.json" <<'EOF'
{"auditReportVersion":2,"vulnerabilities":{},"metadata":{"vulnerabilities":{"high":0,"critical":0}}}
EOF
  cat >"$tmp/moderate-only.json" <<'EOF'
{"auditReportVersion":2,"vulnerabilities":{"mod-pkg":{"name":"mod-pkg","severity":"moderate","via":[{"source":10,"name":"mod-pkg","title":"Moderate issue","url":"https://github.com/advisories/GHSA-aaaa-bbbb-cccc","severity":"moderate"}]}}}
EOF
  cat >"$tmp/baseline-hit.json" <<'EOF'
{"auditReportVersion":2,"vulnerabilities":{"pkg-a":{"name":"pkg-a","severity":"high","via":[{"source":101,"name":"pkg-a","title":"Known high","url":"https://github.com/advisories/GHSA-1111-2222-3333","severity":"high"}]},"parent-pkg":{"name":"parent-pkg","severity":"high","via":["pkg-a"]}}}
EOF
  cat >"$tmp/new-high.json" <<'EOF'
{"auditReportVersion":2,"vulnerabilities":{"pkg-a":{"name":"pkg-a","severity":"high","via":[{"source":101,"name":"pkg-a","title":"Known high","url":"https://github.com/advisories/GHSA-1111-2222-3333","severity":"high"}]},"pkg-b":{"name":"pkg-b","severity":"high","via":[{"source":202,"name":"pkg-b","title":"New high","url":"https://github.com/advisories/GHSA-4444-5555-6666","severity":"high"}]}}}
EOF
  cat >"$tmp/new-critical.json" <<'EOF'
{"auditReportVersion":2,"vulnerabilities":{"pkg-c":{"name":"pkg-c","severity":"critical","via":[{"source":303,"name":"pkg-c","title":"Critical RCE","url":"https://github.com/advisories/GHSA-cccc-dddd-eeee","severity":"critical"}]}}}
EOF
  cat >"$tmp/expired.json" <<'EOF'
{"auditReportVersion":2,"vulnerabilities":{"pkg-old":{"name":"pkg-old","severity":"critical","via":[{"source":404,"name":"pkg-old","title":"Expired critical","url":"https://github.com/advisories/GHSA-9999-8888-7777","severity":"critical"}]}}}
EOF
  cat >"$tmp/v6-allow.json" <<'EOF'
{"advisories":{"101":{"id":101,"module_name":"pkg-a","severity":"high","title":"Known v6","github_advisory_id":"GHSA-1111-2222-3333"}}}
EOF
  cat >"$tmp/v6-new.json" <<'EOF'
{"advisories":{"505":{"id":505,"module_name":"pkg-z","severity":"high","title":"New v6","github_advisory_id":"GHSA-zzzz-yyyy-xxxx"}}}
EOF
  cat >"$tmp/error.json" <<'EOF'
{"error":{"code":"E403","summary":"403 Forbidden"}}
EOF

  expect_rc 0 "clean audit passes" evaluate_audit "$tmp/clean.json" "$tmp/base-empty.json" "2026-12-04"
  expect_rc 0 "moderate-only passes" evaluate_audit "$tmp/moderate-only.json" "$tmp/base-empty.json" "2026-12-04"
  expect_rc 0 "allowlisted high + transitive parent passes" evaluate_audit "$tmp/baseline-hit.json" "$tmp/base-allow.json" "2026-12-04"
  expect_rc 1 "new unallowlisted HIGH fails" evaluate_audit "$tmp/new-high.json" "$tmp/base-allow.json" "2026-12-04"
  expect_rc 1 "new unallowlisted CRITICAL fails" evaluate_audit "$tmp/new-critical.json" "$tmp/base-allow.json" "2026-12-04"
  expect_rc 1 "expired allowlist entry fails" evaluate_audit "$tmp/expired.json" "$tmp/base-allow.json" "2026-12-04"
  expect_rc 0 "legacy advisories format allowlisted passes" evaluate_audit "$tmp/v6-allow.json" "$tmp/base-allow.json" "2026-12-04"
  expect_rc 1 "legacy advisories format unallowlisted fails" evaluate_audit "$tmp/v6-new.json" "$tmp/base-allow.json" "2026-12-04"
  expect_rc 2 "registry/audit error JSON fails (never silent pass)" evaluate_audit "$tmp/error.json" "$tmp/base-empty.json" "2026-12-04"
  expect_rc 0 "committed audit-baseline.json parses cleanly on clean input" evaluate_audit "$tmp/clean.json" "$baseline" "2026-12-04"

  # baseline_counts ceiling tests (using a temporary fixture with empty allowlist)
  cat >"$tmp/base-counts.json" <<'EOF'
{"schema_version":1,"baseline_counts":{"high":11,"critical":0,"expiry":"2026-12-24","reason":"fixture"},"allowlist":[]}
EOF
  make_high_audit() {
    local count="$1" dest="$2"
    COUNT="$count" DEST="$dest" node <<'NODE'
const fs = require("node:fs");
const count = Number(process.env.COUNT);
const vulns = {};
for (let i = 1; i <= count; i++) {
  const name = `pkg-${i}`;
  vulns[name] = {
    name,
    severity: "high",
    via: [{ source: 1000 + i, name, title: `High ${i}`, url: `https://github.com/advisories/GHSA-0000-0000-${String(i).padStart(4, "0")}`, severity: "high" }],
  };
}
fs.writeFileSync(process.env.DEST, JSON.stringify({ auditReportVersion: 2, vulnerabilities: vulns }));
NODE
  }
  make_high_audit 11 "$tmp/eleven-high.json"
  make_high_audit 12 "$tmp/twelve-high.json"
  expect_rc 0 "baseline_counts within ceiling (11 high, 0 critical) passes" evaluate_audit "$tmp/eleven-high.json" "$tmp/base-counts.json" "2026-12-04"
  expect_rc 1 "baseline_counts exceeded (12 high) fails" evaluate_audit "$tmp/twelve-high.json" "$tmp/base-counts.json" "2026-12-04"
  expect_rc 1 "baseline_counts exceeded (1 critical) fails" evaluate_audit "$tmp/new-critical.json" "$tmp/base-counts.json" "2026-12-04"
  expect_rc 1 "baseline_counts expired fails" evaluate_audit "$tmp/eleven-high.json" "$tmp/base-counts.json" "2027-01-01"

  echo "audit-check self-test: ${pass} passed, ${failed} failed"
  (( failed == 0 ))
  exit 0
fi

[[ -f "$baseline" ]] || { echo "::error::Baseline file not found: $baseline" >&2; exit 2; }

if [[ -n "$input_file" ]]; then
  [[ -f "$input_file" ]] || { echo "::error::Input audit JSON not found: $input_file" >&2; exit 2; }
  evaluate_audit "$input_file" "$baseline" "$today"
  exit 0
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# npm audit exits 1 when vulnerabilities exist (with valid JSON), or >1 on network/registry error.
npm audit --omit=dev --audit-level=high --json > "$tmp/audit.json" || true
evaluate_audit "$tmp/audit.json" "$baseline" "$today"
