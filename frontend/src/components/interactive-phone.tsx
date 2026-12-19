"use client";

import { ChevronLeft, ChevronRight, Minus, Plus, X, Upload, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { previewAssets } from "@/lib/preview-assets";
import type { ProjectFile } from "@/lib/projects";
import type { SwiftWebRuntime, WebView } from "@/lib/swift-web-runtime";

const symbols = {
  "square.and.arrow.up.trianglebadge.exclamationmark": { icon: Upload, name: "Upload warning" },
  "chevron.right": { icon: ChevronRight, name: "Next" }, xmark: { icon: X, name: "Close" },
  minus: { icon: Minus, name: "Decrease quantity" }, plus: { icon: Plus, name: "Increase quantity" },
};
const fontSizes = { largeTitle: 34, title: 28, title2: 22, title3: 20, headline: 19, body: 17, caption: 13 };
const fontWeights = { regular: 400, medium: 500, semibold: 600, bold: 700 };

function PreviewImage({ data, name, style }: { data?: Blob; name: string; style: CSSProperties }) {
  const setImage = useCallback((element: HTMLImageElement | null) => {
    if (!element || !data) return;
    const url = URL.createObjectURL(data);
    element.src = url;
    return () => URL.revokeObjectURL(url);
  }, [data]);
  if (!data) return <span style={style} role="img" aria-label={`Missing image: ${name}`}>{name}</span>;
  // eslint-disable-next-line @next/next/no-img-element -- previews use a local blob URL.
  return <img alt={name} ref={setImage} style={{ maxWidth: "100%", ...style }} />;
}

function word(value: unknown) {
  if (typeof value === "string") return value;
  if (typeof value === "object" && value !== null && "name" in value && typeof value.name === "string") return value.name;
  return undefined;
}

function valueFor<T>(table: Record<string, T>, name: string | undefined): T | undefined {
  return name && Object.hasOwn(table, name) ? table[name] : undefined;
}

function visualStyle(node: WebView): CSSProperties {
  const settings = node.settings;
  const n = (key: string) => {
    const value = settings.get(key);
    return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(800, value)) : undefined;
  };
  const pad = (edge: string, axis: "vertical" | "horizontal") =>
    n("padding:" + edge) ?? n("padding:" + axis) ?? n("padding:all");
  const alignment = word(settings.get("alignment"));
  return {
    alignItems: alignment === "leading" || alignment === "top" ? "flex-start" : alignment === "trailing" || alignment === "bottom" ? "flex-end" : undefined,
    textAlign: alignment === "leading" ? "left" : alignment === "trailing" ? "right" : undefined,
    width: n("width") ?? (word(settings.get("maxWidth")) === "infinity" ? "100%" : undefined),
    height: n("height"), minWidth: n("minWidth"), minHeight: n("minHeight"),
    paddingTop: pad("top", "vertical"), paddingBottom: pad("bottom", "vertical"),
    paddingLeft: pad("leading", "horizontal"), paddingRight: pad("trailing", "horizontal"),
    gap: n("spacing"),
    fontSize: n("fontSize") ?? valueFor(fontSizes, word(settings.get("font"))),
    fontWeight: valueFor(fontWeights, word(settings.get("fontWeight"))),
    color: word(settings.get("foregroundStyle")) ?? word(settings.get("tint")),
    backgroundColor: word(settings.get("background")),
    borderRadius: n("cornerRadius"),
    opacity: n("opacity"),
    objectFit: settings.get("objectFit") === "cover" ? "cover" : settings.get("objectFit") === "contain" ? "contain" : undefined,
  };
}

