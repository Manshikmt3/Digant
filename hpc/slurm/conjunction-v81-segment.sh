#!/bin/bash
#SBATCH --job-name=oure_v81_live
#SBATCH --partition=gpu
#SBATCH --nodes=1
#SBATCH --ntasks=1
#SBATCH --cpus-per-task=4
#SBATCH --gres=gpu:1
#SBATCH --mem=1G
#SBATCH --time=00:05:00
#SBATCH --output=hpc/results/v81-live/job_%j.out
#SBATCH --error=hpc/results/v81-live/job_%j.err

set -euo pipefail

cd "$SLURM_SUBMIT_DIR"

module load compiler/gcc/12.3
module load cuda/12.3

export OMP_NUM_THREADS=4
export OMP_DYNAMIC=FALSE
export OMP_PROC_BIND=close
export OMP_PLACES=cores
export OURE_VALIDATION=FULL

TLE="hpc/data/live/satnogs-2026-12-27.txt"
RECORDS=1412
START=$(date -u -d "2026-12-27 06:41:05 UTC" +%s)
OFFSET="${3:-0}"
START=$((START + OFFSET))
DURATION="${1:-3600}"
STEP="${2:-10}"
THRESHOLD=50

export OURE_GLOBAL_START="$START"
export OURE_GLOBAL_FINISH="$((START + DURATION))"

OUT="hpc/results/v81-live/run_${SLURM_JOB_ID}"
mkdir -p "$OUT"

echo "===== OURE V8.1 REFRESHED DATA BASELINE ====="
echo "Provider: SatNOGS"
echo "Fetched: 2026-12-27 06:41:05 UTC"
echo "Records: $RECORDS"
echo "Duration: $DURATION seconds"
echo "Step: $STEP seconds"
echo "Threshold: $THRESHOLD km"

hostname
sha256sum "$TLE"
nvidia-smi -L

time ./hpc/build/conjunction_v8_1 \
    "$TLE" \
    "$RECORDS" \
    "$START" \
    "$DURATION" \
    "$STEP" \
    "$THRESHOLD" \
    "$OUT"

echo "===== BASELINE COMPLETED ====="
