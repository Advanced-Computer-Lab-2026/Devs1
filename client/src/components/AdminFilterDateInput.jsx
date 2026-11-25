import { useAuth } from "../context/useAuth";
import DatePicker from "./DatePicker";

// Shared history pages retain their original date input for other roles.
export default function AdminFilterDateInput({ label, ...props }) {
  const { user } = useAuth();
  return user?.role === "ADMINISTRATOR"
    ? <DatePicker {...props} label={label} />
    : <input {...props} type="date" />;
}
