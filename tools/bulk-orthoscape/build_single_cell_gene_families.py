"""Build the PEO gene-page lookup from the deployed single-cell release bundle."""

import argparse
import json
from collections import defaultdict
from pathlib import Path

import pyarrow.parquet as pq


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("release", type=Path)
    parser.add_argument("dataset_id")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()

    release_id = json.loads((args.release / "release.json").read_text())["release_id"]
    dataset = args.release / "datasets" / args.dataset_id
    manifest = json.loads((dataset / "manifest.json").read_text())
    species = {row["name"]: row["taxid"] for row in manifest["species"] if row["taxid"] is not None}

    coverage = defaultdict(list)
    for row in pq.read_table(dataset / "feature_coverage.parquet").to_pylist():
        taxid = species.get(row["coverage_group_id"])
        if taxid is not None:
            coverage[row["feature_idx"]].append(taxid)

    genes = {}
    families = {}
    columns = ["feature_idx", "feature_id", "gene_id", "aliases", "n_member_genes_indexed"]
    for row in pq.read_table(dataset / "features.parquet", columns=columns).to_pylist():
        feature = row["feature_id"]
        # The exporter places member IDs first and appends display symbols afterwards.
        members = (row["aliases"] or "").split("|")[:row["n_member_genes_indexed"]]
        families[feature] = [row["gene_id"], coverage[row["feature_idx"]]]
        for member in members:
            key = member.strip().upper()
            if key:
                previous = genes.setdefault(key, feature)
                if previous != feature:
                    genes[key] = None

    result = {
        "release": release_id,
        "dataset": args.dataset_id,
        "taxids": sorted(set(species.values())),
        "families": families,
        "genes": {key: feature for key, feature in genes.items() if feature is not None},
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w") as output:
        json.dump(result, output, separators=(",", ":"))


if __name__ == "__main__":
    main()
