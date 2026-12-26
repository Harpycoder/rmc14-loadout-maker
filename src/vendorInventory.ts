import { childrenOf, suppliedMount, itemName, type Build, type Catalog, type Gear } from "./types";

export function consumeUnpacked(build: Build, index: number) {
  const items = build.unpacked!;
  if (--items[index].q === 0) items.splice(index, 1);
  if (!items.length) delete build.unpacked;
}

export function returnPurchased(build: Build, item?: Gear) {
  if (!item) return;
  if (item.vendorOffer || item.suppliedBy) {
    (build.unpacked ||= []).push(item);
    return;
  }
  // A manually equipped bag can still contain purchases.
  for (const child of item.contents || []) returnPurchased(build, child);
  for (const child of Object.values(item.attachments || {})) returnPurchased(build, child);
  if (item.webbing) returnPurchased(build, item.webbing);
}

export function detachMount(c: Catalog, draft: Build, host: Gear, key: string) {
  if (c.items[host.id]?.mounts?.[key]?.locked) return;
  const installed = host.attachments?.[key];
  if (installed) {
    returnPurchased(draft, installed);
    delete host.attachments![key];
    return;
  }
  const id = suppliedMount(c, host, key);
  if (!id) return;
  const part: Gear = { id, q: 1, suppliedBy: host.id };
  if (host.vendorOffer && c.paths[id]?.some((route) => route.offer === host.vendorOffer)) {
    part.vendorOffer = host.vendorOffer;
    part.vendorUnit = host.vendorUnit;
  }
  (host.removedMounts ||= []).push(key);
  (draft.unpacked ||= []).push(part);
}

// Work on a copy so a blocked return cannot partially dismantle a kit.
export function undoPurchase(c: Catalog, build: Build, offer: string): Build | string {
  const draft = structuredClone(build);
  const purchases = draft.purchases;
  if (!purchases?.[offer]) return "This purchase has already been undone.";
  const unit = purchases[offer];
  const roots = [...(draft.unpacked || []), ...Object.values(draft.slots), ...Object.values(draft.hands)];
  function matches(g: Gear): boolean {
    return g.vendorOffer === offer && (g.vendorUnit || 1) === unit;
  }
  function containsUnit(g: Gear): boolean {
    return matches(g) || childrenOf(g).some(containsUnit);
  }
  // Older saves only recorded the offer. Repeated offers sold one item each.
  let legacy = unit > 1 && !roots.some(containsUnit);
  const returned: Gear[] = [];
  let blocked = "";
  function removeGroup(group: Record<string, Gear>) {
    for (const [key, item] of Object.entries(group)) {
      if (remove(item)) delete group[key];
    }
  }
  function remove(item: Gear): boolean {
    let undo = matches(item);
    if (legacy && item.vendorOffer === offer && !item.vendorUnit) {
      legacy = false;
      undo = true;
    }
    if (item.contents) item.contents = item.contents.filter((child) => !remove(child));
    if (item.attachments) removeGroup(item.attachments);
    if (item.webbing && remove(item.webbing)) item.webbing = null;
    if (!undo) return false;

    // Keep unrelated purchases, including their labels and nested gear.
    const supplied = new Map(c.items[item.id]?.storage?.suppliedContents?.map((g) => [g.id, g.q]));
    for (const child of childrenOf(item)) {
      if (child.vendorOffer || child.suppliedBy) {
        returned.push(child);
        continue;
      }
      const available = supplied.get(child.id) || 0;
      if (available < child.q || childrenOf(child).length || child.label) {
        blocked = "Remove " + itemName(c, child.id) + " from " + itemName(c, item.id) + " before undoing this purchase.";
        return false;
      }
      supplied.set(child.id, available - child.q);
    }
    return true;
  }

  if (draft.unpacked) draft.unpacked = draft.unpacked.filter((item) => !remove(item));
  removeGroup(draft.slots);
  removeGroup(draft.hands);
  if (blocked) return blocked;
  if (build.slots.outerClothing && !draft.slots.outerClothing && draft.slots.suitstorage)
    return "Empty suit storage before undoing this purchase.";
  if (build.slots.jumpsuit && !draft.slots.jumpsuit &&
      (draft.slots.belt || draft.slots.pocket1 || draft.slots.pocket2))
    return "Empty the belt and pockets before undoing this purchase.";
  if (returned.length) (draft.unpacked ||= []).push(...returned);
  if (!draft.unpacked?.length) delete draft.unpacked;
  if (--purchases[offer] === 0) delete purchases[offer];
  if (!Object.keys(purchases).length) delete draft.purchases;
  return draft;
}
