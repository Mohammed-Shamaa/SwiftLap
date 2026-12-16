import type { CSSProperties } from "react";
import type { Preview, ViewNode } from "@/lib/preview";
import { useState } from "react";

const colors = {
  blue: "#006ee6", indigo: "#5145cd", orange: "#bd4b00", red: "#c92a34",
  green: "#198048", gray: "#686779", white: "#fff", black: "#161421",
};
const fonts = { body: 17, title: 28, title2: 22, title3: 20, headline: 19, caption: 13, largeTitle: 34 };

type StateValue = string | boolean | number;

function RenderView({ node, state, change, increment }: {
  node: ViewNode;
  state: ReadonlyMap<string, StateValue>;
  change: (name: string, value: string | boolean) => void;
  increment: (value: number) => void;
}) {
  const props = node.style;
  const style: CSSProperties = {
    padding: props.padding,
    fontSize: props.fontSize ?? (props.font && fonts[props.font]),
    fontWeight: props.bold ? 700 : props.font === "headline" || props.font === "largeTitle" ? 650 : undefined,
    color: props.foregroundColor && colors[props.foregroundColor],
    backgroundColor: props.background && colors[props.background],
    borderRadius: props.cornerRadius,
  };

  switch (node.type) {
    case "Text":
      return <span style={style} aria-live={node.parts.some((part) => "state" in part) ? "polite" : undefined}>
        {node.parts.map((part) => "literal" in part ? part.literal : String(state.get(part.state) ?? "")).join("")}
      </span>;
    case "Button":
      return <button className="preview-button" type="button" style={style}
        onClick={() => increment(node.increment ?? 0)}>{node.title}</button>;
    case "TextField":
      return <input className="preview-text-input" style={style} aria-label={node.title} placeholder={node.title}
        value={String(state.get(node.binding) ?? "")} onChange={(event) => change(node.binding, event.target.value)} />;
    case "Toggle":
      return <label className="preview-toggle" style={style}>
        {node.title}<input type="checkbox" role="switch" checked={state.get(node.binding) === true}
          onChange={(event) => change(node.binding, event.target.checked)} />
      </label>;
    case "Spacer":
      return <span className="preview-spacer" style={style} aria-hidden="true" />;
    case "Divider":
      return <span className="preview-divider" style={style} role="separator" />;
    case "VStack":
    case "HStack":
    case "ZStack":
    case "ScrollView":
      return <div className={node.type === "ZStack" ? "preview-overlay" :
        node.type === "ScrollView" ? "preview-stack preview-scroll" : "preview-stack"}
        style={{ ...style, flexDirection: node.type === "HStack" ? "row" : "column", gap: node.spacing }}>
        {node.children.map((child, index) => (
          <RenderView key={index} node={child} state={state} change={change} increment={increment} />
        ))}
      </div>;
  }
}

export function PhoneContent({ preview }: { preview: Preview }) {
  const [state, setState] = useState(() => new Map<string, StateValue>([
    ...Object.entries(preview.initialState ?? {}), ["count", preview.initialCount ?? 0],
  ]));
  return preview.root && <RenderView node={preview.root} state={state}
    change={(name, value) => setState((previous) => new Map(previous).set(name, value))}
    increment={(value) => setState((previous) => {
      const count = Number(previous.get("count") ?? 0);
      return new Map(previous).set("count", Math.max(-1_000_000, Math.min(1_000_000, count + value)));
    })} />;
}
