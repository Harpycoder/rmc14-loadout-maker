import { riflemanFixture } from "./rifleman-fixture.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolver, expand } from "../scripts/prototypes.mjs";
import { PIN } from "../scripts/scope.mjs";
import {
  emptyBuild,
  issuedBuild,
  gear,
  gearIcon,
  fitsMount,
  itemName,
  gunAttachments,
  gunLayers,
  equipmentLayers,
  bootItem,
  bootSocket,
  loadoutLocations,
  type Catalog,
  type Credit,
} from "../src/types";
import { canEquip } from "../src/inventory";
import { detachMount, undoPurchase } from "../src/vendorInventory";
import { prepBuild } from "../src/presets";
import { decode, encode } from "../src/share";
import { checklist, pickupAccess, routes } from "../src/checklist";
import {
  canAttachWebbing,
  fit,
  footprintEdges,
  manualPackingBlock,
  planSuppliedFill,
} from "../src/packing";

test("the screwdriver uses two backpack cells and one full toolbelt slot", () => {
  const screwdriver = gear("CMScrewdriver");
  const backpack = fit(c, gear("CMBackpackMarine"), [screwdriver]);
  assert.deepEqual(backpack.placements[0].cells, [
    [0, 0],
    [0, 1],
  ]);
  assert.equal(backpack.used, 2);
  const combatBelt = fit(c, gear("CMBeltUtilityCombat"), [
    screwdriver,
    gear("CMWeaponPistolM1984Empty", 2),
  ]);
  assert.equal(combatBelt.placements.length, 2);
  assert.equal(combatBelt.missing, 1);
  assert.match(combatBelt.reason, /Container limit reached/);
  const belt = fit(c, gear("CMBeltUtility"), [{ ...screwdriver, q: 2 }]);
  assert.deepEqual(
    belt.placements.map((p) => p.cells),
    [
      [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ],
      [
        [2, 0],
        [3, 0],
        [2, 1],
        [3, 1],
      ],
    ],
  );
  assert.equal(belt.total, 40);
  assert.equal(
    fit(c, gear("CMBeltUtility"), [{ ...screwdriver, q: 11 }]).state,
    "no",
  );
  assert.equal(
    fit(c, gear("CMBeltUtility"), [gear("CMMagazineRifleM54C")]).state,
    "no",
  );
});

test("mounted webbing uses its installed storage and round-trips with packed items", () => {
  const build = riflemanFixture(c.revision);
  const uniform = build.slots.jumpsuit;
  const webbing = gear("CMWebbing");
  assert.equal(
    canAttachWebbing(c.items[uniform.id], c.items[webbing.id]),
    true,
  );
  assert.equal(
    canAttachWebbing(c.items[build.slots.back.id], c.items[webbing.id]),
    false,
  );
  assert.equal(
    canAttachWebbing(c.items[uniform.id], {
      ...c.items[webbing.id],
      tags: ["ArmorWebbing"],
    }),
    false,
  );
  webbing.contents = [gear("CMScrewdriver"), gear("CMMagazineRifleM54C", 2)];
  const installed = fit(c, webbing, undefined, true);
  assert.deepEqual(installed.fixed, [2, 2]);
  assert.equal(installed.state, "ok");
  assert.equal(installed.used, 12);
  uniform.webbing = webbing;
  const imported = decode(encode(build), c);
  assert.deepEqual(imported.warnings, []);
  assert.deepEqual(imported.build, build);
  const pickup = checklist(c, imported.build);
  assert.equal(pickup.needs.CMWebbing, 1);
  assert.equal(pickup.needs.CMScrewdriver, 1);
  assert.equal(pickup.needs.CMMagazineRifleM54C, 12);
  uniform.webbing = null;
  assert.deepEqual(decode(encode(build), c).build.slots.jumpsuit.webbing, null);
});

test("Almayer sources add the XM88, department tools, and legitimate SS14 items", () => {
  const rifle = "WeaponRifleXM88";
  assert.equal(c.items[rifle].gun, true);
  assert.deepEqual(
    Object.fromEntries(
      c.paths[rifle].map((p) => [c.offers[p.offer].source, p.n]),
    ),
    { ColMarTechCargoGuns: 1, ColMarTechSLGear: 1, CMCargoCatalog: 2 },
  );
  for (const id of ["CMScrewdriver", "CMWrench", "CMWirecutter"]) {
    assert.equal(c.items[id].selectable, true);
    assert.ok(
      c.paths[id].some((p) => c.offers[p.offer].source === "CMVendorTool"),
    );
  }
  assert.ok(Object.values(c.offers).some((o) => o.source === "AlmayerMap"));
  assert.ok(
    c.paths.Cigarette.some((p) => c.offers[p.offer].source === "CMVendorCigs"),
  );
  assert.equal(c.items.WeaponPistolMk58, undefined);
  const build = riflemanFixture(c.revision);
  build.slots = { suitstorage: gear(rifle) };
  build.hands = {};
  const requisitions = c.paths[rifle].find(
    (p) => c.offers[p.offer].source === "ColMarTechCargoGuns",
  )!;
  build.sources = { [rifle]: requisitions.offer };
  assert.equal(checklist(c, build).lines[0].key, requisitions.offer);
  assert.equal(
    pickupAccess(c, build, c.offers[requisitions.offer]).label,
    "Ask Requisitions",
  );
});

