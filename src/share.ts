import {
  slots,
  hands,
  wornWebbing,
  bootSocket,
  fitsMount,
  itemLabelLimit,
  pickupNoteLimit,
  type Build,
  type Gear,
  type Catalog,
  type PickupEdit,
} from "./types";
import { canAttachWebbing, fit, fitsBootSlot } from "./packing";
import { canEquip, slotRequirement } from "./inventory";

const previousSlots: Record<string, string> = {
  primary: "suitstorage",
  armor: "outerClothing",
  uniform: "jumpsuit",
  boots: "shoes",
  pouchL: "pocket1",
  pouchR: "pocket2",
};
const MAX = 24000,
  idPattern = /^[a-zA-Z0-9_.-]{1,128}$/;
const record = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const identifier = (x: unknown): x is string =>
  typeof x === "string" &&
  idPattern.test(x) &&
  !Object.hasOwn(Object.prototype, x) &&
  x !== "prototype";
function fail(message: string): never {
  throw new Error(message);
}
export function encode(b: Build) {
  const raw = new TextEncoder().encode(JSON.stringify(b));
  if (raw.length > MAX * 0.74) fail("Loadout exceeds the share size limit.");
  return (
    "RMC1." +
    btoa(String.fromCharCode(...raw))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "")
  );
}
export function decode(
  input: string,
  c: Catalog,
): { build: Build; warnings: string[] } {
  if (input.length > MAX + 2048) fail("Loadout code is too large.");
  const code = input.trim().includes("#build=")
    ? input.trim().split("#build=").pop()!
    : input.trim();
  if (code.length > MAX) fail("Loadout code is too large.");
  if (!code.startsWith("RMC1."))
    fail(
      /^RMC\d+\./.test(code)
        ? "Unsupported loadout version."
        : "Enter an RMC1 loadout code or share link.",
    );
  let v: unknown;
  try {
    const token = code.slice(5);
    if (!/^[\w-]+$/.test(token)) throw Error();
    v = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        Uint8Array.from(
          atob(token.replaceAll("-", "+").replaceAll("_", "/")),
          (c) => c.charCodeAt(0),
        ),
      ),
    );
  } catch {
    fail("Malformed loadout code. Your current draft is still available.");
  }
  if (!record(v) || v.v !== 1) fail("Unsupported loadout schema version.");
  if (!identifier(v.role) || !Object.hasOwn(c.roles, v.role))
    fail("This role is unavailable in the current catalog.");
  if (
    typeof v.name !== "string" ||
    !v.name.trim() ||
    v.name.length > 64 ||
    typeof v.revision !== "string" ||
    !/^[a-f0-9]{40}$/.test(v.revision)
  )
    fail("Invalid build name or catalog revision.");
  const purchases: Record<string, number> = {};
  if (v.purchases !== undefined) {
    if (!record(v.purchases)) fail("Invalid vendor history.");
    for (const [offer, amount] of Object.entries(v.purchases)) {
      if (!Object.hasOwn(c.offers, offer) || !Number.isSafeInteger(amount) ||
          Number(amount) < 1 || Number(amount) > 10000)
        fail("Invalid or unavailable vendor purchase.");
      purchases[offer] = Number(amount);
    }
  }
  let nodes = 0;
  const warnings = new Set<string>();
  if (v.revision !== c.revision)
    warnings.add(
      "Catalog revision differs. Review this build against the current catalog.",
    );
  function parse(g: unknown, depth: number, installed = false): Gear {
    if (depth > 5 || ++nodes > 180)
      fail("Loadout exceeds the nesting or item limit.");
    if (
      !record(g) ||
      !identifier(g.id) ||
      !Number.isInteger(g.q) ||
      Number(g.q) < 1 ||
      Number(g.q) > 99
    )
      fail("Invalid item ID or quantity.");
    if (!Object.hasOwn(c.items, g.id))
      warnings.add("Missing item retained: " + g.id);
    const out: Gear = { id: g.id, q: Number(g.q) };
    if (g.removedMounts !== undefined) {
      const mounts = c.items[g.id]?.mounts;
      if (!Array.isArray(g.removedMounts) || g.removedMounts.some((key) =>
        !identifier(key) || !mounts?.[key]?.starting || mounts[key].locked
      )) fail("Invalid empty attachment socket.");
      out.removedMounts = [...new Set<string>(g.removedMounts)];
    }
    if (g.suppliedBy !== undefined) {
      if (!identifier(g.suppliedBy) || !Object.values(c.items[g.suppliedBy]?.mounts || {})
        .some((mount) => mount.starting === out.id && !mount.locked))
        fail("Invalid supplied attachment.");
      out.suppliedBy = g.suppliedBy;
    }
    if (g.vendorOffer !== undefined) {
      if (typeof g.vendorOffer !== "string" || !Object.hasOwn(purchases, g.vendorOffer) ||
          !c.paths[g.id]?.some((path) => path.offer === g.vendorOffer))
        fail("Invalid vendor item source.");
      out.vendorOffer = g.vendorOffer;
      if (g.vendorUnit !== undefined) {
        const unit = Number(g.vendorUnit);
        if (!Number.isInteger(g.vendorUnit) || unit < 1 || unit > purchases[g.vendorOffer])
          fail("Invalid purchase number.");
        out.vendorUnit = unit;
      }
    }
    if (g.filledPreview === true && c.items[g.id]?.filledIcon)
      out.filledPreview = true;
    if (g.label !== undefined) {
      if (
        typeof g.label !== "string" ||
        g.label.length > itemLabelLimit ||
        /[\u0000-\u001f\u007f]/.test(g.label)
      )
        fail("Invalid item label.");
      if (g.label.trim()) out.label = g.label.trim();
    }
    if (g.contents !== undefined) {
      if (!Array.isArray(g.contents) || g.contents.length > 64)
        fail("Invalid container contents.");
      out.contents = g.contents.map((i) => parse(i, depth + 1));
    }
    if (g.attachments !== undefined)
      out.attachments = group(g.attachments, depth + 1);
    if (g.bootEmpty === true && c.items[g.id]?.bootSlot) out.bootEmpty = true;
    const sockets = c.items[g.id]?.visorSlots;
    if (sockets && out.contents) {
      const free = Object.keys(sockets).filter(
        (key) => !sockets[key] && !out.attachments?.[key],
      );
      out.contents = out.contents.flatMap((sub) => {
        if (
          !c.items[sub.id]?.visor ||
          sub.contents?.length ||
          sub.attachments ||
          sub.webbing
        )
          return [sub];
        while (free.length && sub.q > 0) {
          (out.attachments ||= {})[free.shift()!] = { ...sub, q: 1 };
          sub.q--;
        }
        return sub.q ? [sub] : [];
      });
    }
    if (g.webbing === null) out.webbing = null;
    else if (g.webbing !== undefined) {
      const webbing = parse(g.webbing, depth + 1, true);
      if (webbing.q !== 1) fail("Clothing holds one attached webbing.");
      if (!canAttachWebbing(c.items[g.id], c.items[webbing.id]))
        warnings.add("Webbing fit unverified: " + webbing.id + " on " + g.id);
      out.webbing = webbing;
    }
    if (c.items[g.id] && out.contents?.length) {
      const result = fit(c, out, out.contents, installed);
      if (result.state !== "ok") warnings.add(g.id + ": " + result.reason);
    }
    for (const [mount, sub] of Object.entries(out.attachments || {})) {
      if (mount === bootSocket && fitsBootSlot(c.items[g.id], c.items[sub.id]))
        continue;
      if (
        sockets &&
        Object.hasOwn(sockets, mount) &&
        !sockets[mount] &&
        c.items[sub.id]?.visor
      )
        continue;
      if (!fitsMount(c.items[g.id], mount, c.items[sub.id]))
        warnings.add("Attachment fit unverified: " + sub.id + " in " + mount);
    }
    return out;
  }
  function group(value: unknown, depth: number, keys?: object) {
    if (!record(value) || Object.keys(value).length > 32)
      fail("Invalid equipment group.");
    const out: Record<string, Gear> = {};
    for (const [oldKey, g] of Object.entries(value)) {
      if (!identifier(oldKey)) fail("Unknown slot: " + oldKey);
      let k =
        keys === slots && Object.hasOwn(previousSlots, oldKey)
          ? previousSlots[oldKey]
          : oldKey;
      if (keys && !Object.hasOwn(keys, k)) fail("Unknown slot: " + oldKey);
      if (oldKey === "primary" && keys === slots) {
        const item = record(g) && typeof g.id === "string" && c.items[g.id];
        if (
          item &&
          !item.flags.includes("suitstorage") &&
          item.flags.includes("back") &&
          !value.back
        )
          k = "back";
      }
      if (Object.hasOwn(out, k)) fail("Multiple items for slot: " + k);
      out[k] = parse(g, depth);
      if (out[k].q !== 1) fail("A slot holds one equipped item.");
    }
    return out;
  }
  if (v.unpacked !== undefined && !Array.isArray(v.unpacked))
    fail("Invalid unpacked inventory.");
  const unpacked = (v.unpacked || []).map((entry: unknown) => {
    const item = parse(entry, 0);
    if (!item.vendorOffer && !item.suppliedBy) fail("Missing vendor item source.");
    return item;
  });
  const equipment = group(v.slots, 0, slots),
    held = group(v.hands, 0, hands);
  for (const [k, g] of Object.entries(equipment)) {
    if (c.items[g.id] && !canEquip(c, equipment, k, g.id))
      warnings.add("Review " + slots[k][0] + " slot: " + g.id);
    const required = slotRequirement(k, equipment);
    if (required) warnings.add(slots[k][0] + ": " + required);
  }
  const worn = Object.values(equipment);
  if (
    worn.some((g) => c.items[g.id]?.blocksWebbing) &&
    worn.some((g) => wornWebbing(c, g))
  )
    warnings.add("One of the equipped garments blocks worn webbing.");
  if (!record(v.sources) || Object.keys(v.sources).length > 180)
    fail("Invalid source overrides.");
  const sources: Record<string, string> = {};
  for (const [key, val] of Object.entries(v.sources)) {
    if (!identifier(key) || typeof val !== "string" || val.length > 300)
      fail("Invalid acquisition path.");
    if (!c.paths[key]?.some((p) => p.offer === val))
      warnings.add("Unavailable source retained for " + key);
    sources[key] = val;
  }
  const pickupEdits: Record<string, PickupEdit> = {};
  if (v.pickupEdits !== undefined) {
    if (!record(v.pickupEdits) || Object.keys(v.pickupEdits).length > 180)
      fail("Invalid pickup edits.");
    for (const [id, edit] of Object.entries(v.pickupEdits)) {
      if (!identifier(id) || !record(edit)) fail("Invalid pickup edit.");
      if (edit.kind === "omit") {
        pickupEdits[id] = { kind: "omit" };
      } else if (
        edit.kind === "custom" &&
        typeof edit.note === "string" &&
        edit.note.length <= pickupNoteLimit
      ) {
        pickupEdits[id] = { kind: "custom", note: edit.note };
      } else {
        fail("Invalid pickup instructions.");
      }
      if (!Object.hasOwn(c.items, id))
        warnings.add("Pickup edit retained for missing item: " + id);
    }
  }
  return {
    build: {
      v: 1,
      name: v.name,
      revision: v.revision,
      role: v.role,
      slots: equipment,
      hands: held,
      sources,
      ...(Object.keys(purchases).length && { purchases }),
      ...(unpacked.length && { unpacked }),
      ...(Object.keys(pickupEdits).length && { pickupEdits }),
    },
    warnings: [...warnings],
  };
}
