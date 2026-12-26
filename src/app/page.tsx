"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { SafeMarkdown } from "@/components/SafeMarkdown";

interface ToolTrace {
  toolName: string;
  args?: unknown;
  result?: unknown;
  isError?: boolean;
}

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: ToolTrace[];
}

interface CartState {
  restaurant: { id: string; name: string; city: string } | null;
  items: Array<{
    dishId: string;
    name: string;
    price: number;
    quantity: number;
    lineTotal: number;
  }>;
  subtotal: number;
  deliveryFee: number;
  total: number;
  etaMinutes: number | null;
}

interface OrderState {
  orderId: string;
  status: string;
  restaurantName: string;
  total: number;
  etaMinutes: number;
  events: Array<{ status: string; occurredAt: string }>;
}

interface UserProfile {
  user: { id: string; email: string };
  profile: { city: string; diet: string; allergens: string[]; defaultBudget: number | null };
}

export default function HomePage() {
  const [auth, setAuth] = useState<UserProfile | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [cart, setCart] = useState<CartState | null>(null);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [order, setOrder] = useState<OrderState | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const refreshCart = useCallback(async () => {
    const res = await fetch("/api/cart");
    if (res.ok) {
      const data = await res.json();
      setCart(data.cart);
    }
  }, []);

  useEffect(() => {
    fetch("/api/auth/me")
      .then(async (res) => {
        if (res.ok) {
          const data = await res.json();
          setAuth(data);
          await refreshCart();
        }
      })
      .finally(() => setCheckingAuth(false));
  }, [refreshCart]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  // Live order tracking over SSE with automatic EventSource reconnect
  useEffect(() => {
    if (!activeOrderId) return;
    const es = new EventSource(`/api/orders/${activeOrderId}/stream`);
    es.addEventListener("status", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as OrderState;
        setOrder(parsed);
        if (parsed.status === "DELIVERED" || parsed.status === "CANCELLED") {
          es.close();
        }
      } catch {}
    });
    es.addEventListener("error", () => {
      // Browser EventSource reconnects automatically unless closed
    });
    return () => es.close();
  }, [activeOrderId]);

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || streaming) return;
    setErrorBanner(null);
    setInput("");
    setStreaming(true);

    const userMsgId = `u_${Date.now()}`;
    const assistantMsgId = `a_${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: text },
      { id: assistantMsgId, role: "assistant", content: "", toolCalls: [] },
    ]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: conversationId ?? undefined,
          message: text,
        }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        setErrorBanner(errData.message ?? "Chat request failed.");
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line) as { type: string; data: unknown };
          if (ev.type === "meta") {
            const meta = ev.data as { conversationId?: string };
            if (meta.conversationId) setConversationId(meta.conversationId);
          } else if (ev.type === "text-delta") {
            const delta = ev.data as string;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: m.content + delta } : m
              )
            );
          } else if (ev.type === "tool-call") {
            const tc = ev.data as { toolName: string; args: unknown };
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      toolCalls: [
                        ...(m.toolCalls ?? []),
                        { toolName: tc.toolName, args: tc.args },
                      ],
                    }
                  : m
              )
            );
          } else if (ev.type === "tool-result") {
            const tr = ev.data as {
              toolName: string;
              result: unknown;
              isError: boolean;
            };
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantMsgId) return m;
                const updated = [...(m.toolCalls ?? [])];
                for (let i = updated.length - 1; i >= 0; i--) {
                  if (updated[i].toolName === tr.toolName && updated[i].result === undefined) {
                    updated[i] = { ...updated[i], result: tr.result, isError: tr.isError };
                    break;
                  }
                }
                return { ...m, toolCalls: updated };
              })
            );
          } else if (ev.type === "cart") {
            setCart(ev.data as CartState);
          } else if (ev.type === "order") {
            const ord = ev.data as { orderId?: string };
            if (ord.orderId) setActiveOrderId(ord.orderId);
          } else if (ev.type === "error") {
            const err = ev.data as { message?: string };
            setErrorBanner(err.message ?? "An error occurred.");
          }
        }
      }
    } catch {
      setErrorBanner("Network error while streaming response.");
    } finally {
      setStreaming(false);
    }
  }

  async function removeDish(dishId: string) {
    const res = await fetch("/api/cart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dishId, quantity: 0 }),
    });
    if (res.ok) {
      const data = await res.json();
      setCart(data.cart);
    }
  }

  async function cancelActiveOrder() {
    if (!activeOrderId) return;
    const res = await fetch(`/api/orders/${activeOrderId}/cancel`, { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      setOrder(data.order);
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuth(null);
    setMessages([]);
    setCart(null);
    setConversationId(null);
  }

  if (checkingAuth) {
    return <main style={{ padding: 24 }}>Loading Twiggy Genie...</main>;
  }

  if (!auth) {
    return (
      <main style={{ maxWidth: 520, margin: "64px auto", padding: "0 16px", textAlign: "center" }}>
        <div style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 14, padding: 32 }}>
          <h1 style={{ marginTop: 0, fontSize: 28 }}>Twiggy Genie</h1>
          <p style={{ color: "var(--muted)", marginBottom: 24 }}>
            Order food across 6 Indian cities with diet, allergen, and budget guardrails.
          </p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
            <Link
              href="/login"
              style={{
                background: "var(--accent)",
                color: "#fff",
                padding: "10px 20px",
                borderRadius: 8,
                fontWeight: 600,
              }}
            >
              Log in
            </Link>
            <Link
              href="/signup"
              style={{
                border: "1px solid var(--border)",
                color: "var(--text)",
                padding: "10px 20px",
                borderRadius: 8,
                fontWeight: 600,
              }}
            >
              Sign up
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div style={{ maxWidth: 1120, margin: "0 auto", padding: 16 }}>
      <header
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 12,
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 16,
          background: "#fff",
          border: "1px solid var(--border)",
          borderRadius: 12,
          padding: "12px 16px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 18 }}>Twiggy Genie</strong>
          <span style={{ fontSize: 12, background: "var(--accent-soft)", color: "var(--accent)", padding: "3px 8px", borderRadius: 999 }}>
            {auth.profile.city} · {auth.profile.diet}
          </span>
          {auth.profile.allergens.length > 0 && (
            <span style={{ fontSize: 12, background: "#fef2f2", color: "var(--err)", padding: "3px 8px", borderRadius: 999 }}>
              No: {auth.profile.allergens.join(", ")}
            </span>
          )}
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "center", fontSize: 14 }}>
          <button
            onClick={() => {
              setConversationId(null);
              setMessages([]);
              setErrorBanner(null);
            }}
            style={{ background: "transparent", border: "1px solid var(--border)", borderRadius: 6, padding: "5px 10px" }}
          >
            New Chat
          </button>
          <Link href="/profile">Profile & Tokens</Link>
          <button
            onClick={logout}
            style={{ background: "transparent", border: "none", color: "var(--muted)", padding: 0 }}
          >
            Log out
          </button>
        </div>
      </header>

      {errorBanner && (
        <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "var(--err)", padding: "10px 14px", borderRadius: 10, marginBottom: 14, fontSize: 14 }}>
          {errorBanner}
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
          gap: 16,
          alignItems: "start",
        }}
      >
        {/* Chat Panel */}
        <section
          style={{
            gridColumn: "span 1",
            background: "#fff",
            border: "1px solid var(--border)",
            borderRadius: 12,
            display: "flex",
            flexDirection: "column",
            minHeight: 520,
            maxHeight: "75vh",
          }}
        >
          <div style={{ flex: 1, overflowY: "auto", padding: 16, display: "grid", gap: 12, alignContent: "start" }}>
            {messages.length === 0 && (
              <div style={{ color: "var(--muted)", fontSize: 14 }}>
                Try: &ldquo;Order something spicy under ₹300 that arrives in 30 minutes&rdquo; or &ldquo;Chicken biryani for two&rdquo;.
              </div>
            )}
            {messages.map((m) => (
              <div
                key={m.id}
                style={{
                  justifySelf: m.role === "user" ? "end" : "start",
                  maxWidth: "90%",
                  background: m.role === "user" ? "var(--accent)" : "#f3f1ed",
                  color: m.role === "user" ? "#fff" : "var(--text)",
                  padding: "10px 14px",
                  borderRadius: 12,
                  fontSize: 14,
                  whiteSpace: "pre-wrap",
                }}
              >
                {m.toolCalls && m.toolCalls.length > 0 && (
                  <details style={{ marginBottom: m.content ? 8 : 0, fontSize: 12 }}>
                    <summary style={{ cursor: "pointer", color: "var(--muted)" }}>
                      Tool calls ({m.toolCalls.length})
                    </summary>
                    <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
                      {m.toolCalls.map((tc, idx) => (
                        <div
                          key={idx}
                          style={{
                            background: "#fff",
                            border: `1px solid ${tc.isError ? "#fca5a5" : "var(--border)"}`,
                            borderRadius: 6,
                            padding: 6,
                            fontFamily: "monospace",
                            fontSize: 11,
                            overflowX: "auto",
                          }}
                        >
                          <div>
                            <strong>{tc.toolName}</strong>({JSON.stringify(tc.args ?? {})})
                          </div>
                          {tc.result !== undefined && (
                            <div style={{ color: tc.isError ? "var(--err)" : "var(--muted)", marginTop: 2 }}>
                              → {JSON.stringify(tc.result).slice(0, 220)}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </details>
                )}
                <div>
                  {m.content ? (
                    m.role === "assistant" ? (
                      <SafeMarkdown content={m.content} />
                    ) : (
                      m.content
                    )
                  ) : streaming && m.role === "assistant" ? (
                    "Thinking..."
                  ) : (
                    ""
                  )}
                </div>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={sendMessage}
            style={{ display: "flex", gap: 8, padding: 12, borderTop: "1px solid var(--border)" }}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Genie to find or order food..."
              disabled={streaming}
              style={{ flex: 1, padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 8, fontSize: 14 }}
            />
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              style={{
                background: "var(--accent)",
                color: "#fff",
                border: "none",
                borderRadius: 8,
                padding: "10px 16px",
                fontWeight: 600,
              }}
            >
              {streaming ? "..." : "Send"}
            </button>
          </form>
        </section>

        {/* Cart & Live Order Panel */}
        <aside style={{ display: "grid", gap: 16 }}>
          <div style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 12, padding: 16 }}>
            <h2 style={{ marginTop: 0, fontSize: 17 }}>Live Cart</h2>
            {!cart || cart.items.length === 0 ? (
              <p style={{ color: "var(--muted)", fontSize: 14, marginBottom: 0 }}>Your cart is empty.</p>
            ) : (
              <div style={{ display: "grid", gap: 8, fontSize: 14 }}>
                {cart.restaurant && (
                  <div style={{ fontWeight: 600 }}>{cart.restaurant.name}</div>
                )}
                {cart.items.map((item) => (
                  <div key={item.dishId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <span>
                      {item.quantity} × {item.name}
                    </span>
                    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span>₹{item.lineTotal}</span>
                      <button
                        onClick={() => removeDish(item.dishId)}
                        style={{ background: "transparent", border: "1px solid var(--border)", borderRadius: 4, padding: "2px 6px", fontSize: 11 }}
                      >
                        ×
                      </button>
                    </span>
                  </div>
                ))}
                <hr style={{ border: "none", borderTop: "1px solid var(--border)", margin: "4px 0" }} />
                <div style={{ display: "flex", justifyContent: "space-between", color: "var(--muted)" }}>
                  <span>Delivery fee</span>
                  <span>₹{cart.deliveryFee}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
                  <span>Total {cart.etaMinutes ? `(ETA ${cart.etaMinutes}m)` : ""}</span>
                  <span>₹{cart.total}</span>
                </div>
              </div>
            )}
          </div>

          {order && (
            <div style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 12, padding: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h2 style={{ margin: 0, fontSize: 17 }}>Live Order Status</h2>
                <span style={{ fontSize: 12, fontWeight: 700, color: order.status === "CANCELLED" ? "var(--err)" : "var(--ok)" }}>
                  {order.status}
                </span>
              </div>
              <p style={{ fontSize: 13, color: "var(--muted)", margin: "6px 0 10px" }}>
                {order.restaurantName} · ₹{order.total} · ETA {order.etaMinutes}m
              </p>
              <div style={{ display: "grid", gap: 4, fontSize: 12 }}>
                {order.events.map((ev, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>{ev.status}</span>
                    <span style={{ color: "var(--muted)" }}>
                      {new Date(ev.occurredAt).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
              {(order.status === "PLACED" || order.status === "ACCEPTED") && (
                <button
                  onClick={cancelActiveOrder}
                  style={{
                    marginTop: 12,
                    width: "100%",
                    background: "#fef2f2",
                    color: "var(--err)",
                    border: "1px solid #fecaca",
                    borderRadius: 8,
                    padding: "8px 12px",
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  Cancel Order
                </button>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
