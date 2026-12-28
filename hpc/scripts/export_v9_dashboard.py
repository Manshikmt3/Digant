import csv
import json
import re
import math
from pathlib import Path
from datetime import datetime, timezone

root = Path("hpc/results")
output = Path("public/data/hpc/v9")

def read_csv(path):
    with path.open(newline="") as f:
        return list(csv.DictReader(f))

def pair_map(rows):
    return {
        tuple(sorted([
            r["satellite_a_id"],
            r["satellite_b_id"]
        ])): r
        for r in rows
    }

def engine_time(folder, job):
    log = (root / folder / f"job_{job}.out").read_text()
    assert "SIMULATION COMPLETED" in log
    return float(re.search(
        r"Simulation wall time: ([\d.]+)", log
    ).group(1)) / 1000

def pairs(folder, job):
    return pair_map(read_csv(
        root / folder / f"run_{job}" / "refined_events.csv"
    ))

single = pairs("v9-live", 196270)
benchmarks = []
max_distance = 0.0
max_tca = 0.0

for job, ranks, threads in [
    (196277, 1, 4),
    (196275, 2, 2)
]:
    log = (root / "mpi" / f"v9_{job}.out").read_text()
    err = (root / "mpi" / f"v9_{job}.err").read_text()

    assert "MPI execution: PASSED" in log
    assert "AGGREGATION COMPLETED" in log

    merged = pair_map(read_csv(
        root / "mpi" / f"run_{job}" /
        "merged_refined_events.csv"
    ))

    assert merged.keys() == single.keys(), \
        f"MPI pair mismatch: {job}"

    max_distance = max(max_distance, max(
        abs(float(single[k]["refined_distance_km"]) -
            float(merged[k]["refined_distance_km"]))
        for k in single
    ))

    max_tca = max(max_tca, max(
        abs(float(single[k]["refined_tca_unix"]) -
            float(merged[k]["refined_tca_unix"]))
        for k in single
    ))

    compute = float(re.search(
        r"MPI compute wall time:\s*([\d.]+)", log
    ).group(1))

    workflow = float(re.search(
        r"Total workflow wall time:\s*([\d.]+)", err
    ).group(1))

    benchmarks.append({
        "job_id": job,
        "mpi_ranks": ranks,
        "omp_threads": threads,
        "mode": "FULL",
        "compute_seconds": compute,
        "workflow_seconds": workflow
    })

baseline = benchmarks[0]["compute_seconds"]

for b in benchmarks:
    b["speedup"] = baseline / b["compute_seconds"]
    b["reduction_pct"] = (
        1 - b["compute_seconds"] / baseline
    ) * 100

reference_benchmarks = []

for hours, base_job, v9_job, ref_jobs in [
    (1, 196261, 196265, [196262]),
    (24, 196267, 196266, [196268]),
    (72, 196271, 196270, [196268, 196272, 196273])
]:
    reference = set()

    for job in ref_jobs:
        reference.update(pairs("v81-live", job))

    old = pairs("v81-live", base_job)
    new = pairs("v9-live", v9_job)

    recovered = len(reference & new.keys())

    reference_time = sum(
        engine_time("v81-live", j)
        for j in ref_jobs
    )

    v9_time = engine_time("v9-live", v9_job)

    reference_benchmarks.append({
        "simulation_hours": hours,
        "baseline_pairs": len(old),
        "reference_pairs": len(reference),
        "v9_pairs": len(new),
        "recovered_pairs": recovered,
        "missed_pairs": len(reference - new.keys()),
        "additional_pairs": len(new.keys() - reference),
        "reference_coverage_pct":
            100 * recovered / len(reference),
        "baseline_seconds":
            engine_time("v81-live", base_job),
        "reference_seconds": reference_time,
        "v9_seconds": v9_time,
        "reference_speedup": reference_time / v9_time
    })

source = root / "mpi/run_196275"
events = []