function BoundTextField({ node, style, perform }: { node: WebView; style: CSSProperties; perform: (action: () => void) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const focused = node.focus?.value;
  useEffect(() => {
    if (focused === true && document.activeElement !== input.current) input.current?.focus();
    if (focused === false && document.activeElement === input.current) input.current?.blur();
  }, [focused]);
  return <input ref={input} className="live-field" style={style} type={node.name === "SecureField" ? "password" : "text"}
    inputMode={word(node.settings.get("keyboardType")) === "decimalPad" ? "decimal" : undefined}
    aria-label={node.text} placeholder={node.text} disabled={node.settings.get("disabled") === true}
    value={editing ? draft : String(node.input?.value ?? "")}
    onFocus={event => { setDraft(event.currentTarget.value); setEditing(true); if (node.focus) perform(() => node.focus?.update(true)); }}
    onBlur={() => { setEditing(false); if (node.focus) perform(() => node.focus?.update(false)); }}
    onChange={event => { const value = event.currentTarget.value; setDraft(value); perform(() => node.input?.update(value)); }} />;
}

function buttonLabel(node: WebView): string | undefined {
  const custom = word(node.settings.get("accessibilityLabel"));
  if (custom) return custom;
  if (node.children.length === 1 && node.children[0].symbol) {
    return valueFor(symbols, node.children[0].symbol)?.name;
  }
}

function navigationSetting(node: WebView | undefined, key: string): unknown {
  if (!node) return undefined;
  const value = node.settings.get(key);
  return value ?? (node.name === "Root" ? node.children.map((child) => navigationSetting(child, key)).find((item) => item !== undefined) : undefined);
}

function SwipeRow({ children, actions, leading }: { children: ReactNode; actions: ReactNode; leading: boolean }) {
  const [open, setOpen] = useState(false);
  const start = useRef<{ x: number; y: number } | undefined>(undefined);
  return <div className="live-swipe-row"
    onTouchStart={(event) => {
      const touch = event.touches.length === 1 ? event.touches[0] : undefined;
      start.current = touch ? { x: touch.clientX, y: touch.clientY } : undefined;
    }}
    onTouchCancel={() => { start.current = undefined; }}
    onTouchEnd={(event) => {
      const from = start.current;
      start.current = undefined;
      const touch = event.changedTouches[0];
      if (!from || !touch || Math.abs(touch.clientX - from.x) < 48 || Math.abs(touch.clientY - from.y) > 32) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(leading ? touch.clientX > from.x : touch.clientX < from.x);
    }}>
    <div className="live-row-content">{children}</div>
    <button type="button" aria-label={open ? "Hide row actions" : "Show row actions"}
      aria-expanded={open} onClick={() => setOpen((value) => !value)}>•••</button>
    {open && <div className="live-row-actions" onClick={() => setOpen(false)}
      onTouchEnd={(event) => {
        const from = start.current;
        const touch = event.changedTouches[0];
        if (!from || !touch || Math.abs(touch.clientX - from.x) > 12 || Math.abs(touch.clientY - from.y) > 12) return;
        const button = event.target instanceof Element ? event.target.closest("button") : null;
        if (!button || !event.currentTarget.contains(button)) return;
        event.preventDefault();
        event.stopPropagation();
        start.current = undefined;
        button.click();
      }}>{actions}</div>}
  </div>;
}

function NavigationPage({ title, back, showBack, children }: {
  title?: string; back?: () => void; showBack: boolean; children: ReactNode;
}) {
  const start = useRef<{ x: number; y: number } | undefined>(undefined);
  return <div className="live-navigation-page"
    onTouchStart={(event) => {
      if (!back || !showBack || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const edge = event.currentTarget.getBoundingClientRect().left;
      start.current = touch.clientX - edge <= 24 ? { x: touch.clientX, y: touch.clientY } : undefined;
    }}
    onTouchCancel={() => { start.current = undefined; }}
    onTouchEnd={(event) => {
      const from = start.current;
      start.current = undefined;
      const touch = event.changedTouches[0];
      if (!from || !touch || touch.clientX - from.x < 52 || Math.abs(touch.clientY - from.y) > 34) return;
      event.stopPropagation();
      back?.();
    }}>
    {(title || (back && showBack)) && <header className="live-nav-bar">
      {back && showBack && <button type="button" aria-label="Go to previous screen" onClick={back}>
        <ChevronLeft size={22} aria-hidden="true" /> Back
      </button>}
      {title && <strong>{title}</strong>}
    </header>}
    {children}
  </div>;
}

function NavigationDestination({ render, onBack }: {
  render: (back: () => void) => ReactNode;
  onBack: () => void;
}) {
  return render(onBack);
}

function NavigationSurface({ style, dismiss, underlay, destination }: {
  style: CSSProperties;
  dismiss?: () => void;
  underlay: ReactNode;
  destination: (back: () => void) => ReactNode;
}) {
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const finish = () => {
    if (timer.current === undefined) return;
    clearTimeout(timer.current);
    timer.current = undefined;
    setLeaving(false);
    dismiss?.();
  };
  const back = () => {
    if (!dismiss || timer.current !== undefined) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      dismiss();
      return;
    }
    setLeaving(true);
    timer.current = setTimeout(finish, 400);
  };
  return <div className="live-navigation" style={style}>
    <div className={dismiss && !leaving ? "live-underlay live-navigation-underlay" : "live-underlay"}
      inert={Boolean(dismiss)} aria-hidden={dismiss ? true : undefined}>
      {underlay}
    </div>
    {dismiss && <div className={leaving ? "live-nav-front live-nav-leaving" : "live-nav-front"} inert={leaving}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && event.animationName === "live-nav-out") finish();
      }}>
      <NavigationDestination render={destination} onBack={back} />
    </div>}
  </div>;
}

