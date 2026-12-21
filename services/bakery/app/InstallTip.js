"use client";
import { useEffect, useRef, useState } from "react";

const seenKey = "vp-install-tip-seen";

export function useInstallTip(enabled) {
  const dialog = useRef(null);
  const pending = useRef(false);
  const [device, setDevice] = useState("");
  useEffect(() => {
    if (
      !enabled ||
      navigator.standalone ||
      matchMedia("(display-mode: standalone)").matches ||
      new URLSearchParams(location.search).has("order")
    )
      return;
    const ios =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (!ios && !/Android/.test(navigator.userAgent)) return;
    try {
      if (localStorage.getItem(seenKey)) return;
    } catch {
      // Skip the tip if we cannot remember dismissal.
      return;
    }
    setDevice(ios ? "iOS" : "Android");
    pending.current = true;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || !pending.current) return;
        pending.current = false;
        observer.disconnect();
        if (document.querySelector("dialog[open]")) return;
        try {
          if (localStorage.getItem(seenKey)) return;
          localStorage.setItem(seenKey, "1");
        } catch {
          return;
        }
        dialog.current?.showModal();
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    observer.observe(document.getElementById("menu"));
    return () => {
      pending.current = false;
      observer.disconnect();
    };
  }, [enabled]);
  return { pending, dialog, device };
}

export function InstallTip({ tip }) {
  return (
    <dialog
      ref={tip.dialog}
      className="pickup-dialog install-tip"
      aria-labelledby="install-title"
    >
      <img src="/apple-touch-icon.png" width="64" height="64" alt="" />
      <h3 id="install-title">Keep Velvet Paw handy</h3>
      <p>
        Add the bakery to your Home Screen for quick access to the menu and your
        orders.
      </p>
      {tip.device === "iOS" ? (
        <ol>
          <li>
            In <strong>Safari</strong>, tap <strong>Share</strong>. You may need
            to open the page menu first.
          </li>
          <li>
            Choose <strong>Add to Home Screen</strong>.
          </li>
          <li>
            Turn on <strong>Open as Web App</strong> if shown, then tap{" "}
            <strong>Add</strong>.
          </li>
        </ol>
      ) : (
        <ol>
          <li>
            Open this page in <strong>Chrome</strong> and tap <strong>⋮</strong>
            .
          </li>
          <li>
            Choose <strong>Install and create shortcut</strong> or{" "}
            <strong>Add to Home screen</strong>.
          </li>
          <li>
            Tap <strong>Install</strong> or <strong>Add</strong> to confirm.
          </li>
        </ol>
      )}
      <form method="dialog">
        <button className="button">Got it</button>
      </form>
    </dialog>
  );
}
