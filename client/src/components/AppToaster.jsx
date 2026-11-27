import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Toaster } from "sileo";

export default function AppToaster() {
  const [host] = useState(() => {
    const element = document.createElement("div");
    element.className = "app-toast-layer";
    element.setAttribute("popover", "manual");
    return element;
  });

  useLayoutEffect(() => {
    let parent;
    const syncLayer = () => {
      const dialogs = document.querySelectorAll("dialog:modal");
      const nextParent = dialogs[dialogs.length - 1] || document.body;
      if (parent === nextParent && host.isConnected) return;
      if (host.matches(":popover-open")) host.hidePopover();
      // Keep notifications inside the modal's active subtree, then promote
      // them above its backdrop without remounting the shared Toaster.
      nextParent.append(host);
      parent = nextParent;
      host.showPopover();
    };
    syncLayer();
    const observer = new MutationObserver(syncLayer);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    return () => {
      observer.disconnect();
      if (host.matches(":popover-open")) host.hidePopover();
      host.remove();
    };
  }, [host]);

  return createPortal(<Toaster position="bottom-right" offset={20} theme="light" options={{ fill: "var(--ui-panel)" }} />, host);
}
