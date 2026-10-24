// The administrator has a term overview; other staff start in their work queue.
export function getRoleStartPath(role) {
  return ({ ADMINISTRATOR: "/home", COORDINATOR: "/coordinator/students", ADVISOR: "/advising/students" })[role] || "/home";
}
