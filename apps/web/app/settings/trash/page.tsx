import TrashClient from "../../redesign/TrashClient";
import { getWorkspaceProps } from "../../redesign/workspace";
import { getServerAuth, getUsage } from "../../lib/session";

export default async function TrashPage() {
  const [workspace, usage] = await Promise.all([
    getWorkspaceProps(),
    getServerAuth().then(getUsage),
  ]);
  return <TrashClient {...workspace} initialUsage={usage} />;
}