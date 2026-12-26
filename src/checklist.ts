import {
  childrenOf,
  type Catalog,
  type Build,
  type Gear,
  type Route,
  type Offer,
} from "./types";
export function routes(c: Catalog, b: Build, id: string) {
  // Explicit conversions verified against the pinned apparel and pistol prototypes.
  const substitutes: Record<
    string,
    { id: string; note: string; extra?: string }
  > = {
    CMBootsBlack: {
      id: "CMBootsBlackFilled",
      note: "remove the supplied knife",
    },
    JumpsuitMarine: {
      id: "RMCJumpsuitMarinePatch",
      note: "standard uniform with UNMC patch",
    },
    RMCWeaponPistolM77: {
      id: "RMCWeaponPistolM77Empty",
      note: "load the AP magazine listed separately",
      extra: "CMMagazinePistolM77AP",
    },
  };
  const replacement = substitutes[id];
  const alternatives = replacement
    ? (c.paths[replacement.id] || [])
        .filter((path) => {
          const o = c.offers[path.offer];
          return replacement.extra
            ? o.source === "ColMarTechGuns"
            : o.kind === "bundle" && o.takeAll;
        })
        .map((path) => ({
          ...path,
          substitute: { note: replacement.note, extra: replacement.extra },
        }))
    : [];
  return [...(c.paths[id] || []), ...alternatives].filter((path) => {
    const source = c.sources[c.offers[path.offer].source];
    return (
      !(source.kind === "lobby" || source.kind === "issued") ||
      source.jobs.includes(b.role)
    );
  });
}
export function pickupAccess(
  c: Catalog,
  b: Build,
  o: Offer,
): { kind: "self" | "help" | "check"; label: string } {
  const source = c.sources[o.source],
    role = c.roles[b.role],
    access = role.access || [];
  if (o.source === role.requisitions)
    return role.department === "Requisitions"
      ? { kind: "self", label: "Order through Requisitions" }
      : { kind: "help", label: "Ask Requisitions" };
  if (o.source === "AlmayerMap")
    return { kind: "check", label: "Confirm location and access" };
  const jobLists = [o.jobs, source.jobs].filter((list) => list?.length);
  const jobAllowed = jobLists.every((list) => list!.includes(b.role));
  const required = o.access || source.access;
  const accessAllowed =
    !required.length ||
    required.some((group) => group.every((key) => access.includes(key)));
  if (!jobAllowed || !accessAllowed) {
    const owners = Object.entries(c.roles).filter(
      ([id, r]) =>
        jobLists.every((list) => list!.includes(id)) &&
        (required.length
          ? required.some((group) =>
              group.every((key) => r.access?.includes(key)),
            )
          : r.vendors.includes(o.source) || jobLists.length),
    );
    return {
      kind: "help",
      label:
        source.handoff ||
        (owners.length === 1
          ? "Ask a " + owners[0][1].name
          : "Ask someone with access"),
    };
  }
  if (o.ranks?.length || o.holidays?.length || o.lobbyRequirements)
    return {
      kind: "check",
      label:
        source.kind === "lobby"
          ? "Check lobby requirements"
          : "Check round requirements",
    };
  return {
    kind: "self",
    label:
      source.kind === "lobby"
        ? "Choose in lobby"
        : source.kind === "issued"
          ? "Issued at spawn"
          : "Collect yourself",
  };
}
export type Line = {
  key: string;
  count: number;
  covers: Record<string, number>;
  conditional: boolean;
  notes?: Record<string, string>;
};
export type PickupInstruction = { id: string; count: number; note: string };

// The standard bicaridine bottle requires Medical 2 to open. A Rifleman
// can instead ask for loose pills, or choose a specific source in the editor.
function defaultInstruction(b: Build, id: string) {
  if (b.role === "CMRifleman" && id === "CMPillBicaridine")
    return "Ask Medical for loose bicaridine pills if available.";
}