const c: Catalog = JSON.parse(readFileSync("public/data/catalog.json", "utf8"));
test("supplied pouch contents add missing packets and keep existing gear", () => {
  const id = "RMCPouchFirstAidPills";
  const bicaridine = gear("CMPacketPillsBicaridine");
  const kelotane = gear("CMPacketPillsKelotane");
  const pouch = { ...gear(id), contents: [{ ...bicaridine, label: "BIC" }, gear("CMGauze10")] };
  const plan = planSuppliedFill(c, pouch);
  assert.deepEqual(c.items[id].storage?.suppliedContents, [bicaridine, kelotane]);
  assert.deepEqual(plan?.contents, [...pouch.contents, kelotane]);
  assert.equal(pouch.contents.length, 2);
  const filled = { ...pouch, contents: plan!.contents };
  assert.equal(fit(c, filled).state, "ok");
  assert.equal(planSuppliedFill(c, filled)?.contents, undefined);
  const full = { ...gear(id), contents: [gear(bicaridine.id, 4)] };
  assert.match(planSuppliedFill(c, full)?.note ?? "", /No open space/);
  assert.equal(planSuppliedFill(c, gear("CMBackpackMarine")), undefined);
});
test("the XM51 case supplies the entire kit in one pickup", () => {
  const id = "RMCXM51Case";
  const expected = [
    gear("RMCAttachmentXM51Stock"),
    gear("RMCWeaponShotgunXM51"),
    gear("RMCMagazineShotgunXM51", 2),
    gear("RMCBoxShotgunBreaching", 2),
    gear("RMCBeltXM51"),
  ];
  const plan = planSuppliedFill(c, gear(id));
  assert.deepEqual(plan?.contents, expected);
  const b = emptyBuild(c);
  b.hands.right = { ...gear(id), contents: plan!.contents };
  assert.equal(fit(c, b.hands.right).missing, 0);
  assert.deepEqual(decode(encode(b), c).build.hands.right.contents, expected);
  const m = checklist(c, b);
  assert.equal(m.lines.length, 1);
  assert.equal(m.lines[0].count, 1);
  assert.deepEqual(m.lines[0].covers, {
    [id]: 1,
    ...Object.fromEntries(expected.map(({ id, q }) => [id, q])),
  });
});
test("factory filling expands the undersized grids while retaining slot rules", () => {
  const id = "RMCKitRifleM4SPR";
  const kit = gear(id);
  assert.deepEqual(c.items[id].storage?.grid, ["0,0,9,1"]);
  const empty = fit(c, kit);
  assert.equal(empty.total, 24);
  assert.deepEqual(empty.fixed, [2, 2]);
  const plan = planSuppliedFill(c, kit);
  assert.ok(plan?.contents);
  const filled = fit(c, kit, plan.contents);
  assert.equal(filled.used, 24);
  assert.equal(filled.placements.length, 6);
  assert.equal(filled.missing, 0);
  assert.equal(fit(c, kit, [...plan.contents, gear("CMMagazineRifleM4SPRAP")]).missing, 1);

  for (const id of [
    "FoodContainerEgg",
    "RMCBoxZiptie",
    "RMCCrayonBox",
    "RMCKitCM54C",
    "RMCKitHonorGuard",
    "RMCKitRifleCeremonial",
    "RMCMOU53Case",
    "RMCScoutSpecEquipmentCase",
  ]) {
    const item = gear(id);
    const contents = planSuppliedFill(c, item)?.contents;
    assert.ok(contents, id);
    assert.deepEqual(contents, c.items[id].storage?.suppliedContents, id);
    const layout = fit(c, item, contents);
    assert.equal(layout.missing, 0, id);
    assert.equal(layout.placements.length, contents.reduce((n, g) => n + g.q, 0), id);
  }
});
test("kits apply post-spawn filters to manual packing while retaining supplied items", () => {
  const takeOutOnly = gear("RMCKitRifleM4SPR");
  const restricted = gear("RMCXM51Case");
  const shellBox = gear("RMCBoxShotgunBreaching");
  const magazine = gear("RMCMagazineShotgunXM51");
  const screwdriver = gear("CMScrewdriver");
  assert.match(manualPackingBlock(c.items[takeOutOnly.id].storage) ?? "", /Take-out only/);
  assert.equal(fit(c, takeOutOnly, [screwdriver]).state, "no");
  assert.equal(fit(c, takeOutOnly, planSuppliedFill(c, takeOutOnly)!.contents).state, "ok");

  const storage = c.items[restricted.id].storage!;
  assert.equal(manualPackingBlock(storage), undefined);
  assert.equal(manualPackingBlock(storage, c.items[magazine.id]), undefined);
  assert.match(manualPackingBlock(storage, c.items[shellBox.id]) ?? "", /after spawn/);
  assert.equal(fit(c, restricted, [magazine]).state, "ok");
  assert.equal(fit(c, restricted, [gear(shellBox.id, 3)]).missing, 1);
  const defaultContents = planSuppliedFill(c, restricted)?.contents;
  assert.ok(defaultContents);
  assert.equal(fit(c, restricted, defaultContents).state, "ok");
  assert.match(
    manualPackingBlock({ ...storage, afterFill: { white: null, unsupported: true } }) ?? "",
    /cannot verify.*Manual packing is unavailable/,
  );

  const b = emptyBuild(c);
  b.hands.right = { ...takeOutOnly, contents: [screwdriver] };
  const imported = decode(encode(b), c);
  assert.match(imported.warnings.join(" "), /Take-out only/);
  assert.deepEqual(imported.build.hands.right.contents, [screwdriver]);
});
test("shell storage icons follow the upstream fill thresholds", () => {
  const shell = "CMShellShotgunBuckshot";
  for (const [id, thresholds] of [
    ["RMCPouchShotgun", [1, 5]],
    ["RMCPouchShotgunLarge", [1, 7]],
    ["RMCM276ShotgunShellLoadingRig", [1, 3, 6, 9, 12, 14]],
  ] as const) {
    const item = c.items[id];
    const variants = item.shellStorageIcons!;
    assert.deepEqual(variants.map(({ minCount }) => minCount), [...thresholds]);
    assert.equal(gearIcon(c, id, gear(id)), item.icon);
    assert.equal(gearIcon(c, id, { ...gear(id), contents: [gear("CMScrewdriver")] }), item.icon);
    for (const [index, { minCount, icon }] of variants.entries()) {
      assert.ok(credits[icon]);
      assert.equal(
        gearIcon(c, id, { ...gear(id), contents: [gear(shell, minCount)] }),
        icon,
      );
      assert.equal(
        gearIcon(c, id, {
          ...gear(id),
          contents: minCount === 1 ? [] : [gear(shell, minCount - 1)],
        }),
        variants[index - 1]?.icon ?? item.icon,
      );
    }
    assert.equal(
      gearIcon(c, id, { ...gear(id), contents: [gear("RMCCartridge458SOCOM")] }),
      variants[0].icon,
    );
  }
});
test("medical sprites show bottle lids, stock injector labels and optional SmartCan fill", () => {
  const credits: Record<string, Credit> = JSON.parse(readFileSync("public/data/credits.json", "utf8"));
  assert.match(credits[c.items.CMPillCanister.icon!].state, /\+ closed$/);
  assert.equal(c.items.CMPillCanisterBicaridine.defaultLabel, "BI");
  assert.equal(c.items.CMKelotaneAutoInjector.defaultLabel, "KE");
  assert.match(credits[c.items.CMKelotaneAutoInjector.icon!].state, /autoinjector3/);
  assert.match(credits[c.items.RMCMedicAutoInjectorBicaridine15.icon!].state, /autoinjector6.*autoinjector_tag/);
  const tank = c.items.CMMiniTank;
  assert.equal(credits[tank.icon!].state, "icon");
  assert.equal(credits[tank.filledIcon!].state, "icon + minitank6");
  const b = riflemanFixture(c.revision);
  b.hands.left = { ...gear("CMMiniTank"), filledPreview: true, label: "MB" };
  assert.deepEqual(decode(encode(b), c).build, b);
});
test("shared builds keep different labels for identical item prototypes", () => {
  const b = riflemanFixture(c.revision);
  b.hands.left = { ...gear("CMPillCanister"), label: "MB" };
  b.hands.right = { ...gear("CMPillCanister"), label: "KD" };
  assert.deepEqual(decode(encode(b), c).build, b);
  b.hands.right.label = "A".repeat(9);
  assert.throws(() => decode(encode(b), c), /Invalid item label/);
});
test("Rifleman prep equips the standard kit with a squad-neutral headset", () => {
  const b = prepBuild(c, "CMRifleman");
  assert.equal(b.slots.head.id, "ArmorHelmetM10");
  assert.equal(b.slots.ears.id, "CMVendorHeadsetSquad");
  assert.equal(b.slots.id.id, "CMDogtagRifleman");
  assert.equal(c.items[b.slots.ears.id].squadHeadset, true);
  const m = checklist(c, b);
  assert.equal(m.lines.length, 2);
  const bundle = m.lines.find(
    (l) => c.offers[l.key].root === "CMVendorBundleRiflemanApparel",
  )!;
  assert.equal(bundle.count, 1);
  assert.equal(bundle.covers.CMVendorHeadsetSquad, 1);
  assert.deepEqual(decode(encode(b), c), { build: b, warnings: [] });
  assert.equal(
    prepBuild(c, "CMHospitalCorpsman").slots.ears.id,
    "CMVendorHeadsetSquadCorpsman",
  );
});
test("all supported roles can share their issued starting gear", () => {
  for (const [id, role] of Object.entries(c.roles)) {
    const build = issuedBuild(c, id);
    assert.deepEqual(
      Object.keys(build.slots),
      Object.keys(role.spawn!.equipment),
    );
    assert.deepEqual(decode(encode(build), c).build, build);
    assert.ok(
      checklist(c, build).lines.every(
        (l) => c.offers[l.key].source === id + "IssuedGear",
      ),
    );
  }
  assert.equal(
    issuedBuild(c, "CMPilotDropship").slots.ears.id,
    "CMHeadsetPilot",
  );
  assert.equal(issuedBuild(c, "CMDoctor").slots.jumpsuit.id, "CMScrubsBlue");
  assert.equal(
    issuedBuild(c, "CMQuartermaster").hands.right.id,
    "CMStampApproved",
  );
});
test("headset sockets inherit capacity and issued keys and share added keys", () => {
  const b = riflemanFixture(c.revision),
    headset = "CMHeadsetMedical",
    key = "CMEncryptionKeyEngineer";
  const item = c.items[headset];
  assert.equal(Object.keys(item.mounts!).length, 4);
  assert.equal(item.mounts!["comms-key-2"].starting, "CMEncryptionKeyMedical");
  assert.equal(fitsMount(item, "comms-key-3", c.items[key]), true);
  assert.equal(fitsMount(item, "comms-key-3", c.items.CMScrewdriver), false);
  assert.ok(
    c.paths.CMEncryptionKeyMedical.some((p) => p.chain.includes(headset)),
  );
  b.role = "CMDoctor";
  b.slots.ears = {
    ...gear(headset),
    attachments: { "comms-key-3": gear(key) },
  };
  assert.deepEqual(decode(encode(b), c), { build: b, warnings: [] });
  assert.equal(checklist(c, b).needs[key], 1);
  assert.equal(checklist(c, b).needs.CMEncryptionKeyMedical, undefined);
});
test("ship jobs can use their department vendors", () => {
  const b = riflemanFixture(c.revision);
  for (const [role, source] of [
    ["CMPilotDropship", "ColMarTechDropshipCrewEquipment"],
    ["CMVehicleCrewman", "ColMarTechVehicleCrewmanEquipment"],
    ["CMMilitaryPolice", "ColMarTechMilitaryPoliceEquipment"],
    ["CMDoctor", "CMVendorMedical"],
    ["CMQuartermaster", "ColMarTechCargoGuns"],
  ]) {
    const offers = Object.values(c.offers).filter((o) => o.source === source);
    assert.ok(
      offers.some((o) => pickupAccess(c, { ...b, role }, o).kind === "self"),
      role,
    );
  }
});
test("each squad apparel kit covers its deterministic wearables in one pickup", () => {
  for (const [role, info] of Object.entries(c.roles)) {
    if (info.department !== "Squad") continue;
    const pair = Object.entries(c.offers).find(
      ([, o]) =>
        info.vendors.includes(o.source) && o.takeAll && /Apparel$/.test(o.root),
    )!;
    assert.ok(pair, role);
    const [key, kit] = pair,
      b = riflemanFixture(c.revision);
    b.role = role;
    b.slots = {};
    b.hands = {};
    b.sources = {};
    for (const [id, paths] of Object.entries(c.paths)) {
      const item = c.items[id];
      if (
        !paths.some((p) => p.offer === key && !p.condition) ||
        !item.selectable
      )
        continue;
      const slot = Object.entries({
        head: "head",
        shoes: "feet",
        gloves: "gloves",
        jumpsuit: "innerclothing",
      }).find(([, flag]) => item.flags.includes(flag))?.[0];
      if (slot) b.slots[slot] = gear(id);
    }
    const m = checklist(c, b);
    assert.equal(m.lines.length, 1, role + " " + kit.root);
    assert.equal(m.lines[0].key, key);
    assert.equal(m.lines[0].count, 1);
  }
});
test("ordinary uniform comes from apparel kit and loaded M77 uses rack pistol and AP magazine", () => {
  const b = riflemanFixture(c.revision);
  b.slots.jumpsuit = gear("JumpsuitMarine");
  b.hands.right = gear("RMCWeaponPistolM77");
  const m = checklist(c, b);
  const wear = m.lines.find((l) => l.covers.JumpsuitMarine)!;
  assert.equal(c.offers[wear.key].root, "CMVendorBundleRiflemanApparel");
  const gun = m.lines.find((l) => l.covers.RMCWeaponPistolM77)!;
  assert.equal(c.offers[gun.key].root, "RMCWeaponPistolM77Empty");
  assert.equal(pickupAccess(c, b, c.offers[gun.key]).kind, "self");
  const mag = m.lines.find((l) => l.covers.CMMagazinePistolM77AP)!;
  assert.equal(c.offers[mag.key].source, "ColMarTechGuns");
  assert.equal(mag.covers.CMMagazinePistolM77AP, 1);
});
test("apparel kit supplies ordinary black boots and a spare still needs its own pair", () => {
  const b = riflemanFixture(c.revision);
  b.slots.shoes = gear("CMBootsBlack");
  let m = checklist(c, b);
  const kit = m.lines.find(
    (l) => c.offers[l.key].root === "CMVendorBundleRiflemanApparel",
  )!;
  assert.equal(kit.covers.CMBootsBlack, 1);
  assert.equal(
    m.lines.some(
      (l) =>
        c.offers[l.key].source === "ColMarTechSurplus" && l.covers.CMBootsBlack,
    ),
    false,
  );
  b.slots = { shoes: gear("CMBootsBlack") };
  b.hands = {};
  assert.equal(
    c.offers[checklist(c, b).lines[0].key].root,
    "CMVendorBundleRiflemanApparel",
  );
  b.hands.left = gear("CMBootsBlackFilled");
  m = checklist(c, b);
  assert.equal(
    m.lines.find((l) => l.covers.CMBootsBlackFilled)?.covers.CMBootsBlack,
    undefined,
  );
  assert.equal(
    c.offers[m.lines.find((l) => l.covers.CMBootsBlack)!.key].source,
    "ColMarTechSurplus",
  );
});
test("M10 visor fits an internal socket and functional helmet storage is capped at two", () => {
  const b = riflemanFixture(c.revision),
    helmet = b.slots.head;
  assert.deepEqual(c.items[helmet.id].visorSlots, {
    rmc_visor_one: "RMCVisorSquadIntegrated",
    rmc_visor_two: null,
  });
  assert.equal(
    fit(c, helmet, [gear("CMPen", 2), gear("RMCHelmetGarbNetting", 2)]).used,
    16,
  );
  assert.equal(fit(c, helmet, [gear("CMPen", 3)]).state, "no");
  assert.equal(fit(c, helmet, [gear("RMCVisorMedical")]).state, "no");
  helmet.contents = [gear("RMCVisorMedical"), gear("CMPen")];
  const migrated = decode(encode(b), c).build.slots.head;
  assert.equal(migrated.attachments?.rmc_visor_two.id, "RMCVisorMedical");
  assert.equal(fit(c, migrated).used, 4);
});
test("gun layers use the mounted state and the weapon-specific offset", () => {
  const rifle = gear("RMCWeaponRifleM54C");
  const defaults = gunLayers(c, rifle);
  assert.ok(defaults.length > 1);
  rifle.attachments = { "rmc-aslot-rail": gear("RMCAttachmentRailFlashlight") };
  const art = c.items.RMCAttachmentRailFlashlight.mounted!.default;
  const layers = gunLayers(c, rifle);
  assert.equal(layers.length, defaults.length + 1);
  assert.equal(layers.find((layer) => layer.file === art.file)?.x, art.x + 3.2);
});
const credits: Record<string, Credit> = JSON.parse(
  readFileSync("public/data/credits.json", "utf8"),
);
test("squad access, lobby options, and helmet gauze follow the pinned rules", () => {
  const b = riflemanFixture(c.revision);
  const med = Object.values(c.offers).find(
    (o) => o.source === "ColMarTechMedicalGear",
  )!;
  assert.equal(pickupAccess(c, b, med).kind, "help");
  assert.equal(
    pickupAccess(c, { ...b, role: "CMHospitalCorpsman" }, med).kind,
    "self",
  );
  const cigarette = routes(c, b, "RMCCigarettePackLuckySloths").find(
    (p) => c.offers[p.offer].source === "CMRiflemanLobby",
  )!;
  assert.equal(c.offers[cigarette.offer].points, 1);
  assert.ok(
    routes(c, b, "RMCHeadBeretSquad").some((p) => c.offers[p.offer].loadout),
  );
  assert.ok(
    routes(c, b, "RMCMaskScarfBlackDown").some(
      (p) => c.offers[p.offer].loadout,
    ),
  );
  assert.equal(fit(c, b.slots.head, [gear("CMGauze10", 2)]).used, 8);
  assert.equal(fit(c, b.slots.head, [gear("CMGauze10", 3)]).state, "no");
});

