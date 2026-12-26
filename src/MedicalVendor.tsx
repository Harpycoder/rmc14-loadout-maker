import { ChevronDown, Undo2 } from "lucide-react";
import { consumeUnpacked, returnPurchased, undoPurchase } from "./vendorInventory";
import { useMemo, useState } from "react";
import { checklist, pickupAccess } from "./checklist";
import { canEquip, slotRequirement } from "./inventory";
import { fit, manualPackingBlock, planSuppliedFill } from "./packing";
import {
  base,
  gear,
  hands,
  itemName,
  label,
  loadoutLocations,
  slots,
  wearSlots,
  wornWebbing,
  type Build,
  type Catalog,
  type Gear,
} from "./types";
import { Dialog, Sprite } from "./ui";

// Public almayer.yml uses Savannah's layout. Group by general area only.
const locations = [
  {
    name: "Squad preparation",
    racks: [
      "ColMarTechMedicalGear", "ColMarTechMedicalEquipment", "ColMarTechGuns",
      "CMVendorAttachments", "ColMarTechMunitions", "ColMarTechUtilities",
      "ColMarTechSurplus", "ColMarTechMarineMedical", "ColMarTechFood",
    ],
  },
  {
    name: "Medbay",
    racks: ["CMVendorMedical", "CMVendorBlood", "ColMarTechMarineMedical", "RMCNanoMed"],
  },
];
const vendors = locations.flatMap((location) => location.racks);
const mandatory = "ColMarTechMedicalGear/Medical Set (Mandatory)/CMVendorBundleSquadMedicalEssentials";
export type TrayItem = { id: number; offer: string; gear: Gear };

