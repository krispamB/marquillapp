import StorageSettingsClient from "../../redesign/StorageSettingsClient";
import { getWorkspaceProps } from "../../redesign/workspace";
import { getServerAuth, getUsage } from "../../lib/session";

export default async function StorageSettingsPage() {
  const [workspace, usage] = await Promise.all([
    getWorkspaceProps(),
    getServerAuth().then(getUsage),
  ]);
  return <StorageSettingsClient {...workspace} initialUsage={usage} />;
}