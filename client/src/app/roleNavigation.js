// Every role has an everyday overview; full work queues remain separate pages.
export function getRoleStartPath(role) {
  return ({ ADMINISTRATOR: "/home", COORDINATOR: "/home", ADVISOR: "/home" })[role] || "/home";
}
