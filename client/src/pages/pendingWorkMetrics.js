export const pendingWorkWaitingOn = { ADVISOR: "Advisor", COORDINATOR: "Coordinator", STUDENT: "Student" };

export function getPendingWorkMetrics(summary) {
  return [
    ["Students", summary.studentCount],
    ["With pending work", summary.withPendingWork],
    ["Requests awaiting action", summary.requestsAwaitingAction],
    ...Object.entries(pendingWorkWaitingOn).map(([role, label]) => [
      `Waiting on ${label}`, summary.waitingOn[role] || 0,
    ]),
  ];
}
