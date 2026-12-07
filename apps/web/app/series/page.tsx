import SeriesListClient from "../redesign/SeriesListClient";
import { getWorkspaceProps } from "../redesign/workspace";

export default async function SeriesListPage() {
  const workspace = await getWorkspaceProps();
  return <SeriesListClient {...workspace} />;
}
