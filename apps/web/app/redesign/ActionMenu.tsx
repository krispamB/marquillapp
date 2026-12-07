"use client";

import { MoreHorizontal } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export type ActionMenuItem = { label: string; icon: ReactNode; isDanger?: boolean; onSelect: () => void };

const EDGE = 8;

/** A More button that opens a short list of actions. */
export default function ActionMenu({ label, items }: { label: string; items: ActionMenuItem[] }) {
  const menuId = useId();
  const [position, setPosition] = useState<{ top: number; right: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const isOpen = position !== null;

  function toggle() {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (isOpen || !rect) return setPosition(null);
    const right = document.documentElement.clientWidth - rect.right;
    setPosition({ top: rect.bottom + 4, right: Math.max(EDGE, right) });
  }

  useEffect(() => {
    if (!isOpen) return;
    const options = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const close = () => setPosition(null);
    options()[0]?.focus({ preventScroll: true });

    function handlePointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) close();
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
      {position ? (
        <div id={menuId} ref={menuRef} role="menu" aria-label={label} className="mq-post-row-menu-list" style={position}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={item.isDanger ? "is-danger" : ""}
              onClick={() => {
                setPosition(null);
                // A dialog the action opens returns focus here when it closes.
                triggerRef.current?.focus({ preventScroll: true });
                item.onSelect();
              }}
            >
              {item.icon} {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
