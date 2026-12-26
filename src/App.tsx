import { useEffect, useMemo, useState, type CSSProperties } from "react";
import fly from "./art/fly-the-friendly-skies.webp";
import moveOut from "./art/move-out.webp";
import posters from "./art/posters.png";
import {
  ArrowDownToLine,
  ArrowRight,
  BookOpen,
  Boxes,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  Images,
  ListChecks,
  MapPin,
  PackageOpen,
  Pencil,
  Plus,
  Save,
  Search,
  Share2,
  Shield,
  SlidersHorizontal,
  Upload,
  X,
} from "lucide-react";
import {
  base,
  emptyBuild,
  issuedBuild,
  carrySlots,
  gunAttachments,
  hands,
  itemName,
  label,
  loadoutLocations,
  mountLabel,
  quantities,
  slots,
  wearSlots,
  wornWebbing,
  type Build,
  type Catalog,
  type Credit,
  type Gear,
} from "./types";
import { prepBuild } from "./presets";
import { decode, encode } from "./share";
import { checklist, pickupAccess, routes } from "./checklist";
import { Editor, type Target } from "./Editor";
import { MedicalVendor, type TrayItem } from "./MedicalVendor";
import {
  Manifest,
  SourceIcon,
  sourceTitle,
  lineKey,
  instructionKey,
  instructionsSource,
} from "./Manifest";
import { Dialog, Sprite } from "./ui";
import { exportCard, licenseUrl } from "./card";
import { fit } from "./packing";
import { SlotIcon } from "./SlotIcon";

const draftKey = "quartermaster.draft.v1",
  checksKey = "quartermaster.pickups.v1";
const bannerKey = "quartermaster.banner.v1";
const libraryKey = "quartermaster.saved-loadouts.v1";
type SavedLoadout = { name: string; code: string };
const banners = [
  {
    id: "fly",
    title: "Fly the Friendly Skies",
    artist: "tobinator",
    image: fly,
    position: "20% 25%",
  },
  {
    id: "move-out",
    title: "Move Out",
    artist: "tobinator",
    image: moveOut,
    position: "20% 29%",
  },
  {
    id: "posters",
    title: "Posters",
    artist: "Dispenserg0inup",
    image: posters,
    position: "center",
  },
];
function initial(c: Catalog) {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(draftKey);
  } catch {
    /* storage unavailable */
  }
  const fragment = location.hash.startsWith("#build=")
    ? location.hash.slice(7)
    : null;
  let error = "";
  for (const token of [fragment, stored])
    if (token !== null) {
      try {
        const v = decode(token, c);
        return {
          b: v.build,
          resumeChecks: token === stored || encode(v.build) === stored,
          message: [error, ...v.warnings].filter(Boolean).join(" · "),
        };
      } catch (e) {
        error += String((e as Error).message) + " ";
      }
    }
  return { b: emptyBuild(c), message: error, resumeChecks: false };
}
type Modal =
  | "import"
  | "share"
  | "catalog"
  | "credits"
  | "banner"
  | "checklist"
  | "medical-vendors"
  | "rename"
  | "presets"
  | "change-role"
  | null;
