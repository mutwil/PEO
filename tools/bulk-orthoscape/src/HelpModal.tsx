interface Props {
  open: boolean;
  onClose: () => void;
}

export function HelpModal({ open, onClose }: Props) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Keyboard & mouse shortcuts</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <h3>Map</h3>
          <dl className="shortcut-list">
            <dt>drag</dt><dd>pan</dd>
            <dt>scroll</dt><dd>zoom</dd>
            <dt><kbd>Shift</kbd> + drag</dt><dd>box-select samples</dd>
            <dt><kbd>Alt</kbd> + drag</dt><dd>lasso-select samples (free polygon)</dd>
            <dt><kbd>r</kbd></dt><dd>reset view (re-fit to all points)</dd>
            <dt><kbd>Esc</kbd></dt><dd>clear current selection</dd>
          </dl>
          <h3>Panels</h3>
          <dl className="shortcut-list">
            <dt><kbd>/</kbd></dt><dd>focus the search bar</dd>
            <dt><kbd>?</kbd></dt><dd>show this help</dd>
            <dt><kbd>i</kbd></dt><dd>about the atlas (methods, data sources)</dd>
          </dl>
          <h3>Trait quality flags</h3>
          <dl className="shortcut-list">
            <dt><span className="q-dot q-clean" style={{display:"inline-block"}} /> clean</dt>
            <dd>≥50% of top-200 OGs are unique to this trait — DE recovers real biology</dd>
            <dt><span className="q-dot q-mixed" style={{display:"inline-block"}} /> mixed</dt>
            <dd>25–50% unique — partial clade-confound, treat marker list with care</dd>
            <dt><span className="q-dot q-confounded" style={{display:"inline-block"}} /> confounded</dt>
            <dd>&lt;25% unique — POS samples are a sizable clade fraction; DE mostly recovers the clade signal, expected gene families may not appear</dd>
          </dl>
          <p className="muted small">
            Confounded traits are still useful for picking out the matching
            samples on the map, but the OG marker panels are unreliable
            without a paired within-clade comparison.
          </p>

          <h3>Sharing</h3>
          <p className="muted small">
            The URL bar always reflects the current view (color-by, selected
            trait/organ, zoom, point size, marker tab). Copy the URL to share
            a specific view with collaborators.
          </p>
          <p className="muted small">
            Use the <strong>PNG export</strong> button in the header to grab
            the current map (with legend overlay) as an image for slides or
            paper figures.
          </p>
        </div>
      </div>
    </div>
  );
}
