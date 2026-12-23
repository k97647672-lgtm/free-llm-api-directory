import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const reportPath = process.argv[2] || "artifacts/lighthouse.json";
const report = JSON.parse(await readFile(reportPath, "utf8"));
const requiredCategories = ["performance", "accessibility", "best-practices", "seo"];
const scores = {};

for (const category of requiredCategories) {
  const score = report.categories?.[category]?.score;
  assert.equal(typeof score, "number", `Lighthouse report is missing the ${category} category score`);
  scores[category] = Math.round(score * 100);
}

console.log("Lighthouse baseline scores (0–100):");
for (const [category, score] of Object.entries(scores)) {
  console.log(`- ${category}: ${score}`);
}
console.log("Baseline recorded. Scores are reported for trend tracking; no unmeasured threshold is imposed yet.");
