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
3. Add these repository Actions secrets: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, PROBE_REPORT_HMAC_KEYS (JSON object mapping every probe ID to its own random secret of at least 32 characters), and PROBE_INGEST_GITHUB_TOKEN.
4. Run the manual workflow named Deploy independent probe ingestion Worker from this review branch. It deploys this separate Worker and installs both runtime secrets.
5. Check the deployed Worker's /health URL. Copy its HTTPS URL; the ingestion endpoint is /v1/reports.

The Worker initializes the isolated probe-reports branch from main on the first accepted report if it does not exist. It never writes benchmark reports to main.

## Running an independent probe

On each independently operated Linux host or region, install Python 3.10+ and this repository. Supply the provider credential JSON through BENCHMARK_CREDENTIALS in the host's secret manager/environment, not a file committed to Git. Set BENCHMARK_ENABLED=true, BENCHMARK_PROBE_ID and BENCHMARK_PROBE_REGION, PROBE_INGEST_URL (the Worker's /v1/reports URL), and the host-specific secret assigned to that probe ID in PROBE_REPORT_HMAC_KEYS. Run:

    python scripts/run_probe.py

Use a unique stable probe ID per host. The region value is descriptive only and is not verified. The benchmark runner enforces HTTPS provider endpoints, bounded requests and no redirects. API quotas may be consumed. Do not run against providers unless you have permission and understand their quota terms.

## Aggregating reports

After at least one probe report is accepted, run the manual Aggregate independent probe reports workflow from the review branch. It reads every JSON report from the isolated report branch, runs the suite-version-aware aggregator, and commits only the aggregate output to the selected review branch. It refuses to run from main.


## Optional hourly scheduling with systemd

After validating one manual run and checking provider quotas, you can schedule the agent on each host. Keep the environment file outside the repository and restrict it to the service account (for example, owner read/write only). It must contain BENCHMARK_ENABLED, BENCHMARK_CREDENTIALS, BENCHMARK_PROBE_ID, BENCHMARK_PROBE_REGION, BENCHMARK_MAX_CALLS, BENCHMARK_REPEATS, BENCHMARK_PAUSE_SECONDS, PROBE_INGEST_URL and PROBE_REPORT_HMAC_SECRET. Never commit that file.

Example service unit (replace the working directory and service user):

    [Unit]
    Description=Free LLM API reliability probe

    [Service]
    Type=oneshot
    User=llmprobe
    WorkingDirectory=/opt/free-llm-api-directory
    EnvironmentFile=/etc/free-llm-probe.env
    ExecStart=/usr/bin/python3 scripts/run_probe.py

Example timer unit:

    [Unit]
    Description=Run the free LLM API reliability probe hourly

    [Timer]
    OnCalendar=hourly
    RandomizedDelaySec=300
    Persistent=true

    [Install]
    WantedBy=timers.target

Start with a conservative call budget and longer interval. Every run can consume provider quota. A probe is marked stale after 36 hours by the default health workflow; adjust that threshold to match your actual schedule. The health monitor can only report agents that have successfully submitted at least one report.

Each probe host must have a unique HMAC key. The Worker selects the key from PROBE_REPORT_HMAC_KEYS using the signed report's probe ID. Give each host only its own key; do not share one key across every host. When adding or retiring a probe, update the GitHub Actions secret map. This is a small operator-managed authentication registry, not a provider/model allowlist.

Probe health is calculated from previously observed reports. The aggregation workflow marks a previously seen agent stale after 36 hours by default. It cannot identify a probe that has never successfully submitted a report. Region labels remain unverified.