export function MedicalVendor({
  c, b, open, showVendors, showTray, openVendor, close, update, tray,
}: {
  c: Catalog;
  b: Build;
  open: boolean;
  showVendors: boolean;
  showTray: boolean;
  openVendor: () => void;
  tray: TrayItem[];
  close: () => void;
  update: (build: Build) => boolean;
}) {
  const [vendor, setVendor] = useState(vendors[0]);
  const [query, setQuery] = useState("");
  const [expandedOffer, setExpandedOffer] = useState("");
  const taken = b.purchases || {};
  const [selectedId, setSelectedId] = useState<number>();
  const [placementError, setPlacementError] = useState("");
  const [replace, setReplace] = useState("");
  const [undoError, setUndoError] = useState<{ id: string; message: string }>();
  const [message, setMessage] = useState("");
  const { recipes, variants } = useMemo(() => {
    const variants: Record<string, { id: string; name: string }[]> = {};
    const result: Record<string, Gear[]> = {};
    for (const [id, paths] of Object.entries(c.paths)) {
      if (!c.items[id]?.selectable) continue;
      for (const path of paths) {
        const offer = c.offers[path.offer];
        if (!vendors.includes(offer.source)) continue;
        if (path.condition?.startsWith("Armor variant: ")) {
          (variants[path.offer] ||= []).push({ id, name: path.condition.slice("Armor variant: ".length) });
        }
        if (path.condition) continue;
        if (path.chain.length !== (offer.kind === "bundle" ? 2 : 1)) continue;
        const g = gear(id, path.n);
        const fill = planSuppliedFill(c, g)?.contents;
        (result[path.offer] ||= []).push(fill ? { ...g, contents: fill } : g);
      }
    }
    return { recipes: result, variants };
  }, [c]);

  if (!open && !showVendors && !showTray) return null;
  const rack = c.sources[vendor];
  const currency = rack.currency || "Standard";
  const offers = Object.entries(c.offers).filter(([, offer]) => offer.source === vendor);
  const sections = [...new Set(offers.map(([, offer]) => offer.section))];
  const m = checklist(c, b);
  const planned = new Map(m.lines.map((line) => [line.key, line]));
  const count = (id: string) => planned.get(id)?.count || 0;
  const limits = (id: string) => {
    const o = c.offers[id];
    return {
      ...o.choices,
      ...(o.takeAll ? { [o.takeAll + "/" + o.root]: 1 } : {}),
      ...(o.takeOne ? { [o.takeOne]: 1 } : {}),
    };
  };
  const relevant = new Set(planned.keys());
  const spent = [...relevant].reduce((total, id) => {
    const offer = c.offers[id];
    if (c.sources[offer.source].currency !== currency || pickupAccess(c, b, offer).kind === "help")
      return total;
    return total + count(id) * (offer.points || 0);
  }, 0);
  const remaining = (c.roles[b.role].points[currency] || 0) - spent;
  function plannedBundle(id: string) {
    return c.offers[id].takeAll && !taken[id] ? planned.get(id) : undefined;
  }
  function itemsToStage(id: string) {
    const reserved = plannedBundle(id);
    return (recipes[id] || []).flatMap((g) => {
      const q = g.q - (reserved?.covers[g.id] || 0);
      return q > 0 ? [{ ...g, q }] : [];
    });
  }
  function unavailable(id: string) {
    const offer = c.offers[id];
    const access = pickupAccess(c, b, offer);
    if (access.kind !== "self") return access.label;
    if (!recipes[id]?.length && !variants[id]) return "Contents could not be verified.";
    if (plannedBundle(id))
      return itemsToStage(id).length ? undefined : "Already in your loadout.";
    if (offer.stock !== undefined && count(id) >= offer.stock) return "Listed stock used.";
    for (const [group, limit] of Object.entries(limits(id))) {
      let total = 0;
      for (const other of relevant) if (Object.hasOwn(limits(other), group)) total += count(other);
      if (total >= limit) return "Choice limit reached.";
    }
    if ((offer.points || 0) > Math.max(0, remaining)) return "Not enough points.";
  }
  function take(id: string, variant?: string) {
    if (unavailable(id)) return;
    if (variants[id] && !variants[id].some((choice) => choice.id === variant)) return;
    const purchase = variant ? [gear(variant)] : itemsToStage(id);
    const entries = purchase.flatMap((g) => c.items[g.id]?.storage
      ? Array.from({ length: g.q }, () => ({ ...g, q: 1 }))
      : [g]);
    const draft = structuredClone(b);
    setUndoError(undefined);
    const unit = (taken[id] || 0) + 1;
    const unpacked: Gear[] = [];
    let equipped = 0;
    for (const original of entries) {
      const entry = { ...original, vendorOffer: id, ...(unit > 1 && { vendorUnit: unit }) };
      const key = equipTargets(entry, draft).find((slot) =>
        wearSlots.includes(slot) && !draft.slots[slot],
      );
      if (!key) {
        unpacked.push(entry);
        continue;
      }
      draft.slots[key] = { ...entry, q: 1 };
      equipped++;
      if (entry.q > 1) unpacked.push({ ...entry, q: entry.q - 1 });
    }
    if (unpacked.length) (draft.unpacked ||= []).push(...unpacked);
    (draft.purchases ||= {})[id] = unit;
    if (!update(draft)) {
      setMessage("Could not save this purchase. Check the loadout size.");
      return;
    }
    if (variant) setExpandedOffer("");
    setMessage(equipped
      ? equipped + " auto-equipped" + (unpacked.length ? ". Remaining gear added to unpacked items." : ".")
      : "Added to unpacked gear.");
  }

  function undo(id: string, name: string) {
    const result = undoPurchase(c, b, id);
    if (typeof result === "string") {
      setUndoError({ id, message: result });
      return;
    }
    if (!update(result)) {
      setUndoError({ id, message: "Could not save the change. The purchase is still in your loadout." });
      return;
    }
    setUndoError(undefined);
    setMessage("Undid purchase of " + name + ".");
  }

  const selected = tray.find((entry) => entry.id === selectedId);
  const one = selected && { ...selected.gear, q: 1 };
  function equipTargets(entry: Gear, build: Build) {
    return Object.keys(slots).filter((key) => {
      if (slotRequirement(key, build.slots) || !canEquip(c, build.slots, key, entry.id)) return false;
      const other = Object.entries(build.slots).filter(([slot]) => slot !== key).map(([, g]) => g);
      if (c.items[entry.id]?.blocksWebbing && other.some((g) => wornWebbing(c, g))) return false;
      if (wornWebbing(c, entry) && other.some((g) => c.items[g.id]?.blocksWebbing)) return false;
      return key !== "outerClothing" || !build.slots.suitstorage ||
        canEquip(c, { ...build.slots, outerClothing: entry }, "suitstorage", build.slots.suitstorage.id);
    });
  }
  const equipSlots = one ? [...equipTargets(one, b), "right", "left"] : [];
  const groupFor = (key: string) => Object.hasOwn(hands, key) ? "hands" : "slots";
  const replacement = b[groupFor(replace)][replace];
  function equip(key: string) {
    place((next, entry) => {
      const group = next[groupFor(key)];
      returnPurchased(next, group[key]);
      group[key] = entry;
      return true;
    });
  }
  const containers = one ? loadoutLocations(c, b).filter(({ gear: host, location }) => {
    const attached = location.trail.at(-1) === "webbing";
    const item = c.items[host.id];
    const storage = attached ? item?.attachedStorage : item?.storage;
    return !!storage && host.q === 1 && location.trail.length < 5 &&
      (host.contents?.length || 0) < 64 &&
      !manualPackingBlock(storage, c.items[one.id]) &&
      fit(c, host, [...(host.contents || []), one], attached).state === "ok";
  }) : [];

  function place(apply: (draft: Build, entry: Gear) => boolean) {
    if (!selected || !one) return;
    const draft = structuredClone(b);
    if (!apply(draft, structuredClone(one))) return;
    consumeUnpacked(draft, selected.id);
    if (!update(draft)) {
      setPlacementError("The loadout could not be updated. The item is still unpacked.");
      return;
    }
    setSelectedId(undefined);
    setReplace("");
    setMessage("Moved into your loadout.");
  }

  return (
    <>
      {open && <Dialog title={label(rack.name)} kicker="Vendors" wide onClose={close}>
        <div className="toolbar">
          <label>Search <input autoFocus aria-label="Search rack" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          {offers.some(([, offer]) => offer.points) && <span className="mono">{remaining} {currency} points left</span>}
        </div>
        <section className="vendor-stock" aria-label="Vendor stock">
          {sections.map((section) => {
            const rows = offers.filter(([, offer]) =>
              offer.section === section &&
              (section + " " + itemName(c, offer.root)).toLowerCase().includes(query.trim().toLowerCase()),
            );
            if (!rows.length) return null;
            return (
              <section key={section} className="subsection">
                <h3>{section}</h3>
                {rows.map(([id, offer]) => {
                  const reason = unavailable(id);
                  const name = id === mandatory ? "Mandatory medical kit" : label(itemName(c, offer.root));
                  const choices = variants[id];
                  const action = choices ? "Choose " + name : plannedBundle(id) ? "Unpack remaining kit" : "Take " + name;
                  const recipe = recipes[id] || [];
                  const hasPreview = offer.kind === "bundle" || recipe.some((g) => g.q > 1 || g.contents?.length);
                  return (
                    <div key={id} className="vendor-offer" data-expanded={expandedOffer === id}>
                      <div className="vendor-offer-row">
                        <button
                          className="vendor-take"
                          aria-label={action}
                          disabled={!!reason}
                          aria-expanded={choices ? expandedOffer === id : undefined}
                          onClick={() => choices ? setExpandedOffer(expandedOffer === id ? "" : id) : take(id)}
                        >
                          <Sprite c={c} id={offer.root} />
                          <span>{plannedBundle(id) ? action : name}</span>
                          <span className="mono">
                            {offer.points ? offer.points + " pts" : offer.stock === undefined ? "Free" : "×" + Math.max(0, offer.stock - count(id))}
                          </span>
                        </button>
                        {(hasPreview || choices) && (
                          <button
                            className="vendor-disclosure"
                            aria-label={(choices ? "Show variants of " : "Show contents of ") + name}
                            aria-expanded={expandedOffer === id}
                            onClick={() => setExpandedOffer(expandedOffer === id ? "" : id)}
                          >
                            <ChevronDown size={17} />
                          </button>
                        )}
                        {!!taken[id] && (
                          <button
                            className="vendor-undo"
                            aria-label={"Undo purchase of " + name}
                            title={"Undo most recent purchase · " + taken[id] + " taken"}
                            onClick={() => undo(id, name)}
                          >
                            <Undo2 size={15} />
                            <span>{taken[id]}</span>
                          </button>
                        )}
                      </div>
                      {undoError?.id === id && <small role="alert" className="warn">{undoError.message}</small>}
                      {choices && expandedOffer === id && <div className="transfer-targets">
                        {choices.map((choice) => (
                          <button key={choice.id} disabled={!!reason} onClick={() => take(id, choice.id)}>
                            <Sprite c={c} id={choice.id} />
                            <small>{choice.name}</small>
                          </button>
                        ))}
                      </div>}
                      {hasPreview && expandedOffer === id && <ul className="vendor-contents">
                        {recipe.flatMap((g) => offer.kind !== "bundle" && g.contents?.length ? g.contents : [g])
                          .map((g) => (
                            <li key={g.id}>
                              <Sprite c={c} id={g.id} />
                              <span>{label(itemName(c, g.id))}</span>{" "}
                              <span className="mono">×{g.q}</span>
                            </li>
                          ))}
                      </ul>}
                      {reason && <small className="warn">{reason}</small>}
                    </div>
                  );
                })}
              </section>
            );
          })}
          {query.trim() && !offers.some(([, offer]) =>
            (offer.section + " " + itemName(c, offer.root)).toLowerCase().includes(query.trim().toLowerCase()),
          ) && <p>No matching offers.</p>}
        </section>
        <p role="status">{message}</p>
      </Dialog>}
      {showVendors && <section className="vendor-directory" aria-label="Vendors">
        <p className="muted">Approximate locations based on the public fallback map. Duplicate listings share stock.</p>
        {locations.map(({ name, racks }, index) => (
          <details key={name} open={index === 0}>
            <summary>{name}</summary>
            {racks.map((id) => (
              <button key={id} onClick={() => {
                setUndoError(undefined);
                setVendor(id);
                setQuery("");
                setExpandedOffer("");
                setMessage("");
                openVendor();
              }}>
                {c.sources[id].icon && <img src={base() + "data/" + c.sources[id].icon} alt="" />}
                {label(c.sources[id].name)}
              </button>
            ))}
          </details>
        ))}
      </section>}
      {showTray && <section aria-label="Unpacked gear">
          <h3>Unpacked gear</h3>
          <p>Select an item to equip or pack it.</p>
          <p role="status">{message}</p>
          {!tray.length && <p>Take an offer to start laying out gear.</p>}
          <div className="transfer-targets">
            {tray.map(({ id, gear: g }) => (
              <button key={id} aria-haspopup="dialog" onClick={() => { setSelectedId(id); setReplace(""); setPlacementError(""); }}>
                <Sprite c={c} id={g.id} gear={g} />
                <small>{label(itemName(c, g.id))}{g.q > 1 ? " ×" + g.q : ""}</small>
              </button>
            ))}
          </div>
          {selected && <Dialog
            title={label(itemName(c, selected.gear.id))}
            kicker={label(c.sources[c.offers[selected.offer].source].name)}
            onClose={() => setSelectedId(undefined)}
          >
            {placementError && <p role="alert">{placementError}</p>}
            <div className="actions">{equipSlots.map((key) => <button key={key} onClick={() => {
              if (b[groupFor(key)][key]) setReplace(key);
              else equip(key);
            }}>Equip to {hands[key] || slots[key][0]}</button>)}</div>
            {replacement && <div>
              <p>Replace {label(itemName(c, replacement.id))}?</p>
              <button onClick={() => setReplace("")}>Cancel</button>
              <button onClick={() => equip(replace)}>Replace equipped item</button>
            </div>}
            {containers.length > 0 && <>
              <h4>Pack into</h4>
              <div className="transfer-targets">{containers.map(({ gear: host, location, name }) =>
                <button key={JSON.stringify(location)} aria-label={"Pack into " + name + " · " + label(itemName(c, host.id))} onClick={() => place((next, entry) => {
                  let destination: Gear | undefined = next[location.group][location.key];
                  for (const step of location.trail) {
                    if (!destination) return false;
                    if (step === "webbing") {
                      destination.webbing = wornWebbing(c, destination);
                      destination = destination.webbing;
                    } else destination = destination.contents?.[step];
                  }
                  if (!destination) return false;
                  (destination.contents ||= []).push(entry);
                  return true;
                })}>
                  <Sprite c={c} id={host.id} gear={host} />
                  <small>{name}</small>
                </button>)}</div>
            </>}
            {!!selected.gear.contents?.length && <details>
              <summary>Contents</summary>
              <ul>{selected.gear.contents.map((g, i) =>
                <li key={i}>{label(itemName(c, g.id))} ×{g.q}</li>)}</ul>
            </details>}
          </Dialog>}
      </section>}
    </>
  );
}
