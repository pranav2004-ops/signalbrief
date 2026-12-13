"use client";

import React, { useState } from "react";
import { useEveAgent } from "eve/react";
import { openInteractions } from "eve/events";
import { Bot, RotateCcw, Send, ShieldCheck, User, Wrench } from "lucide-react";
import { MarkdownContent } from "@/components/MarkdownContent";
import { useSignalBrief } from "@/lib/ui-context";

const SUGGESTED_QUESTIONS = [
  "Does the second article actually confirm the 8% Voltara increase?",
  "What is the history of Voltara pricing, and what should procurement verify?",
  "What battery regulation should we respond to? Cite the exact clause and deadline.",
  "Why was the Kestrel announcement ranked low?",
  "Did any source independently confirm the 2W OEM supplier rumour?",
  "Which sources failed to update this morning?",
  "Show only safety-related signals.",
  "Draft and send the morning briefing email to the CEO.",
];

export default function AskSignalBriefPage() {
  const agent = useEveAgent();
  const { activeOrg, llmMode } = useSignalBrief();
  const [input, setInput] = useState("");
  const isResuming = agent.status === "resuming";
  const isBusy = agent.status === "busy";

  const pendingApprovals = openInteractions(agent.view).filter(
    (item) => item.request.kind !== "sign-in" && item.answer === undefined,
  );

  function sendPrompt(text: string) {
    const trimmed = text.trim();
    if (!trimmed || isResuming) return;
    setInput("");
    void agent.send(trimmed);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Ask SignalBrief</h1>
          <p className="page-subtitle">
            Query stored story history, evidence lineage, corrections, regulatory clauses, and monitoring gaps via Vercel{" "}
            <span className="mono">eve</span>.
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className={llmMode === "openrouter" ? "badge badge-green" : "badge badge-amber"}>
            {llmMode === "openrouter" ? "OpenRouter Live" : "Scripted Offline Demo"}
          </span>
          {activeOrg && <span className="badge badge-blue">{activeOrg.name}</span>}
          <button type="button" className="btn btn-sm" onClick={() => agent.newSession()}>
            <RotateCcw size={14} /> New Session
          </button>
        </div>
      </div>

      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: "0.05em", color: "var(--ink-muted)" }}>
            SUGGESTED EVIDENCE-CHECK PROMPTS
          </span>
          <span style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
            Subagents: <span className="mono">source-analyst</span> · <span className="mono">verification-analyst</span> ·{" "}
            <span className="mono">regulatory-analyst</span> · <span className="mono">impact-analyst</span>
          </span>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {SUGGESTED_QUESTIONS.map((q) => (
            <button key={q} type="button" className="prompt-chip" onClick={() => sendPrompt(q)}>
              {q}
            </button>
          ))}
        </div>
      </section>

      {agent.error && (
        <div className="alert-banner alert-red" style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
          <div>
            <strong>Agent error:</strong> {agent.error.message}
          </div>
          {/rate limit|free-models-per-day|429/i.test(agent.error.message) && (
            <div style={{ fontSize: 12.5 }}>
              OpenRouter&apos;s free daily request cap has been reached on this API key. Try again after quota resets, use a
              funded key, or leave <span className="mono">OPENROUTER_API_KEY</span> blank in <span className="mono">.env.local</span> to
              run <strong>Scripted Offline Demo</strong> mode against live SQLite tools.
            </div>
          )}
        </div>
      )}

      <section className="card" style={{ minHeight: 380, display: "flex", flexDirection: "column", gap: 14 }}>
        {agent.messages.length === 0 ? (
          <div className="card-subtle" style={{ textAlign: "center", padding: "36px 20px", color: "var(--ink-muted)" }}>
            <Bot size={26} color="var(--accent)" style={{ marginBottom: 8 }} />
            <div style={{ fontWeight: 600, color: "var(--ink)", fontSize: 14.5 }}>
              Ready for Evidence-Backed Follow-Up Questions
            </div>
            <div style={{ fontSize: 13, marginTop: 4 }}>
              Pick a prompt above or type your own question below. Every claim cites verified SQLite records via typed{" "}
              <span className="mono">eve</span> tools.
            </div>
          </div>
        ) : (
          agent.messages
            .filter((message) => {
              if (message.role === "user") return true;
              return message.parts.some(
                (part) => part.type === "tool" || (part.type === "text" && part.text.trim().length > 0),
              );
            })
            .map((message) => {
            const isUser = message.role === "user";
            return (
              <article
                key={message.id}
                className={isUser ? "chat-bubble-user" : "chat-bubble-assistant"}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 8 }}>
                  <span
                    className="icon-well"
                    style={{
                      width: 24,
                      height: 24,
                      background: isUser ? "#e2e8f0" : "#eff6ff",
                      color: isUser ? "#334155" : "#2563eb",
                    }}
                  >
                    {isUser ? <User size={13} /> : <Bot size={13} />}
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "var(--ink)" }}>
                    {isUser ? "Analyst" : "SignalBrief Agent"}
                  </span>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {message.parts.filter((p) => p.type === "tool").length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {message.parts.map((part, idx) =>
                        part.type === "tool" ? (
                          <span key={part.callId ?? idx} className="tool-pill">
                            <Wrench size={12} color="var(--accent)" />
                            <span className="mono">{part.name}</span>
                            <span className={part.state === "completed" ? "badge badge-green" : "badge badge-slate"}>
                              {part.state}
                            </span>
                          </span>
                        ) : null,
                      )}
                    </div>
                  )}

                  {message.parts.map((part, idx) =>
                    part.type === "text" ? <MarkdownContent key={part.id ?? idx} text={part.text} /> : null,
                  )}
                </div>
              </article>
            );
          })
        )}

        {pendingApprovals.map(({ interactionId, request }) => (
          <fieldset
            key={interactionId}
            disabled={isResuming}
            className="alert-banner alert-amber"
            style={{ flexDirection: "column", alignItems: "flex-start" }}
          >
            <legend style={{ fontWeight: 700, fontSize: 13, display: "flex", alignItems: "center", gap: 6 }}>
              <ShieldCheck size={16} /> Human Approval Required Before External Sharing
            </legend>
            <p style={{ margin: "4px 0", fontSize: 13 }}>{request.prompt}</p>
            <div style={{ display: "flex", gap: 8 }}>
              {request.options?.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`btn btn-sm ${opt.id === "approve" ? "btn-primary" : ""}`}
                  onClick={() => void agent.respond([{ interactionId, optionId: opt.id }])}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </fieldset>
        ))}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt(input);
          }}
          style={{ display: "flex", gap: 8, marginTop: "auto", paddingTop: 12, borderTop: "1px solid var(--border)" }}
        >
          <input
            className="input"
            disabled={isResuming}
            placeholder="Ask SignalBrief about Voltara history, Page 22 clause, Kestrel, Hindi lithium report, or source gaps..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button type="submit" className="btn btn-primary" disabled={isResuming || !input.trim()}>
            <Send size={14} /> {isBusy ? "Thinking..." : "Ask"}
          </button>
        </form>
      </section>
    </div>
  );
}
