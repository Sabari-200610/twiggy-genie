"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];

export default function SignupPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [address, setAddress] = useState("Indiranagar, 100ft Rd");
  const [city, setCity] = useState("Bengaluru");
  const [diet, setDiet] = useState<(typeof DIETS)[number]>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState("500");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function toggleAllergen(a: string) {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          address,
          city,
          diet,
          allergens,
          defaultBudget: budget ? Number(budget) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? "Signup failed");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Network error while signing up.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ maxWidth: 480, margin: "32px auto", padding: "0 16px" }}>
      <div style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 12, padding: 24 }}>
        <h1 style={{ marginTop: 0, fontSize: 22 }}>Create Twiggy Genie account</h1>
        {error && (
          <p style={{ background: "#fef2f2", color: "var(--err)", padding: 10, borderRadius: 8, fontSize: 14 }}>
            {error}
          </p>
        )}
        <form onSubmit={onSubmit} style={{ display: "grid", gap: 12 }}>
          <label style={{ display: "grid", gap: 4, fontSize: 14 }}>
            Email
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{ padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 8 }}
            />
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 14 }}>
            Password (min 8 chars)
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{ padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 8 }}
            />
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <label style={{ display: "grid", gap: 4, fontSize: 14 }}>
              City
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                style={{ padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 8 }}
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label style={{ display: "grid", gap: 4, fontSize: 14 }}>
              Diet
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as (typeof DIETS)[number])}
                style={{ padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 8 }}
              >
                {DIETS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </label>
          </div>
          <label style={{ display: "grid", gap: 4, fontSize: 14 }}>
            Delivery Address
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              style={{ padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 8 }}
            />
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 14 }}>
            Default Budget (₹, optional)
            <input
              type="number"
              min={50}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              style={{ padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 8 }}
            />
          </label>
          <div style={{ fontSize: 14 }}>
            <div style={{ marginBottom: 6 }}>Allergens</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {ALLERGENS.map((a) => (
                <label
                  key={a}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "4px 8px",
                    border: "1px solid var(--border)",
                    borderRadius: 6,
                    fontSize: 13,
                    background: allergens.includes(a) ? "var(--accent-soft)" : "#fff",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={allergens.includes(a)}
                    onChange={() => toggleAllergen(a)}
                  />
                  {a}
                </label>
              ))}
            </div>
          </div>
          <button
            type="submit"
            disabled={loading}
            style={{
              background: "var(--accent)",
              color: "#fff",
              border: "none",
              borderRadius: 8,
              padding: "10px 14px",
              fontWeight: 600,
              marginTop: 4,
            }}
          >
            {loading ? "Creating account..." : "Sign up"}
          </button>
        </form>
        <p style={{ fontSize: 14, color: "var(--muted)", marginBottom: 0, marginTop: 16 }}>
          Already have an account? <Link href="/login">Log in</Link>
        </p>
      </div>
    </main>
  );
}
