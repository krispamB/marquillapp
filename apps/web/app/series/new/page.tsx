import NewSeriesClient from "../../redesign/NewSeriesClient";
import { getWorkspaceProps } from "../../redesign/workspace";

export default async function NewSeriesPage() {
  const workspace = await getWorkspaceProps();
  return <NewSeriesClient {...workspace} />;
}
