"use client";

import { MoreHorizontal } from "lucide-react";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

export type ActionMenuItem = { label: string; icon: ReactNode; isDanger?: boolean; onSelect: () => void };

const EDGE = 8;
const GAP = 4;
/** One item is `--ctl-md`, at most 36px; the menu adds its padding and border. */
const menuHeight = (items: number) => items * 36 + 12;

/** A More button that opens a short list of actions. */
export default function ActionMenu({ label, items }: { label: string; items: ActionMenuItem[] }) {
  const menuId = useId();
  /** Where the open menu goes. It renders in the shell, which has the theme, because a card would clip it. */
  const [menu, setMenu] = useState<{ style: CSSProperties; container: Element } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const isOpen = menu !== null;

  function toggle() {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (isOpen || !rect) return setMenu(null);
    const right = Math.max(EDGE, document.documentElement.clientWidth - rect.right);
    const height = menuHeight(items.length);
    const fitsBelow = rect.bottom + GAP + height <= window.innerHeight - EDGE;
    setMenu({
      style: { top: fitsBelow ? rect.bottom + GAP : Math.max(EDGE, rect.top - GAP - height), right },
      container: triggerRef.current?.closest(".mq-shell") ?? document.body,
    });
  }

  useEffect(() => {
    if (!isOpen) return;
    const options = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const close = () => setMenu(null);
    options()[0]?.focus({ preventScroll: true });

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) close();
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" || event.key === "Tab") {
        close();
        triggerRef.current?.focus();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const all = options();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const index = all.indexOf(document.activeElement as HTMLElement);
      all[(index + step + all.length) % all.length]?.focus();
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [isOpen]);

  return (
    <div ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="mq-icon-button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={toggle}
      >
        <MoreHorizontal size={16} />
      </button>
      {menu ? createPortal(
        <div id={menuId} ref={menuRef} role="menu" aria-label={label} className="mq-post-row-menu-list is-fit" style={menu.style}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={item.isDanger ? "is-danger" : ""}
              onClick={() => {
                setMenu(null);
                // A dialog the action opens returns focus here when it closes.
                triggerRef.current?.focus({ preventScroll: true });
                item.onSelect();
              }}
            >
              {item.icon} {item.label}
            </button>
          ))}
        </div>,
        menu.container,
      ) : null}
    </div>
  );
}
