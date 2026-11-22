import { useEffect, useState } from "react";
import { Notice } from "../components/Shell";
import { Badge } from "../components/ui/badge";
import { ApiError, api } from "../lib/api";
import type { Message } from "../types";

export function MessagesPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<{ messages: Message[] }>("/api/messages")
      .then((result) => setMessages(result.messages))
      .catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load messages."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-4xl">Message log</h1>
        <p className="mt-2 text-sm text-muted">Every draft, send, failure, and inbound text for your book.</p>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      {loading ? <p className="text-sm text-muted">Loading messages...</p> : null}
      {!loading && messages.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-card px-6 py-12 text-center text-sm text-muted">
          No messages yet. Drafts appear here as soon as you generate them.
        </div>
      ) : null}
      <div className="space-y-3">
        {messages.map((message) => (
          <article key={message.id} className="rounded-2xl border border-line bg-card p-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <Badge>{message.direction}</Badge>
              <Badge tone={message.status === "failed" || message.status === "blocked" ? "Lapsed" : "Active"}>{message.status}</Badge>
              <span>{new Date(message.created_at).toLocaleString()}</span>
              {message.source ? <span>{message.source}</span> : null}
            </div>
            <p className="mt-3 whitespace-pre-wrap text-sm">{message.body}</p>
            {message.error ? <p className="mt-2 text-sm text-danger">{message.error}</p> : null}
          </article>
        ))}
      </div>
    </div>
  );
}
