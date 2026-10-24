// Route state is untrusted. Keep return links within the viewer's own directory.
export function getStudentDirectoryReturn(role, state) {
  if (role === "COORDINATOR") {
    const path = state?.fromDirectory;
    return typeof path === "string" && /^\/coordinator\/students(?:\?[^#]*)?$/.test(path)
      ? path : "/coordinator/students";
  }
  if (role === "ADMINISTRATOR") return "/admin/students";
  const query = state?.from;
  return `/advising/students${typeof query === "string" && /^\?[^#]*$/.test(query) ? query : ""}`;
}
