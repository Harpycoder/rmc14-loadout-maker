import {
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { Sprite } from "./ui";
import { itemName, type Gear, type Catalog } from "./types";
import { footprintEdges, gridGeometry, type Cell, type fit } from "./packing";

type Position = { index: number; copy: number };
type DropTarget = { key: string; position?: Position; area: DOMRect };
type Preview = { contents: Gear[]; layout: ReturnType<typeof fit> };

export function StorageGrid({
  c,
  layout: actualLayout,
  openContainer,
  packItem,
  contents: actualContents,
  reorder,
  previewReorder,
}: {
  c: Catalog;
  layout: ReturnType<typeof fit>;
  openContainer?: (index: number, copy: number) => void;
  packItem?: () => void;
  contents?: Gear[];
  reorder?: (from: Position, to?: Position) => void;
  previewReorder?: (from: Position, to?: Position) => Preview | undefined;
}) {
  const drag = useRef<{ from: Position; x: number; y: number; id: number }>();
  const targets = useRef<DropTarget[]>([]);
  const [moving, setMoving] = useState<{
    from: Position;
    x: number;
    y: number;
    over?: DropTarget;
  }>();
  const suppressClick = useRef(false);
  function targetAt(x: number, y: number) {
    return targets.current.find(
      ({ area }) =>
        x >= area.left && x < area.right && y >= area.top && y < area.bottom,
    );
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    if (!suppressClick.current) {
      if (Math.hypot(x - start.x, y - start.y) < 5) return;
      suppressClick.current = true;
      // Keep the hit targets stable while the preview rearranges the sprites.
      targets.current = [
        ...event.currentTarget.querySelectorAll<HTMLElement>(
          "[data-pack-target]",
        ),
      ].map((tile) => ({
        key: tile.dataset.packTarget!,
        area: tile.getBoundingClientRect(),
        position:
          tile.dataset.packIndex === undefined
            ? undefined
            : {
                index: Number(tile.dataset.packIndex),
                copy: Number(tile.dataset.packCopy),
              },
      }));
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    setMoving({
      from: start.from,
      x,
      y,
      over: targetAt(x, y),
    });
  }
  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    drag.current = undefined;
    setMoving(undefined);
    if (!suppressClick.current) return;
    const target = targetAt(event.clientX, event.clientY);
    if (target) reorder?.(start.from, target.position);
  }
  const from = moving?.from,
    over = moving?.over;
  const preview = useMemo(
    () => (from && over ? previewReorder?.(from, over.position) : undefined),
    [from, over, previewReorder],
  );
  const layout = preview?.layout || actualLayout;
  const contents = preview?.contents || actualContents;
  if (!layout.grid.length) return null;
  const bounds = gridGeometry(layout.grid);
  const { columns, rows } = bounds;
  const position = (cell: Cell) => bounds.position(cell).map((n) => n + 1);
  const occupied = new Set(
    layout.placements.flatMap((p) => p.cells.map((cell) => cell.join(","))),
  );
  const empty = layout.grid
    .map(position)
    .filter((_, index) => !occupied.has(layout.grid[index].join(",")))
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const unpaired = new Set(empty.map((cell) => cell.join(",")));
  const emptySlots = empty.flatMap(([x, y]) => {
    if (!unpaired.has([x, y].join(","))) return [];
    const [slotWidth, slotHeight] = layout.fixed || [columns, rows];
    const maxWidth = slotWidth - ((x - 1) % slotWidth);
    const maxHeight = slotHeight - ((y - 1) % slotHeight);
    let width = 1,
      height = 1;
    while (width < maxWidth && unpaired.has([x + width, y].join(","))) width++;
    const offsets = Array.from({ length: width }, (_, dx) => x + dx);
    while (
      height < maxHeight &&
      offsets.every((col) => unpaired.has([col, y + height].join(",")))
    )
      height++;
    for (let dy = 0; dy < height; dy++)
      for (const col of offsets) unpaired.delete([col, y + dy].join(","));
    return [{ x, y, width, height }];
  });
  const draggedItem = moving && actualContents?.[moving.from.index];
  return (
    <div className="storage-layout">
      {moving && draggedItem && (
        <span
          className="pack-drag-preview"
          aria-hidden="true"
          style={{
            left:
              moving.x + 58 > window.innerWidth ? moving.x - 58 : moving.x + 12,
            top:
              moving.y + 58 > window.innerHeight
                ? moving.y - 58
                : moving.y + 12,
          }}
        >
          <Sprite c={c} id={draggedItem.id} gear={draggedItem} />
        </span>
      )}
      <div
        className="storage-scroll"
        role="region"
        aria-label="Storage grid"
        tabIndex={0}
      >
        <div
          className={
            "storage-grid" +
            (moving ? " is-reordering" : "") +
            (preview ? " has-reorder-preview" : "")
          }
          onPointerDown={(event) => {
            suppressClick.current = false;
            const tile = (event.target as HTMLElement).closest<HTMLElement>(
              "[data-pack-index]",
            );
            if (!reorder || !tile || event.button !== 0) return;
            drag.current = {
              from: {
                index: Number(tile.dataset.packIndex),
                copy: Number(tile.dataset.packCopy),
              },
              x: event.clientX,
              y: event.clientY,
              id: event.pointerId,
            };
          }}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onLostPointerCapture={(event) => {
            if (event.target !== event.currentTarget) return;
            drag.current = undefined;
            setMoving(undefined);
          }}
          onPointerCancel={() => {
            drag.current = undefined;
            setMoving(undefined);
          }}
          onPointerLeave={() => {
            if (!suppressClick.current) drag.current = undefined;
          }}
          onDragStart={(event) => event.preventDefault()}
          onClickCapture={(event) => {
            if (event.detail && suppressClick.current) {
              event.preventDefault();
              event.stopPropagation();
              suppressClick.current = false;
            }
          }}
          style={
            {
              "--grid-columns": columns,
              gridTemplateColumns: `repeat(${columns}, var(--cell-size))`,
              gridTemplateRows: `repeat(${rows}, var(--cell-size))`,
            } as CSSProperties
          }
        >
          {emptySlots.map(({ x, y, width, height }, index) => {
            const key = x + "," + y;
            const target = "empty-" + key;
            const className =
              "grid-cell" +
              (!preview && over?.key === target ? " pack-drop-target" : "");
            const style = {
              gridColumn: x + " / span " + width,
              gridRow: y + " / span " + height,
            };
            if (packItem)
              return (
                <button
                  key={key}
                  data-pack-target={target}
                  type="button"
                  className={className + " pack-cell"}
                  style={style}
                  tabIndex={index === 0 ? 0 : -1}
                  aria-label="Pack item from grid"
                  title="Pack item"
                  onClick={packItem}
                />
              );
            return (
              <i
                key={key}
                data-pack-target={target}
                className={className}
                aria-hidden="true"
                style={style}
              />
            );
          })}
          {layout.placements.map(({ id, index, copy, cells }, order) => {
            const edges = footprintEdges(cells);
            const xs = cells.map(([x]) => x),
              ys = cells.map(([, y]) => y);
            const [x, y] = position([Math.min(...xs), Math.max(...ys)]);
            const width = Math.max(...xs) - Math.min(...xs) + 1;
            const height = Math.max(...ys) - Math.min(...ys) + 1;
            const name = itemName(c, id);
            const key = index + "-" + copy;
            const target = "item-" + key;
            const source =
              !preview &&
              moving?.from.index === index &&
              moving.from.copy === copy;
            const style = {
              gridColumn: `${x} / span ${width}`,
              gridRow: `${y} / span ${height}`,
            };
            const interaction = {
              className:
                "grid-item" +
                (reorder ? " reorderable" : "") +
                (source
                  ? " pack-drag-source"
                  : !preview && over?.key === target
                    ? " pack-drop-target"
                    : ""),
              "data-pack-target": target,
              "data-pack-index": reorder ? index : undefined,
              "data-pack-copy": reorder ? copy : undefined,
              onKeyDown: (e: React.KeyboardEvent) => {
                if (
                  !reorder ||
                  !e.altKey ||
                  !["ArrowLeft", "ArrowRight"].includes(e.key)
                )
                  return;
                const neighbor =
                  layout.placements[order + (e.key === "ArrowLeft" ? -1 : 1)];
                if (!neighbor) return;
                e.preventDefault();
                reorder({ index, copy }, neighbor);
              },
            };
            return (
              <div
                className="grid-placement"
                key={key}
                data-item-id={id}
                data-footprint={width + "x" + height}
              >
                {cells.map((cell) => {
                  const [cx, cy] = position(cell);
                  return (
                    <i
                      key={cell.join(",")}
                      className="grid-filled"
                      aria-hidden="true"
                      style={{
                        gridColumn: cx,
                        gridRow: cy,
                        borderWidth: edges(cell)
                          .map((edge) => (edge ? "1px" : "0"))
                          .join(" "),
                      }}
                    />
                  );
                })}
                {openContainer && c.items[id]?.storage ? (
                  <button
                    {...interaction}
                    style={style}
                    aria-label={"Open " + name + " in grid"}
                    title={name}
                    onClick={() => openContainer(index, copy)}
                  >
                    <Sprite c={c} id={id} gear={contents?.[index]} />
                  </button>
                ) : (
                  <span
                    {...interaction}
                    tabIndex={reorder ? 0 : undefined}
                    style={style}
                    role="img"
                    aria-label={
                      name + ", " + width + " by " + height + " cells"
                    }
                    title={name + " · " + width + "×" + height}
                  >
                    <Sprite c={c} id={id} gear={contents?.[index]} />
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {layout.fixed && (
        <small>Rigid slots · {layout.fixed.join(" × ")} cells per item</small>
      )}
      {layout.missing > 0 && (
        <small className="warn">
          {layout.missing} unplaced · see contents below
        </small>
      )}
    </div>
  );
}
