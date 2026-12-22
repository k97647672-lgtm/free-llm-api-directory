# Independent probe ingestion service

This is a separate Worker from the public directory. It does not modify the existing site's Wrangler configuration or static asset deployment.

## Security model

- Probe agents send only sanitized benchmark reports, never provider credentials or raw model output.
- Each report is signed with HMAC-SHA256 over the exact timestamp and request body.
- Signatures expire after five minutes.
- The Worker validates and allowlists report fields before storage.
- Reports are create-only files on a dedicated probe-reports branch. A repeated report ID is idempotent; existing reports are never overwritten.
- The GitHub token is a Worker secret, not a repository file. Give it access only to Contents read/write for this repository.
- Region names are operator-declared, not verified geographic evidence.

## Deployment

1. Create a Cloudflare API token with permission to edit Workers Scripts for this account.
2. Create a GitHub fine-grained token restricted to this repository with Contents read/write permission.
3. Add these repository Actions secrets: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, PROBE_REPORT_HMAC_SECRET (use a long random secret), and PROBE_INGEST_GITHUB_TOKEN.
4. Run the manual workflow named Deploy independent probe ingestion Worker from this review branch. It deploys this separate Worker and installs both runtime secrets.
5. Check the deployed Worker's /health URL. Copy its HTTPS URL; the ingestion endpoint is /v1/reports.

The Worker initializes the isolated probe-reports branch from main on the first accepted report if it does not exist. It never writes benchmark reports to main.

## Running an independent probe

On each independently operated Linux host or region, install Python 3.10+ and this repository. Supply the provider credential JSON through BENCHMARK_CREDENTIALS in the host's secret manager/environment, not a file committed to Git. Set BENCHMARK_ENABLED=true, BENCHMARK_PROBE_ID and BENCHMARK_PROBE_REGION, PROBE_INGEST_URL (the Worker's /v1/reports URL), and PROBE_REPORT_HMAC_SECRET. Run:

    python scripts/run_probe.py

Use a unique stable probe ID per host. The region value is descriptive only and is not verified. The benchmark runner enforces HTTPS provider endpoints, bounded requests and no redirects. API quotas may be consumed. Do not run against providers unless you have permission and understand their quota terms.

## Aggregating reports

After at least one probe report is accepted, run the manual Aggregate independent probe reports workflow from the review branch. It reads every JSON report from the isolated report branch, runs the suite-version-aware aggregator, and commits only the aggregate output to the selected review branch. It refuses to run from main.
