import SeriesClient from "../../redesign/SeriesClient";
import { getWorkspaceProps } from "../../redesign/workspace";

export default async function SeriesPage({
  params,
}: {
  params: Promise<{ seriesId: string }>;
}) {
  const [workspace, { seriesId }] = await Promise.all([getWorkspaceProps(), params]);
  return <SeriesClient {...workspace} seriesId={seriesId} />;
}
