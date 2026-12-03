import type { TraitGroup } from "./api";
import { TRAIT_PALETTE } from "./coloring";

// Only explicit categories can serve as comparators. The aggregate includes them all.
export function comparisonGroups(groups: TraitGroup[], preferred: string[] = []): TraitGroup[] {
  const present = groups.find(group => group.group_label === "present");
  if (present) {
    const absent = groups.find(group => group.group_label === "absent");
    return absent ? [present, absent] : [present];
  }
  const categories = groups.filter(group => group.group_label !== "any assigned category")
    .sort((a, b) => b.count - a.count || a.group_label.localeCompare(b.group_label));
  const preferredGroups = preferred.flatMap(id => categories.filter(group => group.id === id));
  return [...new Set([...preferredGroups, ...categories])].slice(0, 2);
}

export function TraitCompare({ groups, selected, apply }: {
  groups: TraitGroup[]; selected: Set<string>; apply: (ids: string[]) => void;
}) {
  const pair = comparisonGroups(groups, [...selected]);
  const options = groups.filter(group => group.group_label !== "any assigned category");
  return <div className="trait-compare" aria-label="Selected groups">
    {pair.map((group, index) => <label key={index}>
      <span className="swatch" aria-hidden="true" style={{ background: TRAIT_PALETTE[index] }} />
      {options.length > 2 ? <select aria-label={index ? "Second group" : "First group"} value={group.id}
        onChange={event => apply(pair.map((item, i) => i === index ? event.target.value : item.id))}>
        {options.map(option => <option key={option.id} value={option.id}
          disabled={option.id === pair[1 - index]?.id}>{option.group_label}</option>)}
      </select> : group.group_label}
    </label>)}
    {pair.length === 1 && pair[0].group_label === "present" &&
      <p className="small muted">Only the present group has reviewed samples.</p>}
  </div>;
}
