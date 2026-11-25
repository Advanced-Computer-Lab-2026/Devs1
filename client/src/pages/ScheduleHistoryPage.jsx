import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/useAuth";

// Preserve bookmarks and legacy filter names while using the unified page.
export default function ScheduleHistoryPage() {
  const { user } = useAuth();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  for (const [oldKey, key] of [["occurredFrom", "from"], ["occurredTo", "to"]]) {
    if (!params.has(key) && params.has(oldKey)) params.set(key, params.get(oldKey));
    params.delete(oldKey);
  }
  const path = user?.role === "ADMINISTRATOR" ? "/admin/schedule-history" : "/coordinator/schedule-history";
  return <Navigate replace to={{ pathname: path, search: params.toString() }} />;
}
