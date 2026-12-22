# Independent benchmark probes

Copy sanitized `latest.json` snapshots from independently operated probe runners into `inbox/` (create the folder if needed), then run `python scripts/aggregate_benchmark_probes.py` from the repository root. The aggregator discovers JSON reports dynamically; no provider, model, probe, or region list is maintained. Probe IDs and region labels are operator-declared and are not proof of geographic location. Never place credentials, raw API errors, or response text in these snapshots.