test("boot socket contents persist, and webbing and filled boots alter equipment sprites", () => {
  const build = riflemanFixture(c.revision),
    boots = build.slots.shoes,
    uniform = build.slots.jumpsuit;
  assert.equal(bootItem(c, boots), "RMCM5Bayonet");
  assert.equal(equipmentLayers(c, boots).length, 2);
  boots.bootEmpty = true;
  assert.equal(equipmentLayers(c, boots).length, 1);
  assert.equal(decode(encode(build), c).build.slots.shoes.bootEmpty, true);
  boots.attachments = { [bootSocket]: gear("CMScrewdriver") };
  uniform.webbing = gear("CMWebbing");
  assert.equal(equipmentLayers(c, uniform).length, 2);
  const parsed = decode(encode(build), c);
  assert.equal(bootItem(c, parsed.build.slots.shoes), "CMScrewdriver");
  assert.ok(!parsed.warnings.some((w) => w.includes("boot-item")));
});
test("storage dividers follow each item perimeter and the screwdriver uses the complete sprite", () => {
  const edges = footprintEdges([
    [0, 0],
    [0, 1],
    [1, 1],
  ]);
  assert.deepEqual(edges([0, 0]), [false, true, true, true]);
  assert.deepEqual(edges([0, 1]), [true, false, false, true]);
  assert.deepEqual(edges([1, 1]), [true, true, true, false]);
  assert.equal(credits[c.items.CMScrewdriver.icon!].state, "screwdriver-map");
});

