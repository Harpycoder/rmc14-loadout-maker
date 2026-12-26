import fs from "node:fs";
import { copyHudSlots } from "./hud.mjs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { PIN, roles, specialist, vendorLocations } from "./scope.mjs";
import { readYaml, readPrototypes, resolver, contents, expand } from "./prototypes.mjs";
import { sprites } from "./sprites.mjs";
const args = process.argv.slice(2),
  arg = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
let root = arg("--checkout"),
  revision = arg("--revision");
const repo = "https://github.com/RMC-14/RMC-14";
let archiveDir;
if (root) {
  root = path.resolve(root);
  if (fs.existsSync(path.join(root, ".git"))) {
    const git = (...args) =>
      execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
    const head = git("rev-parse", "HEAD");
    if (revision && revision !== head)
      throw Error("Checkout does not match requested revision");
    if (
      git(
        "status",
        "--porcelain",
        "--",
        "Resources/Prototypes",
        "Resources/Textures",
        "Resources/Locale/en-US/_RMC14/medical/medicine.ftl",
        "Resources/Maps/_RMC14/almayer.yml",
      )
    )
      throw Error("Catalog inputs contain local changes");
    revision = head;
  } else if (!revision)
    throw Error("An extracted archive requires its full --revision");
} else {
  revision ||= PIN;
  if (!/^[a-f0-9]{40}$/.test(revision)) throw Error("Pin a full commit SHA");
  root = fs.mkdtempSync(path.join(os.tmpdir(), "rmc-prototypes-"));
  archiveDir = root;
  const archive = path.join(root, "source.tar.gz");
  execFileSync(
    "curl",
    [
      "--fail",
      "--location",
      "--retry",
      "2",
      "https://codeload.github.com/RMC-14/RMC-14/tar.gz/" + revision,
      "-o",
      archive,
    ],
    { stdio: "inherit" },
  );
  execFileSync(
    "tar",
    ["-xzf", archive, "-C", root, "--strip-components", "1"],
    { stdio: "inherit" },
  );
  fs.unlinkSync(archive);
}
if (!/^[a-f0-9]{40}$/.test(revision))
  throw Error("Expected a full catalog SHA");
const out = path.resolve("public/data");
fs.mkdirSync(path.join(out, "sprites"), { recursive: true });
const messages = new Set(),
  warn = (m) => messages.add(m);
const raw = readPrototypes(path.join(root, "Resources/Prototypes")),
  get = resolver(raw.get("entity"), warn);
const { icon, medicalIcon, shellStorageIcons, storageIcons, vendorIcon, credits, frames, mounted, stateFrame } =
  sprites(
    path.join(root, "Resources/Textures"),
    out,
    revision,
    warn,
    raw.get("reagent"),
  );
const labelFile = path.join(
  root,
  "Resources/Locale/en-US/_RMC14/medical/medicine.ftl",
);
const medicalLabels = new Map();
if (fs.existsSync(labelFile)) {
  for (const [, key, value] of fs
    .readFileSync(labelFile, "utf8")
    .matchAll(
      /^(rmc-[\w-]+-container-label-text)\s*=\s*([^{}\r\n]{1,8})\s*$/gm,
    ))
    medicalLabels.set(key, value.trim());
} else warn("Medicine sprite labels unavailable: missing medical/medicine.ftl");
const sources = {},
  offers = {},
  paths = {},
  items = {},
  roleInfo = structuredClone(roles);
