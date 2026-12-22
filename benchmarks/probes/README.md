# Independent benchmark probes

Reports are stored on the isolated `probe-reports` branch by the signed ingestion Worker. The review-branch aggregation workflow checks out that branch, discovers every nested JSON report under `inbox/`, and generates:

- `benchmarks/probes/aggregate.json`: suite-version-aware provider/model comparisons by operator-declared region and independent probe.
- `benchmarks/probes/health.json`: last-seen status for every previously observed probe, with a 36-hour stale threshold by default.

No provider, model, region, or probe allowlist is embedded in the aggregator or health monitor. Region labels are not geographic proof. Never place credentials, raw API errors, or response text in probe snapshots. The ingestion Worker sanitizes incoming reports before writing them to the report branch.
