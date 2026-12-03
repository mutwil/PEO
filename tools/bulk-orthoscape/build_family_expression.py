"""Build exact per-organ and all-tissue summaries from the frozen bulk atlas."""
import argparse
import hashlib
import json
import tempfile
import zipfile
from pathlib import Path

import numpy as np
import pyarrow as pa

parser = argparse.ArgumentParser()
parser.add_argument("matrix", type=Path)
parser.add_argument("prepared", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)

def table(name):
    with pa.memory_map(str(args.prepared / name)) as file:
        return pa.ipc.open_file(file).read_all()

meta = table("meta.arrow")
groups = table("reviewed_trait_groups.arrow")
meta_hash = hashlib.sha256((args.prepared / "meta.arrow").read_bytes()).hexdigest()
assert meta_hash == groups.schema.metadata[b"viewer_metadata_sha256"].decode()
with np.load(args.matrix, allow_pickle=True) as archive:
    for key, field in [("species","species"), ("study","study_id"), ("po_term","po_term")]:
        np.testing.assert_array_equal(archive[key], meta[field].to_numpy())
    ids = archive["og_ids"].tolist()
assert ids == json.loads((args.prepared / "og_vocab.json").read_text())
assert len(ids) == len(set(ids))

terms, organ = np.unique(meta["po_term"].to_numpy(), return_inverse=True)
missing = {"", "(none)", "unknown", "nan"}
labels = ["all"] + [term for term in terms if term.lower() not in missing]
assert len(labels)==len(set(labels))
slots = {term:i for i,term in enumerate(labels)}
members = np.column_stack([col.to_numpy() for col in groups.columns])
packed = np.packbits(members, axis=1)
patterns, codes = np.unique(packed.view(f"V{packed.shape[1]}").ravel(), return_inverse=True)
membership = np.unpackbits(patterns.view(np.uint8).reshape(len(patterns),-1),axis=1)[:,:groups.num_columns].astype(bool)
assert np.array_equal(membership[codes],members)
keys, row_bin, sizes = np.unique(codes*len(terms) + organ,return_inverse=True,return_counts=True)
bin_pattern, bin_organ = np.divmod(keys,len(terms))
annotations=json.loads((args.prepared / "og_annotations.json").read_text())
result={"families":[[og,annotations.get(og,{}).get("description") or ""] for og in ids],
        "organs":labels, "groups":{}, "metadata_sha256":meta_hash,
        "reviewed_groups_sha256":hashlib.sha256((args.prepared/"reviewed_trait_groups.arrow").read_bytes()).hexdigest()}

def write_stats(path, sums, detections, n):
    assert n > 0 and np.all(detections <= n) and np.all((sums > 0) == (detections > 0))
    with path.open("wb") as f:
        (sums/n).astype("<f4").tofile(f)
        detections.astype("<u4").tofile(f)

# A sample can belong to several traits. Accumulate each sample once, then
# combine bins with matching reviewed memberships and Plant Ontology annotations.
with tempfile.TemporaryDirectory(dir=args.output.parent) as scratch:
    shape=(len(keys),len(ids))
    totals=np.memmap(Path(scratch)/"totals",mode="w+",dtype=np.float64,shape=shape)
    hits=np.memmap(Path(scratch)/"detections",mode="w+",dtype=np.uint32,shape=shape)
    with zipfile.ZipFile(args.matrix) as archive, archive.open("X.npy") as stream:
        assert np.lib.format.read_magic(stream)==(1,0)
        matrix_shape,fortran,dtype=np.lib.format.read_array_header_1_0(stream)
        assert matrix_shape==(len(organ),len(ids)) and not fortran and dtype==np.dtype("<f4")
        for start in range(0,len(organ),256):
            end=min(start+256,len(organ))
            rows=np.frombuffer(stream.read((end-start)*len(ids)*4),dtype=dtype).reshape(-1,len(ids))
            assert np.isfinite(rows).all() and rows.min()>=0
            bins=row_bin[start:end]
            for key in np.unique(bins):
                selected=rows[bins==key]
                totals[key]+=np.expm1(selected,dtype=np.float64).sum(axis=0)
                hits[key]+=np.count_nonzero(selected,axis=0).astype(np.uint32)
            if start%32768==0: print(f"Read {start:,}/{len(organ):,} rows",flush=True)
        assert stream.read(1)==b""
    for g,name in enumerate(groups.schema.names):
        directory=args.output/str(g)
        directory.mkdir(exist_ok=True)
        counts=np.zeros(len(labels),dtype=np.int64)
        all_sum=np.zeros(len(ids))
        all_hits=np.zeros(len(ids),dtype=np.uint64)
        selected=np.flatnonzero(membership[bin_pattern,g])
        expected=np.bincount(organ[members[:,g]],minlength=len(terms))
        for term in np.flatnonzero(expected):
            subset=selected[bin_organ[selected]==term]
            n=int(sizes[subset].sum())
            assert n==expected[term]
            sums=totals[subset].sum(axis=0)
            detections=hits[subset].sum(axis=0,dtype=np.uint64)
            all_sum+=sums
            all_hits+=detections
            counts[0]+=n
            slot=slots.get(terms[term])
            if slot is not None:
                counts[slot]=n
                write_stats(directory/f"{slot}.bin",sums,detections,n)
        assert counts[0]==members[:,g].sum()
        write_stats(directory/"0.bin",all_sum,all_hits,int(counts[0]))
        result["groups"][name]={"file":g,"counts":counts.tolist()}
        if g%25==0: print(f"Exported group {g+1}/{groups.num_columns}",flush=True)
(args.output/"index.json").write_text(json.dumps(result,separators=(",",":"),allow_nan=False))
print(f"Finished {len(labels)-1} organ annotations and {groups.num_columns} groups",flush=True)
