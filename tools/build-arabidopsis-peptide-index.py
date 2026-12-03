"""Index the deployed PEO peptide FASTAs by taxon and gene identifier."""

import argparse
import csv
import json
import re
import sqlite3
from pathlib import Path

SUFFIX = re.compile(r"\.(?:cds\d+|t\d+|mrna\d*|p|\d+)$", re.I)
LOCUS = re.compile(r"(?:^|\s)(?:gene|locus)[:=]([^\s;|]+)", re.I)


def records(path, mapping):
    with path.open("rb") as fasta:
        header = fasta.readline()
        offset = 0
        while header:
            while (line := fasta.readline()) and not line.startswith(b">"):
                pass
            end = fasta.tell() - len(line)
            description = header[1:].decode("utf-8", errors="replace")
            peptide = description.split()[0]
            locus = LOCUS.search(description)
            exact = {peptide.upper(), mapping.get(peptide, peptide).upper()}
            if locus:
                exact.add(locus[1].upper())
            candidates = dict.fromkeys(exact, 0)
            for key in exact:
                if "|" in key:
                    key = key.split("|", 1)[0]
                    if key:
                        candidates.setdefault(key, 1)
                while (parent := SUFFIX.sub("", key)) and parent != key:
                    candidates.setdefault(parent, 1)
                    key = parent
            for key, priority in candidates.items():
                yield key, priority, offset, end - offset
            header, offset = line, end


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path, help="PEO data root containing 147_pep")
    parser.add_argument("taxa", type=Path, help="PEO peptide filename to taxid TSV")
    parser.add_argument("maps", type=Path, help="Directory of peptide to gene JSON maps")
    parser.add_argument("output", type=Path, help="New SQLite index")
    args = parser.parse_args()

    pending = args.output.with_suffix(".tmp")
    try:
        with args.taxa.open() as taxa, sqlite3.connect(pending) as db:
            db.executescript("""
                CREATE TABLE fasta (id INTEGER PRIMARY KEY, path TEXT NOT NULL);
                CREATE TABLE peptide (
                    taxid INTEGER, label TEXT, priority INTEGER,
                    fasta_id INTEGER, offset INTEGER, length INTEGER,
                    PRIMARY KEY (taxid, label, priority, fasta_id, offset)
                ) WITHOUT ROWID;
            """)
            for row in csv.DictReader(taxa, delimiter="\t"):
                taxid = int(row["taxid"])
                path = (args.data / "147_pep" / row["pep_file"]).resolve(strict=True)
                map_path = args.maps / f"taxid{taxid}.json"
                mapping = json.loads(map_path.read_text()) if map_path.is_file() else {}
                fasta_id = db.execute("INSERT INTO fasta(path) VALUES (?)", (str(path),)).lastrowid
                db.executemany(
                    "INSERT INTO peptide VALUES (?, ?, ?, ?, ?, ?)",
                    ((taxid, key, priority, fasta_id, offset, size)
                     for key, priority, offset, size in records(path, mapping)),
                )
            assert db.execute("PRAGMA quick_check").fetchone() == ("ok",)
        pending.replace(args.output)
    finally:
        pending.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
