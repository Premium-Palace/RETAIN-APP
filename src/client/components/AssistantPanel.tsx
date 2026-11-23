import { useEffect, useRef, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { CANNED_PROMPTS } from "../../domain/assistant";
import { defaultBrand } from "../../domain/brand";
import { useAuth } from "../auth";
import { ApiError, api } from "../lib/api";
import { cn } from "../lib/cn";
import { Button } from "./ui/button";

type ActionCard = {
  id: string;
  tool: string;
  summary: string;
  status: string;
  result: string;
};

type ChatMessage = {
  id: string;
  role: string;
  body: string;
  createdAt: string;
  actions: ActionCard[];
};

type Thread = {
  id: string;
  title: string;
  updatedAt: string;
};

type AssistantState = {
  configured: boolean;
  threads: Thread[];
  activeThreadId: string | null;
  messages: ChatMessage[];
};

export function AssistantPanel() {
  const { agent } = useAuth();
  const appName = agent?.brand?.appName || defaultBrand().appName;
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [state, setState] = useState<AssistantState | null>(null);
  const [pendingId, setPendingId] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    void load();
    const timer = window.setTimeout(() => field.current?.focus(), 50);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [state?.messages.length, sending]);

  async function load(threadId?: string) {
    setLoading(true);
    setError("");
    try {
      const path = threadId ? `/api/assistant?threadId=${encodeURIComponent(threadId)}` : "/api/assistant";
      setState(await api<AssistantState>(path));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The assistant could not be opened.");
    } finally {
      setLoading(false);
    }
  }

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setError("");
    setDraft("");
    try {
      const next = await api<AssistantState & { threadId: string }>("/api/assistant/messages", {
        method: "POST",
        body: JSON.stringify({ text: trimmed, threadId: state?.activeThreadId }),
      });
      setState(await api<AssistantState>(`/api/assistant?threadId=${encodeURIComponent(next.threadId)}`));
    } catch (caught) {
      setDraft(trimmed);
      setError(caught instanceof ApiError ? caught.message : "The assistant could not answer.");
    } finally {
      setSending(false);
    }
  }

  async function settle(actionId: string, decision: "confirm" | "cancel") {
    setPendingId(actionId);
    setError("");
    try {
      const next = await api<{ threadId: string }>(`/api/assistant/actions/${actionId}/${decision}`, { method: "POST" });
      setState(await api<AssistantState>(`/api/assistant?threadId=${encodeURIComponent(next.threadId)}`));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "That confirmation could not be saved.");
    } finally {
      setPendingId("");
    }
  }

  async function newChat() {
    setError("");
    try {
      const created = await api<{ thread: Thread }>("/api/assistant/threads", { method: "POST" });
      await load(created.thread.id);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "A new chat could not be started.");
    }
  }

  return (
    <>
      {open ? (
        <section
          role="dialog"
          aria-label="Assistant"
          className="fixed inset-0 z-50 flex h-dvh flex-col bg-card md:inset-auto md:bottom-24 md:right-6 md:h-[min(40rem,calc(100dvh-8rem))] md:w-[24.5rem] md:rounded-2xl md:border md:border-line md:shadow-2xl"
        >
          <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
            <div className="min-w-0">
              <p className="font-display text-2xl leading-none">{appName}</p>
              <p className="mt-1 text-xs text-muted">Questions and changes stay inside your book.</p>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => void newChat()} className="rounded-lg px-2 py-1 text-xs text-muted hover:bg-ink/5">
                New chat
              </button>
              <button type="button" onClick={() => setOpen(false)} className="grid h-10 w-10 place-items-center rounded-lg hover:bg-ink/5" aria-label="Close assistant">
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>
          {state && state.threads.length > 1 ? (
            <label className="border-b border-line px-4 py-2 text-xs text-muted">
              History
              <select
                className="mt-1 w-full rounded-lg border border-line bg-card px-2 py-1.5 text-sm text-ink"
                value={state.activeThreadId ?? ""}
                onChange={(event) => void load(event.target.value)}
              >
                {state.threads.map((thread) => (
                  <option key={thread.id} value={thread.id}>
                    {thread.title}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div ref={scroller} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {state && !state.configured ? (
              <div className="rounded-xl border border-copper/30 bg-paper px-3 py-2 text-sm">
                Assistant is not configured. Add an LLM API key to ask about your own book. These short answers still work.
              </div>
            ) : null}
            {loading && !state ? <p className="text-sm text-muted">Opening the assistant...</p> : null}
            {state && state.messages.length === 0 ? (
              <div className="space-y-2">
                <p className="text-sm text-muted">Ask about retention, a status, or your own policies.</p>
                <div className="flex flex-wrap gap-2">
                  {CANNED_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="rounded-full border border-line bg-paper px-3 py-1.5 text-left text-sm hover:border-teal"
                      onClick={() => void send(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {state?.messages.map((message) => (
              <article key={message.id} className={cn("max-w-[95%] rounded-2xl px-3 py-2 text-sm", message.role === "user" ? "ml-auto bg-ink text-paper" : "bg-paper")}>
                <p className="whitespace-pre-wrap">{message.body}</p>
                {message.actions.map((action) => (
                  <div key={action.id} className="mt-3 rounded-xl border border-copper/40 bg-card p-3 text-ink">
                    <p className="text-xs font-medium uppercase tracking-wide text-copper">Confirm before saving</p>
                    <p className="mt-1">{action.summary}</p>
                    {action.status === "pending" ? (
                      <div className="mt-3 flex gap-2">
                        <Button type="button" size="sm" disabled={pendingId === action.id} onClick={() => void settle(action.id, "confirm")}>
                          Approve
                        </Button>
                        <Button type="button" size="sm" variant="outline" disabled={pendingId === action.id} onClick={() => void settle(action.id, "cancel")}>
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-muted">{action.result || action.status}</p>
                    )}
                  </div>
                ))}
              </article>
            ))}
            {sending ? <p className="text-sm text-muted">Thinking...</p> : null}
            {error ? <p className="text-sm text-danger">{error}</p> : null}
          </div>
          <form
            className="border-t border-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            onSubmit={(event) => {
              event.preventDefault();
              void send(draft);
            }}
          >
            <textarea
              ref={field}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send(draft);
                }
              }}
              rows={2}
              placeholder={`Ask ${appName} about a policy or a status`}
              className="w-full resize-none rounded-xl border border-line bg-paper px-3 py-2 text-sm outline-none ring-teal focus:ring-2"
            />
            <div className="mt-2 flex justify-end">
              <Button type="submit" size="sm" disabled={sending || !draft.trim()}>
                Send
              </Button>
            </div>
          </form>
        </section>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-40 flex items-center gap-2 rounded-full bg-teal px-4 py-3 text-sm font-medium text-[color:var(--color-on-accent,#0a0a0a)] shadow-lg hover:bg-teal-dark md:bottom-6 md:right-6"
          aria-label={`Open ${appName} assistant`}
        >
          <Sparkles className="h-4 w-4" />
          {appName}
        </button>
      )}
    </>
  );
}
