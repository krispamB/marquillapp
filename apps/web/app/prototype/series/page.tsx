// PROTOTYPE (#302), throwaway: three layouts for Series, switchable with
// ?variant=A|B|C. Stub data in memory, no API, no sign-in. Never merge to main.
import { Suspense } from "react";
import { notFound } from "next/navigation";
import SeriesPrototype from "./SeriesPrototype";

export default function SeriesPrototypePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <Suspense>
      <SeriesPrototype />
    </Suspense>
  );
}
