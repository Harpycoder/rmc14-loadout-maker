import {
  wornWebbing,
  type Catalog,
  type Gear,
  type Rule,
  type Item,
} from "./types";
export function matches(rule: Rule | undefined, item: Item) {
  if (!rule) return false;
  for (const type of rule.components || []) {
    if (item.components.includes(type)) {
      if (!rule.requireAll) return true;
    } else if (rule.requireAll) return false;
  }
  if (rule.sizes?.includes(item.size)) return true;
  if (rule.tags)
    return rule.requireAll
      ? rule.tags.every((t) => item.tags.includes(t))
      : rule.tags.some((t) => item.tags.includes(t));
  return !!rule.requireAll;
}
export function fitsBootSlot(host: Item | undefined, item: Item | undefined) {
  const slot = host?.bootSlot;
  return !!(
    slot &&
    item &&
    (!slot.white || matches(slot.white, item)) &&
    !matches(slot.black, item)
  );
}
export type Cell = [number, number];
export function footprintEdges(cells: Cell[]) {
  const occupied = new Set(cells.map((cell) => cell.join(",")));
  return ([x, y]: Cell) =>
    [
      !occupied.has(`${x},${y + 1}`),
      !occupied.has(`${x + 1},${y}`),
      !occupied.has(`${x},${y - 1}`),
      !occupied.has(`${x - 1},${y}`),
    ] as const;
}
export function gridGeometry(grid: Cell[]) {
  const xs = grid.map(([x]) => x),
    ys = grid.map(([, y]) => y);
  const left = Math.min(...xs),
    top = Math.max(...ys);
  return {
    columns: grid.length ? Math.max(...xs) - left + 1 : 0,
    rows: grid.length ? top - Math.min(...ys) + 1 : 0,
    position: ([x, y]: Cell): Cell => [x - left, top - y],
  };
}
function cells(rects: string[]): Cell[] {
  const points = new Map<string, Cell>();
  for (const r of rects) {
    const [x, y, u, v] = r.split(",").map(Number);
    for (let j = y; j <= v; j++)
      for (let i = x; i <= u; i++) points.set(i + "," + j, [i, j]);
  }
  return [...points.values()];
}

export function canAttachWebbing(
  host: Item | undefined,
  webbing: Item | undefined,
) {
  const slot = host?.webbingHost;
  if (!slot || !webbing?.attachedStorage) return false;
  if (slot.unsupported) return undefined;
  return slot.white
    ? matches(slot.white, webbing)
    : !webbing.tags.includes("ArmorWebbing");
}

export type Placement = {
  id: string;
  index: number;
  copy: number;
  cells: Cell[];
};

export function fit(
  c: Catalog,
  container: Gear,
  contents = container.contents || [],
  attached = false,
) {
  const item = c.items[container.id];
  const s = attached ? item?.attachedStorage : item?.storage;
  const grid = cells(s?.grid || []).sort(([x, y], [u, v]) => y - v || x - u);
  const total = grid.length,
    fixed = s?.fixed?.split(",").map(Number);
  const allowed = new Set(grid.map((p) => p.join(","))),
    occupied = new Set<string>();
  const placements: Placement[] = [];
  const limits = (s?.limits || []).map((rule) => ({ ...rule, stored: 0 }));
  let used = 0,
    missing = 0,
    issue = "",
    uncertain = "";
  const weight = (key: string) => c.sizes[key]?.weight;
  for (const [index, g] of contents.entries()) {
    const i = c.items[g.id];
    if (!s || !i || !total) {
      uncertain ||= i ? "Missing storage grid" : "Missing item";
      missing += g.q;
      continue;
    }
    if (item?.visorSlots && i.visor) {
      issue ||= "Install this visor in an internal socket";
      missing += g.q;
      continue;
    }
    if (s.skillRules?.some((rule) => matches(rule, i)))
      uncertain ||= "Skill requirement";
    const equippedWebbing = wornWebbing(c, g);
    const accessory = equippedWebbing && c.items[equippedWebbing.id];
    const innerStorage = accessory ? accessory.attachedStorage : i.storage;
    const itemWeight = weight(accessory ? accessory.size : i.size);
    const max = weight(s.max),
      innerMax = innerStorage ? weight(innerStorage.max) : undefined;
    if ((s.white && !matches(s.white, i)) || matches(s.black, i)) {
      issue ||= "Incompatible with container whitelist";
      missing += g.q;
      continue;
    }
    if (itemWeight === undefined || max === undefined)
      uncertain ||= "Unknown size limit";
    else if (
      !matches(s.ignore, i) &&
      (itemWeight > max || (innerMax !== undefined && innerMax >= max))
    ) {
      issue ||= "Item is too large";
      missing += g.q;
      continue;
    }
    const rects = fixed
      ? [`0,0,${fixed[0] - 1},${fixed[1] - 1}`]
      : accessory
        ? i.shape || c.sizes[accessory.size]?.shape
        : i.shape || c.sizes[i.size]?.shape;
    const shape = cells(rects || []);
    if (!shape.length) {
      uncertain ||= "Unknown item shape";
      missing += g.q;
      continue;
    }
    // RMC14 scans from the bottom left without rotating the item on insertion.
    const itemLimits = limits.filter(
      (rule) =>
        (!rule.white || matches(rule.white, i)) && !matches(rule.black, i),
    );
    for (let copy = 0; copy < g.q; copy++) {
      if (itemLimits.some((rule) => rule.stored >= rule.count)) {
        issue ||= "Container limit reached for " + i.name;
        missing += g.q - copy;
        break;
      }
      const anchor = grid.find(([x, y]) =>
        shape.every(([u, v]) => {
          const cell = `${x + u},${y + v}`;
          return allowed.has(cell) && !occupied.has(cell);
        }),
      );
      if (!anchor) {
        issue ||= "No open space for this item";
        missing += g.q - copy;
        break;
      }
      const positions: Cell[] = shape.map(([u, v]) => [
        anchor[0] + u,
        anchor[1] + v,
      ]);
      for (const cell of positions) occupied.add(cell.join(","));
      placements.push({ id: g.id, index, copy, cells: positions });
      for (const rule of itemLimits) rule.stored++;
      used += positions.length;
    }
  }
  uncertain ||= s?.warnings.join(", ") || "";
  // Runtime fills, skills or unknown rules can change an otherwise valid layout.
  const state = issue ? "no" : uncertain || !total ? "unknown" : "ok";
  const reason =
    issue ||
    (state === "unknown"
      ? "Fit could not be verified" + (uncertain ? " · " + uncertain : "")
      : "Fits storage grid");
  return { state, reason, used, total, grid, placements, missing, fixed };
}


export function emptyStorageSlots(layout: ReturnType<typeof fit>) {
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
  return empty.flatMap(([x, y]) => {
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
}
