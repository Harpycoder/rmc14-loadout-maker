import { useState } from "react";
import {
  Boxes,
  Check,
  ChevronDown,
  ClipboardList,
  Container,
  PackageOpen,
  Shirt,
  Warehouse,
} from "lucide-react";
import {
  checklist,
  pickupAccess,
  routes,
  type PickupInstruction,
} from "./checklist";
import { Dialog, Sprite } from "./ui";
import {
  base,
  itemName,
  label,
  pickupNoteLimit,
  type Catalog,
  type Build,
} from "./types";
export const instructionsSource = "@instructions";
export const instructionKey = ({ id, count, note }: PickupInstruction) =>
  JSON.stringify([instructionsSource, id, count, note]);
// See the standard M54C recipe under Recipes/Construction/magazine_box_crafting.yml.
const craftM54CBox =
  "Use one sheet of cardboard per box to craft an M54C magazine box. " +
  "Collect ten standard M54C magazines per box from the weapons rack and fill it.";
export const sourceTitle = (c: Catalog, id: string) =>
  c.sources[id]?.name
    .replace(/^ASRS /, "")
    .replace(/^marine equipment rack$/, "Equipment rack")
    .replace(/^weapons rack$/, "Weapons rack")
    .replace(/^surplus uniform vendor$/, "Surplus uniform vendor") || id;
