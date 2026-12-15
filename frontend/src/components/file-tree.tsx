import { Braces, FileText, Folder } from "lucide-react";
import type { FileTreeNode } from "@/lib/projects";

export function ProjectFileTree({ nodes, active, entry, select }: {
  nodes: FileTreeNode[];
  active: string | undefined;
  entry: string | null;
  select: (path: string) => void;
}) {
  return <ul className="file-tree">
    {nodes.map((node) => <li key={node.path}>
      {node.type === "folder" ? (
        <details open>
          <summary className="folder tree-folder" title={node.path}><Folder size={14} />{node.name}</summary>
          <ProjectFileTree nodes={node.children} active={active} entry={entry} select={select} />
        </details>
      ) : (
        <button type="button" className={node.path === active ? "file selected" : "file"}
          aria-current={node.path === active ? "true" : undefined} title={node.path} onClick={() => select(node.path)}>
          {node.path.endsWith(".swift") ? <Braces size={15} /> : <FileText size={15} />}
          <span>{node.name}</span>
          {node.path === entry && <span className="entry-dot" aria-label="Preview file" />}
        </button>
      )}
    </li>)}
  </ul>;
}