test("physical slots and migration preserve the old primary and its attachments", () => {
  const b = riflemanFixture(c.revision);
  assert.equal(canEquip(c, b.slots, "back", "WeaponRifleXM88"), true);
  assert.equal(canEquip(c, b.slots, "pocket1", "CMScrewdriver"), true);
  assert.equal(canEquip(c, b.slots, "pocket1", "WeaponRifleXM88"), false);
  assert.equal(canEquip(c, b.slots, "suitstorage", "RMCM5Bayonet"), true);
  assert.equal(canEquip(c, b.slots, "id", "CMDogtagRifleman"), true);
  const legacy = {
    ...b,
    slots: {
      primary: {
        ...b.slots.suitstorage,
        attachments: { "rmc-aslot-rail": gear("RMCAttachmentRailFlashlight") },
      },
      uniform: b.slots.jumpsuit,
      armor: b.slots.outerClothing,
      pouchL: b.slots.pocket1,
    },
  };
  const migrated = decode(encode(legacy), c);
  assert.deepEqual(migrated.warnings, []);
  const gun = migrated.build.slots.suitstorage;
  assert.equal(gun.id, "RMCWeaponRifleM54C");
  assert.ok(
    gunAttachments(c, gun).some(
      (a) => a.id === "RMCAttachmentRailFlashlight" && !a.supplied,
    ),
  );
  assert.ok(gunAttachments(c, gun).some((a) => a.supplied));
  b.slots.jumpsuit.webbing = {
    ...gear("CMWebbingHolster"),
    contents: [gear("RMCWeaponRevolverM44Empty")],
  };
  assert.ok(
    loadoutLocations(c, b).some(
      (l) =>
        l.gear.id === "RMCWeaponRevolverM44Empty" &&
        l.location.trail.join("/") === "webbing/0",
    ),
  );
});

