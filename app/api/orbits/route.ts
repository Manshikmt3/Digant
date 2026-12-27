import { after, connection } from "next/server";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";

const URL =
  "https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=TLE";

const REFRESH_MS = 2 * 60 * 60 * 1000 + 60000;
const CACHE_DIR = path.join(process.cwd(), ".orbit-cache");
const CACHE_FILE = path.join(CACHE_DIR, "catalogue.json");
const HISTORICAL_FILE = path.join(
  process.cwd(), "public/data/active.txt"
);

const SATNOGS_URL =
  "https://db.satnogs.org/api/tle/?format=json";

type Cache = {
  provider?: "celestrak" | "satnogs";
  satnogsAttemptedAt?: number;
  attemptedAt: number;
  fetchedAt: number;
  data: string;
};

async function readCache(): Promise<Cache> {
  try {
    return JSON.parse(await readFile(CACHE_FILE, "utf8"));
  } catch {
    return { attemptedAt: 0, fetchedAt: 0, data: "" };
  }
}

async function saveCache(cache: Cache) {
  await mkdir(CACHE_DIR, { recursive: true });
  const temporary = CACHE_FILE + ".tmp";
  await writeFile(temporary, JSON.stringify(cache));
  await rename(temporary, CACHE_FILE);
}

function records(text: string) {
  const lines = text.trim().split(/\r?\n/).filter(
    line => line.trim()
  );

  const result: string[] = [];

  for (let i = 0; i + 2 < lines.length; i += 3) {
    const [name, line1, line2] = lines.slice(i, i + 3);

    if (
      line1.startsWith("1 ") &&
      line2.startsWith("2 ") &&
      line1.length >= 69 &&
      line2.length >= 69 &&
      line1.slice(2, 7) === line2.slice(2, 7)
    ) {
      result.push([name, line1, line2].join("\n"));
    }
  }

  return result;
}


async function fetchSatnogs(): Promise<string> {
  const response = await fetch(SATNOGS_URL, {
    cache: "no-store",
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    throw new Error(`SatNOGS HTTP ${response.status}`);
  }

  const payload = await response.json();
  const rows = Array.isArray(payload) ? payload : payload.results;

  if (!Array.isArray(rows)) {
    throw new Error("Invalid SatNOGS response");
  }

  const unique = new Map<string, string>();

  for (const row of rows) {
    if (
      typeof row.tle0 !== "string" ||
      typeof row.tle1 !== "string" ||
      typeof row.tle2 !== "string"
    ) continue;

    const id = row.tle1.slice(2, 7);

    // Keep compatibility with the existing legacy TLE parser.
    if (!/^\d{5}$/.test(id)) continue;

    const name = row.tle0.replace(/^0\s+/, "");

    const valid = records(
      [name, row.tle1, row.tle2].join("\n")
    );

    if (!valid.length) continue;

    // Reject old orbital elements in the secondary feed.
    const yy = Number(row.tle1.slice(18, 20));
    const day = Number(row.tle1.slice(20, 32));
    const year = yy >= 57 ? 1900 + yy : 2000 + yy;
    const epoch =
      Date.UTC(year, 0, 1) + (day - 1) * 86400000;

    if (!Number.isFinite(epoch) || day < 1 || day >= 367) continue;
    if (Date.now() - epoch > 7 * 86400000) continue;
    if (epoch - Date.now() > 86400000) continue;

    const previous = unique.get(id);
    if (
      !previous ||
      previous.split("\n")[1].slice(18, 32) <
        row.tle1.slice(18, 32)
    ) {
      unique.set(id, valid[0]);
    }
  }

  const valid = [...unique.values()];

  if (valid.length < 10) {
    throw new Error("Insufficient fresh SatNOGS records");
  }

  return valid.join("\n") + "\n";
}

async function refresh() {
  let cache = await readCache();

  if (Date.now() - cache.attemptedAt >= REFRESH_MS) {
    try {
      cache.attemptedAt = Date.now();
      await saveCache(cache);

      const response = await fetch(URL, {
        cache: "no-store",
        signal: AbortSignal.timeout(300_000),
      });

      if (!response.ok) {
        throw new Error(`CelesTrak HTTP ${response.status}`);
      }

      const data = await response.text();
      const valid = records(data);

      if (valid.length < 100) {
        throw new Error("Incomplete orbital catalogue");
      }

      cache = {
        ...cache,
        provider: "celestrak",
        attemptedAt: cache.attemptedAt,
        fetchedAt: Date.now(),
        data: valid.join("\n") + "\n",
      };

      await saveCache(cache);

      // Keep updated data separate from historical benchmark data.
      await writeFile(
        path.join(CACHE_DIR, "live-active.txt"),
        cache.data
      );
    } catch (error) {
      console.warn("Orbital refresh failed:", error);
    }
  }


  // If the primary provider has no fresh catalogue,
  // try the secondary provider at a bounded interval.
  if (
    (!cache.data ||
      Date.now() - cache.fetchedAt >= REFRESH_MS) &&
    Date.now() - (cache.satnogsAttemptedAt ?? 0) >= REFRESH_MS
  ) {
    try {
      cache.satnogsAttemptedAt = Date.now();
      await saveCache(cache);

      const data = await fetchSatnogs();

      cache = {
        ...cache,
        provider: "satnogs",
        fetchedAt: Date.now(),
        data,
      };

      await saveCache(cache);

      await writeFile(
        path.join(CACHE_DIR, "live-active.txt"),
        data
      );
    } catch (error) {
      console.warn("SatNOGS refresh failed:", error);
    }
  }

}

let refreshing: Promise<void> | null = null;

function startRefresh() {
  refreshing ??= refresh()
    .catch(error => console.warn("Refresh failed:", error))
    .finally(() => { refreshing = null; });
  return refreshing;
}

async function loadCatalogue() {
  const cache = await readCache();

  const data = cache.data ||
    await readFile(HISTORICAL_FILE, "utf8");

  const all = records(data);

  // Bound the initial browser workload to avoid freezing the radar.
  const selected = cache.data ? all.slice(0, 1544) : all;

  const source = !cache.data
    ? "historical-fallback"
    : Date.now() - cache.fetchedAt < REFRESH_MS
      ? (cache.provider ?? "celestrak")
      : "cached-stale";

  return {
    data: selected.join("\n") + "\n",
    source,
    provider: cache.data
      ? (cache.provider ?? "celestrak")
      : "historical",
    fetchedAt: cache.fetchedAt,
    count: selected.length,
    total: all.length,
  };
}

let pending: ReturnType<typeof loadCatalogue> | null = null;

export async function GET() {
  await connection();
  after(startRefresh);

  pending ??= loadCatalogue();

  try {
    const result = await pending;

    return new Response(result.data, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Orbit-Source": result.source,
        "X-Orbit-Provider": result.provider,
        "X-Orbit-Attribution": result.provider === "satnogs"
          ? "SatNOGS DB (CC BY-SA)"
          : result.provider,
        "X-Orbit-Fetched-At": result.fetchedAt
          ? new Date(result.fetchedAt).toISOString()
          : "",
        "X-Orbit-Count": String(result.count),
        "X-Orbit-Total": String(result.total),
      },
    });
  } finally {
    pending = null;
  }
}
