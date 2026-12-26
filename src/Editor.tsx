import { itemFilters } from "./itemFilters";
import { consumeUnpacked, returnPurchased } from "./vendorInventory";
import { useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Minus,
  PackageOpen,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { Dialog, Sprite } from "./ui";
import { canAttachWebbing, fit, fitsBootSlot, manualPackingBlock, planSuppliedFill } from "./packing";
import { checklist, pickupAccess, routes } from "./checklist";
import { StorageGrid } from "./StorageGrid";
import type { TrayItem } from "./MedicalVendor";
import { canEquip, slotRequirement } from "./inventory";
import {
  gear,
  bootItem,
  bootSocket,
  fitsMount,
  itemLabelLimit,
  hands,
  itemName,
  loadoutLocations,
  label,
  slots,
  wornWebbing,
  mountLabel,
  type Build,
  type Catalog,
  type Gear,
  type GearLocation,
  type GearStep,
  type Rule,
} from "./types";
function splitCopy(contents: Gear[], index: number, copy: number) {
  const item = contents[index];
  const before = Math.min(copy, item.q - 1);
  const after = item.q - before - 1;
  contents.splice(index, 1,
    ...(before ? [{ ...item, q: before }] : []),
    { ...structuredClone(item), q: 1 },
    ...(after ? [{ ...item, q: after }] : []),
  );
  return index + Number(before > 0);
}

function describeRule(rule?: Rule) {
  const display = (key: string) =>
    key === "Brutepack"
      ? "Medical gauze (Brutepack)"
      : key.replace(/([a-z])([A-Z])/g, "$1 $2");
  return [
    ...(rule?.tags || []),
    ...(rule?.components || []),
    ...(rule?.sizes || []),
  ]
    .map(display)
    .join(rule?.requireAll ? " + " : ", ");
}
export type Target = Omit<GearLocation, "trail"> & { trail?: GearStep[] };
function ItemLabelEditor({
  name,
  value,
  placeholder,
  onChange,
}: {
  name: string;
  value?: string;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="item-label-editor">
      <button
        type="button"
        className="textbtn"
        aria-expanded={editing}
        aria-label={
          (editing ? "Close label editor" : "Edit label") +
          (name === "Item label" ? "" : " for " + name)
        }
        onClick={() => setEditing(!editing)}
      >
        {editing ? "Done" : value ? "Label: " + value : "Add label"}
      </button>
      {editing && (
        <input
          type="text"
          autoFocus
          className="packed-label"
          aria-label={name}
          maxLength={itemLabelLimit}
          value={value || ""}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}
export function Editor({
  c,
  b,
  target,
  update,
  close,
  tray,
}: {
  c: Catalog;
  b: Build;
  target: Target;
  update: (b: Build) => boolean;
  close: () => void;
  tray: TrayItem[];
}) {
  const [trail, setTrail] = useState<GearStep[]>(target.trail || []),
    [mode, setMode] = useState<"view" | "swap" | "pack" | "mount" | "webbing">(
      "view",
    ),
    [mount, setMount] = useState(""),
    [query, search] = useState(""),
    [replaceSlot, setReplaceSlot] = useState(""),
    [choosingContainer, setChoosingContainer] = useState(false);
  const slot =
    target.group === "hands" ? hands[target.key] : slots[target.key][0];
  const top = b[target.group][target.key];
  const requirement =
    target.group === "slots" && !trail.length
      ? slotRequirement(target.key, b.slots)
      : undefined;
  function at(root: Gear | undefined, edit = false, steps = trail) {
    for (const step of steps) {
      if (!root) return;
      if (step === "webbing") {
        const webbing = wornWebbing(c, root);
        if (edit && webbing) root.webbing = webbing;
        root = webbing;
      } else root = root.contents?.[step];
    }
    return root;
  }
  const current = at(top),
    item = current && c.items[current.id];
  const installed = trail.at(-1) === "webbing";
  const storage = installed ? item?.attachedStorage : item?.storage;
  const packingBlock = manualPackingBlock(storage);
  const packedBoot = current && bootItem(c, current);
  const webbing = current && wornWebbing(c, current);
  const wornGear = Object.values(b.slots);
  const blocked =
    target.group === "slots" &&
    wornGear.some((g) => c.items[g.id]?.blocksWebbing);
  const picking = !current || mode !== "view";
  const inspectedCopy = useRef(0);
  const change = (fn: (g: Gear, draft: Build) => void) => {
    const next = structuredClone(b);
    const targetGear = at(next[target.group][target.key], true);
    if (!targetGear) return false;
    const index = trail.at(-1);
    if (targetGear.q > 1 && typeof index === "number") {
      const parent = at(next[target.group][target.key], true, trail.slice(0, -1));
      if (!parent?.contents) return false;
      const selected = splitCopy(parent.contents, index, inspectedCopy.current);
      const single = parent.contents[selected];
      fn(single, next);
      if (!update(next)) return false;
      if (selected !== index) setTrail([...trail.slice(0, -1), selected]);
      return true;
    }
    fn(targetGear, next);
    return update(next);
  };
  function previewReorder(
    from: { index: number; copy: number },
    to?: { index: number; copy: number },
  ) {
    if (!current?.contents) return;
    const order = current.contents.flatMap((item, index) =>
      Array.from({ length: item.q }, (_, copy) => ({ item, index, copy })),
    );
    const find = (position: typeof from) =>
      order.findIndex(
        (p) => p.index === position.index && p.copy === position.copy,
      );
    const start = find(from),
      end = to ? find(to) : order.length - 1;
    if (start < 0 || end < 0 || start === end) return;
    const [moved] = order.splice(start, 1);
    order.splice(end, 0, moved);
    const next: Gear[] = [];
    let previous: Gear | undefined;
    for (const { item } of order) {
      if (previous === item) next.at(-1)!.q++;
      else next.push({ ...item, q: 1 });
      previous = item;
    }
    if (next.length > 64) return;
    const layout = fit(c, current, next, installed);
    if (layout.missing > fit(c, current, undefined, installed).missing) return;
    return { contents: next, layout };
  }
  function reorderPacked(
    from: { index: number; copy: number },
    to?: { index: number; copy: number },
  ) {
    const preview = previewReorder(from, to);
    if (!preview) return;
    change((parent) => {
      parent.contents = structuredClone(preview.contents);
    });
  }
  const reset = () => {
    setMode("view");
    setTag("");
    setUnpackedOnly(false);
    search("");
    setReplaceSlot("");
    setChoosingContainer(false);
  };
  const [unpackedOnly, setUnpackedOnly] = useState(false);
  const openPacking = () => {
    if (packingBlock) return;
    setUnpackedOnly(false);
    setMode("pack");
    setTag("");
    search("");
  };
  const [packingParents, setPackingParents] = useState<number[]>([]);
  function openNested(index: number, copy = 0) {
    const entry = current?.contents?.[index];
    if (!entry) return;
    // Legacy containers need an independent path before editing their children.
    let selected = index;
    if (entry.q > 1 && c.items[entry.id]?.storage) {
      const opened = change((parent) => {
        selected = splitCopy(parent.contents!, index, copy);
      });
      if (!opened) return;
    }
    inspectedCopy.current = copy;
    if (mode === "pack") setPackingParents([...packingParents, trail.length]);
    setTrail([...trail, selected]);
    reset();
  }
  function parentContainer() {
    const depth = trail.length - 1;
    setReplaceSlot("");
    setChoosingContainer(false);
    setTrail(trail.slice(0, -1));
    if (packingParents.includes(depth)) {
      setPackingParents(packingParents.filter((parent) => parent !== depth));
      openPacking();
    }
  }
  function equipTargets(entry: Gear) {
    const selected = c.items[entry.id];
    return Object.keys(slots).filter((key) => {
      if (
        (target.group === "slots" && key === target.key) ||
        slotRequirement(key, b.slots) ||
        !canEquip(c, b.slots, key, entry.id)
      ) return false;
      const otherGear = Object.entries(b.slots).filter(([slot]) => slot !== key);
      if (selected?.blocksWebbing && otherGear.some(([, g]) => wornWebbing(c, g)))
        return false;
      if (wornWebbing(c, entry) && otherGear.some(([, g]) => c.items[g.id]?.blocksWebbing))
        return false;
      const suitStorage = b.slots.suitstorage;
      return key !== "outerClothing" || !suitStorage ||
        canEquip(c, { ...b.slots, outerClothing: entry }, "suitstorage", suitStorage.id);
    });
  }
  function movePacked(place: (next: Build, entry: Gear) => boolean) {
    const index = trail.at(-1);
    if (typeof index !== "number") return;
    const next = structuredClone(b);
    const parent = at(next[target.group][target.key], true, trail.slice(0, -1));
    const entry = parent?.contents?.[index];
    if (!parent || !entry) return;
    const moved = { ...structuredClone(entry), q: 1 };
    if (!entry.vendorOffer && parent.vendorOffer && c.paths[entry.id]?.some(
      (path) => path.offer === parent.vendorOffer && path.chain.at(-2) === parent.id && !path.condition,
    )) {
      moved.vendorOffer = parent.vendorOffer;
      moved.vendorUnit = parent.vendorUnit;
    }
    if (!place(next, moved)) return;
    const caseRoutes = routes(c, b, entry.id).filter(
      (route) => !route.condition && route.chain.at(-2) === parent.id,
    );
    if (!entry.vendorOffer && !parent.vendorOffer && caseRoutes.length) {
      const planned = checklist(c, b).lines.find(
        (line) => line.covers[parent.id] && caseRoutes.some((route) => route.offer === line.key),
      );
      const accessOrder = { self: 0, check: 1, help: 2 };
      const preferred = caseRoutes.sort((a, d) =>
        accessOrder[pickupAccess(c, b, c.offers[a.offer]).kind] -
        accessOrder[pickupAccess(c, b, c.offers[d.offer]).kind],
      )[0];
      next.sources[entry.id] = planned?.key ?? preferred.offer;
      delete next.pickupEdits?.[entry.id];
    }
    if (entry.q === 1) parent.contents!.splice(index, 1);
    else entry.q--;
    if (update(next)) parentContainer();
  }
  function equipPacked(key: string) {
    if (!current || !equipTargets(current).includes(key)) return;
    movePacked((next, entry) => {
      returnPurchased(next, next.slots[key]);
      next.slots[key] = entry;
      return true;
    });
  }
  type Destination = ReturnType<typeof loadoutLocations>[number];
  const destinations = loadoutLocations(c, b).filter(({ gear, location }) => {
    const item = c.items[gear.id];
    return gear.q === 1 && location.trail.length < 5 &&
      (location.trail.at(-1) === "webbing" ? item?.attachedStorage : item?.storage);
  });
  function canTransfer(entry: Gear, sourceTrail: GearStep[], destination: Destination) {
    const { gear, location } = destination;
    if (location.group === target.group && location.key === target.key) {
      const sameParent = location.trail.length === sourceTrail.length - 1 &&
        location.trail.every((step, i) => step === sourceTrail[i]);
      const insideItem = location.trail.length >= sourceTrail.length &&
        sourceTrail.every((step, i) => step === location.trail[i]);
      if (sameParent || insideItem) return false;
    }
    const attached = location.trail.at(-1) === "webbing";
    const item = c.items[gear.id];
    const storage = attached ? item?.attachedStorage : item?.storage;
    const contents = [...(gear.contents || []), { ...entry, q: 1 }];
    return contents.length <= 64 &&
      !manualPackingBlock(storage, c.items[entry.id]) &&
      fit(c, gear, contents, attached).state === "ok";
  }
  function transferPacked(destination: Destination) {
    if (!current || !canTransfer(current, trail, destination)) return;
    const { group, key, trail: steps } = destination.location;
    movePacked((next, entry) => {
      const container = at(next[group][key], true, steps);
      if (!container) return false;
      (container.contents ||= []).push(entry);
      return true;
    });
  }
  const quantity = (id: string, delta: number, index?: number) => {
    const next = structuredClone(current?.contents || []),
      existing =
        index !== undefined
          ? next[index]
          : next.find(
              (g) =>
                g.id === id &&
                !g.vendorOffer &&
                !g.label &&
                !g.filledPreview &&
                !g.contents?.length &&
                !Object.keys(g.attachments || {}).length &&
                g.webbing === undefined,
            );
    if (c.items[id]?.storage)
      next.push(...Array.from({ length: delta }, () => gear(id)));
    else if (existing && !existing.vendorOffer) existing.q += delta;
    else next.push(gear(id, delta));
    return next.filter((n) => n.q > 0);
  };
  function canPack(id: string, contents: Gear[], requireVerified = false) {
    if (
      !current ||
      manualPackingBlock(storage, c.items[id]) ||
      contents.length > 64 ||
      contents.some((entry) => entry.q > 99)
    ) return false;
    const state = fit(c, current, contents, installed).state;
    return requireVerified || storage?.afterFill ? state === "ok" : state !== "no";
  }
  const unpackedContents = (entry: TrayItem) => [
    ...(current?.contents || []),
    { ...structuredClone(entry.gear), q: 1 },
  ];
  function selectFromTray(entry: TrayItem) {
    if (!current) return;
    if (mode === "mount" || mode === "webbing") {
      if (allowed(entry.gear.id)) install(entry.gear.id, entry);
      return;
    }
    const contents = unpackedContents(entry);
    if (!canPack(entry.gear.id, contents, true)) return;
    const next = structuredClone(b);
    const container = at(next[target.group][target.key], true);
    if (!container) return;
    container.contents = contents;
    consumeUnpacked(next, entry.id);
    if (!update(next)) return;
    const layout = fit(c, current, contents, installed);
    if (layout.total > 0 && layout.used === layout.total) reset();
  }
  function select(id: string) {
    if (mode === "pack") {
      if (!current) return;
      const contents = quantity(id, 1);
      if (!canPack(id, contents)) return;
      const layout = fit(c, current, contents, installed);
      const packed = change((g) => {
        g.contents = contents;
      });
      if (packed && layout.total > 0 && layout.used === layout.total) reset();
      return;
    } else if (mode === "mount" || mode === "webbing") {
      install(id);
      return;
    } else {
      const next = structuredClone(b);
      returnPurchased(next, next[target.group][target.key]);
      next[target.group][target.key] = gear(id);
      update(next);
    }
    reset();
  }
  function install(id: string, entry?: TrayItem) {
    const installedGear = entry ? { ...structuredClone(entry.gear), q: 1 } : gear(id);
    const success = change((host, draft) => {
      if (entry) consumeUnpacked(draft, entry.id);
      if (mode === "webbing") {
        returnPurchased(draft, host.webbing || undefined);
        host.webbing = installedGear;
      } else {
        returnPurchased(draft, host.attachments?.[mount]);
        (host.attachments ||= {})[mount] = installedGear;
        if (mount === bootSocket) delete host.bootEmpty;
      }
    });
    if (!success) return;
    if (mode === "webbing") setTrail([...trail, "webbing"]);
    reset();
  }
  function allowed(id: string) {
    const i = c.items[id];
    if (!i.selectable || !routes(c, b, id).length) return false;
    if (mode === "pack") return canPack(id, quantity(id, 1));
    if (mode === "webbing")
      return canAttachWebbing(item || undefined, i) === true;
    if (mode === "mount" && Object.hasOwn(item?.visorSlots || {}, mount))
      return !!i.visor;
    if (mode === "mount" && mount === bootSocket)
      return fitsBootSlot(item || undefined, i);
    if (mode === "mount") return fitsMount(item, mount, i);
    if (
      target.group === "slots" &&
      ((i.blocksWebbing &&
        wornGear.some((g) => g !== top && wornWebbing(c, g))) ||
        (i.webbingHost?.starting &&
          wornGear.some((g) => g !== top && c.items[g.id]?.blocksWebbing)))
    )
      return false;
    return target.group === "hands" || canEquip(c, b.slots, target.key, id);
  }
  const [tag, setTag] = useState("");
  const showTags = mode === "pack" || mode === "swap" || !current;
  const term = query.trim().toLowerCase();
  function matchesSearch(id: string) {
    return (!showTags || !tag || itemFilters[tag](c.items[id], id)) &&
      (itemName(c, id) + " " + id).toLowerCase().includes(term);
  }
  const supportsTray = mode === "pack" || mode === "mount" || mode === "webbing";
  const fromTray = supportsTray && unpackedOnly;
  const trayResults = fromTray ? tray.filter((entry) =>
    matchesSearch(entry.gear.id) &&
    (mode === "pack" ? canPack(entry.gear.id, unpackedContents(entry), true) : allowed(entry.gear.id)),
  ) : [];
  const result = picking && !fromTray
    ? Object.keys(c.items)
        .filter(
          (id) =>
            matchesSearch(id) &&
            allowed(id),
        )
        .sort(
          (a, d) =>
            Number(d.toLowerCase() === term) -
              Number(a.toLowerCase() === term) ||
            itemName(c, a).localeCompare(itemName(c, d)),
        )
    : [];
  const [limit, setLimit] = useState(80);
  const resultsRef = useRef<HTMLDivElement>(null);
  const packing =
    current && storage ? fit(c, current, undefined, installed) : null;
  const supplied = !picking && current && planSuppliedFill(c, current, installed);
  const manualWhite = storage?.afterFill ? storage.afterFill.white : storage?.white;
  const manualBlack = storage?.afterFill ? storage.afterFill.black : storage?.black;
  const packedTargets = current && typeof trail.at(-1) === "number" ? equipTargets(current) : [];
  const transferTargets = !picking && current && typeof trail.at(-1) === "number"
    ? destinations.filter((destination) => canTransfer(current, trail, destination))
    : [];
  const replacement = b.slots[replaceSlot];
  return (
    <Dialog
      title={
        picking
          ? mode === "pack"
            ? "Pack an item"
            : mode === "mount"
              ? Object.hasOwn(item?.visorSlots || {}, mount)
                ? "Choose visor"
                : "Choose attachment"
              : mode === "webbing"
                ? "Choose webbing"
                : "Choose equipment"
          : label(itemName(c, current!.id))
      }
      kicker={
        slot +
        (installed
          ? " / attached webbing"
          : trail.length
            ? " / nested container"
            : "")
      }
      onClose={close}
      back={picking
        ? current && { label: "Back to item", action: reset }
        : trail.length > 0
          ? { label: installed ? "Back to clothing" : "Parent container", action: parentContainer }
          : undefined}
      wide={!!packing}
      className={picking ? "packing-dialog" : ""}
    >
      {requirement && <p className="warn">{requirement}</p>}
      {picking ? (
        <>
          <div className="picker-controls">
            {mode === "pack" && packing && (
              <>
                <div className="packing-preview">
                  {current && item?.openStorageIcon && (
                    <Sprite c={c} id={current.id} gear={current} storageOpen />
                  )}
                  <span className="mono">
                    {packing.used}/{packing.total} cells
                  </span>
                </div>
                <StorageGrid
                  c={c}
                  layout={packing}
                  contents={current?.contents}
                  openItem={openNested}
                  reorder={reorderPacked}
                  previewReorder={previewReorder}
                />
              </>
            )}
            <div className="search">
              <Search size={17} />
              <input
                autoFocus
                placeholder={showTags ? "Name or ID" : "Search name or prototype ID"}
                aria-label="Search items"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  setLimit(80);
                  if (resultsRef.current)
                    resultsRef.current.scrollTop = 0;
                }}
              />
              {showTags && (
                <select
                  className="item-filter"
                  aria-label="Filter by item tag"
                  value={tag}
                  onChange={(event) => {
                    setTag(event.target.value);
                    setLimit(80);
                    if (resultsRef.current) resultsRef.current.scrollTop = 0;
                  }}
                >
                  <option value="">All tags</option>
                  {Object.keys(itemFilters).map((name) => <option key={name}>{name}</option>)}
                </select>
              )}
            </div>
            {supportsTray && (b.role === "CMHospitalCorpsman" || tray.length > 0) && (
              <button
                className="unpacked-switch"
                role="switch"
                aria-checked={unpackedOnly}
                onClick={() => setUnpackedOnly(!unpackedOnly)}
              >
                Unpacked only
                <span aria-hidden="true">{unpackedOnly ? "On" : "Off"}</span>
              </button>
            )}
            {mode === "mount" && item?.mounts?.[mount] && current?.attachments?.[mount] && (
              <button
                aria-label={"Reset " + mount}
                onClick={() => {
                  if (change((g, draft) => {
                    returnPurchased(draft, g.attachments?.[mount]);
                    delete g.attachments![mount];
                  })) reset();
                }}
              >
                <Trash2 size={14} />
                {item.mounts[mount].starting ? "Restore supplied attachment" : "Remove attachment"}
              </button>
            )}
            <div className="list-label">
              {(fromTray ? trayResults : result).length} available {(fromTray ? trayResults : result).length === 1 ? "item" : "items"}
            </div>
          </div>
          <div className="picker-results" ref={resultsRef}>
            <div className="pick-list">
              {trayResults.map((entry) => (
                <button key={entry.id} onClick={() => selectFromTray(entry)}>
                  <Sprite c={c} id={entry.gear.id} gear={entry.gear} />
                  <span>
                    <strong>{label(itemName(c, entry.gear.id))} ×{entry.gear.q}</strong>
                    <small>{label(c.sources[c.offers[entry.offer].source].name)}</small>
                  </span>
                  <Plus size={16} />
                </button>
              ))}
              {result.slice(0, limit).map((id) => (
                <button key={id} onClick={() => select(id)}>
                  <Sprite c={c} id={id} />
                  <span>
                    <strong>{label(itemName(c, id))}</strong>
                    <small>
                      {mode === "pack" && current
                        ? fit(c, current, quantity(id, 1), installed).reason
                        : c.items[id].size + " item"}
                      {c.items[id].gun && " · " + id}
                      {routes(c, b, id).some(
                        (p) =>
                          c.sources[c.offers[p.offer].source].kind === "lobby",
                      ) && " · Lobby option"}
                    </small>
                  </span>
                  <Plus size={16} />
                </button>
              ))}
            </div>
            {fromTray && !trayResults.length && <p>No compatible unpacked items match this search.</p>}
            {!fromTray && !result.length && (
              <p>No matching items. Try another search or free some space.</p>
            )}
            {result.length > limit && (
              <button className="textbtn" onClick={() => setLimit(limit + 80)}>
                Show more items
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="item-info">
            <Sprite c={c} id={current!.id} gear={current} storageOpen={!!packing} />
            <div>
              <span className="eyebrow">Prototype</span>
              <code>{current!.id}</code>
              <small>{item?.size || "Missing"} item</small>
            </div>
          </div>
          <ItemLabelEditor
            key={trail.length}
            name="Item label"
            value={current!.label}
            placeholder={item?.defaultLabel || "e.g. MB"}
            onChange={(value) =>
              change((g) => {
                if (value) g.label = value;
                else delete g.label;
              })
            }
          />
          {item?.filledIcon && (
            <label className="export-option">
              <input
                type="checkbox"
                checked={!!current!.filledPreview}
                onChange={(event) =>
                  change((g) => {
                    if (event.target.checked) g.filledPreview = true;
                    else delete g.filledPreview;
                  })
                }
              />
              Preview filled tank
            </label>
          )}
          {packedTargets.length > 0 && (
            <div className="actions">
              {packedTargets.map((key) => (
                <button key={key} onClick={() => b.slots[key] ? setReplaceSlot(key) : equipPacked(key)}>
                  Equip to {slots[key][0]}
                </button>
              ))}
            </div>
          )}
          {transferTargets.length > 0 && (
            <div className="subsection">
              <button onClick={() => setChoosingContainer(!choosingContainer)} aria-expanded={choosingContainer}>
                Move to container
              </button>
              {choosingContainer && (
                <div className="transfer-targets">
                  {transferTargets.map((destination) => {
                    const name = destination.name + " · " + label(itemName(c, destination.gear.id));
                    return (
                      <button
                        key={JSON.stringify(destination.location)}
                        onClick={() => transferPacked(destination)}
                        aria-label={name}
                        title={name}
                      >
                        <Sprite c={c} id={destination.gear.id} gear={destination.gear} />
                        <small>{destination.name}</small>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          {replacement && packedTargets.includes(replaceSlot) && (
            <div className="subsection">
              <p>Replace {label(itemName(c, replacement.id))} in {slots[replaceSlot][0]}?</p>
              <div className="actions">
                <button type="button" onClick={() => setReplaceSlot("")}>Cancel</button>
                <button type="button" className="accent" onClick={() => equipPacked(replaceSlot)}>
                  Replace equipped item
                </button>
              </div>
            </div>
          )}
          {!trail.length && (
            <div className="actions">
              <button
                onClick={() => {
                  setMode("swap");
                  search("");
                }}
              >
                <RefreshCw size={15} /> Replace item
              </button>
              <button
                onClick={() => {
                  const next = structuredClone(b);
                  returnPurchased(next, next[target.group][target.key]);
                  delete next[target.group][target.key];
                  if (update(next)) close();
                }}
              >
                <Trash2 size={15} /> Unequip
              </button>
            </div>
          )}
          {(item?.webbingHost || webbing) && (
            <section className="subsection">
              <h3>Webbing</h3>
              {blocked && (
                <p className="warn">An equipped garment blocks worn webbing.</p>
              )}
              {item?.webbingHost?.unsupported && (
                <p className="warn">
                  The clothing whitelist could not be verified.
                </p>
              )}
              {webbing ? (
                <div className="webbing-row">
                  <button onClick={() => setTrail([...trail, "webbing"])}>
                    <Sprite c={c} id={webbing.id} />
                    {label(itemName(c, webbing.id))} <ChevronRight size={14} />
                  </button>
                  <button
                    onClick={() =>
                      change((g, draft) => {
                        returnPurchased(draft, webbing);
                        g.webbing = null;
                      })
                    }
                    title="Remove the webbing and its packed contents"
                  >
                    {webbing.contents?.length
                      ? "Remove webbing and contents"
                      : "Remove webbing"}
                  </button>
                </div>
              ) : (
                <button
                  disabled={
                    blocked ||
                    trail.length > 0 ||
                    item?.webbingHost?.unsupported
                  }
                  onClick={() => {
                    setMode("webbing");
                    search("");
                  }}
                >
                  <Plus size={15} /> Attach webbing
                </button>
              )}
            </section>
          )}
          {item?.bootSlot && (
            <section className="subsection">
              <h3>Boot knife socket</h3>
              <div className="mount">
                <div>
                  {packedBoot ? label(itemName(c, packedBoot)) : "Empty"}
                  {packedBoot &&
                    !current?.attachments?.[bootSocket] &&
                    " · supplied"}
                </div>
                {packedBoot && (
                  <Sprite c={c} id={packedBoot} className="mount-sprite" />
                )}
                <button
                  aria-label="Choose boot socket item"
                  onClick={() => {
                    setMount(bootSocket);
                    setMode("mount");
                    search("");
                  }}
                >
                  <ArrowRight size={15} />
                </button>
                {packedBoot && (
                  <button
                    aria-label="Empty boot socket"
                    onClick={() =>
                      change((g, draft) => {
                        returnPurchased(draft, g.attachments?.[bootSocket]);
                        if (g.attachments) delete g.attachments[bootSocket];
                        g.bootEmpty = true;
                      })
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </section>
          )}
          {item?.visorSlots && (
            <section className="subsection">
              <h3>Internal visor sockets</h3>
              {Object.entries(item.visorSlots).map(([key, issued], index) => {
                const selected = current?.attachments?.[key]?.id;
                const id = selected || issued;
                return (
                  <div className="mount" key={key}>
                    <div>
                      <span className="eyebrow">Socket {index + 1}</span>
                      <div>
                        {id
                          ? label(itemName(c, id)) +
                            (issued ? " · integrated" : "")
                          : "Empty"}
                      </div>
                    </div>
                    {id && <Sprite c={c} id={id} className="mount-sprite" />}
                    {!issued && (
                      <button
                        aria-label={"Choose visor for socket " + (index + 1)}
                        onClick={() => {
                          setMount(key);
                          setMode("mount");
                          search("");
                        }}
                      >
                        <ArrowRight size={15} />
                      </button>
                    )}
                    {selected && (
                      <button
                        aria-label={"Remove visor from socket " + (index + 1)}
                        onClick={() =>
                          change((g, draft) => {
                            returnPurchased(draft, g.attachments?.[key]);
                            delete g.attachments![key];
                          })
                        }
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                );
              })}
            </section>
          )}
          {packing && (
            <section className="subsection">
              <div className="section-title">
                <h3>
                  <PackageOpen /> Contents
                </h3>
                <span className="mono">
                  {packing.used}/{packing.total} cells
                </span>
              </div>
              {packingBlock && <p className="warn">{packingBlock}</p>}
              {supplied && storage?.suppliedContents && (
                <div className="supplied-fill">
                  <button
                    disabled={!supplied.contents || trail.length >= 5}
                    onClick={() => {
                      const contents = supplied.contents;
                      if (contents)
                        change((g) => {
                          g.contents = structuredClone(contents);
                        });
                    }}
                  >
                    <PackageOpen size={15} /> Add supplied contents
                  </button>
                  {supplied.note && <small>{supplied.note}</small>}
                  <details className="storage-rules">
                    <summary>What comes inside</summary>
                    {storage.suppliedContents.map(({ id, q }) => (
                      <p key={id}>{label(itemName(c, id))} ×{q}</p>
                    ))}
                  </details>
                </div>
              )}
              <p className={packing.state === "ok" ? "fit" : "warn"}>
                {packing.state === "ok" && <Check size={14} />} {packing.reason}
              </p>
              <StorageGrid
                c={c}
                layout={packing}
                contents={current?.contents}
                openItem={openNested}
                reorder={reorderPacked}
                previewReorder={previewReorder}
                packItem={!packingBlock && trail.length < 5 ? openPacking : undefined}
              />
              {storage && (
                <details className="storage-rules">
                  <summary>Storage rules</summary>
                  <p>Maximum item size · {storage.max}</p>
                  {!!describeRule(manualWhite ?? undefined) && (
                    <p>Allowed when packing · {describeRule(manualWhite ?? undefined)}</p>
                  )}
                  {!!describeRule(manualBlack) && (
                    <p>Excluded when packing · {describeRule(manualBlack)}</p>
                  )}
                  {storage.ignore && (
                    <p>Size exceptions · {describeRule(storage.ignore)}</p>
                  )}
                  {storage.limits?.map((limit, index) => (
                    <p key={index}>
                      Up to {limit.count} ·{" "}
                      {describeRule(limit.white) || "All items"}
                      {describeRule(limit.black) &&
                        " (except " + describeRule(limit.black) + ")"}
                    </p>
                  ))}
                </details>
              )}
              {(current!.contents || []).map((g, index) => (
                <div className="packed-row" key={index}>
                  <button
                    type="button"
                    aria-label={"Inspect " + label(itemName(c, g.id))}
                    onClick={() => openNested(index)}
                  >
                    <Sprite c={c} id={g.id} gear={g} />
                  </button>
                  <div className="grow">
                    {label(itemName(c, g.id))}
                    <ItemLabelEditor
                      name={"Item label for " + itemName(c, g.id)}
                      value={g.label}
                      placeholder={c.items[g.id]?.defaultLabel || "Label"}
                      onChange={(value) =>
                        change((p) => {
                          const entry = p.contents![index];
                          if (value) entry.label = value;
                          else delete entry.label;
                        })
                      }
                    />
                    {g.q > 1 && (
                      <button
                        className="textbtn"
                        onClick={() =>
                          change((p) => {
                            const entry = p.contents![index];
                            entry.q--;
                            p.contents!.splice(index + 1, 0, {
                              ...structuredClone(entry),
                              q: 1,
                            });
                          })
                        }
                      >
                        Split one
                      </button>
                    )}
                  </div>
                  <button
                    aria-label={"Remove one " + g.id}
                    onClick={() =>
                      change((p, draft) => {
                        returnPurchased(draft, { ...p.contents![index], q: 1 });
                        if (--p.contents![index].q <= 0)
                          p.contents!.splice(index, 1);
                      })
                    }
                  >
                    <Minus size={14} />
                  </button>
                  <b>×{g.q}</b>
                  <button
                    aria-label={"Add one " + g.id}
                    disabled={!canPack(g.id, quantity(g.id, 1, index))}
                    onClick={() => {
                      const contents = quantity(g.id, 1, index);
                      if (canPack(g.id, contents))
                        change((p) => { p.contents = contents; });
                    }}
                  >
                    <Plus size={14} />
                  </button>
                </div>
              ))}
              <button
                className="full"
                disabled={!!packingBlock || trail.length >= 5}
                onClick={openPacking}
              >
                <Plus size={15} /> Pack item
              </button>
            </section>
          )}
          {item?.squadHeadset && (
            <p>
              The vendor supplies the headset for your assigned squad. Choose a
              specific headset to plan its key sockets.
            </p>
          )}
          {item?.gun && !item.mounts && <p>No configurable attachment slots.</p>}
          {item?.mounts && (
            <section className="subsection">
              <h3>
                {Object.values(item.mounts).some((m) => m.radioKey)
                  ? "Headset key sockets"
                  : "Attachment slots"}
              </h3>
              {Object.entries(item.mounts).map(([key, m]) => (
                <button
                  key={key}
                  className="mount attachment-row"
                  aria-label={"Choose " + key + " attachment"}
                  onClick={() => {
                    setMount(key);
                    setMode("mount");
                    search("");
                  }}
                >
                  {(current!.attachments?.[key]?.id || m.starting) && (
                    <Sprite
                      c={c}
                      id={current!.attachments?.[key]?.id || m.starting!}
                      className="mount-sprite"
                    />
                  )}
                  <span className="grow">
                    <span className="eyebrow">{mountLabel(key)}</span>
                    <br />
                    {current!.attachments?.[key]
                      ? label(itemName(c, current!.attachments[key].id))
                      : m.starting
                        ? label(itemName(c, m.starting)) + " · supplied"
                        : "Empty"}
                  </span>
                  {current!.attachments?.[key] || m.starting
                    ? <RefreshCw size={16} />
                    : <Plus size={16} />}
                </button>
              ))}
            </section>
          )}
          {item?.ammo?.length && (
            <section className="subsection">
              <h3>Compatible magazines</h3>
              <p>
                {Object.values(c.items)
                  .filter(
                    (i) =>
                      i.selectable &&
                      i.tags.some((t) => item.ammo!.includes(t)),
                  )
                  .map((i) => label(i.name))
                  .join(" · ")}
              </p>
            </section>
          )}
        </>
      )}
    </Dialog>
  );
}