const sizes = Object.fromEntries(
  [...raw.get("itemSize")].map(([id, v]) => [
    id,
    { weight: v.weight, shape: v.defaultShape },
  ]),
);
const resolveJob = resolver(raw.get("job"), warn);
const accessGroups = raw.get("accessGroup");
function accessOf(group, seen) {
  if (seen.has(group)) return [];
  seen.add(group);
  const prototype = accessGroups.get(group);
  return [
    ...(prototype?.tags || []),
    ...[].concat(prototype?.parent || []).flatMap((id) => accessOf(id, seen)),
  ];
}
for (const [id, role] of Object.entries(roleInfo)) {
  const job = resolveJob(id);
  const user = (job.special || [])
    .flatMap((s) => s.components || [])
    .find((c) => c.type === "CMVendorUser");
  Object.assign(role, {
    points: { Standard: user?.points || 0, ...user?.extraPoints },
    access: [
      ...new Set([
        ...(job.access || []),
        ...(job.accessGroups || []).flatMap((group) =>
          accessOf(group, new Set()),
        ),
      ]),
    ],
    startingGear: job.startingGear,
  });
}
function offer(source, section, root, terms, provided = [root]) {
  const rows = provided.flatMap((id) =>
    expand(id, get, warn, raw.get("entityTable")),
  );
  if (!rows.length) return;
  const id = [
    source,
    section,
    root,
    ...(terms.box ? [terms.box] : []),
    ...(terms.loadout ? [terms.loadout] : []),
  ].join("/");
  if (offers[id]) {
    warn("Duplicate listing " + id);
    return;
  }
  const e = get(root);
  const kind =
    source === "CMCargoCatalog"
      ? "crate"
      : e.c.CMVendorBundle
        ? "bundle"
        : rows.length > 1
          ? "package"
          : "direct";
  offers[id] = { source, section, root, kind, ...terms };
  for (const row of rows) {
    row.n *= terms.spawn || 1;
    const list = (paths[row.id] ||= []);
    const existing = list.find(
      (p) =>
        p.offer === id &&
        p.condition === row.condition &&
        p.chain.join("/") === row.chain.join("/"),
    );
    if (existing) existing.n += row.n;
    else
      list.push({
        offer: id,
        n: row.n,
        chain: row.chain,
        ...(row.condition && { condition: row.condition }),
      });
  }
}
const map = readYaml(path.join(root, "Resources/Maps/_RMC14/almayer.yml"));
const placed = new Map(
  map.entities
    .filter((group) => group.proto)
    .map((group) => [group.proto, group.entities]),
);
const directVendors = [
  ...new Set(Object.values(roles).flatMap((r) => r.vendors)),
];
const mapVendors = [...placed.keys()].filter(
  (id) => get(id)?.c.CMAutomatedVendor || get(id)?.c.VendingMachine,
);
for (const id of new Set([...directVendors, specialist, ...mapVendors])) {
  const e = get(id),
    v = e.c.CMAutomatedVendor;
  sources[id] = {
    name: e.name,
    access: e.c.AccessReader?.access || (v?.access || []).map((a) => [a]),
    jobs: v?.jobs || [],
    currency: v ? v.pointsType || "Standard" : undefined,
    icon: vendorIcon(e),
    location:
      vendorLocations[id] ||
      (/^ColMarTechCargo/.test(id) ? "Requisitions" : undefined),
    ...(id === "ColMarTechSLGear" && { handoff: "Ask your Squad Leader" }),
    ...(/^ColMarTechCargo/.test(id) && { handoff: "Ask Requisitions" }),
  };
  if (e.c.VendingMachine && !v) {
    const pack = e.c.VendingMachine.pack,
      inventory = raw.get("vendingMachineInventory")?.get(pack);
    if (!inventory) warn(id + ": unresolved vending inventory " + pack);
    for (const [root, stock] of Object.entries(
      inventory?.startingInventory || {},
    ))
      offer(id, "Inventory", root, { stock });
    if (inventory?.emaggedInventory || inventory?.contrabandInventory)
      warn(id + ": special vending inventories excluded");
  }
  for (const s of v?.sections || [])
    for (const entry of s.entries) {
      offer(id, s.name, entry.id, {
        points: entry.points || 0,
        stock: entry.amount,
        choices: s.choices,
        takeOne: s.takeOne,
        takeAll: s.takeAll,
        jobs: s.jobs,
        ranks: s.ranks,
        holidays: s.holidays,
        spawn: entry.spawn,
        sharedLimit: s.sharedSpecLimit,
        linked: entry.linkedEntries,
        box: entry.box,
        boxAmount: entry.boxAmount,
        boxSlots: entry.boxSlots,
        label: entry.name,
      });
    }
}
const cargo = "CMCargoCatalog";
const consoleId = [...placed.keys()].find(
  (id) => get(id)?.c.RequisitionsComputer,
);
sources[cargo] = {
  name: "Requisitions",
  access: [],
  jobs: [],
  location: "Requisitions counter",
  icon: consoleId ? icon(get(consoleId)) : undefined,
};
for (const s of get(cargo).c.RequisitionsComputer.categories)
  for (const entry of s.entries)
    offer(cargo, s.name, entry.crate, { cost: entry.cost });
