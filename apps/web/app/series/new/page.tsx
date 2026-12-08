import NewSeriesClient from "../../redesign/NewSeriesClient";
import { getWorkspaceProps } from "../../redesign/workspace";

export default async function NewSeriesPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const [workspace, query] = await Promise.all([getWorkspaceProps(), searchParams]);
  return <NewSeriesClient {...workspace} fromStudio={query.from === "studio"} />;
}