test("revolver variants are distinct and full ammo art uses the pinned sprite layers", () => {
  for (const [id, variant] of [
    ["RMCWeaponRevolverM44", "Standard load"],
    ["RMCWeaponRevolverM44Empty", "Empty"],
    ["RMCWeaponRevolverM44Marksman", "Marksman"],
  ])
    assert.equal(itemName(c, id), "M44 combat revolver · " + variant);
  for (const [id, state] of [
    ["CMMagazineRifleM54C", "base + mag-1"],
    ["CMMagazineRifleM54CAP", "base + mag-1 + ammo_band"],
    ["RMCSpeedLoaderM44", "base + base-5"],
    ["RMCCartridge458SOCOM", "SOCOM9"],
  ])
    assert.equal(credits[c.items[id].icon!].state, state);
});
test("stocked ammo and supply containers use their composed filled sprites", () => {
  const credits: Record<string, Credit> = JSON.parse(
    readFileSync("public/data/credits.json", "utf8"),
  );
  const icon = (id: string) => credits[c.items[id].icon!].state;
  assert.match(
    icon("RMCBoxBulletsRifle"),
    /rifle_box_marking.*rifle_ammo_full_rounds_base.*rifle_ammo_full_rounds_color/,
  );
  assert.match(
    icon("RMCBoxMagazineRifleM54C"),
    /rifle_ammo_full_mags_base.*rifle_ammo_full_mags_color/,
  );
  assert.doesNotMatch(icon("RMCBoxMagazineRifleM54C"), /lid/);
  assert.match(
    icon("RMCBoxShellsBuckshot"),
    /shell_ammo_full_base.*shell_ammo_full_color/,
  );
  assert.match(
    icon("RMCBoxShotgunBuckshot"),
    /smallshell_ammo_full_12g_base.*smallshell_ammo_full_12g_color/,
  );
  assert.doesNotMatch(icon("RMCBox458SOCOM"), /smallshell_empty/);
  assert.match(icon("RMCBox458SOCOM"), /smallshell_ammo_full_12g_color/);
  assert.match(icon("RMCBoxPackFlare"), /supply_ammo_small_full/);
  assert.equal(icon("CMPackFlare"), "m94");
  assert.equal(icon("CMPacketPillsBicaridine"), "pill_packet + pill_packet_4");
  assert.notEqual(
    c.items.RMCBoxBulletsRifle.icon,
    c.items.RMCBoxBulletsRifleAP.icon,
  );
});
const mag = "CMMagazineRifleM54C",
  pouch = "RMCPouchMagazine";
