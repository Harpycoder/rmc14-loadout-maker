import { riflemanFixture } from "./rifleman-fixture.mjs";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";
import { PNG } from "pngjs";

const prefix = "/rmc14-loadout-maker/",
  root = path.resolve("dist"),
  files = path.resolve("test-results");
await mkdir(files, { recursive: true });
const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, "http://localhost").pathname;
    if (!pathname.startsWith(prefix)) throw Error();
    const file = path.resolve(
      root,
      decodeURIComponent(pathname.slice(prefix.length)) || "index.html",
    );
    if (!file.startsWith(root + path.sep)) throw Error();
    const data = await readFile(file);
    const mime = {
      ".html": "text/html",
      ".js": "text/javascript",
      ".json": "application/json",
      ".css": "text/css",
      ".png": "image/png",
      ".webp": "image/webp",
      ".svg": "image/svg+xml",
      ".woff2": "font/woff2",
      ".woff": "font/woff",
    };
    res.writeHead(200, {
      "Content-Type": mime[path.extname(file)] || "text/plain",
    });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = "http://127.0.0.1:" + server.address().port,
  url = origin + prefix;
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [],
    external = [],
    failed = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (!r.url().startsWith(origin)) external.push(r.url());
  });
  page.on("response", (r) => {
    if (r.status() >= 400) failed.push(r.status() + " " + r.url());
  });
  await page.goto(url);
  await page
    .getByRole("heading", { name: "Untitled loadout", exact: true })
    .waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: path.join(files, "desktop.png"),
    fullPage: true,
    timeout: 30000,
  });
  const btn = (name) => page.getByRole("button", { name, exact: true });
  await btn("Background").click();
  await page.getByRole("button", { name: /Move Out/ }).click();
  await page.reload();
  await btn("Background").waitFor();
  await page.waitForFunction(() =>
    getComputedStyle(document.querySelector(".hero"), "::before").backgroundImage.includes("move-out"),
  );
  await btn("Background").click();
  await page.getByRole("button", { name: /Fly the Friendly Skies/ }).click();
  async function close() {
    await btn("Close dialog").click();
  }
  const draft = async () =>
    JSON.parse(
      Buffer.from(
        (
          await page.evaluate(() =>
            localStorage.getItem("quartermaster.draft.v1"),
          )
        ).slice(5),
        "base64url",
      ),
    );
  const initial = await draft();
  assert.equal(initial.role, "CMRifleman");
  assert.deepEqual(initial.slots, {});
  assert.deepEqual(initial.hands, {});
  assert.deepEqual(initial.sources, {});
  const fixtureCode = "RMC1." + Buffer.from(
    JSON.stringify(riflemanFixture(initial.revision)),
  ).toString("base64url");
  const catalog = await (await page.request.get(url + "data/catalog.json")).json();
  async function importRiflemanFixture() {
    await btn("Import code").click();
    await page.getByRole("textbox").fill(fixtureCode);
    await btn("Import loadout").click();
  }
  const slotImages = page.locator("img[data-slot-icon]");
  assert.equal(await slotImages.count(), 18);
  assert.equal(
    await slotImages.evaluateAll(
      async (images) =>
        (await Promise.all(images.map((image) => image.decode()))).length,
    ),
    18,
  );
  assert.equal(
    await slotImages.evaluateAll((images) =>
      images.every((image) => {
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let clear = 0;
        for (let offset = 0; offset < data.length; offset += 4) {
          const [red, green, blue, alpha] = data.subarray(offset, offset + 4);
          if (!alpha) clear++;
          else if (green - red < 5 || blue < green - 1) return false;
        }
        return clear > 0 && clear < canvas.width * canvas.height;
      }),
    ),
    true,
  );
  assert.equal(
    await page
      .getByRole("button", { name: "Neck: Empty", exact: true })
      .locator('[data-slot-icon="neck"]')
      .count(),
    1,
  );
  for (const [slot, id] of [
    ["Suit storage", "WeaponRifleXM88"],
    ["Left pocket", "RMCPouchMagazine"],
    ["Right pocket", "RMCPouchFirstAidPills"],
    ["Belt", "CMBeltMarine"],
    ["Back", "CMSatchelMarine"],
    ["Right hand", "CMScrewdriver"],
    ["Left hand", "RMCKitRifleM4SPR"],
  ]) {
    await btn(slot + ": Empty").click();
    await page.getByLabel("Search items").fill(id);
    await page.locator("dialog .pick-list button").first().click();
    await close();
  }
  assert.equal((await draft()).slots.suitstorage.id, "WeaponRifleXM88");
  assert.equal((await draft()).hands.right.id, "CMScrewdriver");
  assert.equal((await draft()).slots.belt.id, "CMBeltMarine");
  const satchel = catalog.items.CMSatchelMarine;
  assert.ok(satchel.openStorageIcon && satchel.openStorageIcon !== satchel.icon);
  const backSlot = page.getByRole("button", { name: /^Back: UNMC satchel$/i });
  const closedSprite = "./data/" + satchel.icon;
  const openSprite = "./data/" + satchel.openStorageIcon;
  assert.equal(await backSlot.locator("img").getAttribute("src"), closedSprite);
  await backSlot.click();
  assert.equal(await page.locator("dialog .item-info img").getAttribute("src"), openSprite);
  await btn("Pack item from grid").first().click();
  const packingSprite = page.locator("dialog .packing-preview img");
  assert.equal(await packingSprite.getAttribute("src"), openSprite);
  await packingSprite.evaluate((img) => img.decode());
  await close();
  assert.equal(await backSlot.locator("img").getAttribute("src"), closedSprite);
  await page.getByRole("button", { name: /^Right pocket: first-aid pouch/i }).click();
  await page.getByText("What comes inside", { exact: true }).click();
  const supplied = await page.locator("dialog .supplied-fill details p").allTextContents();
  assert.equal(supplied.length, 2);
  assert.match(supplied.join(" "), /bicaridine.*kelotane/i);
  await btn("Add supplied contents").click();
  await page.getByText("All supplied items are packed.", { exact: true }).waitFor();
  assert.deepEqual((await draft()).slots.pocket2.contents, [
    { id: "CMPacketPillsBicaridine", q: 1 },
    { id: "CMPacketPillsKelotane", q: 1 },
  ]);
  assert.equal(await btn("Add supplied contents").isDisabled(), true);
  await close();
  await page.getByRole("button", { name: /^Left hand: M4SPR marksman kit$/i }).click();
  await page.getByText("0/24 cells", { exact: true }).waitFor();
  await page.getByText("Take-out only in-game.", { exact: true }).waitFor();
  assert.equal(await btn("Pack item").isDisabled(), true);
  assert.equal(await btn("Pack item from grid").count(), 0);
  await btn("Add supplied contents").click();
  await page.getByText("24/24 cells", { exact: true }).waitFor();
  assert.deepEqual(
    (await draft()).hands.left.contents,
    catalog.items.RMCKitRifleM4SPR.storage.suppliedContents,
  );
  await btn("Inspect M4SPR battle rifle attachments").click();
  await btn("Choose rmc-aslot-rail attachment").click();
  await page.getByRole("heading", { name: "Choose attachment", exact: true }).waitFor();
  await btn("Back to item").click();
  await btn("Parent container").click();
  await page.getByText("24/24 cells", { exact: true }).waitFor();
  await btn("Open M4SPR AP magazine (10x24mm) in grid").first().click();
  await btn("Move to container").click();
  const transferDestination = btn("Left pocket · Magazine pouch");
  await transferDestination.locator("img").evaluate((img) => img.decode());
  await transferDestination.click();
  await page.getByText("20/24 cells", { exact: true }).waitFor();
  const transferred = await draft();
  assert.deepEqual(transferred.slots.pocket1.contents, [
    { id: "CMMagazineRifleM4SPRAP", q: 1 },
  ]);
  assert.equal(
    transferred.hands.left.contents.filter((g) => g.id === "CMMagazineRifleM4SPRAP").reduce((n, g) => n + g.q, 0),
    1,
  );
  assert.ok(catalog.paths.CMMagazineRifleM4SPRAP.some((route) =>
    route.offer === transferred.sources.CMMagazineRifleM4SPRAP &&
    route.chain.at(-2) === "RMCKitRifleM4SPR",
  ));
  assert.equal(await btn("Add one CMMagazineRifleM4SPRAP").isDisabled(), true);
  assert.equal(await btn("Add supplied contents").isEnabled(), true);
  await btn("Replace item").click();
  await page.getByLabel("Search items").fill("RMCXM51Case");
  await page.locator("dialog .pick-list button").first().click();
  await btn("Pack item").click();
  await page.getByLabel("Search items").fill("RMCBoxShotgunBreaching");
  await page.getByText("No matching items. Try another search or free some space.").waitFor();
  await page.getByLabel("Search items").fill("RMCMagazineShotgunXM51");
  await page.locator("dialog .pick-list button").first().click();
  await btn("Back to item").click();
  await btn("Add supplied contents").click();
  await page.getByText("All supplied items are packed.", { exact: true }).waitFor();
  assert.equal(await btn("Add one RMCBoxShotgunBreaching").isDisabled(), true);
  await close();
  await page.getByRole("button", { name: /^Suit storage:/ }).click();
  await btn("Unequip").click();
  await btn("Suit: Empty").click();
  await page.getByLabel("Search items").fill("RMCArmorM3MediumCarrier");
  await page.locator("dialog .pick-list button").first().click();
  await close();
  await page.getByRole("button", { name: /^Left hand:/ }).click();
  await btn("Replace item").click();
  await page.getByLabel("Search items").fill("RMCPyroSpecEquipmentCase");
  await page.locator("dialog .pick-list button").first().click();
  await btn("Add supplied contents").click();
  const pyro = catalog.items.RMCPyroSpecEquipmentCase;
  await btn("Open M35 pyrotechnician armor in grid").click();
  await btn("Equip to Suit").click();
  await btn("Replace equipped item").waitFor();
  assert.equal((await draft()).slots.outerClothing.id, "RMCArmorM3MediumCarrier");
  await btn("Cancel").click();
  assert.deepEqual((await draft()).hands.left.contents, pyro.storage.suppliedContents);
  await btn("Equip to Suit").click();
  await btn("Replace equipped item").click();
  await page.getByRole("heading", { name: "Pyrotechnician equipment case", exact: true }).waitFor();
  const equipped = await draft();
  assert.equal(equipped.slots.outerClothing.id, "CMArmorM35");
  assert.equal(equipped.hands.left.contents.some((g) => g.id === "CMArmorM35"), false);
  assert.equal(
    catalog.offers[equipped.sources.CMArmorM35].root,
    "RMCPyroSpecEquipmentCase",
  );
  const helmet = catalog.items.CMArmorHelmetM35.name;
  await btn("Open " + helmet + " in grid").click();
  await btn("Equip to Head").click();
  await page.getByRole("heading", { name: "Pyrotechnician equipment case", exact: true }).waitFor();
  assert.equal((await draft()).slots.head.id, "CMArmorHelmetM35");
  await close();
  await importRiflemanFixture();
  await page.getByRole("button", { name: /^Equipment \d+$/ }).click();
  await page.getByRole("button", { name: /^Containers \d+$/ }).click();
  await page.getByRole("button", { name: /^Left pocket:/ }).click();
  await page.getByText("12/12 cells", { exact: true }).waitFor();
  await page.locator(".packed-row button[aria-label^='Inspect ']").first().click();
  await page.locator(".dialog-head").getByRole("button", { name: "Parent container" }).click();
  await page.locator("button.grid-item").first().click();
  await btn("Parent container").click();
  assert.equal(await btn("Add one CMMagazineRifleM54C").isDisabled(), true);
  await btn("Remove one CMMagazineRifleM54C").click();
  await btn("Remove one CMMagazineRifleM54C").click();
  const magazineCells = page.getByRole("button", { name: "Pack item from grid", exact: true });
  assert.equal(await magazineCells.count(), 2);
  assert.match(await magazineCells.first().evaluate(slot => slot.style.gridColumn), /span 2/);
  await magazineCells.first().press("Enter");
  const pinned = page.locator(".packing-dialog .picker-controls");
  const beforeScroll = await pinned.boundingBox();
  const results = page.locator(".packing-dialog .picker-results");
  await results.evaluate(panel => { panel.scrollTop = panel.scrollHeight; });
  assert.ok(await results.evaluate(panel => panel.scrollTop) > 0);
  assert.deepEqual(await pinned.boundingBox(), beforeScroll);
  assert.equal(await page.locator(".dialog-head").getByRole("button", { name: "Back to item" }).count(), 1);
  await page.getByLabel("Search items").fill("CMMagazineRifleM54C");
  const magazinePick = page.getByRole("button", { name: /^M54C magazine \(10x24mm\)/i });
  await magazinePick.click();
  assert.equal((await draft()).slots.pocket1.contents[0].q, 2);
  await magazinePick.click();
  await page.getByText("12/12 cells", { exact: true }).waitFor();
  assert.equal((await draft()).slots.pocket1.contents[0].q, 3);
  await btn("Pack item").waitFor();
  assert.equal(await page.getByLabel("Search items").count(), 0);
  await close();
  await page.getByRole("button", { name: /^Equipment \d+$/ }).click();
  await page.getByRole("button", { name: /^Right hand:/ }).click();
  await page.getByLabel("Search items").fill("RMCM5Bayonet");
  await page.getByRole("button", { name: /Night Raider.*Small item/i }).click();
  await close();
  assert.equal((await draft()).hands.right.id, "RMCM5Bayonet");
  await page.getByRole("button", { name: /^Guns \d+$/ }).click();
  await page
    .getByRole("button", { name: /Suit storage.*M54C assault rifle/i })
    .click();
  await btn("Choose rmc-aslot-rail attachment").click();
  const attachmentControls = page.locator(".picker-controls");
  const initialPosition = await attachmentControls.boundingBox();
  await page.locator(".picker-results").evaluate(panel => { panel.scrollTop = panel.scrollHeight; });
  assert.deepEqual(await attachmentControls.boundingBox(), initialPosition);
  await page.getByLabel("Search items").fill("RMCAttachmentRailFlashlight");
  await page.locator("dialog .pick-list button").first().click();
  await page.locator('dialog [data-gun-layers="4"]').waitFor();
  await close();
  await page.getByRole("button", { name: /^Equipment \d+$/ }).click();
  await page.getByRole("button", { name: /^Head:/ }).click();
  await btn("Choose visor for socket 2").click();
  await page.getByLabel("Search items").fill("RMCVisorMedical");
  await page.locator("dialog .pick-list button").first().click();
  assert.equal(
    (await draft()).slots.head.attachments.rmc_visor_two.id,
    "RMCVisorMedical",
  );
  await page.getByText("0/16 cells", { exact: true }).waitFor();
  await btn("Pack item").click();
  await page.getByLabel("Search items").fill("gauze");
  await page.locator("dialog .pick-list button").first().click();
  await page.getByText("4/16 cells", { exact: true }).waitFor();
  await close();
  await page.getByRole("button", { name: /^Shoes:/ }).click();
  await btn("Choose boot socket item").click();
  await page.getByLabel("Search items").fill("CMScrewdriver");
  await page.locator("dialog .pick-list button").first().click();
  assert.equal(
    (await draft()).slots.shoes.attachments["boot-item"].id,
    "CMScrewdriver",
  );
  await close();
  await btn("Open checklist").click();
  const firstPickup = page.locator(".check-row .pickup-icon img").first();
  await firstPickup.waitFor();
  await firstPickup.evaluate(image=>image.decode());
  const creditResponse=await page.request.get(url+"data/credits.json");
  const credits=await creditResponse.json();
  for(const id of ["ColMarTechEquipment","CMVendorAttachments","ColMarTechSurplus"])
    assert.equal(credits[catalog.sources[id].icon].state,"base");
  const standardMagPickup = page.getByText("M54C magazine (10x24mm) ×10", { exact: true });
  await standardMagPickup.waitFor();
  assert.equal(await page.getByText(/Request crate/).count(), 0);
  await page.getByRole("dialog").getByRole("checkbox").first().check();
  await btn("Edit pickups").click();
  const source = page.getByLabel("Source for CMMagazineRifleM54C", {
    exact: true,
  });
  await source.selectOption("CMCargoCatalog/Ammo/RMCCrateBoxMagazineRifleM54C");
  await page.getByText(/Request crate/).first().waitFor();
  await page
    .getByRole("heading", { name: "Ask for help", exact: true })
    .waitFor();
  await source.selectOption(
    "ColMarTechGuns/Primary ammunition/CMMagazineRifleM54C",
  );
  await standardMagPickup.waitFor();
  const note = "Get the standard mags from the squad prep rack. Fill your pouches first.";
  await source.selectOption("@custom");
  await page.getByRole("textbox", { name: /^Instructions for M54C magazine/ }).fill(note);
  await page.getByLabel("Source for RMCBinoculars", { exact: true }).selectOption("@omit");
  await page.locator(".check-row").getByText(note, { exact: true }).waitFor();
  assert.equal(await page.locator(".check-row").filter({ hasText: /binoculars/i }).count(), 0);
  await btn("Edit pickups").click();
  await page.locator(".check-row").filter({ hasText: note }).getByRole("checkbox").check();
  await close();
  await btn("Share build").click();
  const fields = page.getByRole("dialog").getByRole("textbox");
  const link = await fields.nth(0).inputValue(),
    code = await fields.nth(1).inputValue();
  assert.equal(link, url + "#build=" + code);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Copy", exact: true })
    .nth(1)
    .click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), code);
  const current = await draft();
  await close();
  await btn("Import code").click();
  await page.getByRole("textbox").fill("RMC1.not-valid");
  await btn("Import loadout").click();
  await page.getByRole("alert").waitFor();
  assert.deepEqual(await draft(), current);
  await page.getByRole("textbox").fill(code);
  await btn("Import loadout").click();
  assert.deepEqual(await draft(), current);
  const fresh = await browser.newContext();
  const shared = await fresh.newPage();
  await shared.goto(url);
  await shared.getByRole("heading", { name: "Untitled loadout" }).waitFor();
  await shared.evaluate(() => localStorage.setItem("quartermaster.pickups.v1", '["previous build"]'));
  await shared.reload();
  await shared.getByRole("heading", { name: "Untitled loadout" }).waitFor();
  await shared.goto(link);
  await shared
    .getByRole("heading", { name: "Rifleman test loadout", exact: true })
    .waitFor();
  await shared.waitForFunction(() => localStorage.getItem("quartermaster.pickups.v1") === "[]");
  assert.equal(
    await shared.evaluate(() => localStorage.getItem("quartermaster.draft.v1")),
    await page.evaluate(() => localStorage.getItem("quartermaster.draft.v1")),
  );
  await shared.getByRole("button", { name: "Open checklist", exact: true }).click();
  await shared.getByText(note, { exact: true }).waitFor();
  assert.equal(await shared.locator(".check-row").filter({ hasText: /binoculars/i }).count(), 0);
  await fresh.close();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /Export gear card/ }).click();
  const download = await downloadPromise;
  const filename = path.join(files, "gear-card.png");
  await download.saveAs(filename);
  const bytes = await readFile(filename);
  const image = PNG.sync.read(bytes);
  assert.ok(image.width === 1240 && image.height >= 550);
  assert.ok(bytes.includes(Buffer.from("iTXtCredits")));
  assert.ok(bytes.includes(Buffer.from("CC-BY")));
  assert.ok(bytes.includes(Buffer.from('"state":"flashlight"')));
  assert.ok(bytes.includes(Buffer.from('"state":"m54c-col"')));
  assert.ok(bytes.includes(Buffer.from('"state":"base + mag-1"')));
  await page.reload();
  assert.deepEqual(await draft(), current);
  await importRiflemanFixture();
  await page.setViewportSize({ width: 390, height: 844 });
  if (await btn("Dismiss notice").count()) await btn("Dismiss notice").click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: path.join(files, "phone.png"),
    fullPage: true,
    timeout: 30000,
  });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await page.getByRole("button", { name: /^Guns \d+$/ }).click();
  await page
    .getByRole("button", { name: /Suit storage.*M54C assault rifle/i })
    .click();
  await page.getByRole("heading", { name: "Attachment slots" }).waitFor();
  await btn("Remove attachment from Stock").click();
  assert.equal(await btn("Remove attachment from Stock").count(), 0);
  await close();
  await page.reload();
  await page.getByRole("button", { name: /^Unpacked items 1$/ }).click();
  assert.equal(await btn("Vendors").count(), 0);
  assert.equal((await draft()).unpacked[0].id, "RMCAttachmentM54CStockCollapsible");
  await page.getByRole("button", { name: /^Guns [0-9]+$/ }).click();
  await page.getByRole("button", { name: /Suit storage.*M54C assault rifle/i }).click();
  assert.equal(await btn("Remove attachment from Stock").count(), 0);
  await btn("Choose rmc-aslot-stock attachment").click();
  await page.getByRole("switch", { name: "Unpacked only" }).click();
  await page.locator("dialog .pick-list button").click();
  assert.equal((await draft()).unpacked, undefined);
  await btn("Remove attachment from Stock").waitFor();
  await btn("Choose rmc-aslot-rail attachment").click();
  await page.getByLabel("Search items").fill("RMCAttachmentRailFlashlight");
  await page.locator("dialog .pick-list button").first().click();
  assert.equal(
    (await draft()).slots.suitstorage.attachments["rmc-aslot-rail"].id,
    "RMCAttachmentRailFlashlight",
  );
  await close();
  await page.getByRole("button", { name: /^Equipment \d+$/ }).click();
  async function pick(id) {
    await page.getByLabel("Search items").fill(id);
    await page.locator("dialog .pick-list button").first().click();
  }
  async function packScrewdriver(footprint) {
    await btn("Pack item").click();
    await pick("CMScrewdriver");
    await page
      .locator(`[data-item-id="CMScrewdriver"][data-footprint="${footprint}"]`)
      .waitFor();
  }
  await page.getByRole("button", { name: /^Back:/ }).click();
  await packScrewdriver("1x2");
  const screwdriverCells = page.locator(
    '[data-item-id="CMScrewdriver"] .grid-filled',
  );
  assert.deepEqual(
    await screwdriverCells.evaluateAll((cells) =>
      cells.map((cell) => {
        const style = getComputedStyle(cell);
        return [
          style.borderTopWidth,
          style.borderRightWidth,
          style.borderBottomWidth,
          style.borderLeftWidth,
        ];
      }),
    ),
    [
      ["0px", "1px", "1px", "1px"],
      ["1px", "1px", "0px", "1px"],
    ],
  );
  await page.screenshot({
    path: path.join(files, "backpack-dividers-phone.png"),
    timeout: 30000,
  });
  await close();
  await page.getByRole("button", { name: /^Belt:/ }).click();
  await btn("Replace item").click();
  await pick("CMBeltUtility");
  assert.equal((await draft()).slots.belt.id, "CMBeltUtility");
  await packScrewdriver("2x2");
  await page.getByText("Rigid slots · 2 × 2 cells per item").waitFor();
  assert.equal(
    await page
      .getByRole("dialog")
      .evaluate((d) => d.scrollWidth <= d.clientWidth),
    true,
  );
  assert.equal(
    await page
      .getByRole("region", { name: "Storage grid" })
      .evaluate((grid) => grid.scrollWidth <= grid.clientWidth + 1),
    true,
  );
  await page.screenshot({
    path: path.join(files, "toolbelt-phone.png"),
    timeout: 30000,
  });
  await close();
  await page.getByRole("button", { name: /^Uniform:/ }).click();
  await btn("Attach webbing").click();
  await pick("CMWebbing");
  await packScrewdriver("2x2");
  await page.getByText("4/12 cells", { exact: true }).waitFor();
  const equippedWebbing = (await draft()).slots.jumpsuit.webbing;
  assert.equal(equippedWebbing.id, "CMWebbing");
  assert.equal(equippedWebbing.contents[0].id, "CMScrewdriver");
  await close();
  await page.getByRole("button", { name: /^Containers \d+$/ }).click();
  await page.getByRole("button", { name: /^Uniform webbing:/ }).click();
  await page.getByText("4/12 cells", { exact: true }).waitFor();
  await close();
  await btn("Share build").click();
  const webbingLink = await page
    .getByRole("dialog")
    .getByRole("textbox")
    .first()
    .inputValue();
  const webbingContext = await browser.newContext();
  const webbingPage = await webbingContext.newPage();
  await webbingPage.goto(webbingLink);
  await webbingPage.getByText("Webbing attached", { exact: true }).waitFor();
  await webbingContext.close();
  await close();
  await page.getByLabel("Almayer role").selectOption("CMHospitalCorpsman");
  await btn("Keep current equipment").click();
  assert.equal((await draft()).role, "CMHospitalCorpsman");
  await page.getByLabel("Almayer role").selectOption("CMDoctor");
  await btn("Spawn gear only").click();
  assert.equal((await draft()).slots.jumpsuit.id, "CMScrubsBlue");
  await btn("Left ear: Empty").click();
  await pick("CMHeadsetMedical");
  await page.getByRole("heading", { name: "Headset key sockets" }).waitFor();
  await btn("Choose comms-key-3 attachment").click();
  await pick("CMEncryptionKeyEngineer");
  assert.equal((await draft()).slots.ears.attachments["comms-key-3"].id, "CMEncryptionKeyEngineer");
  await close();
  const radioDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: /Export gear card/ }).click();
  const radioCard = path.join(files, "headset-gear-card.png");
  await (await radioDownload).saveAs(radioCard);
  const radioCredits = credits[catalog.items.CMEncryptionKeyEngineer.icon];
  assert.ok((await readFile(radioCard)).includes(Buffer.from(radioCredits.rsi)));
  await page.getByLabel("Almayer role").selectOption("CMPilotDropship");
  await btn("Load starting gear").click();
  assert.equal((await draft()).slots.ears.id, "CMHeadsetPilot");
  await page.getByLabel("Almayer role").selectOption("CMRifleman");
  await btn("Keep current equipment").click();
  await importRiflemanFixture();
  await page.getByRole("button", { name: /^Equipment \d+$/ }).click();
  await page.getByRole("button", { name: /^Uniform:/ }).click();
  await btn("Attach webbing").click();
  await pick("CMWebbingHolster");
  await btn("Pack item").click();
  await page.getByLabel("Search items").fill("M44 combat revolver");
  for (const variant of ["Standard load", "Empty", "Marksman"])
    await page
      .locator("dialog .pick-list button")
      .filter({ hasText: "M44 combat revolver · " + variant })
      .first()
      .waitFor();
  await page
    .locator("dialog .pick-list button")
    .filter({ hasText: "M44 combat revolver · Marksman" })
    .first()
    .click();
  await close();
  await page.getByRole("button", { name: /^Guns \d+$/ }).click();
  await page
    .getByRole("button", {
      name: /Uniform webbing.*M44 combat revolver · Marksman/i,
    })
    .waitFor();
  await page.getByRole("button", { name: /^Equipment \d+$/ }).click();
  await btn("Right hand: Empty").click();
  const tagFilter = page.getByLabel("Filter by item tag");
  await tagFilter.selectOption("Weapons");
  await page.getByLabel("Search items").fill("M4SPR");
  await page.getByRole("button", { name: /M4SPR battle rifle/i }).first().waitFor();
  assert.equal(await page.locator(".pick-list").getByText(/M4SPR magazine/i).count(), 0);
  await tagFilter.selectOption("");
  await pick("RMCBoxMagazineRifleM54C");
  await close();
  await page.getByRole("button", { name: /^Left hand:/ }).click();
  await btn("Replace item").click();
  await pick("CMPillBicaridine");
  await close();
  assert.equal((await draft()).hands.right.id, "RMCBoxMagazineRifleM54C");
  assert.equal((await draft()).hands.left.id, "CMPillBicaridine");
  await btn("Open checklist").click();
  await page.getByText("Ask Medical for loose bicaridine pills if available.").waitFor();
  await btn("Edit pickups").click();
  await page.getByLabel("Source for RMCBoxMagazineRifleM54C").selectOption("@craft");
  await page.locator(".check-row").getByText(/one sheet of cardboard per box/).waitFor();
  assert.equal(
    await page.getByRole("dialog").evaluate((d) => d.scrollWidth <= d.clientWidth),
    true,
  );
  await close();
  await btn("Loadouts").click();
  await page.getByRole("button", { name: /^Starting gear/ }).click();
  assert.equal((await draft()).slots.ears.id, "CMVendorHeadsetSquad");
  assert.equal((await draft()).slots.head.id, "ArmorHelmetM10");
  await btn("Open checklist").click();
  assert.equal(await page.getByText(/Squad headset ×1/).count(), 1);
  await close();
  await btn("Back: Empty").click();
  await pick("RMCBoxBulletsRifle");
  await close();
  assert.equal((await draft()).slots.back.id, "RMCBoxBulletsRifle");
  const ammoBox = page.getByRole("button", { name: /^Back:.*rifle ammunition box/i });
  const boxIcon = catalog.items.RMCBoxBulletsRifle.icon;
  await ammoBox.locator(`img[src$="${boxIcon}"]`).evaluate(image => image.decode());
  assert.match(credits[boxIcon].state, /rifle_ammo_full_rounds_color/);
  await btn("Right hand: Empty").click();
  await pick("CMPillCanister");
  assert.equal(await page.getByRole("textbox", { name: "Item label", exact: true }).count(), 0);
  await btn("Edit label").click();
  await page.getByRole("textbox", { name: "Item label", exact: true }).fill("MB");
  await close();
  assert.equal((await draft()).hands.right.label, "MB");
  await page.getByRole("button", { name: /^Right hand:.*pill bottle/i }).getByText("MB", { exact: true }).waitFor();
  async function bottleCard(name) {
    const pending = page.waitForEvent("download");
    await page.getByRole("button", { name: /Export gear card/ }).click();
    const file = path.join(files, name + ".png");
    await (await pending).saveAs(file);
    return PNG.sync.read(await readFile(file)).data;
  }
  const hidden = await bottleCard("pill-bottle-hidden");
  await page.getByLabel("Include pill bottle contents in PNG").check();
  const shown = await bottleCard("pill-bottle-shown");
  assert.ok(!hidden.equals(shown));
  await page.getByRole("button", { name: /^Right hand:.*pill bottle/i }).click();
  await btn("Replace item").click();
  await pick("CMMiniTank");
  await page.getByLabel("Preview filled tank").check();
  assert.equal((await draft()).hands.right.filledPreview, true);
  const filledTank = catalog.items.CMMiniTank.filledIcon;
  await page.getByRole("dialog").locator(`img[src$="${filledTank}"]`).evaluate(image => image.decode());
  await close();
  await btn("Loadouts").click();
  await page.getByLabel("Save as").fill("Phone test build");
  await btn("Save current loadout").click();
  await btn("Loadouts").click();
  await page.getByRole("button", { name: /Empty loadout Start/ }).click();
  await page.reload();
  await btn("Loadouts").click();
  await btn("Phone test build").click();
  assert.equal((await draft()).name, "Phone test build");
  assert.equal((await draft()).hands.right.filledPreview, true);
  await page.getByRole("button", { name: /^Back:/ }).click();
  await btn("Replace item").click();
  await pick("CMBackpackMarine");
  const emptyCell = page.getByRole("button", { name: "Pack item from grid", exact: true }).first();
  assert.match(await emptyCell.evaluate(slot => slot.style.gridRow), /span 2/);
  assert.match(await emptyCell.evaluate(slot => slot.style.gridColumn), /span 21/);
  await emptyCell.click();
  await pick("CMSurgicalCaseFilled");
  await page.getByRole("heading", { name: "Pack an item" }).waitFor();
  await pick("CMSurgicalCaseFilled");
  const cases = page.getByRole("button", { name: "Open surgical case in grid", exact: true });
  await cases.nth(1).waitFor();
  assert.equal(await cases.count(), 2);
  assert.deepEqual((await draft()).slots.back.contents.map(g => g.q), [1, 1]);
  await cases.nth(1).click();
  await page.getByRole("heading", { name: "Surgical case", exact: true }).waitFor();
  await btn("Edit label").click();
  await page.getByRole("textbox", { name: "Item label", exact: true }).fill("CASE 2");
  assert.deepEqual((await draft()).slots.back.contents.map(g => g.label), [undefined, "CASE 2"]);
  await btn("Parent container").click();
  await page.getByRole("heading", { name: "Pack an item" }).waitFor();
  await close();
  const legacy = await draft();
  legacy.slots.back.contents = [{ id: "CMSurgicalCaseFilled", q: 2 }];
  await btn("Import code").click();
  await page.getByRole("dialog").getByRole("textbox").fill(
    "RMC1." + Buffer.from(JSON.stringify(legacy)).toString("base64url"),
  );
  await btn("Import loadout").click();
  await page.getByRole("button", { name: /^Back:/ }).click();
  await cases.nth(1).click();
  await btn("Edit label").click();
  await page.getByRole("textbox", { name: "Item label", exact: true }).fill("OLD CASE");
  assert.deepEqual((await draft()).slots.back.contents.map(g => [g.q, g.label]), [
    [1, undefined], [1, "OLD CASE"],
  ]);
  await close();
  await page.getByRole("button", { name: /^Back:/ }).click();
  const leftCase = await cases.first().boundingBox();
  const rightCase = await cases.nth(1).boundingBox();
  await page.mouse.move(rightCase.x + rightCase.width / 2, rightCase.y + rightCase.height / 2);
  await page.mouse.down();
  await page.mouse.move(leftCase.x + leftCase.width / 2, leftCase.y + leftCase.height / 2, { steps: 8 });
  await page.locator(".pack-drag-preview").getByText("OLD CASE", { exact: true }).waitFor();
  await cases.first().getByText("OLD CASE", { exact: true }).waitFor();
  assert.deepEqual((await draft()).slots.back.contents.map(g => g.label), [undefined, "OLD CASE"]);
  await page.mouse.up();
  await page.locator(".pack-drag-preview").waitFor({ state: "detached" });
  await cases.first().getByText("OLD CASE", { exact: true }).waitFor();
  assert.deepEqual((await draft()).slots.back.contents.map(g => g.label), ["OLD CASE", undefined]);
  assert.equal((await cases.first().boundingBox()).x, leftCase.x);
  const touch = await page.context().newCDPSession(page);
  await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const touchPoint = (tile) => ({ x: tile.x + tile.width / 2, y: tile.y + tile.height / 2 });
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touchPoint(leftCase)] });
  await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [touchPoint(rightCase)] });
  await page.locator(".pack-drag-preview").getByText("OLD CASE", { exact: true }).waitFor();
  await cases.nth(1).getByText("OLD CASE", { exact: true }).waitFor();
  assert.deepEqual((await draft()).slots.back.contents.map(g => g.label), ["OLD CASE", undefined]);
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cases.nth(1).getByText("OLD CASE", { exact: true }).waitFor();
  await touch.detach();
  await close();
  await page.getByLabel("Almayer role").selectOption("CMHospitalCorpsman");
  await btn("Keep current equipment").click();
  await btn("Loadouts").click();
  await page.getByRole("button", { name: /Empty loadout Start/ }).click();
  const unpackedTab = () => page.getByRole("button", { name: /^Unpacked items/ });
  await btn("Vendors").click();
  await btn("ASRS squad medical gear rack").click();
  const mandatory = btn("Take Mandatory medical kit");
  await btn("Show contents of Mandatory medical kit").click();
  await page.locator(".vendor-offer").filter({ has: mandatory })
    .getByText("HF2 health analyzer ×1", { exact: true }).waitFor();
  await mandatory.click();
  assert.equal(await mandatory.isDisabled(), true);
  await btn("Undo purchase of Mandatory medical kit").click();
  assert.equal(await mandatory.isEnabled(), true);
  await mandatory.click();
  await close();
  await btn("ASRS squad medical equipment rack").click();
  await page.getByLabel("Search rack", { exact: true }).fill("corpsman backpack");
  assert.equal(await btn("Show contents of UNMC corpsman backpack").count(), 0);
  await btn("Take UNMC corpsman backpack").click();
  await page.getByLabel("Search rack", { exact: true }).fill("helmet");
  const helmetOffer = page.locator(".vendor-offer-row button").filter({ hasText: /helmet/i }).first();
  await helmetOffer.click();
  assert.ok((await draft()).slots.head);
  await close();
  await unpackedTab().click();
  const tray = page.getByRole("region", { name: "Unpacked gear" });
  await tray.getByRole("button", { name: "UNMC corpsman backpack", exact: true }).click();
  await btn("Equip to Back").click();
  await page.getByRole("button", { name: /^Equipment \d+$/ }).click();
  await page.getByRole("button", { name: /^Back: UNMC corpsman backpack/ }).click();
  await btn("Pack item").click();
  await page.getByRole("switch", { name: "Unpacked only", checked: false }).click();
  await page.getByRole("button", { name: /^HF2 health analyzer ×1/ }).click();
  const medic = await draft();
  assert.equal(medic.slots.back.contents[0].id, "CMHealthAnalyzer");
  assert.match(medic.slots.back.contents[0].vendorOffer, /Medical Set \(Mandatory\)/);
  await close();
  await unpackedTab().click();
  assert.equal(await tray.getByRole("button", { name: "HF2 health analyzer", exact: true }).count(), 0);
  const stethoscope = tray.getByRole("button", { name: "Stethoscope", exact: true });
  const placement = page.getByRole("dialog", { name: "Stethoscope" });
  await stethoscope.click();
  await placement.waitFor();
  await page.keyboard.press("Escape");
  await placement.waitFor({ state: "hidden" });
  await stethoscope.click();
  await placement.getByRole("button", { name: "Pack into Back · UNMC corpsman backpack" }).click();
  await placement.waitFor({ state: "hidden" });
  assert.ok((await draft()).slots.back.contents.some((g) => g.id === "RMCStethoscope"));
  const packedMedic = await draft();
  await page.reload();
  await page.getByRole("button", { name: /^Back: UNMC corpsman backpack/ }).click();
  await btn("Unequip").click();
  const returned = await draft();
  assert.deepEqual(returned.unpacked.at(-1), packedMedic.slots.back);
  assert.deepEqual(returned.purchases, packedMedic.purchases);
  await unpackedTab().click();
  await tray.getByRole("button", { name: "UNMC corpsman backpack", exact: true }).click();
  await btn("Equip to Back").click();
  assert.deepEqual((await draft()).slots.back, packedMedic.slots.back);
  await btn("Open checklist").click();
  await page.getByText(/essential medical set/i).first().waitFor();
  await close();
  await page.getByLabel("Almayer role").selectOption("CMRifleman");
  await btn("Keep current equipment").click();
  await page.getByLabel("Almayer role").selectOption("CMHospitalCorpsman");
  await btn("Load starting gear").click();
  await btn("Vendors").click();
  await btn("ASRS squad medical gear rack").click();
  await btn("Unpack remaining kit").click();
  await page.getByLabel("Search rack", { exact: true }).fill("trauma");
  await page.getByRole("button", { name: /Take .*trauma/i }).first().click();
  await page.getByText("43 Standard points left", { exact: true }).waitFor();
  await close();
  await page.getByText("Medbay", { exact: true }).click();
  await btn("We-Ya-Med Plus").click();
  await page.locator(".vendor-offer-row button:enabled").first().click();
  const stock = await page.locator(".vendor-offer-row .mono").first().innerText();
  await close();
  await unpackedTab().click();
  assert.equal(await tray.getByRole("button", { name: "Penlight", exact: true }).count(), 0);
  const purchased = await draft();
  await btn("Loadouts").click();
  await page.getByLabel("Save as").fill("Medic purchases");
  await btn("Save current loadout").click();
  await btn("Loadouts").click();
  await page.getByRole("button", { name: /Empty loadout Start/ }).click();
  assert.equal((await draft()).purchases, undefined);
  await page.reload();
  await btn("Loadouts").click();
  await btn("Medic purchases").click();
  assert.deepEqual((await draft()).unpacked, purchased.unpacked);
  assert.deepEqual((await draft()).purchases, purchased.purchases);
  await btn("Vendors").click();
  await btn("ASRS squad medical gear rack").click();
  await page.getByText("43 Standard points left", { exact: true }).waitFor();
  assert.equal(await mandatory.isDisabled(), true);
  await btn("Undo purchase of Trauma kit · Ten").click();
  await page.getByText("45 Standard points left", { exact: true }).waitFor();
  await close();
  await page.getByText("Medbay", { exact: true }).click();
  await btn("We-Ya-Med Plus").click();
  assert.equal(await page.locator(".vendor-offer-row .mono").first().innerText(), stock);
  await page.locator(".vendor-undo").first().click();
  assert.notEqual(await page.locator(".vendor-offer-row .mono").first().innerText(), stock);
  await close();
  await btn("ASRS squad medical equipment rack").click();
  await btn("Choose M3-L pattern light armor").click();
  await btn("Padded").click();
  assert.equal((await draft()).slots.outerClothing.id, "RMCArmorM3LightPadded");
  assert.equal(await btn("Choose M3-L pattern light armor").isDisabled(), true);
  await btn("Undo purchase of M3-L pattern light armor").click();
  assert.equal((await draft()).slots.outerClothing, undefined);
  assert.equal(await btn("Choose M3-L pattern light armor").isEnabled(), true);
  await close();
  await btn("ASRS weapons rack").click();
  await btn("Take M4SPR battle rifle").click();
  await close();
  await btn("AEGIS Armaments squad attachments vendor").click();
  await btn("Take Magnetic harness").click();
  await close();
  await unpackedTab().click();
  await btn("M4SPR battle rifle").click();
  await btn("Equip to Right hand").click();
  await page.reload();
  await btn("Right hand: M4SPR battle rifle").click();
  await btn("Choose rmc-aslot-rail attachment").click();
  await page.getByRole("switch", { name: "Unpacked only", checked: false }).click();
  await page.getByRole("button", { name: /^Magnetic harness ×1/ }).click();
  const mounted = await draft();
  assert.equal(mounted.hands.right.attachments["rmc-aslot-rail"].id, "RMCAttachmentMagneticHarness");
  await btn("Remove attachment from Rail").click();
  assert.equal(await btn("Remove attachment from Rail").count(), 0);
  const unmounted = await draft();
  assert.equal(unmounted.unpacked.at(-1).id, "RMCAttachmentMagneticHarness");
  assert.deepEqual(unmounted.purchases, mounted.purchases);
  await close();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.deepEqual(errors, []);
  assert.deepEqual(failed, []);
  assert.deepEqual(external, []);
  console.log(
    "PASS: editable pickup routes and shared instructions, cardboard and Medical options, gear planning, PNG export, and desktop/phone at the project subpath. All requests same-origin.",
  );
} finally {
  await browser?.close();
  await new Promise((r) => server.close(r));
}
