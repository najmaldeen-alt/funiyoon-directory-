import fs from "node:fs";

const source = fs.readFileSync("app.js", "utf8");
const url = source.match(/const SUPABASE_URL\s*=\s*"([^"]+)"/)?.[1];
const key = source.match(/const SUPABASE_ANON_KEY\s*=\s*"([^"]+)"/)?.[1];
if (!url || !key) throw new Error("Could not read the public Supabase URL/key from app.js.");

const headers = { apikey: key, Authorization: "Bearer " + key };
const failures = [];
const warnings = [];

const siteRoot = "https://najmaldeen-alt.github.io/funiyoon-directory-/";
const publicFiles = [
  ["homepage", "", "text/html"],
  ["north-riyadh.html", "north-riyadh.html", "text/html"],
  ["technician.html", "technician.html", "text/html"],
  ["admin.html", "admin.html", "text/html"],
  ["app.js", "app.js", "javascript"],
  ["admin.js", "admin.js", "javascript"],
  ["technician.js", "technician.js", "javascript"],
  ["style.css", "style.css", "text/css"],
  ["robots.txt", "robots.txt", "text/plain"],
  ["sitemap.xml", "sitemap.xml", "xml"],
  ["workers.json", "workers.json", "json"],
  ["social-preview.svg", "images/social-preview.svg", "image/svg+xml"],
  ["Google verification file", "google9e20f48fa4f1d78b.html", "text/html"],
  ["README_AR.txt", "README_AR.txt", "text/plain"]
];

const internalFiles = [
  ["report-technician Edge source", "supabase/functions/report-technician/index.ts"],
  ["delete-technician-report Edge source", "supabase/functions/delete-technician-report/index.ts"],
  ["schema reference", "supabase/SCHEMA_REFERENCE.md"],
  ["migration recovery notes", "supabase/MIGRATION_RECOVERY.md"],
  ["Pages workflow source", ".github/workflows/static.yml"],
  ...fs.readdirSync("supabase/migrations")
    .filter(name => name.endsWith(".sql"))
    .map(name => ["migration " + name, "supabase/migrations/" + name])
];

for (const [label, path] of internalFiles) {
  const response = await request("Non-public repository file " + label, siteRoot + path);
  if (response.status !== 404) {
    failures.push("Internal file " + label + " should not be public; expected HTTP 404, received HTTP " + response.status + ".");
  }
  await response.arrayBuffer();
}

for (const [label, path, expectedType] of publicFiles) {
  const response = await request("Published file " + label, siteRoot + path);
  if (!response.ok) {
    failures.push("Published file " + label + " returned HTTP " + response.status + ".");
    continue;
  }
  const contentType = response.headers.get("content-type") || "";
  if (expectedType && !contentType.toLowerCase().includes(expectedType)) {
    failures.push("Published file " + label + " has unexpected Content-Type: " + contentType);
  }
  // Consume the response body so the smoke test also verifies that the file is retrievable.
  await response.arrayBuffer();
}

async function request(label, target, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  const retryable = new Set([429, 500, 502, 503, 504]);
  let response;

  for (let attempt = 1; attempt <= 3; attempt++) {
    response = await fetch(target, options);
    if (method !== "GET" || !retryable.has(response.status) || attempt === 3) break;

    console.warn(
      label + ": transient HTTP " + response.status +
      "; retrying read-only request (" + (attempt + 1) + "/3)."
    );
    await response.arrayBuffer();
    await new Promise(resolve => setTimeout(resolve, attempt * 1000));
  }

  console.log(label + ": HTTP " + response.status);
  return response;
}

// Read-only public directory view smoke test.
const viewUrl = url + "/rest/v1/published_technicians?select=id,name,phone,city,areas,categories,description,photos&limit=1";
const viewResponse = await request("published_technicians view", viewUrl, { headers });
if (!viewResponse.ok) {
  failures.push("The public published_technicians view did not return HTTP 2xx.");
} else {
  const data = await viewResponse.json();
  if (!Array.isArray(data)) failures.push("published_technicians did not return a JSON array.");
  else if (data.some(row => "user_id" in row || "application_id" in row || "updated_at" in row)) {
    failures.push("The public view returned internal profile fields.");
  }
}

// Check whether anonymous clients can query internal identifiers from the base table.
// This request is GET-only; it does not modify production data.
const baseUrl = url + "/rest/v1/technician_profiles?select=user_id,application_id,updated_at&is_published=eq.true&limit=1";
const baseResponse = await request("anonymous internal-profile-column denial", baseUrl, { headers });
if (baseResponse.ok) {
  failures.push("Anonymous clients can still read internal technician profile columns.");
} else if (![401, 403].includes(baseResponse.status)) {
  failures.push("Expected HTTP 401/403 for internal profile columns, received HTTP " + baseResponse.status);
}

// The new atomic admin RPC must never be callable by anonymous visitors.
const atomicRpcResponse = await request(
  "anonymous atomic-unpublish RPC denial",
  url + "/rest/v1/rpc/admin_unpublish_technician_from_report",
  {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ p_report_id: "00000000-0000-0000-0000-000000000000" })
  }
);
if (![401, 403].includes(atomicRpcResponse.status)) {
  failures.push("Anonymous clients must not execute the admin unpublish RPC; received HTTP " + atomicRpcResponse.status);
}

// Invalid payload is rejected before the public report function performs database writes.
const form = new FormData();
form.set("profile_id", "not-a-uuid");
form.set("reason", "not-allowed");
const reportResponse = await request("report-technician invalid payload", url + "/functions/v1/report-technician", {
  method: "POST",
  headers: { apikey: key, Origin: "https://najmaldeen-alt.github.io" },
  body: form
});
if (reportResponse.status !== 400) {
  failures.push("report-technician should reject the deliberately invalid payload with HTTP 400.");
}

// The delete function must reject unauthenticated callers at the gateway.
const deleteResponse = await request("delete-technician-report unauthenticated", url + "/functions/v1/delete-technician-report", {
  method: "POST",
  headers: { ...headers, Origin: "https://najmaldeen-alt.github.io", "Content-Type": "application/json" },
  body: JSON.stringify({ action: "list_pending" })
});
if (deleteResponse.status !== 401) {
  failures.push("delete-technician-report should reject a request without an admin session (HTTP 401).");
}

for (const item of warnings) console.warn("WARNING:", item);
for (const item of failures) console.error("FAIL:", item);

const summaryPath = process.env.GITHUB_STEP_SUMMARY;
if (summaryPath) {
  fs.appendFileSync(summaryPath,
    "\n## Read-only Supabase smoke tests\n" +
    "- Warnings: " + warnings.length + "\n" +
    "- Failures: " + failures.length + "\n" +
    warnings.map(x => "- WARNING: " + x).join("\n") + "\n" +
    failures.map(x => "- FAIL: " + x).join("\n") + "\n"
  );
}
if (failures.length) process.exit(1);