const mapSource = "AlmayerMap";
sources[mapSource] = {
  name: "Almayer map placements",
  access: [],
  jobs: [],
  handoff: "Confirm location and access",
};
for (const [id, instances] of placed) {
  const e = get(id);
  if (!e || mapVendors.includes(id)) continue;
  if (
    e.c.Item ||
    e.c.StorageFill ||
    e.c.EntityTableContainerFill ||
    e.c.EntityStorage?.spawn
  )
    offer(mapSource, e.c.Item ? "Placed equipment" : "Placed containers", id, {
      stock: instances.length,
      access: e.c.AccessReader?.access,
    });
}
const webbingComponents = (c) =>
  Object.fromEntries(
    (c.Webbing?.components || []).map((component) => [
      component.type,
      component,
    ]),
  );
const storageRules = (c) => [
  c.Storage?.whitelist,
  c.Storage?.blacklist,
  c.IgnoreContentsSize?.items,
  ...(c.StorageStoreSkillRequired?.entries || []).map((e) => e.whitelist),
  ...(c.LimitedStorage?.limits || []).flatMap((l) => [
    l.whitelist,
    l.blacklist,
  ]),
];
const afterFillRules = (c) => {
  const rule = c.RemoveOnlyStorage;
  if (!rule) return undefined;
  // RMCStorageSystem replaces the whitelist and retains the storage blacklist
  // unless RemoveOnlyStorage supplies its own.
  return {
    white: rule.whitelist === undefined ? {} : rule.whitelist,
    black: rule.blacklist ?? c.Storage?.blacklist ?? undefined,
  };
};
const supportedRule = (w) =>
  Object.keys(w || {}).every((k) =>
    ["tags", "components", "sizes", "requireAll"].includes(k),
  );
