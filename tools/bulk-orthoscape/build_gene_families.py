"""Export species-scoped gene assignments from a bulkOrthoScape prepared release."""

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path

import pyarrow.parquet as pq

TAXA = {
    "arabidopsis": 3702,  # Arabidopsis thaliana
    "barley": 4513,       # Hordeum vulgare
    "brachy": 15368,      # Brachypodium distachyon
    "glycine": 3847,      # Glycine max
    "maize": 4577,        # Zea mays
    "medicago": 3880,     # Medicago truncatula
    "oryza": 4530,        # Oryza sativa
    "populus": 3694,      # Populus trichocarpa
    "sorghum": 4558,      # Sorghum bicolor
    "tomato": 4081,       # Solanum lycopersicum
    "wheat": 4565,        # Triticum aestivum
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("prepared", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()

    with (args.prepared / "og_cluster_means.tsv").open() as file:
        rows = csv.reader(file, delimiter="\t")
        next(rows)
        profiled = {row[0] for row in rows}
    version = json.loads((args.prepared / "ATLAS_VERSION.json").read_text())

    args.output.mkdir(parents=True, exist_ok=True)
    for species, taxid in TAXA.items():
        table = pq.read_table(
            args.prepared / f"id_to_og_{species}.parquet",
            columns=["bare_id_root", "og_id"],
        )
        genes = defaultdict(set)
        for gene, family in zip(table["bare_id_root"].to_pylist(), table["og_id"].to_pylist()):
            if gene and family:
                genes[gene.upper()].add(family)
        families = {family for matches in genes.values() for family in matches}
        output = {
            "version": version["atlas_version"],
            "genes": {gene: sorted(matches) for gene, matches in sorted(genes.items())},
            "profiled": sorted(families & profiled),
        }
        (args.output / f"{taxid}.json").write_text(json.dumps(output, separators=(",", ":")) + "\n")
        print(f"{taxid} {species}: {len(genes):,} identifiers, {len(families & profiled):,} profiled families")


if __name__ == "__main__":
    main()
