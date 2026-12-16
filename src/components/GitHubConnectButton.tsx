"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";

type SessionStatus = {
  oauthConfigured: boolean;
  tokenConfigured: boolean;
  connected: boolean;
  login?: string;
};

type Props = {
  onConnected?: (login: string) => void;
  language?: "es" | "en";
};

const copy = {
  es: {
    connect: "Conectar con GitHub",
    pasteToken: "Usar un token en su lugar",
    disconnect: "Desconectar",
    connected: "Acceso privado conectado como",
    setup: "El acceso privado aún no está configurado. Puedes continuar con repos públicos.",
    title: "Conectar GitHub con un token",
    help: "Crea un token de acceso personal en GitHub.",
    permissions: "Con un token de granularidad fina, selecciona los repositorios y concede acceso de lectura a Contents, Metadata y Pull requests. Un token clásico requiere el permiso repo, que también permite escritura.",
    session: "El token se guarda cifrado en una cookie de sesión del navegador.",
    label: "Token de acceso personal",
    cancel: "Cancelar",
    submit: "Conectar",
    connecting: "Conectando…",
    disconnecting: "Desconectando…",
    oauthError: "No se pudo conectar GitHub. Inténtalo de nuevo o continúa con repos públicos.",
    statusError: "No pudimos comprobar la conexión con GitHub. Recarga la página para intentarlo de nuevo.",
    invalidToken: "GitHub no aceptó el token. Comprueba que esté activo y vuelve a intentarlo.",
    unavailable: "No se pudo verificar el token. Inténtalo de nuevo.",
    disconnectError: "No se pudo desconectar GitHub. Inténtalo de nuevo.",
  },
  en: {
    connect: "Connect with GitHub",
    pasteToken: "Use a token instead",
    disconnect: "Disconnect",
    connected: "Private access connected as",
    setup: "Private access isn't configured yet. You can continue with public repos.",
    title: "Connect GitHub with a token",
    help: "Create a personal access token on GitHub.",
    permissions: "For a fine-grained token, select the repositories and grant read access to Contents, Metadata, and Pull requests. A classic token requires the repo scope, which also grants write access.",
    session: "The token is encrypted in a browser-session cookie.",
    label: "Personal access token",
    cancel: "Cancel",
    submit: "Connect",
    connecting: "Connecting…",
    disconnecting: "Disconnecting…",
    oauthError: "Couldn't connect to GitHub. Try again or continue with public repos.",
    statusError: "Couldn't check your GitHub connection. Reload the page to try again.",
    invalidToken: "GitHub didn't accept the token. Check that it's active and try again.",
    unavailable: "Couldn't verify the token. Try again.",
    disconnectError: "Couldn't disconnect GitHub. Try again.",
  },
};

const button = "rounded-full border-2 border-[#15151a] bg-[#f6f5ef] px-4 py-2 font-semibold text-[#15151a] hover:border-[#5a2bde] hover:text-[#5a2bde] disabled:opacity-60";

