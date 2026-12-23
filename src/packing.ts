import {
  wornWebbing,
  type Catalog,
  type Gear,
  type Rule,
  type Item,
  type Storage,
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
function passesFilter(white: Rule | null | undefined, black: Rule | undefined, item: Item) {
  return (!white || matches(white, item)) && !matches(black, item);
}

export function manualPackingBlock(storage: Storage | undefined, item?: Item) {
  const rule = storage?.afterFill;
  if (rule?.unsupported || (!rule && storage?.warnings.includes("RemoveOnlyStorage")))
    return "The maker cannot verify what this container accepts after spawn. Manual packing is unavailable.";
  if (!rule) return;
  if (rule.white && Object.keys(rule.white).length === 0)
    return "Take-out only in-game.";
  if (item && !passesFilter(rule.white, rule.black, item))
    return "This container does not accept this item after spawn.";
}

const storageWarnings: Record<string, string> = {
  StorageFill: "starting contents are uncertain",
  EntityTableContainerFill: "starting contents can vary in-game",
  RMCStorageLimit: "the game applies additional item limits",
  StorageItemSizeOverride: "the game changes which item sizes fit",
  Stack: "in-game stacking can change the available space",
  RMCIdLockableStorage: "access depends on the container lock",
  RemoveOnlyStorage: "post-spawn insertion rules are unknown",
  "Missing grid": "the storage grid is unknown",
};
const storageWarning = (warning: string) =>
  storageWarnings[warning] ??
  (warning.startsWith("Whitelist ")
    ? "the game uses item filters the maker cannot verify"
    : warning);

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

function missingSuppliedContents(storage: Storage, contents: Gear[]) {
  const packed = new Map<string, number>();
  for (const { id, q } of contents) packed.set(id, (packed.get(id) ?? 0) + q);
  return (storage.suppliedContents ?? []).flatMap(({ id, q }) => {
    const missing = q - (packed.get(id) ?? 0);
    return missing > 0 ? [{ id, q: missing }] : [];
  });
}

export function planSuppliedFill(c: Catalog, container: Gear, attached = false) {
  const item = c.items[container.id];
  const storage = attached ? item?.attachedStorage : item?.storage;
  if (!storage?.suppliedContents?.length) return;

  const packed = container.contents ?? [];
  const missing = missingSuppliedContents(storage, packed);
  if (!missing.length) return { note: "All supplied items are packed." };

  const contents = [...packed, ...missing];
  if (contents.length > 64) return { note: "Too many packed entries." };
  const layout = fit(c, container, contents, attached);
  if (layout.state === "no" || layout.missing || !layout.total)
    return { note: layout.reason };
  return { contents };
}

const spawnGrids = new WeakMap<Catalog, WeakMap<Storage, string[]>>();

export function fit(
  c: Catalog,
  container: Gear,
  contents = container.contents || [],
  attached = false,
) {
  const item = c.items[container.id];
  const storage = attached ? item?.attachedStorage : item?.storage;
  let rectangles = storage?.grid ?? [];
  if (storage?.suppliedContents?.length) {
    let grids = spawnGrids.get(c);
    if (!grids) {
      grids = new WeakMap();
      spawnGrids.set(c, grids);
    }
    const existing = grids.get(storage);
    if (existing) rectangles = existing;
    else {
      rectangles = [...rectangles];
      // StorageSystem.Fill.cs checks capacity when spawning each item and again
      // when inserting it. The resulting grid survives removal of any contents.
      for (const phase of ["spawn", "insert"] as const)
        layoutStorage(c, container, storage.suppliedContents, storage, rectangles, phase);
      grids.set(storage, rectangles);
    }
  }
  return layoutStorage(c, container, contents, storage, rectangles);
}

function layoutStorage(
  c: Catalog,
  container: Gear,
  contents: Gear[],
  s: Storage | undefined,
  rectangles: string[],
  phase: "pack" | "spawn" | "insert" = "pack",
) {
  const item = c.items[container.id];
  const readGrid = () =>
    cells(rectangles).sort(([x, y], [u, v]) => y - v || x - u);
  let grid = readGrid();
  let allowed = new Set(grid.map((p) => p.join(",")));
  const fixed = s?.fixed?.split(",").map(Number);
  const occupied = new Set<string>();
  function findAnchor(shape: Cell[], shapeRects: string[]) {
    const locate = () =>
      grid.find(([x, y]) =>
        shape.every(([u, v]) => {
          const cell = `${x + u},${y + v}`;
          return allowed.has(cell) && !occupied.has(cell);
        }),
      );
    let anchor = locate();
    for (let tries = 0; !anchor && phase !== "pack" && tries < 3; tries++) {
      // RMCStorageSystem.OnStorageFillItem extends the last rectangle by
      // each shape rectangle's width and raises its top if needed.
      for (const rect of shapeRects) {
        const [x, , right, top] = rect.split(",").map(Number);
        const last = rectangles.length - 1;
        if (last < 0) rectangles.push(rect);
        else {
          const [left, bottom, u, v] = rectangles[last].split(",").map(Number);
          rectangles[last] = [
            left,
            bottom,
            u + right - x + 1,
            Math.max(v, top),
          ].join(",");
        }
      }
      grid = readGrid();
      allowed = new Set(grid.map((p) => p.join(",")));
      anchor = locate();
    }
    return anchor;
  }
  const placements: Placement[] = [];
  const limits = (s?.limits || []).map((rule) => ({ ...rule, stored: 0 }));
  const supplied = phase === "pack" && (s?.afterFill || s?.warnings.includes("RemoveOnlyStorage"))
    ? new Map(s.suppliedContents?.map(({ id, q }) => [id, q]))
    : undefined;
  let used = 0,
    missing = 0,
    issue = "",
    uncertain = "";
  const weight = (key: string) => c.sizes[key]?.weight;
  for (const [index, g] of contents.entries()) {
    const i = c.items[g.id];
    if (!s || !i || (!grid.length && phase === "pack")) {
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
    let count = g.q;
    const remaining = supplied?.get(g.id) ?? 0;
    const stock = supplied ? Math.min(count, remaining) : count;
    supplied?.set(g.id, remaining - stock);
    if (stock && !passesFilter(s.white, s.black, i)) {
      issue ||= "Incompatible with container whitelist";
      missing += stock;
      count -= stock;
    }
    const manual = g.q - stock;
    const blocked = manual && manualPackingBlock(s, i);
    if (blocked) {
      if (!s.afterFill || s.afterFill.unsupported)
        uncertain ||= "post-spawn insertion rules are unknown";
      else issue ||= blocked;
      missing += manual;
      count -= manual;
    }
    if (!count) continue;
    if (itemWeight === undefined || max === undefined)
      uncertain ||= "Unknown size limit";
    else if (
      !matches(s.ignore, i) &&
      (itemWeight > max || (innerMax !== undefined && innerMax >= max))
    ) {
      issue ||= "Item is too large";
      missing += count;
      continue;
    }
    const rects = (fixed
      ? [`0,0,${fixed[0] - 1},${fixed[1] - 1}`]
      : accessory
        ? i.shape || c.sizes[accessory.size]?.shape
        : i.shape || c.sizes[i.size]?.shape) ?? [];
    const shape = cells(rects);
    if (!shape.length) {
      uncertain ||= "Unknown item shape";
      missing += count;
      continue;
    }
    if (phase === "spawn") {
      findAnchor(shape, rects);
      continue;
    }
    // RMC14 scans from the bottom left without rotating the item on insertion.
    const itemLimits = limits.filter(
      (rule) =>
        (!rule.white || matches(rule.white, i)) && !matches(rule.black, i),
    );
    for (let copy = 0; copy < count; copy++) {
      if (itemLimits.some((rule) => rule.stored >= rule.count)) {
        issue ||= "Container limit reached for " + i.name;
        missing += count - copy;
        break;
      }
      const anchor = findAnchor(shape, rects);
      if (!anchor) {
        issue ||= "No open space for this item";
        missing += count - copy;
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
  const warnings = s?.suppliedContents
    ? s.warnings.filter((warning) => warning !== "StorageFill")
    : s?.warnings;
  uncertain ||= [...new Set(warnings?.map(storageWarning))].join("; ");
  const total = grid.length;
  // Runtime fills, skills or unknown rules can change an otherwise valid layout.
  const state = issue ? "no" : uncertain || !total ? "unknown" : "ok";
  const reason = issue || (state === "unknown"
    ? "Check in-game before packing. " +
      (uncertain ? "The maker cannot verify fit: " + uncertain + "." : "The storage grid is unknown.")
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
