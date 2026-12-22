import importlib.util
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "aggregate_benchmark_probes.py"
SPEC = importlib.util.spec_from_file_location("aggregate_benchmark_probes", SCRIPT)
aggregator = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(aggregator)
aggregate_documents = aggregator.aggregate_documents


def report(run_id, probe_id, region, score=90):
    return {
        "schemaVersion": 2,\n        "runId": run_id,
        "method": {
            "suiteVersion": 2,
            "probe": {
                "id": probe_id,
                "region": region,
                "regionSource": "operator_declared_unverified"
            }
        },
        "results": [{
            "providerId": "provider-x",
            "modelId": "model-y",
            "score": score,
            "availabilityPct": 99,
            "medianLatencyMs": 120,
            "sampleCount": 6
        }]
    }


class ProbeAggregationTests(unittest.TestCase):
    def test_aggregates_independent_probe_regions_without_claiming_verified_geo(self):
        result = aggregate_documents([
            report("run-a", "probe-a", "region-west", 90),
            report("run-b", "probe-b", "region-east", 80)
        ])
        model = result["models"][0]
        self.assertEqual(2, model["regionCount"])
        self.assertEqual(2, model["probeCount"])
        self.assertTrue(model["multiRegionSamplesPresent"])
        self.assertEqual("unverified_operator_declared", model["geographicVerification"])
        self.assertEqual([80, 90], sorted(region["scoreMedian"] for region in model["regions"]))

    def test_same_probe_does_not_create_false_independent_region_count(self):
        result = aggregate_documents([
            report("run-a", "probe-a", "region-west"),
            report("run-b", "probe-a", "region-east")
        ])
        model = result["models"][0]
        self.assertEqual(2, model["regionCount"])
        self.assertEqual(1, model["probeCount"])
        self.assertFalse(model["multiRegionSamplesPresent"])

    def test_rejects_region_metadata_without_unverified_provenance(self):
        item = report("run-a", "probe-a", "region-west")
        item["method"]["probe"]["regionSource"] = "verified"
        with self.assertRaises(ValueError):
            aggregate_documents([item])


if __name__ == "__main__":
    unittest.main()
