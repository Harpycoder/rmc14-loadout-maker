export type Rule = {
  tags?: string[];
  components?: string[];
  sizes?: string[];
  requireAll?: boolean;
};
export type Storage = {
  grid: string[];
  suppliedContents?: Pick<Gear, "id" | "q">[];
  afterFill?: { white: Rule | null; black?: Rule; unsupported?: true };
  max: string;
  fixed?: string;
  white?: Rule;
  black?: Rule;
  ignore?: Rule;
  skillRules?: Rule[];
  limits?: { white?: Rule; black?: Rule; count: number }[];
  warnings: string[];
};
export type SpriteFrame = {
  file: string;
  x: number;
  y: number;
  w: number;
  h: number;
};
export type Item = {
  name: string;
  icon?: string;
  openStorageIcon?: string;
  filledIcon?: string;
  shellStorageIcons?: { minCount: number; icon: string }[];
  defaultLabel?: string;
  selectable: boolean;
  gun?: boolean;
  gunFrame?: SpriteFrame;
  clothingFrame?: SpriteFrame;
  webbingLayer?: SpriteFrame;
  bootLayer?: SpriteFrame;
  bootSlot?: { white?: Rule; black?: Rule; starting?: string };
  mounted?: Record<string, SpriteFrame>;
  mountOffsets?: Record<string, [number, number]>;
  visor?: boolean;
  visorSlots?: Record<string, string | null>;
  variant?: string;
  suitStorage?: { white?: Rule };
  flags: string[];
  tags: string[];
  components: string[];
  size: string;
  shape?: string[];
  storage?: Storage;
  attachedStorage?: Storage;
  webbingHost?: { white?: Rule; starting?: string; unsupported?: boolean };
  blocksWebbing?: boolean;
  ammo?: string[];
  radioKey?: boolean;
  squadHeadset?: boolean;
  mounts?: Record<
    string,
    { tags: string[]; starting?: string; radioKey?: boolean; locked?: boolean }
  >;
};
export type Offer = {
  source: string;
  section: string;
  root: string;
  kind: "crate" | "bundle" | "package" | "direct";
  points?: number;
  cost?: number;
  choices?: Record<string, number>;
  takeOne?: string;
  takeAll?: string;
  stock?: number;
  jobs?: string[];
  label?: string;
  access?: string[][];
  ranks?: string[];
  holidays?: string[];
  loadout?: string;
  choiceLimit?: number;
  lobbyRequirements?: boolean;
};
export type Route = {
  offer: string;
  n: number;
  chain: string[];
  condition?: string;
  substitute?: { note: string; extra?: string };
};
export type Source = {
  name: string;
  handoff?: string;
  access: string[][];
  jobs: string[];
  currency?: string;
  icon?: string;
  location?: string;
  kind?: "issued" | "lobby";
};
export type Role = {
  name: string;
  spawn?: { equipment: Record<string, string>; inhand: string[] };
  department?: string;
  ship: string;
  vendors: string[];
  requisitions: string;
  points: Record<string, number>;
  access?: string[];
};
export type Catalog = {
  revision: string;
  roles: Record<string, Role>;
  sources: Record<string, Source>;
  sizes: Record<string, { weight: number; shape: string[] }>;
  items: Record<string, Item>;
  offers: Record<string, Offer>;
  paths: Record<string, Route[]>;
};
export type Gear = {
  suppliedBy?: string;
  removedMounts?: string[];
  vendorOffer?: string;
  vendorUnit?: number;
  label?: string;
  filledPreview?: true;
  id: string;
  q: number;
  contents?: Gear[];
  attachments?: Record<string, Gear>;
  webbing?: Gear | null;
  bootEmpty?: true;
};
export const pickupNoteLimit = 240;
export type PickupEdit = { kind: "custom"; note: string } | { kind: "omit" };
export type Build = {
  v: 1;
  role: string;
  revision: string;
  name: string;
  slots: Record<string, Gear>;
  hands: Record<string, Gear>;
  sources: Record<string, string>;
  purchases?: Record<string, number>;
  unpacked?: Gear[];
  pickupEdits?: Record<string, PickupEdit>;
};
export type Credit = {
  rsi: string;
  state: string;
  size: number[];
  license: string;
  attribution: string;
  changes?: string;
  source: string;
};
export const slots: Record<string, [string, string]> = {
  eyes: ["Eyes", "eyes"],
  head: ["Head", "head"],
  ears: ["Left ear", "ears"],
  neck: ["Neck", "neck"],
  mask: ["Mask", "mask"],
  ears2: ["Right ear", "ears"],
  jumpsuit: ["Uniform", "innerclothing"],
  outerClothing: ["Suit", "outerclothing"],
  gloves: ["Gloves", "gloves"],
  shoes: ["Shoes", "feet"],
  id: ["ID", "idcard"],
  belt: ["Belt", "belt"],
  back: ["Back", "back"],
  pocket1: ["Left pocket", "pocket"],
  pocket2: ["Right pocket", "pocket"],
  suitstorage: ["Suit storage", "suitstorage"],
};
export const hands: Record<string, string> = {
  left: "Left hand",
  right: "Right hand",
};
export const base = () => import.meta.env.BASE_URL;
export const wearSlots = [
  "eyes",
  "head",
  "ears",
  "neck",
  "mask",
  "ears2",
  "jumpsuit",
  "outerClothing",
  "gloves",
  "shoes",
];
export const carrySlots = [
  "id",
  "belt",
  "back",
  "right",
  "left",
  "pocket1",
  "pocket2",
  "suitstorage",
];
export const itemName = (c: Catalog, id: string) => {
  const item = c.items[id];
  if (item?.squadHeadset) {
    const assignments: Record<string, string> = {
      CMVendorHeadsetSquadComTech: "Combat Technician",
      CMVendorHeadsetSquadCorpsman: "Hospital Corpsman",
      CMVendorHeadsetSquadFTL: "Fireteam Leader",
      CMVendorHeadsetSquadLeader: "Squad Leader",
    };
    const assignment = assignments[id];
    return assignment ? "Squad headset · " + assignment : "Squad headset";
  }
  return item ? item.name + (item.variant ? " · " + item.variant : "") : id;
};
export function label(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
export const gear = (id: string, q = 1): Gear => ({ id, q });
export function wornWebbing(c: Catalog, clothing: Gear): Gear | undefined {
  if (clothing.webbing !== undefined) return clothing.webbing || undefined;
  const starting = c.items[clothing.id]?.webbingHost?.starting;
  return starting ? gear(starting) : undefined;
}
export function childrenOf(g: Gear, webbing = g.webbing) {
  return [
    ...(g.contents || []),
    ...Object.values(g.attachments || {}),
    ...(webbing ? [webbing] : []),
  ];
}
export type GearStep = number | "webbing";
export type GearLocation = {
  group: "slots" | "hands";
  key: string;
  trail: GearStep[];
};
export const itemLabelLimit = 8;
export function gearIcon(c: Catalog, id: string, g?: Gear) {
  const item = c.items[id];
  if (g?.contents?.length && item?.shellStorageIcons) {
    const count = g.contents.reduce((total, entry) => {
      const tags = c.items[entry.id]?.tags;
      return tags?.some((tag) => tag === "RMCShellShotgun" || tag === "RMCCartridge458SOCOM")
        ? total + entry.q
        : total;
    }, 0);
    let icon = item.icon;
    for (const variant of item.shellStorageIcons) {
      if (count < variant.minCount) break;
      icon = variant.icon;
    }
    return icon;
  }
  return (g?.filledPreview && item?.filledIcon) || item?.icon;
}
export const gearLabel = (item: Item | undefined, g?: Gear) =>
  g?.label?.trim() || item?.defaultLabel;
export function loadoutLocations(
  c: Catalog,
  b: Build,
  showContents: (gear: Gear) => boolean = () => true,
) {
  const locations: { gear: Gear; location: GearLocation; name: string }[] = [];
  function visit(g: Gear, location: GearLocation, name: string) {
    locations.push({ gear: g, location, name });
    if (showContents(g))
      g.contents?.forEach((child, index) =>
        visit(
          child,
          { ...location, trail: [...location.trail, index] },
          name + " / " + itemName(c, g.id),
        ),
      );
    const webbing = wornWebbing(c, g);
    if (webbing)
      visit(
        webbing,
        { ...location, trail: [...location.trail, "webbing"] },
        name + " webbing",
      );
  }
  for (const [key, g] of Object.entries(b.slots))
    visit(g, { group: "slots", key, trail: [] }, slots[key][0]);
  for (const [key, g] of Object.entries(b.hands))
    visit(g, { group: "hands", key, trail: [] }, hands[key]);
  return locations;
}
export function suppliedMount(c: Catalog, host: Gear, key: string) {
  if (!host.removedMounts?.includes(key)) return c.items[host.id]?.mounts?.[key]?.starting;
}
export function gunAttachments(c: Catalog, g: Gear) {
  const mounts = c.items[g.id]?.mounts || {};
  return [
    ...new Set([
      ...Object.keys(mounts),
      ...Object.keys(g.attachments || {}).filter(
        (key) => !Object.hasOwn(c.items[g.id]?.visorSlots || {}, key),
      ),
    ]),
  ].flatMap((key) => {
    const selection = g.attachments?.[key],
      id = selection?.id || suppliedMount(c, g, key);
    return id ? [{ key, id, supplied: !selection }] : [];
  });
}
export function gunLayers(c: Catalog, g: Gear) {
  const gun = c.items[g.id],
    base = gun?.gunFrame;
  if (!base) return [];
  const layers = [base];
  for (const { id, key } of gunAttachments(c, g)) {
    const offset = gun.mountOffsets?.[key],
      art = c.items[id]?.mounted;
    const frame = art?.[key] || art?.default;
    if (offset && frame)
      layers.push({
        ...frame,
        x: frame.x + offset[0] * 32,
        y: frame.y - offset[1] * 32,
      });
  }
  return layers;
}
export const bootSocket = "boot-item";
export function bootItem(c: Catalog, g: Gear) {
  return (
    g.attachments?.[bootSocket]?.id ||
    (!g.bootEmpty ? c.items[g.id]?.bootSlot?.starting : undefined)
  );
}
export function equipmentLayers(c: Catalog, g: Gear) {
  if (c.items[g.id]?.gun) return gunLayers(c, g);
  const item = c.items[g.id],
    base = item?.clothingFrame;
  if (!base) return [];
  const webbing = wornWebbing(c, g);
  const overlay = webbing ? c.items[webbing.id]?.webbingLayer : undefined;
  const full = bootItem(c, g) ? item.bootLayer : undefined;
  return [base, ...(overlay ? [overlay] : []), ...(full ? [full] : [])];
}
export function frameBounds(layers: SpriteFrame[]) {
  const x = Math.min(...layers.map((l) => l.x)),
    y = Math.min(...layers.map((l) => l.y));
  return {
    x,
    y,
    w: Math.max(...layers.map((l) => l.x + l.w)) - x,
    h: Math.max(...layers.map((l) => l.y + l.h)) - y,
  };
}
export const mountLabel = (key: string) =>
  label(key.replace(/^rmc-aslot-/, "").replaceAll("-", " "));
export function fitsMount(
  host: Item | undefined,
  mount: string,
  item: Item | undefined,
) {
  const socket = host?.mounts?.[mount];
  return !!(
    socket &&
    item &&
    (socket.radioKey
      ? item.radioKey
      : socket.tags.some((tag) => item.tags.includes(tag)))
  );
}
export function emptyBuild(c: Catalog, role = "CMRifleman"): Build {
  return {
    v: 1,
    role,
    revision: c.revision,
    name: "Untitled loadout",
    slots: {},
    hands: {},
    sources: {},
  };
}
export function issuedBuild(c: Catalog, role: string): Build {
  const info = c.roles[role];
  return {
    v: 1,
    role,
    revision: c.revision,
    name: info.name + " starting gear",
    slots: Object.fromEntries(
      Object.entries(info.spawn?.equipment || {})
        .filter(([slot, id]) => Object.hasOwn(slots, slot) && c.items[id])
        .map(([slot, id]) => [slot, gear(id)]),
    ),
    hands: Object.fromEntries(
      (info.spawn?.inhand || [])
        .slice(0, 2)
        .flatMap((id, i) =>
          c.items[id] ? [[i === 0 ? "right" : "left", gear(id)]] : [],
        ),
    ),
    sources: {},
  };
}
export function quantities(b: Build) {
  const counts: Record<string, number> = {};
  function walk(g: Gear, m: number) {
    const q = g.q * m;
    counts[g.id] = (counts[g.id] || 0) + q;
    for (const sub of childrenOf(g)) walk(sub, q);
  }
  for (const g of [...Object.values(b.slots), ...Object.values(b.hands)])
    walk(g, 1);
  return counts;
}
