import BulkMode from "./App";
import SingleCellMode from "./singleCell/SingleCellMode";

export default function Explorer({ singleCell = false }: { singleCell?: boolean }) {
  return singleCell ? <SingleCellMode /> : <BulkMode />;
}