const has = (id: string, root: string, source: string) =>
  c.paths[id].find(
    (p) =>
      c.offers[p.offer].root === root && c.offers[p.offer].source === source,
  );
test("multiple parents compose distinct component fields; explicit sequences and abstractness stay local", () => {
  const raw = new Map(
    Object.entries({
      Base: {
        id: "Base",
        abstract: true,
        components: [
          { type: "Sprite", sprite: "base.rsi", layers: [{ state: "old" }] },
          { type: "Storage", grid: ["0,0,1,1"] },
        ],
      },
      Kit: {
        id: "Kit",
        abstract: true,
        components: [{ type: "CMAutomatedVendor", sections: ["kits"] }],
      },
      Rack: {
        id: "Rack",
        parent: ["Base", "Kit"],
        components: [{ type: "Sprite", layers: [{ state: "new" }] }],
      },
    }),
  );
  const p = resolver(raw)("Rack");
  assert.equal(p.abstract, false);
  assert.equal(p.c.Sprite.sprite, "base.rsi");
  assert.deepEqual(p.c.Sprite.layers, [{ state: "new" }]);
  assert.deepEqual(p.c.CMAutomatedVendor.sections, ["kits"]);
  assert.deepEqual(p.c.Storage.grid, ["0,0,1,1"]);
});
test("nested pack multipliers and unresolved references", () => {
  const warn: string[] = [];
  const es: any = {
    Crate: {
      c: {
        StorageFill: {
          contents: [{ id: "Box", amount: 2 }, { id: "Missing" }],
        },
      },
    },
    Box: { c: { CMItemSlots: { slot: {}, startingItem: "Mag", count: 10 } } },
    Mag: { c: {} },
  };
  const result = expand(
    "Crate",
    (id: string) => es[id],
    (s: string) => warn.push(s),
  );
  assert.equal(result.find((r: any) => r.id === "Mag").n, 20);
  assert.ok(warn.some((s) => s.includes("Missing")));
});
test("pinned source paths, restrictions and pack quantities", () => {
  assert.equal(c.revision, PIN);
  assert.ok(has("RMCWeaponRifleM54C", "RMCWeaponRifleM54C", "ColMarTechGuns"));
  assert.ok(has(mag, mag, "ColMarTechGuns"));
  const e = has(pouch, pouch, "ColMarTechEquipment")!;
  assert.equal(c.offers[e.offer].choices!.RMCPouch, 2);
  assert.equal(c.offers[e.offer].section, "Pouches");
  assert.ok(has(pouch, pouch, "ColMarTechSurplus"));
  assert.ok(
    has(
      "ArmorHelmetM10",
      "CMVendorBundleRiflemanApparel",
      "ColMarTechEquipment",
    ),
  );
  const crate = has(mag, "RMCCrateBoxMagazineRifleM54C", "CMCargoCatalog")!;
  assert.deepEqual(crate.chain, [
    "RMCCrateBoxMagazineRifleM54C",
    "RMCBoxMagazineRifleM54C",
    mag,
  ]);
  assert.equal(crate.n, 10);
  assert.equal(c.offers[crate.offer].cost, 2000);
  assert.ok(
    has("CMM96SSniperRifle", "CMSniperEquipmentCase", "ColMarTechSWSGear"),
  );
  assert.deepEqual(c.sources.ColMarTechSWSGear.jobs, ["CMWeaponsSpecialist"]);
  assert.equal(
    has("RMCM5Bayonet", "CMVendorBundleRiflemanApparel", "ColMarTechEquipment")
      ?.n,
    1,
  );
  assert.ok(
    has(mag, "RMCCrateMagazineAmmoSurplus", "CMCargoCatalog")?.condition,
  );
});
test("standard magazines default to the weapons rack with crates available on request", () => {
  const b = riflemanFixture(c.revision),
    m = checklist(c, b);
  assert.equal(m.needs[mag], 10);
  assert.deepEqual(m.warnings, []);
  assert.equal(m.credits, 0);
  const rack = has(mag, mag, "ColMarTechGuns")!;
  assert.equal(m.lines.find((l) => l.key === rack.offer)?.count, 10);
  assert.equal(m.points.RFNVenderPoints, 15);
  assert.deepEqual(m.choices.RMCPouch, { used: 2, limit: 2 });
  const apparel = m.lines.find(
    (l) => c.offers[l.key].root === "CMVendorBundleRiflemanApparel",
  )!;
  assert.equal(apparel.count, 1);
  for (const id of [
    "ArmorHelmetM10",
    "RMCJumpsuitMarinePatch",
    "CMHandsBlackMarine",
    "CMBootsBlackFilled",
  ])
    assert.equal(apparel.covers[id], 1);
  b.sources[mag] = has(
    mag,
    "RMCCrateBoxMagazineRifleM54C",
    "CMCargoCatalog",
  )!.offer;
  const requisitions = checklist(c, b);
  assert.equal(requisitions.credits, 2000);
  const crate = requisitions.lines.find(
    (l) => c.offers[l.key].kind === "crate",
  )!;
  assert.equal(crate.count, 1);
  assert.equal(crate.covers[mag], 10);
  b.slots.back.contents!.push(gear(mag));
  assert.equal(checklist(c, b).credits, 4000);
  b.sources[mag] = rack.offer;
  assert.equal(checklist(c, b).credits, 0);
});
test("Rifleman loose bicaridine uses a Medical handoff unless sourced explicitly or supplied by selected gear", () => {
  const b = riflemanFixture(c.revision),
    pill = "CMPillBicaridine";
  b.hands.right = gear(pill);
  const m = checklist(c, b);
  assert.equal(m.credits, 0);
  assert.deepEqual(m.instructions, [
    {
      id: pill,
      count: 1,
      note: "Ask Medical for loose bicaridine pills if available.",
    },
  ]);
  const pouchRoute = has(pill, "RMCPouchFirstAidPills", "ColMarTechEquipment")!;
  b.slots.pocket2 = gear("RMCPouchFirstAidPills");
  const bundled = checklist(c, b);
  assert.deepEqual(bundled.instructions, []);
  assert.equal(
    bundled.lines.find((l) => l.key === pouchRoute.offer)?.covers[pill],
    1,
  );
  delete b.slots.pocket2;
  b.sources[pill] = pouchRoute.offer;
  const explicit = checklist(c, b);
  assert.deepEqual(explicit.instructions, []);
  assert.equal(
    explicit.lines.find((l) => l.key === pouchRoute.offer)?.covers[pill],
    1,
  );
});
test("shared pickup edits preserve gear, override automatic lines, and validate note size", () => {
  const b = riflemanFixture(c.revision),
    binoculars = "RMCBinoculars";
  b.sources[mag] = has(
    mag,
    "RMCCrateBoxMagazineRifleM54C",
    "CMCargoCatalog",
  )!.offer;
  b.pickupEdits = {
    [mag]: { kind: "custom", note: "Get magazines from the weapons rack." },
    [binoculars]: { kind: "omit" },
  };
  const { build, warnings } = decode(encode(b), c);
  assert.deepEqual(build, b);
  assert.deepEqual(warnings, []);
  const m = checklist(c, build);
  assert.equal(m.needs[mag], 10);
  assert.equal(m.needs[binoculars], 1);
  assert.equal(m.credits, 0);
  assert.deepEqual(m.instructions, [
    { id: mag, count: 10, note: "Get magazines from the weapons rack." },
  ]);
  assert.ok(m.lines.every((l) => !l.covers[mag] && !l.covers[binoculars]));
  b.pickupEdits[mag] = { kind: "custom", note: "x".repeat(241) };
  assert.throws(() => decode(encode(b), c), /Invalid pickup instructions/);
});
test("bounded storage, fixed slots, incompatible items and unverified rules", () => {
  const b = riflemanFixture(c.revision);
  for (const k of ["back", "belt", "pocket1", "pocket2"])
    assert.equal(fit(c, b.slots[k]).state, "ok");
  assert.equal(fit(c, gear(pouch), [gear(mag, 3)]).used, 12);
  assert.equal(fit(c, gear(pouch), [gear(mag, 4)]).state, "no");
  assert.equal(fit(c, gear("CMBeltMarine"), [gear(mag, 5)]).state, "ok");
  assert.equal(fit(c, gear("CMBeltMarine"), [gear(mag, 6)]).state, "no");
  assert.equal(fit(c, gear(pouch), [gear("CMBackpackMarine")]).state, "no");
  assert.equal(fit(c, gear("CMMRE")).state, "unknown");
});
test("code and fragment preserve quantities, hands, nested gear, sources, and attachments", () => {
  const b = riflemanFixture(c.revision);
  b.name = "Écho / 司";
  b.slots.suitstorage.attachments = {
    "rmc-aslot-rail": gear("RMCAttachmentRailFlashlight"),
  };
  b.slots.back.contents!.push({
    ...gear("RMCPouchGeneral"),
    contents: [gear("NotInThisCatalog")],
  });
  b.revision = "a".repeat(40);
  const token = encode(b);
  for (const input of [token, "https://example.org/project/#build=" + token]) {
    const r = decode(input, c);
    assert.deepEqual(r.build, b);
    assert.ok(r.warnings.some((w) => w.includes("revision")));
    assert.ok(r.warnings.some((w) => w.includes("NotInThisCatalog")));
  }
});
test("malformed codes, versions, quantities, oversize and deep contents fail validation", () => {
  const b = riflemanFixture(c.revision);
  assert.throws(() => decode("RMC1.!", c), /Malformed/);
  assert.throws(() => decode("RMC2.abc", c), /version/);
  assert.throws(() => decode("A".repeat(27000), c), /large/);
  b.slots.suitstorage.q = -1;
  assert.throws(() => decode(encode(b), c), /quantity/);
  let node = (b.slots.suitstorage = gear("RMCWeaponRifleM54C"));
  for (let i = 0; i < 7; i++) {
    const child = gear(pouch);
    node.contents = [child];
    node = child;
  }
  assert.throws(() => decode(encode(b), c), /nesting/);
});

