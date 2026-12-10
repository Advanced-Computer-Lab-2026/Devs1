import { sileo } from "sileo";

export function showFocusSessionRequired(error, onOpenFocus) {
  if (error.response?.data?.code !== "FOCUS_SESSION_ACTIVE") return false;
  sileo.warning({
    title: "End your Focus session first",
    description: error.response.data.message,
    button: { title: "Go to Focus", onClick: onOpenFocus },
    duration: 10000,
  });
  return true;
}
