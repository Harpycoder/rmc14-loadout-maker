import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

const tagged = ["mapping", "sequence", "scalar"].map(
  (kind) =>
    new yaml.Type("!type:", {
      kind,
      multi: true,
      construct(value, tag) {
        return { ...(value || {}), $type: tag.slice(6) };
      },
    }),
);
const schema = yaml.CORE_SCHEMA.extend(tagged);
export const readYaml = (file) =>
  yaml.load(readFileSync(file, "utf8"), { schema, filename: file });
export function readPrototypes(dir) {
  const kinds = new Map();
  function visit(folder) {
    for (const entry of readdirSync(folder, { withFileTypes: true }).sort(
      (a, b) => (a.name < b.name ? -1 : 1),
    )) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        visit(file);
        continue;
      }
      if (!/\.ya?ml$/i.test(file)) continue;
      for (const doc of yaml.loadAll(readFileSync(file, "utf8"), {
        schema,
        filename: file,
      })) {
        if (!Array.isArray(doc)) continue;
        for (const p of doc) {
          if (!p?.type || !p.id) continue;
          if (!kinds.has(p.type)) kinds.set(p.type, new Map());
          kinds.get(p.type).set(p.id, p);
        }
      }
    }
  }
  visit(dir);
  return kinds;
}
// Component registries compose by component type. Ordinary DataFields take
// the first supplied value, including sequences and nested whitelist objects.
export function resolver(raw, warn = () => {}) {
  const memo = new Map(),
    active = new Set();
  function resolve(id) {
    if (memo.has(id)) return memo.get(id);
    const p = raw.get(id);
    if (!p || active.has(id)) {
      warn("Missing or cyclic prototype: " + id);
      return null;
    }
    active.add(id);
    const parts = [
      p,
      ...[]
        .concat(p.parent || [])
        .map(resolve)
        .filter(Boolean),
    ];
    const result = { c: {} };
    for (const part of parts) {
      for (const [key, val] of Object.entries(part)) {
        if (
          !["c", "components", "abstract", "parent"].includes(key) &&
          !(key in result)
        )
          result[key] = val;
      }
      for (const c of part.components || Object.values(part.c || {})) {
        const data = (result.c[c.type] ||= {});
        for (const [key, val] of Object.entries(c))
          if (!(key in data)) data[key] = val;
      }
    }
    result.abstract = !!p.abstract;
    memo.set(id, result);
    active.delete(id);
    return result;
  }
  return resolve;
}
export function contents(entity, warn = () => {}, tables = new Map()) {
  const c = entity.c,
    edges = [];
  function add(id, n = 1, condition = "") {
    if (typeof id === "string" && Number.isSafeInteger(n) && n > 0)
      edges.push({ id, n, condition });
    else warn(entity.id + ": unsupported fill " + JSON.stringify({ id, n }));
  }
  for (const id of c.CMVendorBundle?.bundle || []) add(id);
  for (const id of c.IntegratedVisors?.visorsToAdd || []) add(id);
  for (const group of [c.StorageFill?.contents, c.EntityStorage?.spawn]) {
    for (const e of group || []) {
      if (typeof e === "string") {
        add(e);
        continue;
      }
      const conditions = Object.keys(e).filter(
        (k) => !["id", "amount"].includes(k),
      );
      if (!e.id) {
        warn(entity.id + ": unsupported fill " + JSON.stringify(e));
        continue;
      }
      add(
        e.id,
        e.amount ?? 1,
        conditions.length
          ? JSON.stringify(Object.fromEntries(conditions.map((k) => [k, e[k]])))
          : "",
      );
    }
  }
  const s = c.CMItemSlots;
  if (c.WebbingClothing?.startingWebbing)
    add(c.WebbingClothing.startingWebbing);
  // SharedCMInventorySystem only creates extra slots with both fields.
  if (s?.slot && s.count > 0) {
    if (s.startingItem) add(s.startingItem, s.count);
    else for (const id of (s.startingItems || []).slice(0, s.count)) add(id);
  }
  for (const slot of Object.values(c.ItemSlots?.slots || {}))
    if (slot.startingItem) add(slot.startingItem);
  for (const slot of Object.values(c.AttachableHolder?.slots || {}))
    if (slot.startingAttachable) add(slot.startingAttachable);
  for (const id of c.ContainerFill?.containers?.key_slots || []) add(id);
  for (const [squad, id] of Object.entries(c.CMVendorMapToSquad?.map || {}))
    add(id, 1, squad);
  if (c.CMVendorMapToSquad?.default)
    add(c.CMVendorMapToSquad.default, 1, "Default squad mapping");
  for (const [variant, id] of Object.entries(c.RMCArmorVariant?.types || {}))
    add(id, 1, "Armor variant: " + variant);
  function table(node, multiplier = 1, condition = "", parents = []) {
    if (!node || parents.length > 16) {
      warn(entity.id + ": unresolved entity table");
      return;
    }
    const rolls = node.rolls ?? 1,
      amount = node.amount ?? 1;
    function count(value) {
      if (Number.isSafeInteger(value)) return value;
      return value?.$type === "ConstantNumberSelector" ? value.value : null;
    }
    const n = count(rolls),
      q = count(amount);
    if (!n || !q) {
      warn(entity.id + ": unsupported selector quantity");
      return;
    }
    const why = [
      condition,
      node.prob < 1 ? "Chance " + node.prob : "",
      node.conditions ? "Conditional selector" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    if (node.tableId) {
      if (parents.includes(node.tableId) || !tables.has(node.tableId)) {
        warn(entity.id + ": missing or cyclic table " + node.tableId);
        return;
      }
      table(tables.get(node.tableId).table, multiplier * n, why, [
        ...parents,
        node.tableId,
      ]);
    } else if (node.id) add(node.id, multiplier * n * q, why);
    else if (["GroupSelector", "AllSelector"].includes(node.$type)) {
      for (const [index, child] of (node.children || []).entries()) {
        const branch =
          node.$type === "GroupSelector" ? "Random draw " + (index + 1) : "";
        table(
          child,
          multiplier * n,
          [why, branch].filter(Boolean).join(" · "),
          parents,
        );
      }
    } else
      warn(
        entity.id +
          ": unsupported selector " +
          (node.$type || JSON.stringify(node)),
      );
  }
  for (const node of Object.values(
    c.EntityTableContainerFill?.containers || {},
  ))
    table(node);
  if (c.RandomSpawner) {
    for (const id of c.RandomSpawner.prototypes || [])
      add(id, 1, "Random spawn");
    for (const id of c.RandomSpawner.rarePrototypes || [])
      add(id, 1, "Rare spawn");
  }
  return edges;
}
export function expand(root, get, warn = () => {}, tables = new Map()) {
  const out = [];
  function walk(id, chain, n, condition) {
    const e = get(id);
    if (!e || e.abstract || chain.includes(id) || chain.length > 12) {
      warn("Unavailable package reference: " + [...chain, id].join(" > "));
      return;
    }
    const next = [...chain, id];
    out.push({ id, chain: next, n, ...(condition && { condition }) });
    for (const edge of contents(e, warn, tables))
      walk(
        edge.id,
        next,
        n * edge.n,
        [condition, edge.condition].filter(Boolean).join(", "),
      );
  }
  walk(root, [], 1, "");
  return out;
}