for r in read_csv(source / "merged_refined_events.csv"):
    a = r["satellite_a_id"]
    b = r["satellite_b_id"]

    distance = float(r["refined_distance_km"])
    speed = float(r["relative_speed_km_s"])

    assert math.isfinite(distance) and 0 <= distance <= 50
    assert math.isfinite(speed) and speed >= 0

    classification = "PROXIMITY_CANDIDATE"

    if {a, b} <= {"48274", "54216", "53239"} or \
       {a, b} <= {"25544", "49044", "36086"}:
        classification = "STATION_MODULE_PAIR"

    elif {a, b} == {"69049", "69180"} or \
         (distance < 0.001 and speed < 0.000001):
        classification = "COINCIDENT_ORBIT_REVIEW"

    events.append({
        "satellite_a": {
            "id": a,
            "name": r["satellite_a_name"]
        },
        "satellite_b": {
            "id": b,
            "name": r["satellite_b_name"]
        },
        "distance_km": distance,
        "relative_speed_km_s": speed,
        "tca_utc": datetime.fromtimestamp(
            float(r["refined_tca_unix"]), timezone.utc
        ).isoformat(),
        "sampled_distance_km":
            float(r["sampled_distance_km"]),
        "improvement_km":
            float(r["improvement_km"]),
        "classification": classification
    })

events.sort(key=lambda e: e["distance_km"])

timeline = [
    {
        "timestamp": r["timestamp_utc"],
        "valid_objects": int(r["valid_objects"]),
        "proximity_pairs": int(r["proximity_pairs"]),
        "propagation_ms": float(r["propagation_ms"]),
        "gpu_screening_ms": float(r["gpu_screening_ms"])
    }
    for r in read_csv(source / "merged_timeline.csv")
]

assert len(events) == 35883
assert len(timeline) == 25921
assert max_distance <= 1e-6

ref = reference_benchmarks[-1]

summary = {
    "project": "OURE",
    "engine_version": "V9",
    "validation_mode": "FULL",
    "validated_mpi_ranks": [1, 2],
    "mpi_mismatched_pairs": 0,
    "max_distance_difference_km": max_distance,
    "max_tca_difference_seconds": max_tca,
    "cluster": "Param Rudra",
    "gpu": "NVIDIA A100 80GB PCIe",
    "cpu_cores": 4,
    "catalog_objects": 1412,
    "valid_objects": min(
        t["valid_objects"] for t in timeline
    ),
    "simulation_hours": 72,
    "step_seconds": 10,
    "screening_threshold_km": 50,
    "unique_pairs": len(events),
    "timestamps": len(timeline),
    "unique_timestamp_sgp4_calculations": 36600452,
    "simulation_start": timeline[0]["timestamp"],
    "simulation_end": timeline[-1]["timestamp"],
    "data_type": "Refreshed SatNOGS TLE snapshot",
    "data_source": "SatNOGS DB (CC BY-SA)",
    "fetched_at": "2026-12-27T06:41:05.246Z",
    "live": False,
    "collision_probability_available": False,
    "reference_coverage_pct":
        ref["reference_coverage_pct"],
    "reference_speedup":
        ref["reference_speedup"],
    "reference_pairs": ref["reference_pairs"],
    "reference_missed_pairs": ref["missed_pairs"],
    "additional_reference_pairs":
        ref["additional_pairs"],
    "selected_configuration": benchmarks[1],
    "distance_counts": {
        str(km): sum(
            e["distance_km"] < km for e in events
        )
        for km in [1, 5, 10, 25, 50, 100]
    },
    "exported_at": datetime.now(timezone.utc).isoformat()
}

output.mkdir(parents=True, exist_ok=True)

for filename, data in [
    ("summary.json", summary),
    ("conjunctions.json", events),
    ("timeline.json", timeline),
    ("benchmarks.json", benchmarks),
    ("reference-benchmarks.json", reference_benchmarks)
]:
    with (output / filename).open("w") as f:
        json.dump(data, f, allow_nan=False,
                  separators=(",", ":"))

    print("Created:", output / filename)

print("\n===== V9 EXPORT COMPLETED =====")
print("Events:", len(events))
print("Timestamps:", len(timeline))
print("MPI distance difference:", max_distance)
print("MPI TCA difference:", max_tca)
print("Reference coverage:", ref["reference_coverage_pct"])
print("Reference speedup:", ref["reference_speedup"])
print("MPI compute speedup:", benchmarks[1]["speedup"])