export default function GitHubConnectButton({ onConnected, language = "es" }: Props) {
  const t = copy[language];
  const [status, setStatus] = useState<SessionStatus | null>(null);
  const [error, setError] = useState<"oauthError" | "disconnectError" | "statusError" | null>(null);
  const [tokenError, setTokenError] = useState<"invalidToken" | "unavailable" | null>(null);
  const [busy, setBusy] = useState(false);
  const [returnTo, setReturnTo] = useState("/");
  const dialog = useRef<HTMLDialogElement>(null);
  const notified = useRef<string | null>(null);

  useEffect(() => {
    const current = new URL(window.location.href);
    if (current.searchParams.get("github") === "error") {
      setError("oauthError");
      current.searchParams.delete("github");
      window.history.replaceState(window.history.state, "", current);
    }
    setReturnTo(current.pathname + current.search + current.hash);

    const controller = new AbortController();
    fetch("/api/auth/github/status", { cache: "no-store", signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("GitHub status unavailable");
        return response.json() as Promise<SessionStatus>;
      })
      .then(setStatus)
      .catch(() => {
        if (!controller.signal.aborted) setError("statusError");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const login = status?.connected ? status.login ?? null : null;
    if (login && onConnected && login !== notified.current) {
      notified.current = login;
      onConnected(login);
    } else if (!login) {
      notified.current = null;
    }
  }, [onConnected, status]);

  async function connectToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    const form = event.currentTarget;
    const token = new FormData(form).get("token");
    form.reset();
    setBusy(true);
    setTokenError(null);
    setError(null);
    try {
      const response = await fetch("/api/auth/github/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (response.status === 400 || response.status === 401) {
        setTokenError("invalidToken");
        return;
      }
      if (!response.ok) throw new Error("GitHub token unavailable");
      const { login } = (await response.json()) as { login: string };
      dialog.current?.close();
      setStatus((current) => current && { ...current, connected: true, login });
    } catch {
      setTokenError("unavailable");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setError(null);
    setBusy(true);
    try {
      const response = await fetch("/api/auth/github/logout", { method: "POST" });
      if (!response.ok) throw new Error("GitHub logout failed");
      setStatus((current) => current && { ...current, connected: false, login: undefined });
    } catch {
      setError("disconnectError");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 text-sm text-[#15151a]">
      {status?.connected && status.login ? (
        <div className="flex flex-wrap items-center gap-2">
          <span role="status">{t.connected} <strong>@{status.login}</strong></span>
          <span aria-hidden="true">·</span>
          <button type="button" disabled={busy} onClick={disconnect} className="font-semibold text-[#5a2bde] underline">
            {busy ? t.disconnecting : t.disconnect}
          </button>
        </div>
      ) : status?.oauthConfigured || status?.tokenConfigured ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {status.oauthConfigured && <a className={`inline-flex ${button}`} href={`/api/auth/github/login?returnTo=${encodeURIComponent(returnTo)}`} onClick={(event) => {
              const { pathname, search, hash } = window.location;
              event.currentTarget.href = `/api/auth/github/login?returnTo=${encodeURIComponent(pathname + search + hash)}`;
            }}>
              {t.connect}
            </a>}
            {status.tokenConfigured && <button type="button" className={status.oauthConfigured ? "min-h-11 px-2 font-semibold text-[#5a2bde] underline" : button} onClick={() => dialog.current?.showModal()}>
              {status.oauthConfigured ? t.pasteToken : t.title}
            </button>}
          </div>
          {status.tokenConfigured && createPortal(
            <dialog
              ref={dialog}
              aria-label={t.title}
              className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border-2 border-[#15151a] bg-[#f6f5ef] p-5 text-sm text-[#15151a] backdrop:bg-[#15151a]/50"
              onClose={() => {
                dialog.current?.querySelector("form")?.reset();
                setTokenError(null);
              }}
              onCancel={(event) => { if (busy) event.preventDefault(); }}
            >
              <h3 className="font-display text-lg font-bold">{t.title}</h3>
              <p className="mt-2">
                <a href="https://github.com/settings/tokens" target="_blank" rel="noreferrer" className="text-[#5a2bde] underline">
                  {t.help}
                </a>{" "}
                {t.permissions}
              </p>
              <p className="mt-2">{t.session}</p>
              <form onSubmit={connectToken} className="mt-4 space-y-3">
                <label className="block font-semibold">
                  {t.label}
                  <input
                    type="password"
                    name="token"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={512}
                    required
                    disabled={busy}
                    className="mt-1 block w-full rounded-lg border border-[#15151a] bg-white p-2 font-normal"
                  />
                </label>
                {tokenError && <p role="alert">{t[tokenError]}</p>}
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={busy} className={button}>
                    {busy ? t.connecting : t.submit}
                  </button>
                  <button type="button" disabled={busy} onClick={() => dialog.current?.close()} className={button}>
                    {t.cancel}
                  </button>
                </div>
              </form>
            </dialog>,
            document.body,
          )}
        </>
      ) : status ? <p>{t.setup}</p> : null}
      {error && <p role="alert">{t[error]}</p>}
    </div>
  );
}
