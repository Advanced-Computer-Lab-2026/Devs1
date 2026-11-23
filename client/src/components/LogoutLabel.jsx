import "./logoutLabel.css";

export default function LogoutLabel({ loading }) {
  return (
    <span className="logout-label">
      <img src="/logout-exit.png" alt="" width="26" height="26" />
      {loading ? "Logging out…" : "Log out"}
    </span>
  );
}
