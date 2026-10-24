// Display guidance only. Schedule statuses remain controlled by the server.
export function getStudentWorkflow(studentType, status) {
  if (studentType === "NORMAL") {
    const ready = status === "PROCESSED";
    return {
      current: ready ? 1 : 0,
      message: status === "NO_CURRENT_TERM" ? "Your next academic term has not opened yet." : ready ? "Your schedule is ready. You can download it or compare swap options." : "Your coordinator will assign your schedule. Check back here for your timetable.",
      steps: [
        { title: "Schedule assignment", description: "Your coordinator assigns a published schedule to your group." },
        { title: "Check your weekly schedule", description: "Check class times, course details and rooms.", to: "/my/schedule", action: "My schedule" },
        { title: "Explore a swap if needed", description: "Once your schedule is processed, compare groups with the same course set.", ...(ready ? { to: "/schedule/swap-groups", action: "Swap options" } : {}) },
      ],
    };
  }

  const current = status === "PROCESSED" ? 3 : ["READY_FOR_STUDENT_REVIEW", "CHANGE_REQUEST_PENDING"].includes(status) ? 2 : ["DRAFT", "REOPENED", "PENDING_APPROVAL", "AWAITING_PAYMENT_CHOICE", "DEFERRED_TO_NEXT_INSTALLMENT", "READY_TO_PROCESS"].includes(status) ? 1 : 0;
  const messages = {
    NO_CURRENT_TERM: "Your next academic term has not opened yet.",
    NOT_STARTED: "Start by sharing your preferences. Your advisor will prepare your schedule.",
    DRAFT: "Your advisor is preparing your schedule. Your preferences remain available to them.",
    REOPENED: "Your schedule has been reopened. Your advisor is reviewing the changes.",
    READY_FOR_STUDENT_REVIEW: "Your draft is ready. Check your classes and follow any existing slot-change requests.",
    CHANGE_REQUEST_PENDING: "Your timetable change is awaiting a response. Track it in slot-change requests.",
    PENDING_APPROVAL: "Your schedule is awaiting approval. No action is needed unless you receive a request.",
    AWAITING_PAYMENT_CHOICE: "Review your approved extra-hours request and choose a settlement path.",
    DEFERRED_TO_NEXT_INSTALLMENT: "Your approved charge is deferred to the next installment. You can check its record.",
    READY_TO_PROCESS: "Your schedule is ready for processing. Check back for your final timetable.",
    PROCESSED: "Your final schedule is ready. You can download or print it.",
  };
  const action = status === "AWAITING_PAYMENT_CHOICE" ? { to: "/my/extra-hours-requests", label: "Choose settlement path" } : status === "CHANGE_REQUEST_PENDING" ? { to: "/my/slot-change-requests", label: "Track slot-change requests" } : null;
  return {
    current,
    message: messages[status] || "Follow the steps below. Your advisor will guide you through scheduling.",
    action,
    steps: [
      { title: "Share your preferences", description: "Rank preferred days, times and groups. Preferences are optional and subject to advising rules.", to: "/my/scheduling-preferences", action: "Preferences" },
      { title: "Advisor preparation", description: "Your advisor checks required courses, credit hours and available groups." },
      { title: "Review your timetable", description: "Check your classes and track any slot-change requests.", ...(["READY_FOR_STUDENT_REVIEW", "CHANGE_REQUEST_PENDING"].includes(status) ? { to: "/my/schedule", action: "My schedule" } : {}) },
      { title: "Final schedule", description: "Once processed, download or print your weekly schedule.", ...(status === "PROCESSED" ? { to: "/my/schedule", action: "My schedule" } : {}) },
    ],
  };
}