test("purchases keep separate sources across the tray, kit contents and manual copies", () => {
  const b = emptyBuild(c, "CMHospitalCorpsman");
  const free = "CMVendorMedical/Field supplies/CMTraumaKit10";
  const paid = "ColMarTechMedicalGear/Field Supplies/CMTraumaKit10";
  const kit = "ColMarTechMedicalGear/Medical Set (Mandatory)/CMVendorBundleSquadMedicalEssentials";
  const trauma = "CMTraumaKit10";
  const box = gear("CMAdvFirstAidKitFilled");
  box.contents = planSuppliedFill(c, box)!.contents;
  b.purchases = { [free]: 1, [paid]: 1, [kit]: 1 };
  b.unpacked = [
    { ...gear(trauma), vendorOffer: free },
    { ...box, vendorOffer: kit },
    { ...gear("CMHealthAnalyzer"), vendorOffer: kit },
  ];
  b.hands.right = { ...gear(trauma), vendorOffer: paid };
  const result = checklist(c, decode(encode(b), c).build);
  assert.equal(result.lines.length, 3);
  assert.equal(result.points.Standard, 2);
  assert.equal(result.needs[trauma], 5);
  assert.deepEqual(result.manual, {});
  for (const key of [free, paid, kit]) {
    const row = result.lines.find((line) => line.key === key)!;
    assert.equal(row.count, 1);
    assert.equal(row.covers[trauma], key === kit ? 3 : 1);
  }
  b.hands.left = gear(trauma);
  const mixed = checklist(c, b);
  assert.equal(mixed.manual[trauma], 1);
  assert.equal(mixed.lines.reduce((sum, l) => sum + (l.covers[trauma] || 0), 0), 6);
  b.pickupEdits = { [trauma]: { kind: "custom", note: "Spare" } };
  const custom = checklist(c, b);
  assert.deepEqual(custom.instructions, [{ id: trauma, count: 1, note: "Spare" }]);
  assert.equal(custom.lines.length, 3);
});

