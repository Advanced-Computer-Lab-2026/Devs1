import { useAuth } from "../context/useAuth";
import { ADMIN_ROLE } from "./courseOfferingConstants";
import AppPageShell from "./AppPageShell";

export default function AdminPageShell({ eyebrow, title, description, actions, backTo = "/home", backLabel = "Back to workspace", children }) {
  const { user } = useAuth();
  if (user?.role !== ADMIN_ROLE) return <AppPageShell title="Access restricted" backTo="/home" backLabel="Back to workspace" description="You do not have permission to access this workspace." />;
  return <AppPageShell eyebrow={eyebrow} title={title} description={description} actions={actions} backTo={backTo} backLabel={backLabel} wide>{children}</AppPageShell>;
}
