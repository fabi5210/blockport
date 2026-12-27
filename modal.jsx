import React, { useEffect } from "react";
import * as I from "lucide-react";

export default function Modal({ title, close, children }) {
  useEffect(() => {
    const key = (e) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <div
      className="shade"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <section role="dialog" aria-modal="true" aria-label={title}>
        <header>
          {title}
          <button className="icon" onClick={close}>
            <I.X />
          </button>
        </header>
        <div className="body">{children}</div>
      </section>
    </div>
  );
}