function RenderInteractive({ node, assets, perform, afterButton, navigationBack }: {
  node: WebView;
  assets: ReadonlyMap<string, Blob>;
  perform: (action: () => void) => void;
  afterButton?: () => void;
  navigationBack?: () => void;
}) {
  const style = visualStyle(node);
  const child = (item: WebView, key: number | string, after = afterButton) => (
    <RenderInteractive key={key} node={item} assets={assets} perform={perform} afterButton={after} />
  );
  const children = node.children.map((item, index) => child(item, index));
  switch (node.name) {
    case "ContentUnavailableView": {
      const Icon = valueFor(symbols, node.symbol)?.icon;
      return <section className="live-unavailable" style={style} aria-label={node.text}>
      {node.symbol && <span className="live-unavailable-symbol" role="img" aria-label={node.symbol}>
        {Icon ? <Icon size={48} aria-hidden="true" /> : node.symbol}
        {node.symbol === "square.and.arrow.up.trianglebadge.exclamationmark" && <TriangleAlert size={22} aria-hidden="true" />}
      </span>}
      <h2>{node.text}</h2><div>{children}</div>
    </section>;
    }
    case "Toolbar": return <>{children}</>;
    case "NavigationPicker": return <button type="button" className="live-nav-link" style={style}
      aria-label={`${node.text}: ${node.options?.find(option => option.value === node.input?.value)?.title ?? ""}`}
      onClick={() => { if (node.action) perform(node.action); }}>
      <span>{node.text}</span><span>{node.options?.find(option => option.value === node.input?.value)?.title}</span><ChevronRight size={18} />
    </button>;
    case "TabView": return <div className="live-tabs" style={style}>
      {node.children.map((item, index) => {
        const selected = node.input?.value === node.options?.[index]?.value;
        return <div key={index} role="tabpanel" aria-label={node.options?.[index]?.title}
          className="live-tab-panel" hidden={!selected} inert={!selected} style={selected ? undefined : { display: "none" }}>
          {child(item, index)}
        </div>;
      })}
      <div className="live-tab-bar" role="tablist" aria-label="App sections">
        {node.options?.map((option, index) => <button key={index} type="button" role="tab"
          aria-selected={node.input?.value === option.value} tabIndex={node.input?.value === option.value ? 0 : -1}
          onClick={() => perform(() => node.input?.update(option.value))}
          onKeyDown={event => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const count = node.options!.length;
            const next = event.key === "Home" ? 0 : event.key === "End" ? count - 1
              : (index + (event.key === "ArrowLeft" ? -1 : 1) + count) % count;
            perform(() => node.input?.update(node.options![next].value));
            event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
          }}>{option.title}</button>)}
      </div>
    </div>;
    case "Picker": {
      const segmented = word(node.settings.get("pickerStyle")) === "segmented";
      const title = word(node.settings.get("accessibilityLabel")) ?? node.text;
      return segmented ? <div className="live-segments" role="radiogroup" aria-label={title} style={style}>
        {node.options?.map((option, index) => <label key={index}>
          <input type="radio" name={title} aria-label={option.title} checked={option.value === node.input?.value}
            disabled={node.settings.get("disabled") === true} onChange={() => perform(() => node.input?.update(option.value))} />
          <span>{option.title}</span>
        </label>)}
      </div> : <label className="live-picker" style={style}><span>{node.text}</span>
        <select aria-label={title} disabled={node.settings.get("disabled") === true}
          value={node.options?.findIndex(option => option.value === node.input?.value) ?? -1}
          onChange={event => {
            const option = node.options?.[Number(event.currentTarget.value)];
            if (option) perform(() => node.input?.update(option.value));
          }}>{node.options?.map((option, index) => <option key={index} value={index}>{option.title}</option>)}</select>
      </label>;
    }
    case "Slider": return <label className="live-slider" style={style}>
      <span>{children.length ? children : node.text}</span>
      <input type="range" aria-label={word(node.settings.get("accessibilityLabel")) ?? node.text}
        disabled={node.settings.get("disabled") === true} min={Number(node.settings.get("min"))} max={Number(node.settings.get("max"))}
        step={Number(node.settings.get("step")) || "any"} value={Number(node.input?.value)}
        onChange={event => { const value = event.currentTarget.valueAsNumber; perform(() => node.input?.update(value)); }} />
    </label>;
    case "Stepper": return <div className="live-stepper" style={style}>
      <span>{children.length ? children : node.text}</span><div>
        {[-1, 1].map(direction => <button key={direction} type="button"
          aria-label={`${direction < 0 ? "Decrease" : "Increase"} ${word(node.settings.get("accessibilityLabel")) ?? node.text}`}
          disabled={node.settings.get("disabled") === true || (direction < 0
            ? Number(node.input?.value) <= Number(node.settings.get("min")) : Number(node.input?.value) >= Number(node.settings.get("max")))}
          onClick={() => perform(() => node.input?.update(Number(node.input?.value) + direction * Number(node.settings.get("step"))))}>
          {direction < 0 ? "−" : "+"}
        </button>)}
      </div>
    </div>;
    case "ProgressView": return <label className="live-progress" style={style}><span>{node.text}</span>
      <progress aria-label={word(node.settings.get("accessibilityLabel")) ?? node.text} max={1}
        value={node.settings.has("progress") ? Number(node.settings.get("progress")) : undefined} />
    </label>;
    case "LazyVGrid": return <div className="live-grid" style={{ ...style, gridTemplateColumns: word(node.settings.get("gridColumns")) }}>{children}</div>;
    case "ForEach": return <>{children}</>;
    case "swipeActions": return <SwipeRow leading={word(node.settings.get("edge")) === "leading"}
      actions={children.slice(1)}>{children[0]}</SwipeRow>;
    case "EditableRow": return <div className="live-editable-row">
      {node.remove && <button type="button" aria-label="Delete row" onClick={() => perform(node.remove!)}><Minus size={18} /></button>}
      {children}
    </div>;
    case "Text": return <span className="live-text" style={style}>{node.text}</span>;
    case "Toggle": return <label className="live-toggle" style={style}>
      <span>{node.text}</span>
      <input type="checkbox" checked={node.input?.value === true} disabled={node.settings.get("disabled") === true}
        onChange={(event) => { const value = event.currentTarget.checked; perform(() => node.input?.update(value)); }} />
    </label>;
    case "TextField":
    case "SecureField": return <BoundTextField node={node} style={style} perform={perform} />;
    case "Image": {
      if (node.asset) return <PreviewImage data={assets.get(node.asset)} name={node.asset} style={style} />;
      const Icon = valueFor(symbols, node.symbol)?.icon;
      return Icon ? <Icon size={Number(style.fontSize) || 17} style={style} aria-hidden="true" /> : null;
    }
    case "Button": return <button className="live-button" style={style} disabled={node.settings.get("disabled") === true}
      aria-pressed={node.settings.has("selected") ? node.settings.get("selected") === true : undefined}
      onMouseDown={event => { if (document.activeElement instanceof HTMLInputElement && document.activeElement.classList.contains("live-field")) event.preventDefault(); }}
      type="button" aria-label={buttonLabel(node)} onClick={() => perform(() => { node.action?.(); afterButton?.(); })}>
      {children}
    </button>;
    case "NavigationLink": return <button className="live-nav-link" style={style} type="button"
      disabled={node.settings.get("disabled") === true} aria-label={buttonLabel(node)}
      onClick={() => { if (node.action) perform(node.action); }}>
      <span>{children}</span><ChevronRight size={18} aria-hidden="true" />
    </button>;
    case "Spacer": return <span className="live-spacer" style={style} aria-hidden="true" />;
    case "Divider": return <hr className="live-rule" style={style} />;
    case "Color":
    case "Rectangle": return <div className="live-shape" style={style} aria-hidden="true" />;
    case "ScrollView": return <div className={node.settings.get("axis") === "horizontal" ? "live-scroll live-scroll-horizontal" : "live-scroll"} style={style}>{children}</div>;
    case "List":
    case "Form": return <div className="live-scroll live-list" style={style}>{children}</div>;
    case "Section": return <section className="live-section" style={style}>
      {node.text && <h3>{node.text}</h3>}
      <div className="live-section-body">{children}</div>
    </section>;
    case "HStack": return <div className="live-stack live-horizontal" style={style}>{children}</div>;
    case "ZStack": return <div className="live-overlay" style={style}>{children}</div>;
    case "ToolbarItem": return <div className="live-toolbar" style={style}>{children}</div>;
    case "Root": return <div className="live-root" style={style}>{children}</div>;
    case "navigationDestination": {
      const destination = node.children[1];
      const title = word(navigationSetting(destination, "navigationTitle"));
      const showBack = navigationSetting(destination, "navigationBarBackButtonHidden") !== true;
      const underlayTitle = word(navigationSetting(node.children[0], "navigationTitle") ?? node.settings.get("navigationTitle"));
      const dismiss = node.dismiss;
      return <NavigationSurface style={style} dismiss={dismiss ? () => perform(dismiss) : undefined}
        underlay={<NavigationPage title={underlayTitle} back={navigationBack}
            showBack={navigationSetting(node.children[0], "navigationBarBackButtonHidden") !== true}>
            {children[0]}
          </NavigationPage>}
        destination={(back) => destination?.name === "navigationDestination" ?
          <RenderInteractive node={destination} assets={assets} perform={perform} navigationBack={back} /> :
          <NavigationPage title={title} back={back} showBack={showBack}>{children.slice(1)}</NavigationPage>} />;
    }
    case "sheet": {
      const content = node.children[1];
      const panelStyle = content ? visualStyle(content) : undefined;
      return <div className="live-presentation">
        <div className="live-underlay" inert={Boolean(node.dismiss)}>{children[0]}</div>
        {node.dismiss && <div className="live-backdrop live-sheet-backdrop" onClick={(event) => {
          if (event.currentTarget === event.target && node.dismiss) perform(node.dismiss);
        }}>
          <div className="live-sheet" role="dialog" aria-modal="true" aria-label="Sheet"
            style={{ borderRadius: panelStyle?.borderRadius, backgroundColor: panelStyle?.backgroundColor }}>
            {content?.settings.has("presentationDragIndicator") && <span className="live-sheet-grab" aria-hidden="true" />}
            {children.slice(1)}
          </div>
        </div>}
      </div>;
    }
    case "alert":
      return <div className="live-presentation">
        <div className="live-underlay" inert={Boolean(node.dismiss)}>{children[0]}</div>
        {node.dismiss && <div className="live-backdrop">
          <div className="live-alert" role="alertdialog" aria-modal="true" aria-label={node.text}>
            <strong>{node.text}</strong>
            {node.message?.map((item, index) => child(item, index))}
            <div className="live-alert-actions">{node.children.slice(1).map((item, index) => child(item, index, node.dismiss))}</div>
          </div>
        </div>}
      </div>;
    default: return <div className="live-stack" style={style}>{children}</div>;
  }
}

export function InteractivePhone({ runtime, initial, files }: {
  runtime: SwiftWebRuntime; initial: WebView; files: readonly ProjectFile[];
}) {
  const [tree, setTree] = useState(initial);
  const [error, setError] = useState("");
  const assets = useMemo(() => previewAssets(files), [files]);
  const perform = (action: () => void) => {
    try {
      runtime.perform(action);
      setTree(runtime.render());
      setError("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The SwiftUI action failed.");
    }
  };
  return <div className="live-app">
    <RenderInteractive node={tree} assets={assets} perform={perform} />
    {error && <p className="live-error" role="alert">{error}</p>}
  </div>;
}
