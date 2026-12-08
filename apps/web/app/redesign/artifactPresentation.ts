import {
  BarChart3,
  FileText,
  GalleryHorizontal,
  type LucideIcon,
} from "lucide-react";
import type { ArtifactType } from "./artifactTypes";

export const artifactTypeIcons: Record<ArtifactType, LucideIcon> = {
  POST: FileText,
  POLL: BarChart3,
  DOCUMENT: GalleryHorizontal,
};

export const artifactTypeLabels: Record<ArtifactType, string> = {
  POST: "Post",
  POLL: "Poll",
  DOCUMENT: "Carousel",
};

/** An artifact has no title until its first version is ready. */
export function artifactDisplayTitle({ title, type }: { title?: string; type: ArtifactType }) {
  return title?.trim() || `Untitled ${artifactTypeLabels[type].toLowerCase()}`;
}
