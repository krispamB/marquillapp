"use client";
import RedesignShell from "../../redesign/Shell";
import { shellProps } from "./shellProps";
import type { SeriesStore } from "./store";

export default function VariantB({ store }: { store: SeriesStore }) {
  return (
    <RedesignShell {...shellProps} active="artifacts" title="Series">
      <p>Variant B: {store.series.length} series</p>
    </RedesignShell>
  );
}
