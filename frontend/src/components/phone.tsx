import type { CSSProperties } from "react";
import type { Preview, ViewNode } from "@/lib/preview";
import { useState } from "react";

const colors = {
  blue: "#006ee6", indigo: "#5145cd", orange: "#bd4b00", red: "#c92a34",
  green: "#198048", gray: "#686779", white: "#fff", black: "#161421",
};
const fonts = { body: 17, title: 28, headline: 19, caption: 13, largeTitle: 34 };

function RenderView({ node, count, increment }: {
  node: ViewNode; count: number; increment: (value: number) => void;
}) {
  const props = node.style;
  const style: CSSProperties = {
    padding: props.padding,
    fontSize: props.font && fonts[props.font],
    fontWeight: props.font === "headline" || props.font === "largeTitle" ? 650 : undefined,
    color: props.foregroundColor && colors[props.foregroundColor],
    backgroundColor: props.background && colors[props.background],
    borderRadius: props.cornerRadius,
  };

  switch (node.type) {
    case "Text":
      return <span style={style} aria-live={node.parts.some((part) => "state" in part) ? "polite" : undefined}>
        {node.parts.map((part) => "literal" in part ? part.literal : count).join("")}
      </span>;
    case "Button":
      return <button className="preview-button" type="button" style={style}
        onClick={() => increment(node.increment ?? 0)}>{node.title}</button>;
    case "VStack":
    case "HStack":
      return <div className="preview-stack"
        style={{ ...style, flexDirection: node.type === "VStack" ? "column" : "row", gap: node.spacing }}>
        {node.children.map((child, index) => (
          <RenderView key={index} node={child} count={count} increment={increment} />
        ))}
      </div>;
  }
}

export function PhoneContent({ preview }: { preview: Preview }) {
  const [count, setCount] = useState(preview.initialCount ?? 0);
  return preview.root && <RenderView node={preview.root} count={count}
    increment={(value) => setCount((previous) => Math.max(-1_000_000, Math.min(1_000_000, previous + value)))} />;
}