test("undo reverses one purchase and preserves unrelated and manually packed gear", () => {
  const b = emptyBuild(c, "CMHospitalCorpsman");
  const kit = "ColMarTechMedicalGear/Field Supplies/CMTraumaKit10";
  const bag = "ColMarTechMedicalEquipment/Backpack/CMBackpackMarineMedic";
  const first = { ...gear("CMTraumaKit10"), vendorOffer: kit };
  const second = { ...first, vendorUnit: 2 };
  b.purchases = { [kit]: 2, [bag]: 1 };
  b.slots.back = { ...gear("CMBackpackMarineMedic"), vendorOffer: bag, contents: [second] };
  b.unpacked = [first];
  const restored = decode(encode(b), c).build;
  const refund = undoPurchase(c, restored, kit);
  assert.ok(typeof refund !== "string");
  assert.deepEqual(refund.unpacked, [first]);
  assert.equal(refund.slots.back.contents?.length, 0);
  assert.equal(checklist(c, refund).points.Standard, 2);
  const withoutBag = undoPurchase(c, restored, bag);
  assert.ok(typeof withoutBag !== "string");
  assert.deepEqual(withoutBag.unpacked, [first, second]);
  assert.equal(withoutBag.slots.back, undefined);
  assert.equal(withoutBag.purchases?.[bag], undefined);
  assert.equal(checklist(c, withoutBag).points.Standard, 4);
  b.slots.back.contents!.push(gear("CMScrewdriver"));
  const before = encode(b);
  assert.equal(typeof undoPurchase(c, b, bag), "string");
  assert.equal(encode(b), before);
});

test("detaching a supplied stock keeps one pickup across save and reload", () => {
  const b = emptyBuild(c);
  const rifle = gear("RMCWeaponRifleM54C");
  const stock = "rmc-aslot-stock";
  b.hands.right = rifle;
  detachMount(c, b, rifle, stock);
  detachMount(c, b, rifle, stock);
  const restored = decode(encode(b), c).build;
  assert.equal(restored.unpacked?.length, 1);
  assert.equal(restored.unpacked?.[0].id, "RMCAttachmentM54CStockCollapsible");
  assert.equal(gunAttachments(c, restored.hands.right).some((a) => a.key === stock), false);
  assert.equal(checklist(c, restored).lines.length, 1);
  const fixed = gear("CMM96SSniperRifle");
  detachMount(c, b, fixed, "rmc-aslot-rail");
  assert.equal(b.unpacked?.length, 1);
  assert.ok(gunAttachments(c, fixed).some((a) => a.id === "RMCM96SIntegratedScope"));
});
