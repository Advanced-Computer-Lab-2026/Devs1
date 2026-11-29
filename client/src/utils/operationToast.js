import { sileo } from "sileo";
import { captureOperationFeedback } from "./operationFeedback";

// Keep short operation outcomes consistent. The installed Sileo version
// morphs notifications with the same id, so a keyed operation can move from
// loading to success or error without stacking duplicate notices.
const show = (type, { key, title, description, button, duration, sound = true, soundAt = "display" }) => {
  const captured = captureOperationFeedback(type, { key, title, description, button, duration, sound, soundAt });
  if (captured) return captured;
  return (type === "loading" ? sileo.show : sileo[type])({
    ...(type === "loading" ? { type: "loading" } : {}),
    ...(key ? { id: `app:${key}` } : {}),
    title,
    description,
    button,
    duration: duration === null ? null : duration ?? (button ? 10000 : type === "error" ? 8000 : 6000),
  });
};

export const operationToast = {
  success: (options) => show("success", options),
  error: (options) => show("error", options),
  warning: (options) => show("warning", options),
  info: (options) => show("info", options),
  loading: (options) => show("loading", { duration: null, ...options }),
};
