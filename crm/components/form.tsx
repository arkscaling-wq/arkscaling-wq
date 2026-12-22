"use client";
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { State } from "@/app/app/actions";

export function Submit({ children, className = "btn", name, value, confirm }: { children: ReactNode; className?: string; name?: string; value?: string; confirm?: string }) {
  const { pending } = useFormStatus();
  return <button className={className} disabled={pending} name={name} value={value} onClick={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>{children}</button>;
}
/** A form that says what happened, right where it happened. */
export function Form({ action, children, className, reset, quiet, style }: { action: (s: State, fd: FormData) => Promise<State>; children: ReactNode; className?: string; reset?: boolean; quiet?: boolean; style?: React.CSSProperties }) {
  const [state, act] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null), values = useRef<FormData>(null);
  useEffect(() => {
    if (state?.ok && reset) ref.current?.reset();
    if (state?.error && values.current && ref.current) // React clears forms after an action; put back what they typed.
      for (const el of Array.from(ref.current.elements) as HTMLInputElement[]) {
        if (!el.name || el.type === "hidden" || el.type === "submit" || el.tagName === "BUTTON") continue;
        const all = values.current.getAll(el.name).map(String);
        if (el.type === "checkbox" || el.type === "radio") el.checked = all.includes(el.value);
        else { const same = (Array.from(ref.current.elements) as HTMLInputElement[]).filter((x) => x.name === el.name); el.value = all[same.indexOf(el)] ?? ""; }
      }
  }, [state, reset]);
  return (
    <form ref={ref} className={className} style={style} action={(fd) => { values.current = fd; act(fd); }}>
      {children}
      <div aria-live="polite" style={{ display: state?.error || (state?.ok && !quiet) ? undefined : "none", gridColumn: "1/-1" }}>
        {state?.error ? <p className="note err">{state.error}</p> : state?.ok ? <p className="note">{state.ok}{state.secret && <><br /><code>{state.secret}</code></>}</p> : null}
      </div>
    </form>
  );
}
