import { useEffect, useId, useRef, type ReactNode } from "react";
import { ArrowLeft, Package, X } from "lucide-react";
import {
  base,
  equipmentLayers,
  frameBounds,
  gearIcon,
  gearLabel,
  type Gear,
  type Catalog,
} from "./types";
export function Sprite({
  c,
  id,
  className = "",
  gear,
  storageOpen = false,
}: {
  c: Catalog;
  id: string;
  className?: string;
  gear?: Gear;
  storageOpen?: boolean;
}) {
  const openIcon = storageOpen ? c.items[id]?.openStorageIcon : undefined;
  const icon = openIcon ?? gearIcon(c, id, gear);
  const layers = gear && !openIcon ? equipmentLayers(c, gear) : [];
  const tag = gearLabel(c.items[id], gear);
  if (layers.length > 1) {
    const { x, y, w, h } = frameBounds(layers);
    return (
      <span className={"sprite " + className}>
        <svg
          className="gun-composite"
          viewBox={`${x} ${y} ${w} ${h}`}
          aria-hidden="true"
          data-gun-layers={c.items[id]?.gun ? layers.length : undefined}
          data-equipment-layers={layers.length}
        >
          {layers.map((l, i) => (
            <image
              key={i}
              href={base() + "data/" + l.file}
              x={l.x}
              y={l.y}
              width={l.w}
              height={l.h}
            />
          ))}
        </svg>
        {tag && <span className="sprite-label">{tag}</span>}
      </span>
    );
  }
  return (
    <span className={"sprite " + className}>
      {icon ? (
        <img src={base() + "data/" + icon} alt="" loading="lazy" />
      ) : (
        <Package size={22} />
      )}
      {tag && <span className="sprite-label">{tag}</span>}
    </span>
  );
}
export function Dialog({
  title,
  kicker,
  children,
  onClose,
  back,
  wide = false,
  className = "",
}: {
  title: string;
  kicker?: string;
  children: ReactNode;
  onClose: () => void;
  back?: { label: string; action: () => void };
  wide?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  useEffect(() => {
    const d = ref.current!;
    const previous = document.activeElement as HTMLElement;
    d.showModal();
    document.body.classList.add("modal-open");
    return () => {
      d.close();
      document.body.classList.remove("modal-open");
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={headingId}
      className={(wide ? "wide " : "") + className}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) {
          const r = ref.current.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose();
        }
      }}
    >
      <header className="dialog-head">
        <div>
          {kicker && <span className="eyebrow">{kicker}</span>}
          <h2 id={headingId}>{title}</h2>
        </div>
        {back && (
          <button className="iconbtn" aria-label={back.label} title={back.label} onClick={back.action}>
            <ArrowLeft />
          </button>
        )}
        <button className="iconbtn" aria-label="Close dialog" onClick={onClose}>
          <X />
        </button>
      </header>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}
