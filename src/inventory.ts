import { matches } from "./packing";
import { slots, type Build, type Catalog } from "./types";

export function slotRequirement(slot: string, equipment: Build["slots"]) {
  if (slot === "suitstorage" && !equipment.outerClothing)
    return "Requires a suit with storage.";
  if (["belt", "pocket1", "pocket2"].includes(slot) && !equipment.jumpsuit)
    return "Requires a uniform.";
}

export function canEquip(
  c: Catalog,
  equipment: Build["slots"],
  slot: string,
  id: string,
) {
  const item = c.items[id];
  if (!item) return false;
  const flag = slots[slot][1];
  if (
    ["ears", "eyes", "idcard"].includes(flag) &&
    item.tags.includes("PetOnly")
  )
    return false;
  const pocketSize =
    flag === "pocket" &&
    (c.sizes[item.size]?.weight ?? Infinity) <= c.sizes.Small.weight;
  if (!item.flags.includes(flag) && !pocketSize) return false;
  if (slot !== "suitstorage" || !equipment.outerClothing) return true;
  const suit = c.items[equipment.outerClothing.id];
  if (!suit) return true;
  const storage = suit.suitStorage;
  return !!storage && (!storage.white || matches(storage.white, item));
}
