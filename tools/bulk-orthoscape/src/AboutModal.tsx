interface Props {
  open: boolean;
  onClose: () => void;
}

export function AboutModal({ open, onClose }: Props) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>About the plant atlas</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <p>
            Interactive UMAP viewer for the kingdom-scale plant RNA-seq atlas
            assembled in the Mutwil lab. 630k public SRA samples spanning
            10,000+ plant species, all quantified through the same
            genome-free pipeline.
          </p>

          <h3>Pipeline</h3>
          <ol className="about-list">
            <li>
              Every public plant RNA-seq run downloaded via ENA (Aspera +
              5M-read cap; R1 only)
            </li>
            <li>
              DIAMOND blastx against the eggNOG v5 Viridiplantae OG protein
              database — same OG vocabulary across all species, no
              reference-genome required
            </li>
            <li>
              log1p(TPM) over OG counts, normalized by mean OG protein length
            </li>
            <li>
              <strong>DANN v9 embedding</strong>: 3-layer MLP encoder → 32-d
              latent, with an organ head plus adversaries:
              <ul>
                <li>PO term classifier (rewarded — organ identity)</li>
                <li>Hierarchical species + genus classifiers and a study-id
                  adversary (suppressed via gradient-reversal layers), plus an
                  organ-anchored triplet term</li>
              </ul>
              Resulting latent organizes by tissue, not phylogeny. Latent
              computed for all 629,983 samples × 27,897 OGs.
            </li>
            <li>UMAP 32-d → 2-d for visualization</li>
          </ol>

          <h3>Marker panels</h3>
          <ul className="about-list">
            <li><strong>Trait panels</strong> (57 evo-devo traits) — per-trait
              Mann-Whitney DE between samples in vs out of trait. Three views:
              canonical (curated keyword match), top by log2FC, trait-unique.</li>
            <li><strong>PO-enriched panels</strong> (256 PO terms, hierarchy
              aware) — POS includes ontology descendants of the chosen term.</li>
            <li><strong>Representative protein</strong> — Arabidopsis member
              of each OG (preferred), then rice / soy / maize. Drives direct
              links into TAIR, UniProt, NCBI, Ensembl Plants.</li>
          </ul>

          <h3>Hosting</h3>
          <p className="muted small">
            Hosted on Hugging Face Spaces (Docker). Manuscript in preparation.
          </p>


          <h3>Citation</h3>
          <p className="muted small">
            Manuscript in preparation. Until publication, cite as: Mutwil
            lab, kingdom-scale plant RNA-seq atlas (DANN v9), 2026.
          </p>
        </div>
      </div>
    </div>
  );
}