for (const [id, role] of Object.entries(roleInfo)) {
  const lobby = raw.get("roleLoadout")?.get("Job" + id);
  if (!lobby) continue;
  role.points.Lobby = lobby.points || 0;
  const source = id + "Lobby";
  sources[source] = {
    name: "Lobby loadout",
    access: [],
    jobs: [id],
    currency: "Lobby",
    location: "Character setup",
    kind: "lobby",
  };
  for (const groupId of lobby.groups || []) {
    const group = raw.get("loadoutGroup")?.get(groupId);
    for (const loadout of group?.loadouts || []) {
      const choice = raw.get("loadout")?.get(loadout);
      if (!choice) continue;
      const provided = [
        ...Object.values(choice.equipment || {}),
        ...Object.values(choice.storage || {}).flat(),
      ].filter((id) => typeof id === "string" && get(id) && !get(id).abstract);
      if (!provided.length) continue;
      offer(
        source,
        groupId,
        provided[0],
        {
          points: choice.cost || 0,
          loadout,
          choiceLimit: group.maxLimit ?? 1,
          lobbyRequirements: (choice.effects || []).length > 0,
        },
        provided,
      );
    }
  }
}
const componentTests = new Set();
for (const id of Object.keys(paths)) {
  const c = get(id).c;
  for (const w of [
    ...storageRules(c),
    ...storageRules(webbingComponents(c)),
    ...Object.values(afterFillRules(c) ?? {}),
    ...Object.values(afterFillRules(webbingComponents(c)) ?? {}),
    c.WebbingClothing?.whitelist,
    c.AllowSuitStorage?.whitelist,
    c.ItemSlots?.slots?.item?.whitelist,
    c.ItemSlots?.slots?.item?.blacklist,
  ])
    for (const key of w?.components || []) componentTests.add(key);
}
for (const [id, role] of Object.entries(roleInfo)) {
  const starting = raw.get("startingGear")?.get(role.startingGear);
  role.spawn = {
    equipment: starting?.equipment || {},
    inhand: starting?.inhand || [],
  };
  const source = id + "IssuedGear";
  sources[source] = {
    name: role.name + " issued gear",
    access: [],
    jobs: [id],
    kind: "issued",
  };
  for (const root of new Set([
    ...Object.values(role.spawn.equipment),
    ...role.spawn.inhand,
  ]))
    offer(source, "Issued at spawn", root, {});
}
function headsetMounts(c, id) {
  if (!c.Headset || !c.EncryptionKeyHolder) return {};
  const capacity = c.EncryptionKeyHolder.keySlots;
  if (!Number.isInteger(capacity) || capacity < 0 || capacity > 32) {
    warn(id + ": unverified headset key capacity");
    return {};
  }
  const keys = c.ContainerFill?.containers?.key_slots || [];
  return Object.fromEntries(
    Array.from({ length: capacity }, (_, i) => [
      "comms-key-" + (i + 1),
      { tags: [], radioKey: true, starting: keys[i] },
    ]),
  );
}
function storageData(c, size, id) {
  const storage = c.Storage;
  if (!storage) return undefined;
  let suppliedContents;
  if (
    c.StorageFill?.contents?.length &&
    !c.EntityTableContainerFill?.containers?.storagebase &&
    !c.ContainerFill?.containers?.storagebase
  ) {
    let unresolved = false;
    const entries = contents({ id, c: { StorageFill: c.StorageFill } }, () => {
      unresolved = true;
    });
    const counts = new Map();
    for (const { id: child, n, condition } of entries) {
      const prototype = get(child);
      if (
        condition ||
        !paths[child] ||
        !prototype?.c.Item ||
        prototype.abstract
      )
        unresolved = true;
      counts.set(child, (counts.get(child) || 0) + n);
    }
    if (
      !unresolved &&
      counts.size <= 64 &&
      [...counts.values()].every((n) => n <= 99)
    )
      suppliedContents = Array.from(counts, ([id, q]) => ({ id, q }));
  }
  const fitWarnings = [];
  for (const w of storageRules(c))
    for (const k of Object.keys(w || {}))
      if (!["tags", "components", "sizes", "requireAll"].includes(k))
        fitWarnings.push("Whitelist " + k);
  for (const k of [
    "StorageFill",
    "EntityTableContainerFill",
    "RMCStorageLimit",
    "StorageItemSizeOverride",
    "Stack",
    "RMCIdLockableStorage",
  ])
    if (c[k]) fitWarnings.push(k);
  if (c.StorageStoreSkillRequired)
    warn(id + ": skill-dependent storage entries require an in-game check");
  if (!storage.grid?.length) fitWarnings.push("Missing grid");
  if (fitWarnings.length)
    warn(id + ": storage fit unverified (" + fitWarnings.join(", ") + ")");
  const afterFill = afterFillRules(c);
  const unsupported = afterFill && (!supportedRule(afterFill.white) || !supportedRule(afterFill.black));
  if (unsupported) warn(id + ": unsupported post-fill storage filter");
  return {
    grid: storage.grid || [],
    suppliedContents,
    afterFill: unsupported ? { white: null, unsupported: true } : afterFill,
    max:
      storage.maxItemSize ||
      Object.keys(sizes)
        .filter((k) => sizes[k].weight < sizes[size]?.weight)
        .sort((a, b) => sizes[b].weight - sizes[a].weight)[0] ||
      "Tiny",
    white: supportedRule(storage.whitelist) ? storage.whitelist : undefined,
    black: supportedRule(storage.blacklist) ? storage.blacklist : undefined,
    ignore: supportedRule(c.IgnoreContentsSize?.items)
      ? c.IgnoreContentsSize?.items
      : undefined,
    skillRules: c.StorageStoreSkillRequired?.entries?.map((e) => e.whitelist),
    limits: c.LimitedStorage?.limits
      ?.filter((l) => supportedRule(l.whitelist) && supportedRule(l.blacklist))
      .map((l) => ({
        white: l.whitelist,
        black: l.blacklist,
        count: l.count ?? 1,
      })),
    fixed: c.FixedItemSizeStorage && (c.FixedItemSizeStorage.size || "2,2"),
    warnings: fitWarnings,
  };
}
const pickupRoots = new Set(Object.values(offers).map((offer) => offer.root));
const mountKeys = [
  ...new Set(
    Object.keys(paths).flatMap((id) =>
      Object.keys(get(id).c.AttachableHolderVisuals?.offsets || {}),
    ),
  ),
];
function vector(value) {
  const v = String(value || "0,0")
    .split(",")
    .map(Number);
  return v.length === 2 && v.every(Number.isFinite) ? v : [0, 0];
}
for (const id of Object.keys(paths).sort()) {
  const e = get(id),
    c = e.c,
    size = c.Item?.size || "Small";
  const selectable = !!c.Item;
  const host =
    c.WebbingClothing && !c.Storage && c.Item ? c.WebbingClothing : undefined;
  const installed = c.Webbing && webbingComponents(c);
  if (host && !supportedRule(host.whitelist))
    warn(id + ": unsupported webbing whitelist fields");
  if (installed && !installed.Storage)
    warn(id + ": webbing has no installed storage grid");
  const attachedStorage =
    installed &&
    storageData(
      {
        ...installed,
        StorageFill: c.StorageFill || installed.StorageFill,
        EntityTableContainerFill:
          c.EntityTableContainerFill || installed.EntityTableContainerFill,
      },
      size,
      id + " (attached)",
    );
  const flags = [].concat(c.Clothing?.slots || []).flatMap((x) =>
    String(x)
      .toLowerCase()
      .split(/[,| ]+/),
  );
  const storageArt = selectable ? storageIcons(e) : undefined;
  const image = storageArt?.icon ?? (selectable || pickupRoots.has(id) ? icon(e) : undefined);
  const boot = flags.includes("feet") ? c.ItemSlots?.slots?.item : undefined;
  const clothingLayer =
    host &&
    c.Sprite?.layers?.some((l) =>
      l.map?.some((m) => m.startsWith("enum.WebbingVisualLayers.")),
    );
  const playerSprite = c.Webbing?.playerSprite;
  const filledBoot = c.Sprite?.layers?.find((l) =>
    l.map?.includes("enum.CMItemSlotsLayers.Fill"),
  );
  const rendered = {};
  if (selectable && c.AttachableVisuals) {
    const [x, y] = vector(c.AttachableVisuals.offset);
    for (const key of c.AttachableVisuals.includeSlotName
      ? mountKeys
      : ["default"]) {
      const frame = mounted(e, key);
      if (frame)
        rendered[key] = { ...frame, x: frame.x + x * 32, y: frame.y - y * 32 };
    }
  }
  items[id] = {
    name: e.name || id,
    icon: image,
    openStorageIcon: storageArt?.openIcon,
    shellStorageIcons: [
      "RMCPouchShotgun",
      "RMCPouchShotgunLarge",
      "RMCM276ShotgunShellLoadingRig",
    ].includes(id) ? shellStorageIcons(e) : undefined,
    filledIcon:
      selectable && c.RMCSmartRefillTank ? medicalIcon(e, true) : undefined,
    defaultLabel: medicalLabels.get(c.IconLabel?.labelTextLocId),
    gunFrame: c.Gun && image ? frames[image] : undefined,
    clothingFrame: (clothingLayer || boot) && image ? frames[image] : undefined,
    webbingLayer: c.Webbing
      ? stateFrame(
          playerSprite?.sprite || c.Sprite?.sprite,
          playerSprite?.state || "equipped",
        )
      : undefined,
    bootLayer:
      boot && filledBoot
        ? stateFrame(filledBoot.sprite || c.Sprite?.sprite, filledBoot.state)
        : undefined,
    bootSlot: boot && {
      white: boot.whitelist,
      black: boot.blacklist,
      starting: boot.startingItem,
    },
    mounted: Object.keys(rendered).length ? rendered : undefined,
    mountOffsets:
      c.AttachableHolderVisuals &&
      Object.fromEntries(
        Object.entries(c.AttachableHolderVisuals.offsets || {}).map(
          ([key, offset]) => [key, vector(offset)],
        ),
      ),
    visor: !!(c.Visor && c.Item && !c.UnremovableVisor) || undefined,
    visorSlots:
      c.CycleableVisor?.containers &&
      Object.fromEntries(
        c.CycleableVisor.containers.map((key, index) => [
          key,
          c.IntegratedVisors?.visorsToAdd?.[index] || null,
        ]),
      ),
    selectable,
    flags,
    gun: !!c.Gun || undefined,
    suitStorage: c.AllowSuitStorage && { white: c.AllowSuitStorage.whitelist },
    size,
    shape: c.Item?.shape,
    tags: c.Tag?.tags || [],
    components: [...componentTests].filter((k) => c[k]),
    storage: storageData(c, size, id),
    attachedStorage: c.Storage ? attachedStorage : undefined,
    webbingHost: host && {
      white: host.whitelist,
      starting: host.startingWebbing,
      unsupported: !supportedRule(host.whitelist) || undefined,
    },
    blocksWebbing: !!c.ClothingBlockWebbing || undefined,
    radioKey: !!c.EncryptionKey || undefined,
    mounts: (c.AttachableHolder?.slots ||
      (c.Headset && c.EncryptionKeyHolder)) && {
      ...headsetMounts(c, id),
      ...Object.fromEntries(
        Object.entries(c.AttachableHolder?.slots || {})
          .filter(([, s]) => s.whitelist?.tags)
          .map(([k, s]) => [
            k,
            { tags: s.whitelist.tags, starting: s.startingAttachable, locked: s.locked || undefined },
          ]),
      ),
    },
    ammo: c.ItemSlots?.slots?.gun_magazine?.whitelist?.tags,
  };
}
// Use the vendor mapper's ID so the same build works in any assigned squad.
for (const [id, item] of Object.entries(items)) {
  const mapping = get(id).c.CMVendorMapToSquad?.map;
  const variants = Object.values(mapping || {});
  if (
    !variants.length ||
    !variants.every(
      (variant) =>
        get(variant)?.c.Headset &&
        get(variant)?.c.Clothing?.slots?.includes("ears"),
    )
  )
    continue;
  Object.assign(item, {
    name: "Squad headset",
    icon: items.CMHeadset?.icon,
    selectable: true,
    flags: ["ears"],
    squadHeadset: true,
  });
}
const sameName = new Map();
for (const [id, item] of Object.entries(items)) {
  if (!item.selectable) continue;
  const key = item.name.toLowerCase();
  const peers = sameName.get(key) || [];
  peers.push(id);
  sameName.set(key, peers);
}
for (const peers of sameName.values())
  if (peers.length > 1) {
    for (const id of peers) {
      const prototype = raw.get("entity").get(id);
      const ammo = get(id).c.RevolverAmmoProvider;
      const suffix = prototype.suffix || (ammo?.proto && "Standard load");
      if (suffix) items[id].variant = suffix;
    }
  }