export function checklist(c: Catalog, b: Build) {
  const needs: Record<string, number> = {};
  const manual: Record<string, number> = {};
  const lines = new Map<string, Line>();
  const warnings: string[] = [];
  for (const [key, count] of Object.entries(b.purchases || {})) {
    lines.set(key, { key, count, covers: {}, conditional: false });
  }

  // Reserve each purchased copy before matching untagged gear to kit contents.
  function collect(g: Gear, multiplier: number) {
    const q = g.q * multiplier;
    needs[g.id] = (needs[g.id] || 0) + q;
    const line = g.vendorOffer && lines.get(g.vendorOffer);
    const counts = line ? line.covers : manual;
    counts[g.id] = (counts[g.id] || 0) + q;
    for (const child of childrenOf(g)) collect(child, q);
  }
  const roots = [...Object.values(b.slots), ...Object.values(b.hands), ...(b.unpacked || [])];
  for (const g of roots) collect(g, 1);

  // Factory contents and starting gear from a partially unpacked kit may
  // lack individual tags. Only use the remaining guaranteed supply.
  for (const id of Object.keys(manual)) {
    for (const line of lines.values()) {
      const supplied = (c.paths[id] || []).filter((p) =>
        p.offer === line.key && !p.condition && p.chain.length > 1,
      ).reduce((sum, p) => sum + p.n, 0);
      const covered = line.covers[id] || 0;
      const available = supplied * line.count - covered;
      if (available <= 0) continue;
      const used = Math.min(manual[id], available);
      line.covers[id] = covered + used;
      manual[id] -= used;
      if (!manual[id]) {
        delete manual[id];
        break;
      }
    }
  }
  const left = Object.fromEntries(
    Object.entries(manual).filter(([id]) => !b.pickupEdits?.[id]),
  );
  const filledDepth = new Map<string, number>();
  // Collect containers before separately sourcing the contents they already supply.
  function findFilled(g: Gear, depth: number, attached = false) {
    const item = c.items[g.id];
    const storage = attached ? item?.attachedStorage : item?.storage;
    if (storage?.suppliedContents?.some(({ id }) =>
      g.contents?.some((child) => child.id === id),
    )) {
      filledDepth.set(g.id, Math.min(depth, filledDepth.get(g.id) ?? Infinity));
    }
    for (const child of childrenOf(g)) findFilled(child, depth + 1, child === g.webbing);
  }
  for (const g of roots) findFilled(g, 0);
  const candidates = Object.fromEntries(
    Object.keys(needs).map((id) => [id, routes(c, b, id)]),
  );
  const explicitRoute = (id: string) =>
    candidates[id].find((p) => p.offer === b.sources[id]);
  function handoff(id: string) {
    const note = defaultInstruction(b, id);
    return note && !explicitRoute(id) ? note : undefined;
  }
  function supply(id: string, key: string, conditional: boolean) {
    const matches = candidates[id].filter((p) => p.offer === key);
    return (
      matches.filter((p) => !p.condition).reduce((n, p) => n + p.n, 0) ||
      (conditional ? Math.max(0, ...matches.map((p) => p.n)) : 0)
    );
  }
  function buy(id: string, p: Route) {
    const key = p.offer,
      conditional = !!p.condition,
      q = c.offers[key].takeAll
        ? 1
        : Math.ceil(left[id] / supply(id, key, conditional));
    const line = lines.get(key) || {
      key,
      count: 0,
      covers: {},
      conditional: false,
    };
    line.count += q;
    line.conditional ||= conditional;
    lines.set(key, line);
    const claimed: Record<string, number> = {};
    const extras: Record<string, number> = {};
    const fallback = (item: string) =>
      !candidates[item].some(
        (route) => route.offer === key && !route.substitute,
      );
    for (const other of Object.keys(left).sort(
      (a, d) => Number(fallback(a)) - Number(fallback(d)),
    )) {
      if (
        b.sources[other] &&
        b.sources[other] !== key &&
        candidates[other].some((p) => p.offer === b.sources[other])
      )
        continue;
      const exact = candidates[other].filter(
        (route) => route.offer === key && !route.condition && !route.substitute,
      );
      const chosen =
        exact[0] ||
        candidates[other].find(
          (route) => route.offer === key && !route.condition,
        ) ||
        (other === id && conditional ? p : undefined);
      if (!chosen) continue;
      if (handoff(other) && chosen.chain.includes("CMPillCanisterBicaridine"))
        continue;
      const physical = chosen.chain.at(-1)!;
      const perUnit = exact.length
        ? exact.reduce((sum, route) => sum + route.n, 0)
        : chosen.n;
      const supplyAvailable = q * perUnit - (claimed[physical] || 0);
      const n = Math.min(left[other], Math.max(0, supplyAvailable));
      if (n) {
        claimed[physical] = (claimed[physical] || 0) + n;
        left[other] -= n;
        line.covers[other] = (line.covers[other] || 0) + n;
        if (chosen.substitute) {
          (line.notes ||= {})[other] = chosen.substitute.note;
          const extra = chosen.substitute.extra;
          if (extra) extras[extra] = (extras[extra] || 0) + n;
        }
      }
    }
    for (const [extra, n] of Object.entries(extras)) {
      if (!b.pickupEdits?.[extra]) left[extra] = (left[extra] || 0) + n;
      manual[extra] = (manual[extra] || 0) + n;
      needs[extra] = (needs[extra] || 0) + n;
      candidates[extra] ||= routes(c, b, extra);
    }
  }
  // Explicit routes reserve their own demand. Prefer a source that covers
  // several distinct selections, then a direct vendor listing.
  for (const id of Object.keys(needs)) {
    const p = explicitRoute(id);
    if (p && left[id]) buy(id, p);
  }
  function score(p: Route) {
    const o = c.offers[p.offer],
      role = c.roles[b.role];
    const overlap = Object.keys(left).filter(
      (k) => left[k] > 0 && !handoff(k) && supply(k, p.offer, false),
    ).length;
    const access = pickupAccess(c, b, o).kind;
    return (
      (access === "help" ? 2000 : access === "check" ? 1600 : 0) +
      (c.sources[o.source].kind === "issued" && p.chain.length === 1
        ? -100
        : 0) +
      (p.condition ? 5000 : 0) +
      (o.takeAll && o.kind === "bundle" && !o.points && !p.condition
        ? -25
        : 0) +
      (o.source === role.requisitions ? 10 : 0) -
      (overlap > 1 ? overlap * 15 : 0) +
      (p.chain.length - 1) * 3 +
      (role.vendors.includes(o.source)
        ? role.vendors.indexOf(o.source)
        : o.source === role.requisitions ||
            c.sources[o.source].kind === "issued"
          ? 0
          : c.sources[o.source].kind === "lobby"
            ? 75
            : 30)
    );
  }
  while (true) {
    let best: { id: string; p: Route; s: number; depth: number } | undefined;
    for (const [id, n] of Object.entries(left)) {
      if (!n || handoff(id)) continue;
      if (!candidates[id].length) {
        warnings.push("No known pickup source for " + id);
        left[id] = 0;
        continue;
      }
      const explicit = explicitRoute(id);
      const available = candidates[id].filter(
        (p) => !c.offers[p.offer].takeAll || !lines.has(p.offer),
      );
      for (const p of explicit
        ? [explicit]
        : available.length
          ? available
          : candidates[id]) {
        const s = score(p);
        const depth = p.condition ? Infinity : filledDepth.get(id) ?? Infinity;
        if (!best || depth < best.depth || (depth === best.depth && s < best.s))
          best = { id, p, s, depth };
      }
    }
    if (!best) break;
    buy(best.id, best.p);
  }
  const choices: Record<string, { used: number; limit: number }> = {},
    points: Record<string, number> = {};
  let credits = 0;
  for (const l of lines.values()) {
    const o = c.offers[l.key],
      currency = c.sources[o.source].currency;
    const access = pickupAccess(c, b, o);
    if (
      access.kind !== "help" &&
      currency &&
      Object.hasOwn(c.roles[b.role].points, currency)
    )
      points[currency] = (points[currency] || 0) + (o.points || 0) * l.count;
    credits += (o.cost || 0) * l.count;
    const limits = {
      ...o.choices,
      ...(o.takeOne && { [o.takeOne]: 1 }),
      ...(o.takeAll && { [o.takeAll + "/" + o.root]: 1 }),
      ...(o.loadout && {
        ["Lobby · " + o.section]: o.choiceLimit ?? 1,
        ["Lobby · " + o.loadout]: 1,
      }),
    };
    for (const [id, limit] of Object.entries(limits)) {
      const value = (choices[id] ||= { used: 0, limit });
      value.used += l.count;
    }
    if (l.conditional)
      warnings.push("Conditional contents: " + c.items[o.root].name);
  }
  for (const [k, v] of Object.entries(choices))
    if (v.used > v.limit)
      warnings.push(
        k + " choice limit exceeded (" + v.used + "/" + v.limit + ")",
      );
  for (const [k, n] of Object.entries(points))
    if (n > (c.roles[b.role].points[k] || 0))
      warnings.push(
        k === "Lobby"
          ? "Lobby point allowance exceeded"
          : "Vendor point allowance exceeded",
      );
  const instructions: PickupInstruction[] = [];
  for (const [id, count] of Object.entries(manual)) {
    const edit = b.pickupEdits?.[id];
    if (edit?.kind === "custom") {
      instructions.push({ id, count, note: edit.note.trim() });
    } else if (!edit && left[id] > 0) {
      const note = handoff(id);
      if (note) instructions.push({ id, count: left[id], note });
    }
  }
  return {
    lines: [...lines.values()],
    instructions,
    warnings,
    choices,
    points,
    credits,
    needs,
    manual,
  };
}