export function App({
  c,
  credits,
}: {
  c: Catalog;
  credits: Record<string, Credit>;
}) {
  const [banner, setBanner] = useState(() => {
    try {
      const saved = localStorage.getItem(bannerKey);
      return banners.find((art) => art.id === saved) || banners[0];
    } catch {
      return banners[0];
    }
  });
  const [showPillContents, setShowPillContents] = useState(false);

  const [startup] = useState(() => initial(c)),
    [b, setBuild] = useState(startup.b),
    [notice, setNotice] = useState(startup.message),
    [modal, setModal] = useState<Modal>(null),
    [nextRole, setNextRole] = useState(""),
    [tab, setTab] = useState("Equipment"),
    [target, setTarget] = useState<Target | null>(null),
    [text, setText] = useState(""),
    [error, setError] = useState(""),
    [src, setSrc] = useState(""),
    [saved, setSaved] = useState(true);
  const tray: TrayItem[] = (b.unpacked || []).map((gear, id) => ({
    gear, id, offer: gear.vendorOffer!,
  }));
  const [library, setLibrary] = useState<SavedLoadout[]>(() => {
    try {
      const value: unknown = JSON.parse(
        localStorage.getItem(libraryKey) || "[]",
      );
      return Array.isArray(value)
        ? value.filter(
            (entry) =>
              typeof entry?.name === "string" &&
              typeof entry?.code === "string",
          )
        : [];
    } catch {
      return [];
    }
  });
  const isMedic = b.role === "CMHospitalCorpsman";
  const showInventory = isMedic || tray.length > 0;
  useEffect(() => {
    if ((tab === "Vendors" && !isMedic) || (tab === "Unpacked items" && !showInventory))
      setTab("Equipment");
  }, [tab, isMedic, showInventory]);
  const [done, setDone] = useState<string[]>(() => {
    if (!startup.resumeChecks) return [];
    try {
      const value = JSON.parse(localStorage.getItem(checksKey) || "[]");
      return Array.isArray(value)
        ? value.filter((x) => typeof x === "string")
        : [];
    } catch {
      return [];
    }
  });
  const [busy, setBusy] = useState(false),
    [limit, setLimit] = useState(60);
  const role = c.roles[b.role],
    m = useMemo(() => checklist(c, b), [c, b]),
    allGear = [...Object.entries(b.slots), ...Object.entries(b.hands)];
  const sourceIds = Object.keys(c.sources).filter((id) =>
    m.lines.some((l) => c.offers[l.key].source === id),
  );
  const locations = useMemo(() => loadoutLocations(c, b), [c, b]);
  const filled = allGear.length,
    containers = locations.filter(({ gear, location }) =>
      location.trail.at(-1) === "webbing"
        ? c.items[gear.id]?.attachedStorage
        : c.items[gear.id]?.storage,
    ),
    guns = locations.filter(({ gear }) => c.items[gear.id]?.gun),
    packed = Object.values(quantities(b)).reduce((a, n) => a + n, 0) - filled;
  const complete =
      m.lines.filter((l) => done.includes(lineKey(l))).length +
      m.instructions.filter((i) => done.includes(instructionKey(i))).length,
    pickupCount = m.lines.length + m.instructions.length,
    currency = c.sources[role.vendors[0]]?.currency || "Standard",
    spent = m.points[currency] || 0,
    allowance = role.points[currency] || 0;
  const open = (key: Modal) => {
    setModal(key);
    setText(key === "presets" ? b.name : "");
    setError("");
    setLimit(60);
    setSrc("");
  };
  const update = (next: Build) => {
    try {
      decode(encode(next), c);
      setBuild(next);
      if (location.hash.startsWith("#build="))
        history.replaceState(null, "", location.pathname + location.search);
      return true;
    } catch (e) {
      setNotice((e as Error).message);
      return false;
    }
  };
  useEffect(() => {
    try {
      localStorage.setItem(draftKey, encode(b));
      setSaved(true);
    } catch {
      setSaved(false);
    }
  }, [b]);
  useEffect(() => {
    try {
      localStorage.setItem(checksKey, JSON.stringify(done.slice(-300)));
    } catch {
      /* ephemeral collection state */
    }
  }, [done]);
  useEffect(() => {
    const load = () => {
      if (location.hash.startsWith("#build=")) {
        try {
          const result = decode(location.hash.slice(7), c);
          setBuild(result.build);
          setDone([]);
          setTab("Equipment");
          setNotice(result.warnings.join(" · "));
          setModal(null);
          setTarget(null);
        } catch (e) {
          setNotice((e as Error).message);
        }
      }
    };
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, [c]);
  const close = () => setModal(null);
  function saveLoadout() {
    const name = text.trim();
    if (!name) return;
    try {
      const code = encode({ ...b, name });
      const next = [
        { name, code },
        ...library.filter((entry) => entry.name !== name),
      ];
      localStorage.setItem(libraryKey, JSON.stringify(next));
      setLibrary(next);
      setError("");
      setNotice("Saved “" + name + "” on this device.");
      close();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function openSaved(entry: SavedLoadout) {
    try {
      const { build, warnings } = decode(entry.code, c);
      update(build);
      setDone([]);
      setTab("Equipment");
      setNotice(warnings.join(" · "));
      close();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function loadIssued(role: string, includeKit = true) {
    update(includeKit ? prepBuild(c, role) : issuedBuild(c, role));
    setTab("Equipment");
    setDone([]);
    setNotice("");
    close();
  }
  const [copied, setCopied] = useState("");
  async function copy(value: string, what: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(what);
      setTimeout(() => setCopied(""), 2200);
    } catch {
      open("share");
      setText(value);
      setError("Select the field and copy it manually.");
    }
  }
  async function png() {
    setBusy(true);
    try {
      await exportCard(c, b, credits, { showPillContents });
      setNotice("Gear card downloaded with embedded sprite credits.");
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const showChecklist = (id = "") => {
    open("checklist");
    setSrc(id);
  };
  const list = useMemo(() => modal === "catalog" ? Object.keys(c.items).filter(
    (id) =>
      c.items[id].selectable &&
      (itemName(c, id) + " " + id).toLowerCase().includes(text.toLowerCase()) &&
      routes(c, b, id).length,
  ) : [], [modal, c, b, text]);
  const [catalogItem, setCatalogItem] = useState("");
  function card(
    location: Target,
    g: Gear | undefined,
    name: string,
    storage = false,
  ) {
    const accessory = !storage && g && wornWebbing(c, g);
    const fill =
      g && storage
        ? fit(c, g, undefined, location.trail?.at(-1) === "webbing")
        : null;
    return (
      <button
        className={
          "slot-card " + (!g ? "empty " : "") + (storage ? "storage-card" : "")
        }
        key={location.group + location.key + (location.trail || []).join(".")}
        onClick={() => setTarget(location)}
        aria-label={name + ": " + (g ? itemName(c, g.id) : "Empty")}
      >
        <div className="slot-top">
          <span>{name}</span>
          {storage ? <PackageOpen size={13} /> : <ChevronRight size={13} />}
        </div>
        <div className="slot-art">
          {g ? (
            <Sprite c={c} id={g.id} gear={g} />
          ) : (
            <SlotIcon slot={location.key} />
          )}
        </div>
        <strong>{g ? label(itemName(c, g.id)) : "Empty slot"}</strong>
        {!storage && accessory && (
          <small
            className="webbing-indicator"
            title={itemName(c, accessory.id)}
          >
            <PackageOpen size={12} /> Webbing attached
          </small>
        )}
        {storage && fill && (
          <small>
            {fill.state === "unknown"
              ? "Fit unverified"
              : fill.used + " / " + fill.total + " cells"}
          </small>
        )}
      </button>
    );
  }
  function slotCard(key: string) {
    return Object.hasOwn(hands, key)
      ? card({ group: "hands", key }, b.hands[key], hands[key])
      : card({ group: "slots", key }, b.slots[key], slots[key][0]);
  }
  const nav = (key: "catalog" | "credits") => {
    setCatalogItem("");
    open(key);
  };
  return (
    <>
      <header className="site-header">
        <div className="head-inner">
          <a
            className="brand"
            href="./"
            onClick={(e) => {
              e.preventDefault();
              close();
              setTarget(null);
              setTab("Equipment");
              window.scrollTo(0, 0);
            }}
          >
            <img src={base() + "mark.svg"} alt="" />
            <span>
              RMC14 <i>/</i> <b>Loadout Maker</b>
            </span>
          </a>
          <nav aria-label="Main navigation">
            <button
              className={
                !modal || !["catalog", "credits"].includes(modal)
                  ? "current"
                  : ""
              }
              onClick={() => {
                close();
                setTab("Equipment");
              }}
            >
              <SlidersHorizontal size={15} />
              Loadout Maker
            </button>
            <button onClick={() => nav("catalog")}>
              <Database size={15} />
              Catalog
            </button>
            <button onClick={() => nav("credits")}>
              <BookOpen size={15} />
              Credits
            </button>
          </nav>
          <span className="status">
            <i /> {saved ? "Local draft saved" : "Session draft"}
          </span>
        </div>
      </header>
      <main>
        <div className="page-title">
          <div>
            <div className="eyebrow breadcrumb">
              <span className="tiny-line" /> SQUAD PREPARATION
            </div>
            <h1>Loadout Maker</h1>
          </div>
          <div className="actions">
            <button onClick={() => open("import")}>
              <Upload size={16} /> Import code
            </button>
            <button className="accent" onClick={() => open("share")}>
              <Share2 size={16} /> Share build
            </button>
          </div>
        </div>
        <aside className="alpha-notice" aria-label="Release status">
          <strong>Public alpha</strong>
          <span>
            Loadout Maker is still in development. Expect bugs and changes.
            Double-check gear and pickup sources in-game.
          </span>
        </aside>
        {notice && (
          <div className="notice" role="status">
            <span>{notice}</span>
            <button
              className="iconbtn"
              aria-label="Dismiss notice"
              onClick={() => setNotice("")}
            >
              <X size={15} />
            </button>
          </div>
        )}
        <section
          className="hero"
          aria-label="Active loadout"
          style={
            {
              "--banner-image": `url("${banner.image}")`,
              "--banner-position": banner.position,
            } as CSSProperties
          }
        >
          <div className="hero-shade" />
          <div className="hero-content">
            <span className="active-tag">
              <span /> Active loadout
            </span>
            <div className="build-name">
              <h2>{b.name}</h2>
              <button
                aria-label="Rename build"
                onClick={() => {
                  open("rename");
                  setText(b.name);
                }}
              >
                <Pencil size={15} />
              </button>
            </div>
            <div className="hero-meta">
              <span>
                <Shield size={15} />
                <select
                  className="role-select"
                  aria-label="Almayer role"
                  value={b.role}
                  onChange={(event) => {
                    setNextRole(event.target.value);
                    open("change-role");
                  }}
                >
                  {[
                    ...new Set(
                      Object.values(c.roles).map(
                        (r) => r.department || "Squad",
                      ),
                    ),
                  ].map((department) => (
                    <optgroup key={department} label={department}>
                      {Object.entries(c.roles)
                        .filter(
                          ([, r]) => (r.department || "Squad") === department,
                        )
                        .map(([id, r]) => (
                          <option key={id} value={id}>
                            {r.name}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </span>
              <i />
              <span>
                <MapPin size={15} />
                {role.ship}
              </span>
            </div>
          </div>
          <div className="hero-actions">
            <button className="hero-preset" onClick={() => open("banner")}>
              Background
            </button>
            <button className="hero-preset" onClick={() => open("presets")}>
              <FolderOpen size={14} /> Loadouts <ChevronDown size={13} />
            </button>
          </div>
        </section>
        <div className="workspace">
          <section className="equipment panel">
            <header className="panel-heading">
              <div className="panel-name">
                <h2>Loadout editor</h2>
              </div>
              <span className="micro">{filled} equipped</span>
            </header>
            <div
              className="tabs"
              role="group"
              aria-label="Loadout editor views"
            >
              {["Equipment", "Containers", "Guns", ...(showInventory ? ["Unpacked items"] : []), ...(isMedic ? ["Vendors"] : [])].map((name) => {
                return (
                  <button
                    aria-pressed={tab === name}
                    key={name}
                    className={tab === name ? "selected" : ""}
                    onClick={() => setTab(name)}
                  >
                    {name}
                    <small>
                      {name === "Vendors" ? null : name === "Equipment"
                        ? filled
                        : name === "Containers"
                          ? containers.length
                          : name === "Guns"
                            ? guns.length
                            : tray.reduce((count, entry) => count + entry.gear.q, 0)}
                    </small>
                  </button>
                );
              })}
            </div>
            <div className="equipment-body">
              {tab !== "Unpacked items" && tab !== "Vendors" && <div className="list-label">
                <span>
                  {tab === "Equipment"
                    ? "Equipment slots"
                    : tab === "Containers"
                      ? "Equipped containers"
                      : "Carried guns"}
                </span>
                <span className="muted">
                  {tab === "Containers"
                    ? "Select to pack"
                    : tab === "Guns"
                      ? "Select to edit attachments"
                      : "Select a slot to edit"}
                </span>
              </div>}
              {showInventory && (
                <MedicalVendor
                  c={c}
                  b={b}
                  open={modal === "medical-vendors"}
                  showVendors={tab === "Vendors"}
                  showTray={tab === "Unpacked items"}
                  openVendor={() => open("medical-vendors")}
                  close={close}
                  update={update}
                  tray={tray}
                />
              )}
              {tab === "Equipment" && (
                <div className="inventory-columns">
                  <section>
                    <h3>Worn gear</h3>
                    <div className="slot-grid worn-slots">
                      {wearSlots.map(slotCard)}
                    </div>
                  </section>
                  <section>
                    <h3>Carry slots</h3>
                    <div className="slot-grid carry-slots">
                      {carrySlots.map(slotCard)}
                    </div>
                  </section>
                </div>
              )}
              {tab === "Containers" && (
                <div className="slot-grid">
                  {containers.map(({ location, gear, name }) =>
                    card(location, gear, name, true),
                  )}
                </div>
              )}
              {tab === "Guns" && (
                <div className="guns-list">
                  {guns.map(({ gear, location, name }) => (
                    <button
                      className="gun-card"
                      key={
                        location.group + location.key + location.trail.join(".")
                      }
                      onClick={() => setTarget(location)}
                    >
                      <Sprite c={c} id={gear.id} gear={gear} />
                      <span>
                        <small>{name}</small>
                        <strong>
                          {itemName(c, gear.id)}
                          {gear.q > 1 ? " ×" + gear.q : ""}
                        </strong>
                        {gunAttachments(c, gear).map((m) => (
                          <span className="gun-attachment" key={m.key}>
                            <Sprite c={c} id={m.id} />
                            {mountLabel(m.key)} · {itemName(c, m.id)}
                            {m.supplied ? " (issued)" : ""}
                          </span>
                        ))}
                      </span>
                      <ChevronRight size={14} />
                    </button>
                  ))}
                  {!guns.length && (
                    <p>Guns appear here when you carry or pack them.</p>
                  )}
                </div>
              )}
              {tab === "Containers" && !containers.length && (
                <p>Equip a pouch, belt or backpack to start packing.</p>
              )}
            </div>
          </section>
          <aside>
            <section className="panel summary">
              <header className="panel-heading">
                <div className="panel-name">
                  <h2>Pickup checklist (WIP)</h2>
                </div>
                <span className="count-box">
                  {sourceIds.length + Number(m.instructions.length > 0)}
                </span>
              </header>
              <div className="summary-body">
                <div className="list-label">
                  <span>Acquisition sources</span>
                  <span className="muted">{pickupCount} pickups</span>
                </div>
                {sourceIds.map((id) => {
                  const n = m.lines.filter(
                    (l) => c.offers[l.key].source === id,
                  ).length;
                  return (
                    <button
                      className="source-row"
                      key={id}
                      onClick={() => showChecklist(id)}
                    >
                      <SourceIcon c={c} id={id} />
                      <span>
                        <strong>{label(sourceTitle(c, id))}</strong>
                        <small>
                          {[
                            ...new Set(
                              m.lines
                                .filter((l) => c.offers[l.key].source === id)
                                .map(
                                  (l) =>
                                    pickupAccess(c, b, c.offers[l.key]).label,
                                ),
                            ),
                          ].join(" / ")}
                          {c.sources[id].location &&
                            " · " + c.sources[id].location}
                        </small>
                      </span>
                      <b>{n}</b>
                      <ChevronRight size={14} />
                    </button>
                  );
                })}
                {m.instructions.length > 0 && (
                  <button
                    className="source-row"
                    onClick={() => showChecklist(instructionsSource)}
                  >
                    <SourceIcon c={c} id={instructionsSource} />
                    <span>
                      <strong>Pickup instructions</strong>
                    </span>
                    <b>{m.instructions.length}</b>
                    <ChevronRight size={14} />
                  </button>
                )}
                {!pickupCount && (
                  <p>Your pickup sources appear here as you equip items.</p>
                )}
                <button
                  className="checklist-btn full"
                  onClick={() => showChecklist()}
                >
                  <ListChecks size={16} /> Open checklist{" "}
                  <ArrowRight size={16} />
                </button>
                {complete > 0 && (
                  <small>
                    {complete}/{pickupCount} collected
                  </small>
                )}
              </div>
            </section>
            <section className="panel readout">
              <div className="panel-name">
                <h2>Loadout summary</h2>
              </div>
              <div className="metrics">
                <div>
                  <b>{String(filled).padStart(2, "0")}</b>
                  <small>Equipped</small>
                </div>
                <div>
                  <b>{String(packed).padStart(2, "0")}</b>
                  <small>Packed items</small>
                </div>
                <div>
                  <b>{sourceIds.length}</b>
                  <small>Sources</small>
                </div>
              </div>
              <div className="points">
                <span>Vendor points</span>
                <b>
                  {spent} <em>/ {allowance} pts</em>
                </b>
              </div>
              <div className="meter">
                <i
                  style={{
                    width:
                      Math.min(100, allowance ? (spent / allowance) * 100 : 0) +
                      "%",
                  }}
                />
              </div>
              {!!role.points.Lobby && (
                <div className="points">
                  <span>Lobby points</span>
                  <b>
                    {m.points.Lobby || 0} <em>/ {role.points.Lobby} pts</em>
                  </b>
                </div>
              )}
              {m.warnings.length > 0 && (
                <button
                  className="warn textbtn"
                  onClick={() => showChecklist()}
                >
                  {m.warnings.length} checklist warning(s)
                </button>
              )}
            </section>
            <button className="export-btn" onClick={png} disabled={busy}>
              <Images size={18} />
              {busy ? "Rendering card…" : "Export gear card"}
              <span>
                PNG <ArrowDownToLine size={14} />
              </span>
            </button>
            <label className="export-option">
              <input
                type="checkbox"
                checked={showPillContents}
                onChange={(event) => setShowPillContents(event.target.checked)}
              />
              Include pill bottle contents in PNG
            </label>
          </aside>
        </div>
      </main>
      <footer>
        <span>
          <span className="footer-dot" /> Unofficial RMC14 loadout maker
        </span>
        <button onClick={() => nav("credits")}>
          Catalog <code>{c.revision.slice(0, 8)}</code>{" "}
          <ExternalLink size={12} />
        </button>
      </footer>
      {target && (
        <Editor
          c={c}
          b={b}
          target={target}
          update={update}
          tray={tray}
          close={() => setTarget(null)}
        />
      )}
      {modal === "checklist" && (
        <Manifest
          c={c}
          b={b}
          initial={src}
          update={update}
          done={done}
          toggle={(k) =>
            setDone((v) =>
              v.includes(k) ? v.filter((s) => s !== k) : [...v, k],
            )
          }
          close={close}
        />
      )}
      {modal === "rename" && (
        <Dialog title="Rename loadout" onClose={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) {
                update({ ...b, name: text.trim() });
                close();
              }
            }}
          >
            <label>
              Build name
              <input
                maxLength={64}
                value={text}
                autoFocus
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <button className="accent" disabled={!text.trim()}>
              <Save size={15} /> Save name
            </button>
          </form>
        </Dialog>
      )}
      {modal === "change-role" && (
        <Dialog title={c.roles[nextRole].name} onClose={close}>
          <p>
            Starting gear includes spawn equipment and standard kit wearables
            where available. You can also keep your equipment and switch
            checklist access.
          </p>
          <button
            className="preset-option"
            onClick={() => loadIssued(nextRole)}
          >
            <Boxes /> Load starting gear
          </button>
          <button
            className="preset-option"
            onClick={() => loadIssued(nextRole, false)}
          >
            Spawn gear only
          </button>
          <button
            className="preset-option"
            onClick={() => {
              const next = { ...b, role: nextRole, sources: { ...b.sources } };
              for (const [id, key] of Object.entries(next.sources))
                if (!routes(c, next, id).some((p) => p.offer === key))
                  delete next.sources[id];
              update(next);
              setDone([]);
              setNotice("");
              close();
            }}
          >
            Keep current equipment
          </button>
        </Dialog>
      )}
      {modal === "presets" && (
        <Dialog title="Loadouts" onClose={close}>
          <p>Save a copy on this device before opening another loadout.</p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              saveLoadout();
            }}
          >
            <label>
              Save as{" "}
              <input
                value={text}
                maxLength={64}
                onChange={(event) => setText(event.target.value)}
              />
            </label>
            <button className="accent" disabled={!text.trim()}>
              <Save size={15} />
              {library.some((entry) => entry.name === text.trim())
                ? "Update saved loadout"
                : "Save current loadout"}
            </button>
          </form>
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
          {library.length > 0 && (
            <section className="subsection">
              <h3>Saved loadouts</h3>
              {library.map((entry) => (
                <button
                  key={entry.name}
                  className="preset-option"
                  onClick={() => openSaved(entry)}
                >
                  <FolderOpen size={16} /> {entry.name} <ArrowRight size={15} />
                </button>
              ))}
            </section>
          )}
          <h3 className="subsection">Presets</h3>
          <button className="preset-option" onClick={() => loadIssued(b.role)}>
            <Boxes />
            <span>
              <strong>Starting gear</strong>
              <small>{role.name} · Spawn gear and standard vendor kit</small>
            </span>
            <ArrowRight />
          </button>
          <button
            className="preset-option"
            onClick={() => loadIssued(b.role, false)}
          >
            Spawn gear only
          </button>
          <button
            className="preset-option"
            onClick={() => {
              update(emptyBuild(c, b.role));
              setDone([]);
              close();
            }}
          >
            <Plus />
            <span>
              <strong>Empty loadout</strong>
              <small>Start with no gear</small>
            </span>
            <ArrowRight />
          </button>
        </Dialog>
      )}
      {modal === "import" && (
        <Dialog title="Import loadout" kicker="Loadout code" onClose={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              try {
                const r = decode(text, c);
                update(r.build);
                setDone([]);
                setNotice(r.warnings.join(" · ") || "Loadout imported.");
                close();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <label>
              Loadout code or share link
              <textarea
                autoFocus
                rows={4}
                maxLength={27000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="RMC1.…"
              />
            </label>
            {error && (
              <p role="alert" className="warn">
                {error}
              </p>
            )}
            <button className="accent">
              <Upload size={15} /> Import loadout
            </button>
          </form>
        </Dialog>
      )}
      {modal === "share" && (
        <Dialog title="Share build" kicker={b.name} onClose={close}>
          <p>Open this build in the Loadout Maker using either format.</p>
          {["Share link", "Loadout code"].map((name, i) => {
            const value =
              (i ? "" : location.origin + location.pathname + "#build=") +
              encode(b);
            return (
              <label key={name}>
                {name}
                <div className="copy-row">
                  <input
                    readOnly
                    value={value}
                    onFocus={(e) => e.target.select()}
                  />
                  <button onClick={() => copy(value, name)}>
                    {copied === name ? <Check size={16} /> : <Copy size={16} />}{" "}
                    {copied === name ? "Copied" : "Copy"}
                  </button>
                </div>
              </label>
            );
          })}
          {error && <p role="alert">{error}</p>}
          <button onClick={png} disabled={busy}>
            <Download size={15} /> Download PNG gear card
          </button>
        </Dialog>
      )}
      {modal === "catalog" && (
        <Dialog
          title="Equipment catalog"
          kicker={"Revision " + c.revision.slice(0, 8)}
          onClose={close}
          wide
        >
          <div className="search">
            <Search size={16} />
            <input
              autoFocus
              aria-label="Search catalog"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setLimit(60);
              }}
              placeholder="Search name or prototype ID"
            />
          </div>
          <div className="list-label">{list.length} items</div>
          <div className="pick-list">
            {list.slice(0, limit).map((id) => (
              <div key={id}>
                <button
                  onClick={() => setCatalogItem(catalogItem === id ? "" : id)}
                  aria-expanded={catalogItem === id}
                >
                  <Sprite c={c} id={id} />
                  <span>
                    <strong>{label(itemName(c, id))}</strong>
                    <small>{id}</small>
                  </span>
                  <ChevronDown size={14} />
                </button>
                {catalogItem === id && (
                  <div className="catalog-paths">
                    {routes(c, b, id).map((p, i) => (
                      <p key={i}>
                        {sourceTitle(c, c.offers[p.offer].source)} ·{" "}
                        {c.offers[p.offer].section}
                        <small>
                          {p.chain.map((x) => itemName(c, x)).join(" → ")} ×
                          {p.n}
                          {p.condition ? " · " + p.condition : ""}
                        </small>
                      </p>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          {list.length > limit && (
            <button onClick={() => setLimit(limit + 60)}>
              Show more items
            </button>
          )}
        </Dialog>
      )}
      {modal === "banner" && (
        <Dialog title="Banner background" onClose={close}>
          <div className="banner-options">
            {banners.map((art) => (
              <button
                key={art.id}
                aria-pressed={banner.id === art.id}
                onClick={() => {
                  setBanner(art);
                  try {
                    localStorage.setItem(bannerKey, art.id);
                  } catch {
                    /* Background can still change for this session. */
                  }
                  close();
                }}
              >
                <img src={art.image} alt="" />
                <span>
                  <strong>{art.title}</strong>
                  <small>{art.artist}</small>
                </span>
              </button>
            ))}
          </div>
        </Dialog>
      )}
      {modal === "credits" && (
        <Dialog title="Catalog & credits" onClose={close} wide>
          <p>
            Unofficial community loadout maker for RMC14. Inventory sprites are
            first-frame extracts from the pinned game assets.
          </p>
          <p>
            Banner artwork is displayed with a responsive crop and shading.{" "}
            <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
            {" · "}
            <a href="https://github.com/RMC-14/RMC-14/blob/f22090d4726aa4af08c01ab0b646089f12cf28f1/Resources/Textures/_RMC14/Lobby/attributions.yml">
              RMC14 attribution
            </a>
          </p>
          <ul>
            {banners.map((art) => (
              <li key={art.id}>
                <cite>{art.title}</cite> by {art.artist}
              </li>
            ))}
          </ul>
          <a
            className="revision-link"
            href={"https://github.com/RMC-14/RMC-14/tree/" + c.revision}
            target="_blank"
            rel="noreferrer"
          >
            {c.revision} <ExternalLink size={13} />
          </a>
          <p>
            Sprite attribution travels with each exported gear card in its PNG
            metadata.
          </p>
          <div className="actions">
            <a href={base() + "data/credits.json"} download>
              Download credits
            </a>
            <a href={base() + "data/diagnostics.json"} download>
              Importer diagnostics
            </a>
          </div>
          <div className="credit-list">
            {Object.entries(credits).map(([key, a]) => (
              <div key={key}>
                <img src={base() + "data/" + key} loading="lazy" alt="" />
                <span>
                  <strong>
                    {a.rsi.split("/").pop()} · {a.state}
                  </strong>
                  <small>{a.attribution}</small>
                  {a.changes && <small>{a.changes}</small>}
                  <a href={licenseUrl(a.license)}>{a.license}</a> ·{" "}
                  <a href={a.source}>Source</a>
                </span>
              </div>
            ))}
          </div>
        </Dialog>
      )}
    </>
  );
}
