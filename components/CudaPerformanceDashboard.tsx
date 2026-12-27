"use client";

import { useEffect, useState } from "react";

interface Benchmark {
  job_id: number;
  version: string;
  run_index: number;
  satellites: number;
  threshold_km: number;
  nearby_pairs: number;
  cpu_grid_ms: number;
  gpu_grid_ms: number;
  speedup_cpu_grid: number;
  runtime_reduction_percent: number;
  satellites_per_second: number;
  validation: string;
  node: string;
}

interface BenchmarkData {
  measurement_count: number;
  versions: string[];
  dataset_sizes: number[];
  records: Benchmark[];
}

export default function CudaPerformanceDashboard() {
  const [data, setData] = useState<BenchmarkData | null>(null);
  const [error, setError] = useState("");
  const [size, setSize] = useState(1000000);
  const [version, setVersion] = useState("all");

  useEffect(() => {
    fetch("/data/hpc/cuda-benchmarks.json")
      .then((response) => {
        if (!response.ok) {
          throw new Error("Unable to load CUDA benchmarks");
        }
        return response.json();
      })
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, []);

  if (error) {
    return <p role="alert">{error}</p>;
  }

  if (!data) {
    return <p>Loading CUDA performance results...</p>;
  }

  const records = data.records.filter(
    (r) =>
      r.satellites === size &&
      (version === "all" || r.version === version)
  );

  const fastest = [...records].sort(
    (a, b) => a.gpu_grid_ms - b.gpu_grid_ms
  )[0];

  const peak = Math.max(
    0,
    ...records.map((r) => r.speedup_cpu_grid)
  );

  const groups = new Map<string, Benchmark[]>();

  for (const record of records) {
    const key = `${record.version}-${record.threshold_km}`;
    const group = groups.get(key) ?? [];
    group.push(record);
    groups.set(key, group);
  }

  const summaries = Array.from(groups.values()).map((runs) => ({
    version: runs[0].version,
    threshold: runs[0].threshold_km,
    count: runs.length,
    average: runs.reduce(
      (sum, r) => sum + r.gpu_grid_ms, 0
    ) / runs.length,
    best: Math.min(...runs.map((r) => r.gpu_grid_ms)),
  })).sort((a, b) =>
    a.version.localeCompare(b.version, undefined, {
      numeric: true
    }) || a.threshold - b.threshold
  );

  const maxTime = Math.max(
    1,
    ...summaries.map((r) => r.average)
  );

  return (
    <section className="space-y-6 app-panel rounded-2xl p-6">
      <header>
        <h2 className="text-2xl font-bold">
          CUDA Scalability &amp; Performance
        </h2>
        <p className="text-sm text-slate-300">
          PARAM Rudra | Historical synthetic benchmarks
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-2">
          <span>Benchmark size</span>
          <select
            className="block w-full app-control rounded-lg p-2"
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
          >
            {data.dataset_sizes.map((n) => (
              <option key={n} value={n}>
                {n.toLocaleString()} simulated objects
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-2">
          <span>CUDA algorithm version</span>
          <select
            className="block w-full app-control rounded-lg p-2"
            value={version}
            onChange={(e) => setVersion(e.target.value)}
          >
            <option value="all">All versions</option>
            {data.versions.map((v) => (
              <option key={v} value={v}>V{v}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Recorded benchmark runs", data.measurement_count],
          ["Selected runs", records.length],
          ["Peak speedup", records.length ? `${peak.toFixed(2)}x` : "N/A"],
          ["Best GPU runtime", fastest ? `${fastest.gpu_grid_ms.toFixed(3)} ms` : "N/A"]
        ].map(([label, value]) => (
          <div key={label} className="app-panel rounded-xl p-4">
            <p className="text-sm text-slate-300">{label}</p>
            <p className="mt-2 text-2xl font-bold">{value}</p>
          </div>
        ))}
      </div>

      <div className="space-y-3">
        <h3 className="font-semibold">
          Average GPU Runtime by Version
        </h3>

        <p className="text-xs text-slate-400">
          Grouped by version and distance threshold.
        </p>

        {summaries.map((r) => (
          <div key={`${r.version}-${r.threshold}`}>
            <div className="flex justify-between text-xs">
              <span>
                V{r.version} | {r.threshold} km | {r.count} runs
              </span>
              <span>{r.average.toFixed(3)} ms</span>
            </div>
            <div className="mt-1 h-3 rounded bg-slate-500/20">
              <div
                className="h-3 rounded bg-teal-500"
                style={{
                  width: `${r.average / maxTime * 100}%`
                }}
              />
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Best: {r.best.toFixed(3)} ms
            </p>
          </div>
        ))}
      </div>

      <details className="space-y-3">
        <summary className="cursor-pointer font-semibold">
          Detailed benchmark measurements
        </summary>
        <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-white/10">
              {[
                "Version", "Job", "CPU (ms)", "GPU (ms)",
                "Speedup", "Pairs", "Validation"
              ].map((h) => (
                <th key={h} className="p-2">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr
                key={`${r.version}-${r.job_id}-${r.run_index}-${r.satellites}-${r.threshold_km}`}
                className="border-b border-white/10"
              >
                <td className="p-2">V{r.version}</td>
                <td className="p-2">{r.job_id}</td>
                <td className="p-2">{r.cpu_grid_ms.toFixed(3)}</td>
                <td className="p-2">{r.gpu_grid_ms.toFixed(3)}</td>
                <td className="p-2">{r.speedup_cpu_grid.toFixed(2)}x</td>
                <td className="p-2">{r.nearby_pairs.toLocaleString()}</td>
                <td className="p-2 text-emerald-400">
                  {r.validation}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {records.length === 0 && (
          <p className="p-4 text-sm">
            No historical measurements for this selection.
          </p>
        )}
      </div>

      </details>

      <p className="text-xs text-slate-400">
        Historical results are from separate Slurm jobs.
        Exact pair agreement does not establish real-world
        collision prediction accuracy.
      </p>

      
    </section>
  );
}
