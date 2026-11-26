const cell = (value) => {
  const raw = String(value ?? "");
  const safe = /^[\s]*[=+@-]/.test(raw) || /^[\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
};

export function studentHistoryCsv(entries) {
  const rows = [["Date and time (UTC)", "Academic term", "Action", "Schedule version", "Staff name", "Staff GUC email", "Staff role", "Reopening reason"],
    ...entries.map((entry) => [entry.occurredAt, entry.academicTerm, entry.action, entry.scheduleVersion,
      entry.staff?.fullName, entry.staff?.email, entry.staff?.role,
      entry.action === "REOPENED" ? entry.reopeningReason : "Not applicable"])];
  return "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n");
}
