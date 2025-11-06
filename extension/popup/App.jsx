import React, { useEffect, useState } from "react";

export default function App() {
  const [data, setData] = useState(null);
  const [tabUrl, setTabUrl] = useState("");

  useEffect(() => {
    // Load latest result saved by SW/content script
    chrome.storage.local.get("eco_last").then(({ eco_last }) => {
      if (eco_last?.cloud) {
        setData(eco_last.cloud);
        setTabUrl(eco_last.url);
      }
    });
    // Live updates when SW broadcasts
    const handler = (msg) => {
      if (msg?.type === "eco:evaluated") setData(msg.result);
    };
    chrome.runtime.onMessage.addListener(handler);
    return () => chrome.runtime.onMessage.removeListener(handler);
  }, []);

  if (!data)
    return (
      <div style={{ padding: 12, minWidth: 360 }}>Analyzing with Gemini…</div>
    );

  const {
    score,
    category,
    composition = [],
    reasons = {},
    alternatives = [],
  } = data;

  return (
    <div style={{ padding: 12, minWidth: 380 }}>
      <h2 style={{ margin: 0 }}>Eco-Score</h2>
      <div style={{ fontSize: 12, opacity: 0.7 }}>{tabUrl}</div>

      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 10,
          marginTop: 8,
        }}
      >
        <div style={{ fontSize: 36, fontWeight: 800 }}>{score}</div>
        <div
          style={{
            textTransform: "uppercase",
            fontSize: 12,
            color:
              category === "green"
                ? "#059669"
                : category === "yellow"
                ? "#b45309"
                : "#b91c1c",
          }}
        >
          {category}
        </div>
      </div>

      <section style={{ marginTop: 10 }}>
        <div style={{ fontWeight: 600 }}>Composition (best-effort)</div>
        <ul style={{ paddingLeft: 18 }}>
          {composition.map((c, i) => (
            <li key={i}>
              <b>{c.material}</b> {c.notes ? `— ${c.notes}` : ""}{" "}
              {c.evidence_url ? (
                <a href={c.evidence_url} target="_blank">
                  [source]
                </a>
              ) : null}
            </li>
          ))}
          {!composition.length && <li>Not found</li>}
        </ul>
      </section>

      <section style={{ marginTop: 10 }}>
        <div style={{ fontWeight: 600 }}>Why this score</div>
        <ul style={{ paddingLeft: 18, fontSize: 13 }}>
          <li>
            <b>Materials:</b> {reasons.materials || ""}
          </li>
          <li>
            <b>Manufacturing/Durability:</b>{" "}
            {reasons.manufacturing_durability || ""}
          </li>
          <li>
            <b>Packaging/EoL:</b> {reasons.packaging_eol || ""}
          </li>
          <li>
            <b>Company signals:</b> {reasons.company_signals || ""}
          </li>
        </ul>
      </section>

      <section style={{ marginTop: 10 }}>
        <div style={{ fontWeight: 600 }}>Cheaper, greener alternatives</div>
        {alternatives.length ? (
          alternatives.map((a, i) => (
            <div
              key={i}
              style={{
                border: "1px solid #eee",
                borderRadius: 8,
                padding: 8,
                marginTop: 6,
              }}
            >
              <a href={a.url} target="_blank" style={{ fontWeight: 600 }}>
                {a.title}
              </a>
              <div style={{ fontSize: 12 }}>{a.approx_price || ""}</div>
              <div style={{ fontSize: 12 }}>
                <b>Greener:</b> {a.why_greener}
              </div>
              <div style={{ fontSize: 12 }}>
                <b>Cheaper:</b> {a.why_cheaper}
              </div>
            </div>
          ))
        ) : (
          <div style={{ fontSize: 13, color: "#666" }}>
            No alternatives suggested
          </div>
        )}
      </section>
    </div>
  );
}
