import { useState } from "react";
import PostInteractionSummary from "./Summary";
import "./Pages.css";

export function readReports() {
  try {
    const stored = JSON.parse(localStorage.getItem("negotiationReports") || "[]");
    // Reports saved by older versions only hold a single exchange; convert them so they still display.
    return stored.map((report, index) => {
      if (Array.isArray(report.messages)) return report;
      return {
        id: report.id ?? `legacy-${index}`,
        date: report.date || new Date().toISOString(),
        mode: "Human vs AI",
        scenario: report.scenario || "Unknown scenario",
        agents: [{ name: report.agent || "AI Agent", role: "Negotiation agent", personality: "Unknown" }],
        messages: [
          ...(report.userMessage ? [{ role: "user", agentName: "You", text: report.userMessage }] : []),
          ...(report.reply ? [{ role: "model", agentName: report.agent || "AI Agent", text: report.reply }] : []),
        ],
      };
    });
  } catch {
    return [];
  }
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Reports({ reports, onChange, onNew }) {
  const [openId, setOpenId] = useState(null);
  const [tab, setTab] = useState("summary");

  function downloadAll() {
    const text = reports
      .map((r) =>
        [
          `Session: ${r.id}`,
          `Date: ${new Date(r.date).toLocaleString()}`,
          `Mode: ${r.mode || "Negotiation"}`,
          `Scenario: ${r.scenario}`,
          r.summary ? `Result: ${r.summary.headline}` : r.outcome ? `Outcome: ${r.outcome}` : "",
          `Agents: ${(r.agents || []).map((a) => `${a.name} (${a.role}) — ${a.personality}`).join(", ") || "Not recorded"}`,
          "Conversation:",
          ...(r.messages || []).map((m) => `${m.agentName || (m.role === "user" ? "You" : "AI")}: ${m.text}`),
          "----------------------------------------",
        ]
          .filter(Boolean)
          .join("\n")
      )
      .join("\n\n");
    download("negotiation-reports.txt", text || "No negotiation reports available.", "text/plain;charset=utf-8");
  }

  function clearAll() {
    if (window.confirm("Delete all saved negotiation reports?")) {
      localStorage.removeItem("negotiationReports");
      onChange([]);
    }
  }

  function remove(id) {
    const next = reports.filter((r) => r.id !== id);
    localStorage.setItem("negotiationReports", JSON.stringify(next));
    onChange(next);
    if (openId === id) setOpenId(null);
  }

  return (
    <div className="rp">
      <header className="st-head">
        <div>
          <span className="ps-kicker">Reports</span>
          <h1>Negotiation reports</h1>
          <p>Every finished negotiation is saved here with its post-interaction summary. {reports.length} saved.</p>
        </div>
        <div className="an-actions">
          <button type="button" className="back-button" onClick={downloadAll} disabled={!reports.length}>
            ⬇ Download all
          </button>
          <button type="button" className="back-button" onClick={clearAll} disabled={!reports.length}>
            Clear
          </button>
        </div>
      </header>

      {reports.length === 0 ? (
        <div className="an-empty">
          <div className="large-page-icon">▤</div>
          <h2>No saved negotiations yet</h2>
          <p>Finish a negotiation in the arena and its summary, score and transcript are saved here automatically.</p>
          <button type="button" className="continue-button" onClick={onNew}>
            Start a negotiation →
          </button>
        </div>
      ) : (
        <ul className="rp-list">
          {reports.map((r) => {
            const open = openId === r.id;
            const agreed = r.summary ? r.summary.outcome.status === "agreed" : /agreement reached/i.test(r.outcome || "");
            return (
              <li key={r.id} className={`rp-item ${open ? "open" : ""}`}>
                <button type="button" className="rp-row" aria-expanded={open} onClick={() => { setOpenId(open ? null : r.id); setTab(r.summary ? "summary" : "transcript"); }}>
                  <span className={`an-status ${agreed ? "ok" : "fail"}`}>{r.summary ? r.summary.outcome.label : agreed ? "Agreement" : "Result"}</span>
                  <strong>{r.scenario}</strong>
                  <small>
                    {r.mode} · {new Date(r.date).toLocaleString()}
                  </small>
                  {r.summary && (
                    <span className="rp-score">
                      {r.summary.resolutionScore.score}
                      <small>/100</small>
                    </span>
                  )}
                  <span className="rp-caret">{open ? "▾" : "▸"}</span>
                </button>
                {open && (
                  <div className="rp-detail">
                    <div className="rp-tabs" role="tablist">
                      {r.summary && (
                        <button type="button" role="tab" aria-selected={tab === "summary"} className={tab === "summary" ? "on" : ""} onClick={() => setTab("summary")}>
                          Summary &amp; sentiment
                        </button>
                      )}
                      <button type="button" role="tab" aria-selected={tab === "transcript"} className={tab === "transcript" ? "on" : ""} onClick={() => setTab("transcript")}>
                        Transcript ({(r.messages || []).length})
                      </button>
                      <button type="button" className="rp-delete" onClick={() => remove(r.id)}>
                        Delete
                      </button>
                    </div>
                    {tab === "summary" && r.summary ? (
                      <PostInteractionSummary summary={r.summary} title="Post-Interaction Summary" />
                    ) : (
                      <div className="rp-messages">
                        <p className="rp-agents">{(r.agents || []).map((a) => `${a.name} (${a.role}) — ${a.personality}`).join("; ") || "Agent details unavailable for an older report"}</p>
                        {(r.messages || []).map((m, i) => (
                          <div key={`${r.id}-${i}`} className={`rp-msg ${m.role === "user" ? "user" : ""}`}>
                            <strong>{m.agentName || (m.role === "user" ? "You" : "AI Agent")}</strong>
                            <p>{m.text}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