export function SourceIcon({ c, id }: { c: Catalog; id: string }) {
  const Icon =
    {
      ColMarTechEquipment: Warehouse,
      ColMarTechGuns: Container,
      ColMarTechSurplus: Shirt,
      CMCargoCatalog: Boxes,
    }[id] || PackageOpen;
  return (
    <span className={"source-icon " + id}>
      {c.sources[id]?.icon ? (
        <img src={base() + "data/" + c.sources[id].icon} alt="" />
      ) : (
        <Icon size={19} />
      )}
    </span>
  );
}
export const lineKey = (l: {
  key: string;
  count: number;
  covers: Record<string, number>;
}) => l.key + ":" + l.count + ":" + JSON.stringify(l.covers);
export function Manifest({
  c,
  b,
  update,
  done,
  toggle,
  close,
  initial,
}: {
  c: Catalog;
  b: Build;
  update: (b: Build) => void;
  done: string[];
  toggle: (k: string) => void;
  close: () => void;
  initial?: string;
}) {
  const m = checklist(c, b),
    [source, setSource] = useState(initial || ""),
    [details, setDetails] = useState(false);
  const visibleSource =
    source === instructionsSource
      ? m.instructions.length
        ? source
        : ""
      : m.lines.some((l) => c.offers[l.key].source === source)
        ? source
        : "";
  const sections = [
    ["self", "Get it yourself"],
    ["help", "Ask for help"],
    ["check", "Confirm first"],
  ] as const;
  const byAccess = sections.flatMap(([kind, title]) =>
    Object.keys(c.sources)
      .filter((id) => !visibleSource || visibleSource === id)
      .flatMap((id) => {
        const lines = m.lines.filter(
          (l) =>
            c.offers[l.key].source === id &&
            pickupAccess(c, b, c.offers[l.key]).kind === kind,
        );
        return lines.length ? [{ id, lines, title, kind }] : [];
      }),
  );
  return (
    <Dialog
      title="Pickup checklist (WIP)"
      kicker={c.roles[b.role].ship}
      onClose={close}
      wide
    >
      <div className="toolbar">
        <select
          aria-label="Filter checklist source"
          value={visibleSource}
          onChange={(e) => setSource(e.target.value)}
        >
          <option value="">All sources</option>
          {m.instructions.length > 0 && (
            <option value={instructionsSource}>Pickup instructions</option>
          )}
          {Object.keys(c.sources)
            .filter((s) => m.lines.some((l) => c.offers[l.key].source === s))
            .map((s) => (
              <option key={s} value={s}>
                {label(sourceTitle(c, s))}
              </option>
            ))}
        </select>
        <button onClick={() => setDetails(!details)} aria-expanded={details}>
          Edit pickups <ChevronDown size={14} />
        </button>
      </div>
      {details && (
        <section className="route-settings">
          <h3>Pickup settings</h3>
          <p>
            These settings apply to manually added gear. Vendor purchases use
            their recorded sources.
          </p>
          {Object.keys(m.manual).map((id) => {
            const paths = routes(c, b, id);
            const opts = [...new Set(paths.map((p) => p.offer))];
            const edit = b.pickupEdits?.[id];
            return (
              <div key={id}>
                <label>
                  {label(itemName(c, id))}
                  <select
                    aria-label={"Source for " + id}
                    value={edit ? "@" + edit.kind : b.sources[id] || ""}
                    onChange={(e) => {
                      const next = structuredClone(b);
                      const value = e.target.value;
                      delete next.sources[id];
                      if (next.pickupEdits) delete next.pickupEdits[id];
                      if (value === "@omit")
                        (next.pickupEdits ||= {})[id] = { kind: "omit" };
                      else if (value === "@custom" || value === "@craft")
                        (next.pickupEdits ||= {})[id] = {
                          kind: "custom",
                          note: value === "@craft" ? craftM54CBox : "",
                        };
                      else if (value) next.sources[id] = value;
                      if (!Object.keys(next.pickupEdits || {}).length)
                        delete next.pickupEdits;
                      update(next);
                    }}
                  >
                    <option value="">Automatic</option>
                    <option value="@custom">Write pickup instructions</option>
                    <option value="@omit">Leave off checklist</option>
                    {id === "RMCBoxMagazineRifleM54C" && (
                      <option value="@craft">
                        Craft and fill from the weapons rack
                      </option>
                    )}
                    {b.sources[id] && !opts.includes(b.sources[id]) && (
                      <option value={b.sources[id]} disabled>
                        Unavailable saved source
                      </option>
                    )}
                    {opts
                      .sort(
                        (a, bKey) =>
                          ["self", "help", "check"].indexOf(
                            pickupAccess(c, b, c.offers[a]).kind,
                          ) -
                          ["self", "help", "check"].indexOf(
                            pickupAccess(c, b, c.offers[bKey]).kind,
                          ),
                      )
                      .map((key) => {
                        const o = c.offers[key],
                          p = paths.find((r) => r.offer === key)!;
                        return (
                          <option key={key} value={key}>
                            {pickupAccess(c, b, o).label} ·{" "}
                            {sourceTitle(c, o.source)} · {o.section} ·{" "}
                            {itemName(c, o.root)} ×{p.n}
                            {p.condition ? " · conditional" : ""}
                            {o.jobs?.length ? " · " + o.jobs.join("/") : ""}
                          </option>
                        );
                      })}
                  </select>
                </label>
                {edit?.kind === "custom" && (
                  <label>
                    Instructions for {itemName(c, id)}
                    <textarea
                      rows={2}
                      maxLength={pickupNoteLimit}
                      value={edit.note}
                      placeholder="Tell the player where to go or what to do"
                      onChange={(e) =>
                        update({
                          ...b,
                          pickupEdits: {
                            ...b.pickupEdits,
                            [id]: { kind: "custom", note: e.target.value },
                          },
                        })
                      }
                    />
                  </label>
                )}
              </div>
            );
          })}
        </section>
      )}
      {m.warnings.map((w) => (
        <p className="warn" key={w}>
          {w}
        </p>
      ))}
      {!m.lines.length && !m.instructions.length && (
        <p>
          {Object.keys(m.needs).length
            ? "No pickup steps to show."
            : "Equip an item to start your pickup checklist."}
        </p>
      )}
      {(!visibleSource || visibleSource === instructionsSource) &&
        m.instructions.length > 0 && (
          <section className="manifest-group">
            <div className="manifest-title">
              <SourceIcon c={c} id={instructionsSource} />
              <h3>Pickup instructions</h3>
            </div>
            {m.instructions.map((instruction) => {
              const { id, count, note } = instruction,
                key = instructionKey(instruction),
                checked = done.includes(key);
              return (
                <label
                  className={"check-row " + (checked ? "complete" : "")}
                  key={key}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(key)}
                  />
                  <Sprite c={c} id={id} className="pickup-icon" />
                  <span>
                    <strong>
                      {label(itemName(c, id))} ×{count}
                    </strong>
                    <span className="pickup-instruction">
                      {note || "Instructions pending"}
                    </span>
                  </span>
                  {checked && <Check size={16} />}
                </label>
              );
            })}
          </section>
        )}
      {byAccess.map(({ id, lines, title, kind }, index) => {
        return (
          <div key={kind + id}>
            {byAccess[index - 1]?.kind !== kind && (
              <h3 className="pickup-heading">{title}</h3>
            )}
            <section className="manifest-group">
              <div className="manifest-title">
                <SourceIcon c={c} id={id} />
                <div>
                  <h3>{label(c.sources[id].name)}</h3>
                  <small>
                    {c.sources[id].location ||
                      (c.sources[id].kind === "issued"
                        ? "At spawn"
                        : "Aboard the Almayer")}
                    {" · "}
                    {pickupAccess(c, b, c.offers[lines[0].key]).label}
                    {id === c.roles[b.role].requisitions &&
                      " · " + m.credits.toLocaleString() + " credits"}
                  </small>
                </div>
              </div>
              {lines.map((l) => {
                const o = c.offers[l.key],
                  key = lineKey(l),
                  checked = done.includes(key),
                  nested = Object.keys(l.covers).some((i) => i !== o.root),
                  action =
                    c.sources[id].kind === "lobby"
                      ? "Choose in character setup"
                      : id === b.role + "IssuedGear"
                        ? "Spawn equipment"
                        : o.kind === "crate"
                          ? "Request crate"
                          : o.kind === "bundle"
                            ? "Collect bundle"
                            : nested
                              ? "Collect and open"
                              : "Pick up";
                return (
                  <label
                    className={"check-row " + (checked ? "complete" : "")}
                    key={key}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(key)}
                    />
                    <Sprite c={c} id={o.root} className="pickup-icon" />
                    <span>
                      <small>
                        {o.section} · {action}
                      </small>
                      <strong>
                        {o.label || label(itemName(c, o.root))} ×{l.count}
                      </strong>
                      {nested && (
                        <small className="pickup-contents">
                          {Object.entries(l.covers).map(([i, n]) => {
                            const p = routes(c, b, i).find(
                              (p) => p.offer === l.key,
                            );
                            const description =
                              (p?.chain
                                .slice(1, -1)
                                .map((id) => itemName(c, id) + " → ")
                                .join("") || "") +
                              itemName(c, i) +
                              " ×" +
                              n +
                              (l.notes?.[i] ? " · " + l.notes[i] : "");
                            return (
                              <span className="pickup-content" key={i}>
                                <Sprite c={c} id={i} className="pickup-icon" />
                                {description}
                              </span>
                            );
                          })}
                        </small>
                      )}
                      <small>
                        {[
                          o.points
                            ? o.points * l.count +
                              (c.sources[id].kind === "lobby"
                                ? " lobby pts"
                                : " pts")
                            : "",
                          o.cost ? o.cost * l.count + " credits" : "",
                          ...Object.keys(o.choices || {}).map(
                            (k) =>
                              k +
                              " " +
                              m.choices[k].used +
                              "/" +
                              m.choices[k].limit,
                          ),
                          o.takeAll ? "Once per marine" : "",
                          o.jobs?.join(" / "),
                          l.conditional ? "Conditional" : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </span>
                    {checked && <Check size={16} />}
                  </label>
                );
              })}
            </section>
          </div>
        );
      })}
      <div className="manifest-footer">
        <ClipboardList size={16} />
        {m.lines.filter((l) => done.includes(lineKey(l))).length +
          m.instructions.filter((i) => done.includes(instructionKey(i)))
            .length}{" "}
        of {m.lines.length + m.instructions.length} pickups collected
      </div>
    </Dialog>
  );
}
