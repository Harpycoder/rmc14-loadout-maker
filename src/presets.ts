import { pickupAccess } from "./checklist";
import { canEquip, slotRequirement } from "./inventory";
import { gear, issuedBuild, slots, type Catalog } from "./types";

export function prepBuild(c: Catalog, role: string) {
  const b = issuedBuild(c, role);
  const standard = new Set(
    Object.entries(c.offers)
      .filter(
        ([, o]) =>
          c.roles[role].vendors.includes(o.source) &&
          o.kind === "bundle" &&
          o.takeAll &&
          !o.points &&
          pickupAccess(c, b, o).kind === "self",
      )
      .map(([key]) => key),
  );
  const contents = Object.entries(c.paths).flatMap(([id, paths]) => {
    const route = paths.find(
      (p) => standard.has(p.offer) && !p.condition && p.chain.length === 2,
    );
    return route && c.items[id]?.selectable ? [{ id, route }] : [];
  });
  for (const [slot, [, flag]] of Object.entries(slots)) {
    if (b.slots[slot] || slotRequirement(slot, b.slots)) continue;
    const index = contents.findIndex(
      ({ id }) =>
        c.items[id].flags.includes(flag) && canEquip(c, b.slots, slot, id),
    );
    if (index < 0) continue;
    const [{ id, route }] = contents.splice(index, 1);
    b.slots[slot] = gear(id);
    b.sources[id] = route.offer;
  }
  return b;
}
