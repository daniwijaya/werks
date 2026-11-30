"use client";

import { useEffect, type RefObject } from "react";

export function useDismissableDetails(ref: RefObject<HTMLDetailsElement | null>) {
  useEffect(() => {
    function closeOnOutside(event: PointerEvent) {
      const root = ref.current;
      if (root?.open && event.target instanceof Node && !root.contains(event.target)) root.open = false;
    }
    function closeOnEscape(event: KeyboardEvent) {
      const root = ref.current;
      if (event.key !== "Escape" || !root?.open) return;
      root.open = false;
      root.querySelector("summary")?.focus();
    }
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [ref]);
}