function save(file, data) {
  fs.writeFileSync(path.join(out, file), JSON.stringify(data) + "\n");
}
save("catalog.json", {
  revision,
  repo,
  roles: roleInfo,
  sources,
  sizes,
  items,
  offers,
  paths,
});
save("credits.json", {
  ...credits,
  ...copyHudSlots(path.join(root, "Resources/Textures"), out, revision),
});
save("diagnostics.json", [...messages].sort());
fs.copyFileSync(
  path.join(root, "LICENSE.TXT"),
  path.join(out, "upstream-license.txt"),
);
fs.copyFileSync(
  path.join(root, "LICENSE-UPSTREAM.TXT"),
  path.join(out, "upstream-base-license.txt"),
);
for (const file of fs.readdirSync(path.join(out, "sprites")))
  if (!credits["sprites/" + file] && /^[a-f0-9]{16}\.png$/.test(file))
    fs.unlinkSync(path.join(out, "sprites", file));
console.log(
  revision,
  Object.keys(items).length + " items,",
  Object.keys(offers).length + " listings,",
  Object.keys(credits).length + " sprites,",
  messages.size + " diagnostics",
);
if (
  archiveDir &&
  path.dirname(archiveDir) === os.tmpdir() &&
  path.basename(archiveDir).startsWith("rmc-prototypes-")
)
  fs.rmSync(archiveDir, { recursive: true });
