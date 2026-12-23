import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { PNG } from "pngjs";

function decodeFrame(bytes) {
  // Some upstream frames carry bytes after IEND. Parse only the PNG stream
  // while letting pngjs validate its chunks and checksums.
  for (let offset = 8; offset + 12 <= bytes.length; ) {
    const next = offset + 12 + bytes.readUInt32BE(offset);
    if (next > bytes.length) break;
    if (bytes.toString("ascii", offset + 4, offset + 8) === "IEND")
      return PNG.sync.read(bytes.subarray(0, next));
    offset = next;
  }
  return PNG.sync.read(bytes);
}

function composite(target, layer, tint) {
  const rgb = /^#[a-f0-9]{6}$/i.test(tint || "")
    ? [1, 3, 5].map((i) => parseInt(tint.slice(i, i + 2), 16) / 255)
    : [1, 1, 1];
  for (let i = 0; i < target.data.length; i += 4) {
    const alpha = layer.data[i + 3] / 255;
    if (!alpha) continue;
    const behind = (target.data[i + 3] / 255) * (1 - alpha),
      combined = alpha + behind;
    for (let ch = 0; ch < 3; ch++)
      target.data[i + ch] = Math.round(
        (layer.data[i + ch] * rgb[ch] * alpha + target.data[i + ch] * behind) /
          combined,
      );
    target.data[i + 3] = Math.round(combined * 255);
  }
}

