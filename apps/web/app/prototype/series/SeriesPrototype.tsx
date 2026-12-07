"use client";
// PROTOTYPE (#302): mounts one variant and the switcher.
import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSeriesStore } from "./store";
import VariantA from "./VariantA";
import VariantB from "./VariantB";
import VariantC from "./VariantC";

const variants = [
  { key: "A", name: "Its own section", Component: VariantA },
  { key: "B", name: "Inside the Studio", Component: VariantB },
  { key: "C", name: "One running story", Component: VariantC },
];

export default function SeriesPrototype() {
  const router = useRouter();
  const params = useSearchParams();
  const store = useSeriesStore();
  const index = Math.max(0, variants.findIndex((v) => v.key === params.get("variant")));
  const { key, name, Component } = variants[index];

  const go = (step: number) => {
    const next = variants[(index + step + variants.length) % variants.length];
    router.replace(`/prototype/series?variant=${next.key}`);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest("input, textarea, select, [contenteditable], [role=dialog], [role=listbox], [role=menu]")) return;
      if (event.key === "ArrowLeft") go(-1);
      if (event.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const pill = "fixed bottom-20 md:bottom-4 left-1/2 z-[999] flex -translate-x-1/2 items-center gap-2 rounded-full bg-fuchsia-700 px-2 py-1 text-xs whitespace-nowrap text-white shadow-lg";
  return (
    <>
      <Component key={key} store={store} />
      <div className={pill}>
        <button type="button" className="px-2 py-1" onClick={() => go(-1)} aria-label="Previous variant">←</button>
        <span>Prototype {key}: {name}</span>
        <button type="button" className="px-2 py-1" onClick={() => go(1)} aria-label="Next variant">→</button>
      </div>
    </>
  );
}
