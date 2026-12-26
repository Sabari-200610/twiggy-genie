"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];

interface TokenMeta {
  id: string;
  label: string;
  createdAt: string;
  revokedAt: string | null;
}

export default function ProfilePage() {
  const [loading, setLoading] = useState(true);
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [diet, setDiet] = useState<(typeof DIETS)[number]>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState("");
  const [tokens, setTokens] = useState<TokenMeta[]>([]);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([fetch("/api/profile"), fetch("/api/tokens")])
      .then(async ([pRes, tRes]) => {
        if (pRes.ok) {
          const { profile } = await pRes.json();
          setAddress(profile.address);
          setCity(profile.city);
          setDiet(profile.diet);
          setAllergens(profile.allergens ?? []);
          setBudget(profile.defaultBudget ? String(profile.defaultBudget) : "");
        }
        if (tRes.ok) {
          const data = await tRes.json();
          setTokens(data.tokens ?? []);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg(null);
    const res = await fetch("/api/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        address,
        city,
        diet,
        allergens,
        defaultBudget: budget ? Number(budget) : null,
      }),
    });
    if (res.ok) {
      setStatusMsg("Profile saved.");
    } else {
      setStatusMsg("Failed to save profile.");
    }
  }

  async function createToken() {
    setNewToken(null);
    const res = await fetch("/api/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: `manual-${new Date().toISOString().slice(0, 10)}` }),
    });
    if (res.ok) {
      const data = await res.json();
      setNewToken(data.token);
      setTokens((prev) => [data.metadata, ...prev]);
    }
  }

  async function revokeToken(id: string) {
    const res = await fetch(`/api/tokens/${id}`, { method: "DELETE" });
    if (res.ok) {
      setTokens((prev) =>
        prev.map((t) => (t.id === id ? { ...t, revokedAt: new Date().toISOString() } : t))
      );
    }
  }

  if (loading) {
    return <main style={{ padding: 24 }}>Loading profile...</main>;
  }

  return (
    <main style={{ maxWidth: 680, margin: "24px auto", padding: "0 16px", display: "grid", gap: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Profile & MCP Tokens</h1>
        <Link href="/">← Back to Genie</Link>
      </div>

      <form onSubmit={saveProfile} style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 12, padding: 20, display: "grid", gap: 12 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <label style={{ display: "grid", gap: 4, fontSize: 14 }}>
            City
            <select value={city} onChange={(e) => setCity(e.target.value)} style={{ padding: 8, border: "1px solid var(--border)", borderRadius: 8 }}>
              {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 14 }}>
            Diet
            <select value={diet} onChange={(e) => setDiet(e.target.value as (typeof DIETS)[number])} style={{ padding: 8, border: "1px solid var(--border)", borderRadius: 8 }}>
              {DIETS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
        </div>
        <label style={{ display: "grid", gap: 4, fontSize: 14 }}>
          Address
          <input value={address} onChange={(e) => setAddress(e.target.value)} style={{ padding: 8, border: "1px solid var(--border)", borderRadius: 8 }} />
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 14 }}>
          Default Budget (₹)
          <input type="number" value={budget} onChange={(e) => setBudget(e.target.value)} style={{ padding: 8, border: "1px solid var(--border)", borderRadius: 8 }} />
        </label>
        <div style={{ fontSize: 14 }}>
          <div style={{ marginBottom: 6 }}>Allergens</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {ALLERGENS.map((a) => (
              <label key={a} style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "4px 8px", border: "1px solid var(--border)", borderRadius: 6, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={allergens.includes(a)}
                  onChange={() =>
                    setAllergens((prev) =>
                      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
                    )
                  }
                />
                {a}
              </label>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button type="submit" style={{ background: "var(--accent)", color: "#fff", border: "none", borderRadius: 8, padding: "9px 16px", fontWeight: 600 }}>
            Save Profile
          </button>
          {statusMsg && <span style={{ fontSize: 14, color: "var(--ok)" }}>{statusMsg}</span>}
        </div>
      </form>

      <section style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 12, padding: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>MCP Bearer Tokens</h2>
          <button onClick={createToken} style={{ background: "#1c1917", color: "#fff", border: "none", borderRadius: 8, padding: "8px 12px", fontSize: 13 }}>
            + New Token
          </button>
        </div>
        {newToken && (
          <div style={{ background: "var(--accent-soft)", border: "1px solid var(--accent)", borderRadius: 8, padding: 12, marginBottom: 12, fontSize: 13 }}>
            <strong>Copy your new token now (shown once):</strong>
            <div style={{ fontFamily: "monospace", wordBreak: "break-all", marginTop: 4 }}>{newToken}</div>
          </div>
        )}
        <div style={{ display: "grid", gap: 8 }}>
          {tokens.map((t) => (
            <div key={t.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 8, fontSize: 13 }}>
              <div>
                <strong>{t.label}</strong>{" "}
                <span style={{ color: "var(--muted)" }}>({new Date(t.createdAt).toLocaleString()})</span>
              </div>
              {t.revokedAt ? (
                <span style={{ color: "var(--err)" }}>Revoked</span>
              ) : (
                <button onClick={() => revokeToken(t.id)} style={{ background: "transparent", border: "1px solid var(--border)", borderRadius: 6, padding: "4px 8px", fontSize: 12 }}>
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