export function sprites(textures, out, revision, warn, reagents = new Map()) {
  const credits = {},
    metadata = new Map();
  const frames = {};
  const normalize = (source) =>
    typeof source === "string"
      ? source.replace(/^\/?Textures\//, "").replace(/^\//, "")
      : undefined;
  function readMetadata(rsi) {
    if (typeof rsi !== "string" || rsi.includes("..") || !rsi.endsWith(".rsi"))
      return;
    if (metadata.has(rsi)) return metadata.get(rsi);
    let m;
    try {
      const candidate = JSON.parse(
        fs
          .readFileSync(path.join(textures, rsi, "meta.json"), "utf8")
          .replace(/^\uFEFF/, ""),
      );
      if (
        /^(CC-BY(-SA)?-(3\.0|4\.0)|CC0-1\.0)$/i.test(candidate.license) &&
        candidate.copyright?.trim() &&
        !/^(unknown|todo)$/i.test(candidate.copyright.trim()) &&
        candidate.size?.x > 0 &&
        candidate.size.x <= 256 &&
        candidate.size?.y > 0 &&
        candidate.size.y <= 256
      )
        m = candidate;
    } catch {
      /* individual fallbacks are handled by icon() */
    }
    metadata.set(rsi, m);
    return m;
  }
  function save(source, layers) {
    const rsi = normalize(source),
      m = readMetadata(rsi);
    const layerSources = [
      ...new Set(layers.map((l) => normalize(l.sprite) || rsi)),
    ];
    if (
      !m ||
      !layers.length ||
      layerSources.some((dir) => {
        const meta = readMetadata(dir);
        return (
          meta?.license !== m.license ||
          meta.size.x !== m.size.x ||
          meta.size.y !== m.size.y
        );
      }) ||
      layers.some(
        ({ state, sprite }) =>
          !readMetadata(normalize(sprite) || rsi).states.some(
            (s) => s.name === state,
          ) || !/^[-\w .]+$/.test(state),
      )
    )
      return;
    const key = createHash("sha256")
      .update(
        rsi +
          "/" +
          (layers.length === 1 && !layers[0].color && !layers[0].sprite
            ? layers[0].state
            : JSON.stringify(layers)),
      )
      .digest("hex")
      .slice(0, 16);
    const file = "sprites/" + key + ".png";
    if (credits[file]) return file;
    const { x: w, y: h } = m.size,
      frame = new PNG({ width: w, height: h });
    try {
      for (const { state, color, sprite } of layers) {
        const image = decodeFrame(
          fs.readFileSync(
            path.join(textures, normalize(sprite) || rsi, state + ".png"),
          ),
        );
        if (image.width < w || image.height < h) return;
        const first = new PNG({ width: w, height: h });
        PNG.bitblt(image, first, 0, 0, w, h, 0, 0);
        composite(frame, first, color);
      }
    } catch {
      return;
    }
    let left = w,
      top = h,
      right = -1,
      bottom = -1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (frame.data[(y * w + x) * 4 + 3]) {
          left = Math.min(left, x);
          top = Math.min(top, y);
          right = Math.max(right, x);
          bottom = Math.max(bottom, y);
        }
    if (right < 0) return;
    const trimmed = new PNG({
      width: right - left + 1,
      height: bottom - top + 1,
    });
    PNG.bitblt(frame, trimmed, left, top, trimmed.width, trimmed.height, 0, 0);
    frames[file] = {
      file,
      x: left - w / 2,
      y: top - h / 2,
      w: trimmed.width,
      h: trimmed.height,
    };
    fs.writeFileSync(path.join(out, file), PNG.sync.write(trimmed));
    credits[file] = {
      rsi,
      state: layers.map((l) => l.state).join(" + "),
      size: [w, h],
      license: m.license,
      attribution: [
        m.copyright,
        ...layerSources
          .filter((dir) => dir !== rsi)
          .map((dir) => readMetadata(dir).copyright + " (" + dir + ")"),
      ].join(" · "),
      source:
        "https://github.com/RMC-14/RMC-14/tree/" +
        revision +
        "/Resources/Textures/" +
        rsi,
    };
    return file;
  }
  const fillState = (ratio) =>
    ratio >= 1
      ? "Full"
      : ratio >= 0.66
        ? "High"
        : ratio >= 0.33
          ? "Medium"
          : ratio > 0
            ? "Low"
            : "Empty";

  function containerIcon(e, source, layers) {
    const { BulletBox: bullets, CMItemSlots: slots, GenericVisualizer } = e.c;
    const visuals = GenericVisualizer?.visuals;
    const fill =
      bullets?.bulletType && visuals?.["enum.BulletBoxLayers.Fill"]
        ? {
            key: "enum.BulletBoxLayers.Fill",
            state: fillState((bullets.amount ?? 600) / (bullets.max ?? 600)),
          }
        : slots?.slot && slots.count > 0
          ? {
              key: "enum.CMItemSlotsLayers.Fill",
              state: fillState(
                slots.startingItem
                  ? 1
                  : (slots.startingItems?.length || 0) / slots.count,
              ),
            }
          : undefined;
    const fillLayers = fill && visuals?.[fill.key];
    const emptyLayer =
      e.c.StorageFill?.contents?.some(
        (entry) => entry.id && (entry.amount ?? 1) > 0,
      ) && e.c.CMStorageVisualizer?.storageEmpty;
    const hasFillLayer =
      fillLayers &&
      layers.some((l) => l.map?.some((key) => Object.hasOwn(fillLayers, key)));
    if (!hasFillLayer && !emptyLayer) return;

    // Show stocked magazine and shell boxes with their lids open so the
    // contents are visible in the loadout maker. Explicit empty variants stay closed.
    const deployed = visuals?.["enum.DeployableItemVisuals.Deployed"];
    const lidState = fill?.state === "Empty" ? "false" : "true";
    const rendered = [];
    let offset;
    for (const layer of layers) {
      const l = typeof layer === "string" ? { state: layer } : layer;
      if (emptyLayer && l.map?.includes(emptyLayer)) continue;
      const overrides = (l.map || []).map((key) => ({
        ...fillLayers?.[key]?.[fill.state],
        ...deployed?.[key]?.[lidState],
      }));
      const appearance = Object.assign({}, l, ...overrides);
      if (appearance.visible === false) continue;
      // Identical offsets cancel when the composed inventory icon is trimmed.
      const layerOffset = JSON.stringify(l.offset ?? null);
      offset ??= layerOffset;
      if (
        (l.sprite && normalize(l.sprite) !== normalize(source)) ||
        offset !== layerOffset ||
        l.rotation ||
        l.scale
      ) {
        warn(e.id + ": unsupported container sprite layer transform");
        return;
      }
      rendered.push({ state: appearance.state, color: appearance.color });
    }
    const file = save(source, rendered);
    if (!file) warn(e.id + ": container sprite state unavailable");
    return file;
  }

  function medicalIcon(e, filled = false) {
    const c = e.c;
    const sprite = c.Sprite;
    if (!sprite?.layers?.length) return;
    const source = sprite.sprite;
    const pillBottle = c.Tag?.tags?.includes("PillCanister");
    if (
      pillBottle &&
      sprite.layers.some((l) => l.map?.includes("closedLayer"))
    ) {
      return save(
        source,
        sprite.layers
          .filter((l) => l.state && !l.map?.includes("openLayer"))
          .map((l) => ({ state: l.state, color: l.color })),
      );
    }
    if (!c.RMCSmartRefillTank && !c.Tag?.tags?.includes("CMAutoInjector"))
      return;
    const visual = c.SolutionContainerVisuals;
    const solution =
      c.SolutionContainerManager?.solutions?.[
        c.RMCSmartRefillTank?.solution || "pen"
      ];
    if (!visual?.fillBaseName || !solution?.maxVol) return;
    const contents = solution.reagents || [];
    const ratio = filled
      ? 1
      : contents.reduce((sum, reagent) => sum + (reagent.Quantity || 0), 0) /
        solution.maxVol;
    const level = Math.ceil(Math.min(1, ratio) * (visual.maxFillLevels || 1));
    const color =
      visual.changeColor && contents.length === 1
        ? reagents.get(contents[0].ReagentId)?.color
        : undefined;
    const layers = [];
    for (const layer of sprite.layers) {
      const liquid = layer.map?.includes("enum.SolutionContainerLayers.Fill");
      if (liquid ? !level : layer.visible === false) continue;
      if (!layer.state || layer.offset || layer.rotation || layer.scale) return;
      layers.push({
        state: liquid ? visual.fillBaseName + level : layer.state,
        color: liquid ? color : layer.color,
        sprite: layer.sprite,
      });
    }
    return save(source, layers);
  }
  function shellStorageIcons(e) {
    const sprite = e.c.Sprite;
    const mapper = Object.entries(e.c.ItemMapper?.mapLayers || {})
      .sort(([, a], [, b]) => a.minCount - b.minCount);
    const tags = ["RMCShellShotgun", "RMCCartridge458SOCOM"];
    if (!sprite?.layers || !mapper.length || mapper.some(([, rule]) =>
      !Number.isInteger(rule.minCount) || rule.minCount < 1 ||
      rule.maxCount !== undefined ||
      Object.keys(rule.whitelist || {}).length !== 1 ||
      rule.whitelist?.tags?.length !== tags.length ||
      !tags.every((tag) => rule.whitelist.tags.includes(tag)),
    )) return;

    const states = new Set(mapper.map(([state]) => state));
    if (mapper.some(([state]) => !sprite.layers.some((layer) => layer.state === state)))
      return;
    const variants = mapper.map(([, { minCount }]) => {
      const visible = new Set(
        mapper.filter(([, rule]) => rule.minCount <= minCount).map(([state]) => state),
      );
      const layers = sprite.layers.filter((layer) =>
        states.has(layer.state) ? visible.has(layer.state) : layer.visible !== false,
      );
      return { minCount, icon: save(sprite.sprite, layers) };
    });
    return variants.every((variant) => variant.icon) ? variants : undefined;
  }

  function storageIcons(e) {
    const { Sprite: sprite, Storage: storage, CMStorageVisualizer: visual } = e.c;
    const closed = visual?.storageClosed;
    const open = visual?.storageOpen;
    if (!storage || !sprite?.layers || !closed || !open || closed === open)
      return;
    if (visual.storageEmpty && !visual.showOpenClosedWhenEmpty) return;

    const layers = sprite.layers.map((layer) =>
      typeof layer === "string" ? { state: layer } : layer,
    );
    if (![closed, open].every((key) =>
      layers.some((layer) => layer.map?.includes(key)),
    )) return;

    function render(active, inactive) {
      const visible = layers.filter((layer) => {
        if (layer.map?.includes(inactive) || layer.map?.includes(visual.storageEmpty))
          return false;
        return layer.map?.includes(active) || layer.visible !== false;
      });
      if (visible.some((layer) =>
        !layer.state || layer.offset || layer.rotation || layer.scale,
      )) return;
      return save(sprite.sprite, visible.map(({ state, sprite, color }) => ({
        state, sprite, color,
      })));
    }
    const icon = render(closed, open);
    const openIcon = render(open, closed);
    if (icon && openIcon && icon !== openIcon) return { icon, openIcon };
  }

  function icon(e) {
    const {
      Sprite: sprite = {},
      Icon: icon = {},
      Stack: stack,
      MagazineVisuals: mag,
      BallisticAmmoProvider: provider,
    } = e.c;
    const layers = (sprite.layers || []).filter(
      (l) => l && (typeof l === "string" || l.state),
    );
    const source = sprite.sprite || e.c.Clothing?.sprite;
    const medical = medicalIcon(e);
    if (medical) return medical;
    if (e.id === "CMScrewdriver") {
      // The runtime sprite tints its handle randomly and layers the shaft over it.
      // The same RSI supplies a complete blue preview for map placement.
      const full = save(source, [{ state: "screwdriver-map" }]);
      if (full) return full;
    }
    if (stack?.layerStates?.length) {
      const full = save(source, [{ state: stack.layerStates.at(-1) }]);
      if (full) return full;
    }
    const filledContainer = containerIcon(e, source, layers);
    if (filledContainer) return filledContainer;
    if (mag && provider?.proto && !e.c.Gun) {
      const states =
        readMetadata(normalize(source))?.states.map((s) => s.name) || [];
      const magState = mag.magState || "mag";
      const rendered = layers.flatMap((l) => {
        if (
          typeof l !== "object" ||
          (l.sprite && normalize(l.sprite) !== normalize(source)) ||
          l.offset ||
          l.rotation ||
          l.scale
        )
          return [];
        const maps = l.map || [];
        const unshaded = maps.includes("enum.GunVisualLayers.MagUnshaded");
        const ammoLayer = unshaded || maps.includes("enum.GunVisualLayers.Mag");
        if (!ammoLayer && l.visible === false) return [];
        const prefix = magState + (unshaded ? "-unshaded-" : "-");
        const top = states
          .filter(
            (s) => s.startsWith(prefix) && /^\d+$/.test(s.slice(prefix.length)),
          )
          .sort(
            (a, b) =>
              Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)),
          )[0];
        return [
          { state: ammoLayer ? top || l.state : l.state, color: l.color },
        ];
      });
      const full = save(source, rendered);
      if (full) return full;
    }
    const candidates = [
      ...(icon.state
        ? [{ sprite: icon.sprite || source, state: icon.state }]
        : []),
      ...layers
        .filter(
          (l) =>
            l.visible !== false &&
            !(l.map || []).some((k) => /openLayer|unshaded/i.test(k)),
        )
        .map((l) => ({ sprite: l.sprite || source, state: l.state || l })),
      { sprite: source, state: sprite.state || "icon" },
    ];
    for (const l of candidates) {
      const file = save(l.sprite, [{ state: l.state }]);
      if (file) return file;
    }
    warn(e.id + ": placeholder (no licensed, attributed inventory frame)");
    return undefined;
  }
  function mounted(e, slot) {
    const visual = e.c.AttachableVisuals;
    if (!visual) return;
    const sprite = e.c.Sprite;
    const layer = sprite?.layers?.[visual.layer ?? 0];
    const state =
      (visual.prefix || layer?.state || sprite?.state || "") +
      (visual.includeSlotName ? slot : "") +
      (visual.suffix === undefined ? "_a" : visual.suffix || "");
    const file = save(visual.rsi || layer?.sprite || sprite?.sprite, [
      { state },
    ]);
    return frames[file];
  }
  const stateFrame = (source, state) => frames[save(source, [{ state }])];
  function vendorIcon(e) {
    const sprite = e.c.Sprite;
    const powered = sprite?.layers?.find((layer) =>
      layer.map?.includes("enum.PowerDeviceVisualLayers.Powered"),
    );
    const state = powered?.state;
    return (
      (state && save(powered.sprite || sprite.sprite, [{ state }])) || icon(e)
    );
  }
  return {
    icon,
    storageIcons,
    shellStorageIcons,
    medicalIcon,
    vendorIcon,
    credits,
    frames,
    mounted,
    stateFrame,
  };
}
