import { Tag } from "antd";

export interface TableCell {
  row: number;
  col: number;
  x: number;
  y: number;
  w: number;
  h: number;
  page: number;
  text: string;
}

export interface TableGroup {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  rows: number;
  cols: number;
  cells: TableCell[];
}

// Build a sparse 2D grid from cells, return sorted column x-values for ordering
function buildGrid(table: TableGroup): {
  grid: Map<string, TableCell>;
  rowCount: number;
  colsByX: number[]; // distinct col x-values sorted desc (RTL: highest-x col first)
} {
  const grid = new Map<string, TableCell>();
  const colXByIndex = new Map<number, number>();

  for (const cell of table.cells) {
    grid.set(`${cell.row},${cell.col}`, cell);
    // Track representative x for each col index
    if (!colXByIndex.has(cell.col)) colXByIndex.set(cell.col, cell.x);
  }

  // Sort col indices by x descending → RTL visual order (rightmost PDF col first)
  const colsSortedByXDesc = [...colXByIndex.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([colIdx]) => colIdx);

  return { grid, rowCount: table.rows, colsByX: colsSortedByXDesc };
}

function TableEntityView({ table, index }: { table: TableGroup; index: number }) {
  const { grid, rowCount, colsByX } = buildGrid(table);

  return (
    <div className="border rounded overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2 bg-gray-50 border-b">
        <span className="font-medium text-sm text-gray-700">
          Table {index + 1}
        </span>
        <Tag color="blue">Page {table.page}</Tag>
        <Tag color="geekblue">
          {table.rows} rows × {table.cols} cols
        </Tag>
        <span className="text-xs text-gray-400 ml-auto font-mono">
          x={Math.round(table.x)} y={Math.round(table.y)} {Math.round(table.w)}×{Math.round(table.h)}
        </span>
      </div>
      <div className="overflow-auto max-h-96">
        <table
          className="w-full text-xs border-collapse"
          dir="rtl"
          style={{ tableLayout: "fixed" }}
        >
          <colgroup>
            {colsByX.map((colIdx) => (
              <col key={colIdx} style={{ width: `${100 / colsByX.length}%` }} />
            ))}
          </colgroup>
          <tbody>
            {Array.from({ length: rowCount }, (_, rowIdx) => (
              <tr key={rowIdx} className={rowIdx === 0 ? "bg-gray-100 font-medium" : "odd:bg-white even:bg-gray-50"}>
                {colsByX.map((colIdx) => {
                  const cell = grid.get(`${rowIdx},${colIdx}`);
                  return (
                    <td
                      key={colIdx}
                      className="border border-gray-200 px-2 py-1 text-right align-top"
                      style={{ minWidth: "60px" }}
                    >
                      {cell?.text.trim() ?? ""}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function Entities({ entities }: { entities?: TableGroup[] | null }) {
  if (!entities || entities.length === 0) {
    return (
      <div className="text-gray-500 text-sm py-4">
        No tables detected. Re-parse the issue fingerprint to detect entities.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <span className="text-sm text-gray-600">
          {entities.length} table{entities.length !== 1 ? "s" : ""} detected
        </span>
      </div>
      {entities.map((table, i) => (
        <TableEntityView key={i} table={table} index={i} />
      ))}
    </div>
  );
}
