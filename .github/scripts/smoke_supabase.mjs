import fs from "node:fs";

const source = fs.readFileSync("app.js", "utf8");
const url = source.match(/const SUPABASE_URL\s*=\s*"([^"]+)"/)?.[1];
const key = source.match(/const SUPABASE_ANON_KEY\s*=\s*"([^"]+)"/)?.[1];
if (!url || !key) throw new Error("Could not read the public Supabase URL/key from app.js.");

const headers = { apikey: key, Authorization: "Bearer " + key };
const failures = [];
const warnings = [];

async function request(label, target, options = {}) {
  const response = await fetch(target, options);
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
const baseUrl = url + "/rest/v1/technician_profiles?select=user_id,application_id&is_published=eq.true&limit=1";
const baseResponse = await request("anonymous base-profile metadata probe", baseUrl, { headers });
if (baseResponse.ok) {
  warnings.push("Anonymous clients can query user_id/application_id from technician_profiles; restrict column privileges.");
} else if (![401, 403, 404].includes(baseResponse.status)) {
  failures.push("Unexpected response from the base-profile metadata probe: HTTP " + baseResponse.status);
}

// Invalid payload is rejected before the public report function performs database writes.
const form = new FormData();
form.set("profile_id", "not-a-uuid");
form.set("reason", "not-allowed");
const reportResponse = await request(url + "/functions/v1/report-technician", url + "/functions/v1/report-technician", {
  method: "POST",
  headers: { apikey: key, Origin: "https://najmaldeen-alt.github.io" },
  body: form
});
if (reportResponse.status !== 400) {
  failures.push("report-technician should reject the deliberately invalid payload with HTTP 400.");
}

// The delete function must reject unauthenticated callers at the gateway.
const deleteResponse = await request(url + "/functions/v1/delete-technician-report", url + "/functions/v1/delete-technician-report", {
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
