import {
  base,
  carrySlots,
  gunAttachments,
  equipmentLayers,
  bootItem,
  bootSocket,
  frameBounds,
  hands,
  itemName,
  label,
  loadoutLocations,
  mountLabel,
  slots,
  wearSlots,
  type Build,
  type Catalog,
  type Credit,
  type Gear,
  gearIcon,
  gearLabel,
} from "./types";
import { fit, footprintEdges, gridGeometry, type Cell } from "./packing";
export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function chunk(type: string, data: Uint8Array) {
  const bytes = new Uint8Array(data.length + 12),
    view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(new TextEncoder().encode(type), 4);
  bytes.set(data, 8);
  let crc = 0xffffffff;
  for (const x of bytes.subarray(4, -4)) {
    crc ^= x;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  view.setUint32(bytes.length - 4, (crc ^ 0xffffffff) >>> 0);
  return bytes;
}
export async function exportCard(
  c: Catalog,
  b: Build,
  credits: Record<string, Credit>,
  { showPillContents = false } = {},
) {
  const showContents = (g: Gear) =>
    showPillContents || !c.items[g.id]?.tags.includes("PillCanister");
  const locations = loadoutLocations(c, b, showContents);
  const storagePanels = locations.flatMap(({ gear: g, location, name }) => {
    if (!showContents(g)) return [];
    const installed = location.trail.at(-1) === "webbing",
      item = c.items[g.id];
    if (!(installed ? item?.attachedStorage : item?.storage)) return [];
    return [
      {
        kind: "storage" as const,
        name,
        g,
        layout: fit(c, g, undefined, installed),
      },
    ];
  });
  const gunPanels = locations
    .filter(({ gear: g }) => c.items[g.id]?.gun)
    .map(({ gear: g, name }) => ({
      kind: "gun" as const,
      name,
      g,
      mounts: gunAttachments(c, g),
    }));
  const visorPanels = locations.flatMap(({ gear: g, name }) => {
    const sockets = c.items[g.id]?.visorSlots;
    if (!sockets) return [];
    const mounts = Object.entries(sockets).flatMap(([key, issued], i) => {
      const selected = g.attachments?.[key]?.id,
        id = selected || issued;
      return id ? [{ key: "Socket " + (i + 1), id, supplied: !selected }] : [];
    });
    return [
      { kind: "gun" as const, g, name: name + " / internal visors", mounts },
    ];
  });
  const bootPanels = locations.flatMap(({ gear: g, name }) => {
    const id = bootItem(c, g);
    return id
      ? [
          {
            kind: "gun" as const,
            g,
            name: name + " / boot knife socket",
            mounts: [
              { key: "Knife", id, supplied: !g.attachments?.[bootSocket] },
            ],
          },
        ]
      : [];
  });
  const headsetPanels = locations.flatMap(({ gear: g, name }) =>
    Object.values(c.items[g.id]?.mounts || {}).some((m) => m.radioKey)
      ? [
          {
            kind: "gun" as const,
            name: name + " / headset keys",
            g,
            mounts: gunAttachments(c, g),
          },
        ]
      : [],
  );
  const attachmentPanels = [
    ...gunPanels,
    ...visorPanels,
    ...bootPanels,
    ...headsetPanels,
  ];
  const used = new Set<string>(),
    images = new Map<string, HTMLImageElement>();
  for (const id of [
    ...locations.map((l) => l.gear.id),
    ...attachmentPanels.flatMap((p) => p.mounts.map((m) => m.id)),
  ]) {
    const icon = c.items[id]?.icon;
    if (icon && credits[icon]) used.add(icon);
  }
  for (const { gear } of locations)
    for (const file of [
      gearIcon(c.items[gear.id], gear),
      ...equipmentLayers(c, gear).map((layer) => layer.file),
    ])
      if (file && credits[file]) used.add(file);
  await Promise.all(
    [...used].map(async (key) => {
      const im = new Image();
      im.src = base() + "data/" + key;
      await im.decode();
      images.set(key, im);
    }),
  );
  const width = 1240,
    panelWidth = 451,
    panelX = 298,
    startY = 124;
  const heights = [startY, startY];
  const palette = ["#f5c65f", "#85dde7", "#c6a5ed"];
  const panels = [...storagePanels, ...attachmentPanels].map((panel, i) => {
    const col = heights[0] <= heights[1] ? 0 : 1;
    const position = {
      x: panelX + col * (panelWidth + 16),
      y: heights[col],
      color: palette[i % palette.length],
    };
    let height: number;
    let cell = 0;
    if (panel.kind === "storage") {
      const { columns, rows } = gridGeometry(panel.layout.grid);
      cell = Math.max(
        2,
        Math.min(
          panel.layout.fixed ? 24 : 26,
          Math.floor((panelWidth - 28) / Math.max(1, columns)),
        ),
      );
      height = 78 + Math.max(22, rows * cell);
      if (panel.layout.missing) height += 23;
    } else height = 82 + panel.mounts.length * 30;
    heights[col] += height + 12;
    return { ...panel, ...position, height, cell };
  });
  const carryY = Math.max(...heights, startY + 436) + 6;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = carryY + 154;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  function rect(x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  rect(0, 0, width, canvas.height, "#101519");
  function text(
    value: string,
    x: number,
    y: number,
    font: string,
    color: string,
    max: number,
  ) {
    ctx.font = font;
    ctx.fillStyle = color;
    let t = value;
    while (t.length > 1 && ctx.measureText(t).width > max) t = t.slice(0, -1);
    ctx.fillText(t === value ? t : t.slice(0, -1) + "…", x, y);
  }
  function sprite(
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    gear?: Gear,
  ) {
    drawSprite(id, x, y, w, h, gear);
    const tag = gearLabel(c.items[id], gear);
    if (!tag || w < 12 || h < 12) return;
    const size = Math.min(15, h - 4);
    ctx.font = "bold " + size + "px monospace";
    const badge = Math.min(w - 2, Math.ceil(ctx.measureText(tag).width) + 6);
    rect(x + 1, y + h - size - 2, badge, size + 1, "#101519");
    ctx.fillStyle = "#fff3cf";
    ctx.fillText(tag, x + 3, y + h - 4, badge - 4);
  }
  function drawSprite(
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    gear?: Gear,
  ) {
    const layers = gear ? equipmentLayers(c, gear) : [];
    if (layers.length > 1 && w > 3 && h > 3) {
      const bounds = frameBounds(layers),
        scale = Math.min((w - 3) / bounds.w, (h - 3) / bounds.h);
      const left = x + (w - bounds.w * scale) / 2,
        top = y + (h - bounds.h * scale) / 2;
      for (const layer of layers) {
        const image = images.get(layer.file);
        if (image)
          ctx.drawImage(
            image,
            Math.round(left + (layer.x - bounds.x) * scale),
            Math.round(top + (layer.y - bounds.y) * scale),
            Math.max(1, Math.round(layer.w * scale)),
            Math.max(1, Math.round(layer.h * scale)),
          );
      }
      return;
    }
    const im = images.get(gearIcon(c.items[id], gear) || "");
    if (im && w > 2 && h > 2) {
      const scale = Math.min((w - 3) / im.width, (h - 3) / im.height);
      const iw = Math.max(1, Math.floor(im.width * scale)),
        ih = Math.max(1, Math.floor(im.height * scale));
      ctx.drawImage(
        im,
        Math.round(x + (w - iw) / 2),
        Math.round(y + (h - ih) / 2),
        iw,
        ih,
      );
    } else if (w > 14 && h > 14)
      text(
        "?",
        x + w / 2 - 4,
        y + h / 2 + 5,
        "bold 12px monospace",
        "#a8bbc6",
        w,
      );
  }
  function slot(key: string, x: number, y: number, w: number, h: number) {
    const hand = Object.hasOwn(hands, key),
      g = hand ? b.hands[key] : b.slots[key];
    rect(x, y, w, h, "#30414b");
    rect(x + 1, y + 1, w - 2, h - 2, "#172128");
    text(
      (hand ? hands[key] : slots[key][0]).toUpperCase(),
      x + 6,
      y + 14,
      "bold 10px monospace",
      "#a9c6d1",
      w - 10,
    );
    if (g) {
      sprite(g.id, x + 6, y + 17, w - 12, h - 35, g);
      text(
        label(itemName(c, g.id)),
        x + 6,
        y + h - 7,
        "11px sans-serif",
        "#e9f0ef",
        w - 12,
      );
    } else
      text(
        "—",
        x + w / 2 - 4,
        y + h / 2 + 6,
        "14px monospace",
        "#82929c",
        w - 10,
      );
  }
  rect(24, 25, 32, 3, palette[0]);
  text(
    "RMC14  /  LOADOUT MAKER",
    68,
    32,
    "bold 14px monospace",
    palette[0],
    600,
  );
  text(b.name, 24, 77, "bold 43px sans-serif", "#faf5e8", 1190);
  text(
    c.roles[b.role].name + "   /   " + c.roles[b.role].ship,
    26,
    101,
    "15px monospace",
    "#b5c7cc",
    1190,
  );
  text("WORN GEAR", 24, startY + 17, "bold 15px monospace", palette[0], 244);
  wearSlots.forEach((key, i) =>
    slot(key, 24 + (i % 3) * 84, startY + 30 + Math.floor(i / 3) * 92, 78, 86),
  );
  for (const p of panels) {
    const { x, y, color } = p;
    rect(x, y, panelWidth, p.height - 4, "#202a30");
    rect(x, y, 3, p.height - 4, color);
    text(
      p.name.toUpperCase(),
      x + 14,
      y + 20,
      "bold 12px monospace",
      color,
      panelWidth - 25,
    );
    text(
      label(itemName(c, p.g.id)) + (p.g.q > 1 ? " ×" + p.g.q : ""),
      x + 14,
      y + 44,
      "bold 18px sans-serif",
      "#f1f0e6",
      panelWidth - 26,
    );
    if (p.kind === "gun") {
      if (c.items[p.g.id]?.gun)
        sprite(p.g.id, x + panelWidth - 117, y + 6, 102, 40, p.g);
      if (!p.mounts.length)
        text(
          "No fitted attachments",
          x + 14,
          y + 67,
          "14px sans-serif",
          "#bacbd1",
          panelWidth - 26,
        );
      p.mounts.forEach((mount, i) => {
        const row = y + 55 + i * 30;
        rect(x + 14, row, panelWidth - 28, 27, "#151d23");
        sprite(mount.id, x + 19, row + 1, 27, 25);
        text(
          mountLabel(mount.key).toUpperCase(),
          x + 52,
          row + 18,
          "bold 11px monospace",
          color,
          88,
        );
        text(
          label(itemName(c, mount.id)) + (mount.supplied ? " · issued" : ""),
          x + 145,
          row + 18,
          "13px sans-serif",
          "#edf1ec",
          panelWidth - 160,
        );
      });
      continue;
    }
    const { layout, cell } = p,
      bounds = gridGeometry(layout.grid),
      gx = x + 14,
      gy = y + 54;
    const paint = (point: Cell, fill: string) => {
      const [u, v] = bounds.position(point);
      rect(gx + u * cell, gy + v * cell, cell - 1, cell - 1, fill);
    };
    for (const point of layout.grid) paint(point, "#36454f");
    for (const placement of layout.placements) {
      const edges = footprintEdges(placement.cells);
      for (const point of placement.cells) {
        const [top, right, bottom, left] = edges(point).map((edge) =>
          edge ? 1 : 0,
        );
        const [u, v] = bounds.position(point);
        rect(
          gx + u * cell + left,
          gy + v * cell + top,
          cell - left - right,
          cell - top - bottom,
          "#46626b",
        );
      }
      const xs = placement.cells.map(([u]) => u),
        ys = placement.cells.map(([, v]) => v);
      const [u, v] = bounds.position([Math.min(...xs), Math.max(...ys)]);
      sprite(
        placement.id,
        gx + u * cell,
        gy + v * cell,
        (Math.max(...xs) - Math.min(...xs) + 1) * cell,
        (Math.max(...ys) - Math.min(...ys) + 1) * cell,
        p.g.contents?.[placement.index],
      );
    }
    const foot = gy + Math.max(22, bounds.rows * cell);
    text(
      layout.total
        ? layout.used +
            " / " +
            layout.total +
            " cells" +
            (layout.state === "unknown" ? " · fit unverified" : "")
        : "Storage grid unavailable",
      gx,
      foot + 14,
      "11px monospace",
      "#b9cbd1",
      panelWidth - 28,
    );
    if (layout.missing)
      text(
        layout.missing +
          " unplaced · " +
          p.g.contents
            ?.filter(
              (g, index) =>
                layout.placements.filter((r) => r.index === index).length < g.q,
            )
            .map((g) => itemName(c, g.id))
            .join(", "),
        gx,
        foot + 33,
        "12px sans-serif",
        color,
        panelWidth - 28,
      );
  }
  text("CARRY SLOTS", 24, carryY + 13, "bold 15px monospace", palette[1], 210);
  carrySlots.forEach((key, i) => slot(key, 24 + i * 150, carryY + 23, 142, 81));
  text(
    "UNOFFICIAL  /  CATALOG " + c.revision.slice(0, 8),
    24,
    canvas.height - 31,
    "14px monospace",
    "#a9b1a0",
    810,
  );
  text(
    "RMC14 sprite credits and licenses embedded in PNG metadata (Credits).",
    24,
    canvas.height - 11,
    "13px monospace",
    "#a9b1a0",
    810,
  );
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(Error("PNG export failed"))),
      "image/png",
    ),
  );
  const png = new Uint8Array(await blob.arrayBuffer());
  const metadata = JSON.stringify({
    revision: c.revision,
    changes:
      "Inventory frames and filled ammo layers, cropped and scaled with nearest-neighbor sampling.",
    assets: [...used].map((k) => ({
      ...credits[k],
      terms: licenseUrl(credits[k].license),
    })),
  });
  const itxt = chunk(
    "iTXt",
    new TextEncoder().encode("Credits\0\0\0\0\0" + metadata),
  );
  download(
    new Blob([png.slice(0, -12), itxt, png.slice(-12)], { type: "image/png" }),
    (b.name.replace(/[^a-zA-Z0-9 -]/g, "").trim() || "Loadout") + ".png",
  );
}
export function licenseUrl(license: string) {
  return license === "CC0-1.0"
    ? "https://creativecommons.org/publicdomain/zero/1.0/"
    : "https://creativecommons.org/licenses/" +
        license.slice(3, -4).toLowerCase() +
        "/" +
        license.slice(-3) +
        "/";
}
