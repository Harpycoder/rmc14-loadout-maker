import type { Catalog } from "./types";

type Item = Catalog["items"][string];

// MeleeWeapon also covers books, bottles and tools that can be swung.
export const itemFilters: Record<string, (item: Item, id: string) => boolean> = {
  Weapons: (item) => !!item.gun || item.tags.includes("Knife") ||
    /\b(knife|bayonet|machete|sword|baton|spear|hatchet|axe)\b/i.test(item.name),
  Firearms: (item) => !!item.gun,
  Ammunition: (item) => item.components.includes("BallisticAmmoProvider") ||
    item.tags.some((tag) => /Magazine|AmmoBox/.test(tag)) ||
    /\b(ammo|ammunition|shells|cartridges|rounds)\b/i.test(item.name),
  Grenades: (item) => item.tags.includes("Grenade") || /\bgrenade$/i.test(item.name),
  Attachments: (item) => item.tags.some((tag) => tag.startsWith("RMCAttachment")),
  Medical: (item, id) => /TraumaKit|BurnKit|Pill|AutoInjector|Hypospray|FirstAid|BloodPack|Syringe|Surgical|HealthAnalyzer|Defibrillator|Splint|Gauze|Stethoscope|Ointment|Medevac|RollerBed|StasisBag/i.test(id) ||
    item.components.some((component) => ["CMSurgeryTool", "Hypospray", "Pill"].includes(component)),
  Containers: (item) => !!item.storage || !!item.attachedStorage,
  Pouches: (item) => item.tags.includes("Pouch"),
  Backpacks: (item) => item.tags.includes("Backpack"),
  Armor: (item) => item.tags.includes("RMCSynthAllowedArmor") || /\b(armor|helmet)\b/i.test(item.name),
};
