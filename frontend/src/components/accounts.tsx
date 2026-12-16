"use client";

import { createAuthClient } from "better-auth/react";
import { useEffect, useMemo, useState } from "react";
import { createCloudStorage } from "@/lib/cloud-projects";
import { listProjects, loadProject } from "@/lib/project-storage";
import Projects from "./projects";

const auth = createAuthClient();
type Capabilities = { enabled: boolean; google: boolean };

function Login({ google }: { google: boolean }) {
  const [register, setRegister] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  return <div className="account-panel">
    <h2>{register ? "Create account" : "Sign in"}</h2>
    <form onSubmit={async (event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const email = String(data.get("email")).trim();
      const password = String(data.get("password"));
      setPending(true);
      setError("");
      try {
        const response = register
          ? await auth.signUp.email({ name: email, email, password })
          : await auth.signIn.email({ email, password });
        if (response.error) {
          setError(response.error.message ?? "Could not sign in.");
        }
      } catch {
        setError("Account service is unavailable.");
      } finally {
        setPending(false);
      }
    }}>
      <label>Email<input name="email" type="email" autoComplete="email" required /></label>
      <label>Password<input name="password" type="password" autoComplete={register ? "new-password" : "current-password"}
        minLength={register ? 8 : undefined} maxLength={128} required /></label>
      <button type="submit" disabled={pending}>{register ? "Create account" : "Sign in"}</button>
    </form>
    <button type="button" disabled={pending || !google} title={!google ? "Google sign-in is pending configuration" : undefined}
      onClick={async () => {
      setPending(true);
      setError("");
      try {
        const response = await auth.signIn.social({ provider: "google", callbackURL: "/", errorCallbackURL: "/?google=failed" });
        if (response.error) setError(response.error.message ?? "Google sign-in failed.");
      } catch {
        setError("Google sign-in is unavailable.");
      } finally {
        setPending(false);
      }
    }}>Sign in with Google</button>
    <button type="button" disabled={pending} onClick={() => { setRegister(!register); setError(""); }}>
      {register ? "Already have an account? Sign in" : "Create an account"}
    </button>
    {error && <p role="alert">{error}</p>}
  </div>;
}

export default function Accounts() {
  const session = auth.useSession();
  const [capabilities, setCapabilities] = useState<Capabilities>();
  const [copyStatus, setCopyStatus] = useState("");
  const [copying, setCopying] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [googleFailed, setGoogleFailed] = useState(false);
  const user = session.data?.user;
  const userId = user?.id;
  const storage = useMemo(() => userId ? createCloudStorage(userId) : undefined, [userId]);
  useEffect(() => {
    void fetch("/api/account/capabilities").then((response) => response.json()).then(setCapabilities).catch(() => {
      setCapabilities({ enabled: false, google: false });
    });
    const params = new URLSearchParams(window.location.search);
    if (params.get("google") === "failed") window.setTimeout(() => setGoogleFailed(true), 0);
  }, []);

  if (!capabilities || (capabilities.enabled && session.isPending && !user)) {
    return <main className="studio-start" role="status">Opening SwiftLab…</main>;
  }

  return <Projects key={(user?.id ?? "local") + ":" + refresh}
    storage={storage} accountId={user?.id}
    AccountControls={({ flush }) => (
      capabilities.enabled ? <details className="account-menu">
        <summary>{user ? "Account" : "Sign in"}</summary>
        {user && storage ? <div className="account-panel">
          <p>{user.email}</p>
          <button type="button" disabled={copying} onClick={async () => {
            setCopying(true);
            setCopyStatus("");
            try {
              if (await flush() === false) throw new Error("Save or export the open project before continuing.");
              const browserProjects = await listProjects();
              const importer = createCloudStorage();
              let imported = 0;
              for (const item of browserProjects) {
                const project = await loadProject(item.id);
                if (!project) continue;
                // Stable per-account IDs make retries skip projects already copied.
                try {
                  await importer.save(project);
                  imported++;
                } catch (error) {
                  if (!(error instanceof Error) || !error.message.includes("changed in another session")) throw error;
                }
              }
              setCopyStatus(imported ? "Browser projects copied." : "No new browser projects to copy.");
              if (imported) setRefresh((value) => value + 1);
            } catch (error) {
              setCopyStatus(error instanceof Error ? error.message : "Copy failed.");
            } finally {
              setCopying(false);
            }
          }}>Copy browser projects</button>
          <button type="button" disabled={copying} onClick={async () => {
            try {
              if (await flush() === false) throw new Error("Export the open project before signing out.");
              const response = await auth.signOut();
              if (response.error) throw new Error("Could not sign out.");
              setCopyStatus("");
            } catch (error) {
              setCopyStatus(error instanceof Error ? error.message : "Could not sign out.");
            }
          }}>Sign out</button>
          {copyStatus && <p role="status">{copyStatus}</p>}
        </div> : <>
          {googleFailed && <p className="account-error" role="alert">Google sign-in could not finish. Try again or sign in with email.</p>}
          <Login google={capabilities.google} />
        </>}
      </details> : null
    )} />;
}
