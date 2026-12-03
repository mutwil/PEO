import type { ReactNode, Ref } from "react";

interface Props {
  sidebar: ReactNode;
  map: ReactNode;
  details: ReactNode;
  children?: ReactNode;
  rightOpen: boolean;
  setRightOpen: (open: boolean) => void;
  mapRef?: Ref<HTMLDivElement>;
  className?: string;
}

export function ViewerFrame({ sidebar, map, details, children, rightOpen, setRightOpen, mapRef, className = "" }: Props) {
  return (
    <div className={`app ${rightOpen ? "" : "rightcol-hidden"} ${className}`}>
      {sidebar}
      <div className="map" ref={mapRef}>
        {map}
        {!rightOpen && (
          <button className="rightcol-handle" onClick={() => setRightOpen(true)} title="show the side panel">⟨ panel</button>
        )}
      </div>
      <div className="right-col">
        <button className="rightcol-hide" onClick={() => setRightOpen(false)} title="hide the side panel (more map)">⟩ hide panel</button>
        {details}
      </div>
      {children}
    </div>
  );
}
