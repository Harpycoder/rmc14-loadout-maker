import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";

function removeSlotFrame(bytes) {
  const image = PNG.sync.read(bytes);
  // The pinned HUD uses a near-neutral gray frame behind the blue artwork.
  // Keep the original RGBA values of the artwork, including its shading.
  for (let offset = 0; offset < image.data.length; offset += 4) {
    const [red, green, blue, alpha] = image.data.subarray(offset, offset + 4);
    if (!alpha || green <= red + 5 || blue < green)
      image.data.fill(0, offset, offset + 4);
  }
  if (!image.data.some((value, index) => index % 4 === 3 && value))
    throw Error("No blue artwork remained after removing the HUD frame");
  return PNG.sync.write(image);
}

export function copyHudSlots(textures, out, revision) {
  const theme = "Interface/Default";
  const folder = path.join(textures, theme);
  const metadata = JSON.parse(
    fs.readFileSync(path.join(folder, "meta.json"), "utf8"),
  );
  if (metadata.license !== "CC-BY-NC-SA-3.0" || !metadata.copyright)
    throw Error("Review the default HUD asset license before importing");
  const names = [
    "back",
    "belt",
    "ears",
    "glasses",
    "gloves",
    "hand_l",
    "hand_r",
    "head",
    "id",
    "mask",
    "neck",
    "pocket",
    "shoes",
    "suit_storage",
    "suit",
    "uniform",
  ];
  fs.mkdirSync(path.join(out, "hud"), { recursive: true });
  return Object.fromEntries(
    names.map((name) => {
      const state =
        name === "hand_l" || name === "hand_r" ? name + "_no_letter" : name;
      if (!metadata.states.some((entry) => entry.name === state))
        throw Error("Missing HUD state " + state);
      const file = "hud/" + name + ".png";
      const asset = state + ".png";
      fs.writeFileSync(
        path.join(out, file),
        removeSlotFrame(fs.readFileSync(path.join(folder, "Slots", asset))),
      );
      return [
        file,
        {
          rsi: theme,
          state,
          size: [metadata.size.x, metadata.size.y],
          license: metadata.license,
          attribution: metadata.copyright,
          changes:
            "Removed the dark slot frame to isolate the original blue artwork.",
          source:
            "https://github.com/RMC-14/RMC-14/blob/" +
            revision +
            "/Resources/Textures/" +
            theme +
            "/Slots/" +
            asset,
        },
      ];
    }),
  );
}
