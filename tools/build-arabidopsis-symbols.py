"""Build the PEO symbol index from NCBI Plants/Arabidopsis_thaliana.gene_info.gz."""
import csv
import gzip
import json
from pathlib import Path
import re
import sys

loci = {}
with gzip.open(sys.argv[1], "rt") as source:
    for record in csv.DictReader(source, delimiter="\t"):
        locus = record["LocusTag"].upper()
        if record["#tax_id"] != "3702" or not re.fullmatch(r"AT[1-5CM]G\d{5}", locus):
            continue
        names = loci.setdefault(locus, {})
        for name in [record["Symbol"], *record["Synonyms"].split("|")]:
            if name not in ("", "-") and name.upper() != locus:
                names.setdefault(name.upper(), name)

output = Path(__file__).resolve().parents[1] / "data/arabidopsis-symbols.json"
output.write_text(json.dumps({k: list(v.values()) for k, v in sorted(loci.items()) if v},
                             separators=(",", ":")) + "\n")
