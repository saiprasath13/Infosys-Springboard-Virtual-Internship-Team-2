import { useEffect, useState } from "react";
import { api } from "./api";
import { DEFAULT_PREFERENCES } from "./preferences";
import "./Pages.css";

function Segmented({ value, options, onChange, label }) {
  return (
    <div className="st-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const v = typeof o === "string" ? o : o.value;
        const text = typeof o === "string" ? o : o.label;
        return (
          <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>
            {text}
          </button>
        );
      })}
    </div>
  );
}

function Toggle({ checked, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`st-switch ${checked ? "on" : ""}`} onClick={() => onChange(!checked)}>
      <span />
    </button>
  );
}

function NumberField({ value, min, max, onChange, label, suffix }) {
  const set = (v) => onChange(Math.min(max, Math.max(min, Number.isFinite(v) ? Math.trunc(v) : min)));
  return (
    <div className="st-number">
      <button type="button" aria-label={`Decrease ${label}`} onClick={() => set(value - 1)} disabled={value <= min}>
        −
      </button>
      <input type="number" aria-label={label} value={value} min={min} max={max} onChange={(e) => set(Number(e.target.value))} />
      <button type="button" aria-label={`Increase ${label}`} onClick={() => set(value + 1)} disabled={value >= max}>
        +
      </button>
      {suffix && <small>{suffix}</small>}
    </div>
  );
}

function Row({ title, hint, children, stacked }) {
  return (
    <div className={`st-row ${stacked ? "stacked" : ""}`}>
      <div className="st-row-text">
        <strong>{title}</strong>
        {hint && <p>{hint}</p>}
      </div>
      <div className="st-row-control">{children}</div>
    </div>
  );
}

function Section({ id, icon, title, description, children }) {
  return (
    <section className="st-card" id={id}>
      <header>
        <span className="st-icon" aria-hidden="true">
          {icon}
        </span>
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
      </header>
      <div className="st-body">{children}</div>
    </section>
  );
}

export default function Settings({ prefs, onChange, user, onSignOut, reportCount, onReportsCleared }) {
  const [saved, setSaved] = useState(true);
  const [engine, setEngine] = useState({ state: "checking" });
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    api
      .health()
      .then((h) => !cancelled && setEngine({ state: "ok", engine: h.engine }))
      .catch(() => !cancelled && setEngine({ state: "down" }));
    return () => {
      cancelled = true;
    };
  }, []);

  function update(patch) {
    setSaved(false);
    onChange({ ...prefs, ...patch });
    window.clearTimeout(update.timer);
    update.timer = window.setTimeout(() => setSaved(true), 600);
  }

  function reset() {
    if (window.confirm("Reset every setting to its default value?")) {
      onChange({ ...DEFAULT_PREFERENCES });
      setMessage("Settings were reset to their defaults.");
    }
  }

  async function clearAnalytics() {
    if (!window.confirm("Delete the analytics history stored on the server? Saved reports in this browser are kept.")) return;
    try {
      const r = await api.clearAnalytics();
      setMessage(`Removed ${r.removed} session(s) from the analytics history.`);
    } catch (e) {
      setMessage(e.message);
    }
  }

  function clearReports() {
    if (!window.confirm("Delete all saved negotiation reports from this browser?")) return;
    localStorage.removeItem("negotiationReports");
    onReportsCleared?.();
    setMessage("Saved reports were deleted.");
  }

  const initial = (user?.displayName || user?.email || "U").trim()[0]?.toUpperCase() || "U";

  return (
    <div className="st">
      <header className="st-head">
        <div>
          <span className="ps-kicker">Settings</span>
          <h1>Workspace settings</h1>
          <p>Changes are saved automatically and apply to your next negotiation.</p>
        </div>
        <div className={`st-saved ${saved ? "" : "busy"}`} role="status">
          {saved ? "✓ All changes saved" : "Saving…"}
        </div>
      </header>

      {message && (
        <div className="ar-banner info" role="status">
          {message}
          <button type="button" aria-label="Dismiss" onClick={() => setMessage("")}>
            ×
          </button>
        </div>
      )}

      <div className="st-grid">
        <Section id="account" icon="👤" title="Account" description="You are signed in with Firebase Authentication.">
          <div className="st-account">
            <div className="avatar">{initial}</div>
            <div>
              <strong>{user?.displayName || "Workspace member"}</strong>
              <small>{user?.email || "Signed in"}</small>
            </div>
            {onSignOut && (
              <button type="button" className="back-button" onClick={onSignOut}>
                Sign out
              </button>
            )}
          </div>
        </Section>

        <Section id="agents" icon="💬" title="Agent communication" description="How the AI agents word their messages.">
          <Row title="Response style" hint="Tone of the agents' replies.">
            <Segmented label="Response style" value={prefs.responseStyle} options={["Collaborative", "Balanced", "Firm"]} onChange={(v) => update({ responseStyle: v })} />
          </Row>
          <Row title="Response length" hint="How much the agents say per turn.">
            <Segmented label="Response length" value={prefs.responseLength} options={["Short", "Medium", "Detailed"]} onChange={(v) => update({ responseLength: v })} />
          </Row>
        </Section>

        <Section id="defaults" icon="⚖" title="Negotiation defaults" description="Pre-filled on the Review & Start page; you can still change them per negotiation.">
          <Row title="Default mode" hint="Practice against an AI, or watch two AIs negotiate.">
            <Segmented
              label="Default mode"
              value={prefs.defaultMode}
              options={[
                { value: "human", label: "Human vs AI" },
                { value: "ai", label: "AI vs AI" },
              ]}
              onChange={(v) => update({ defaultMode: v })}
            />
          </Row>
          <Row title="Maximum rounds" hint="A round is complete when every agent has acted once.">
            <NumberField label="Maximum rounds" value={prefs.maxRounds} min={2} max={30} onChange={(v) => update({ maxRounds: v })} />
          </Row>
          <Row title="Deadlock detection" hint="Detects stalled talks and starts the resolution steps.">
            <Toggle label="Deadlock detection" checked={prefs.deadlockEnabled} onChange={(v) => update({ deadlockEnabled: v })} />
          </Row>
          {prefs.deadlockEnabled && (
            <div className="st-sub">
              <Row title="Rounds without change" hint="Declare a deadlock after this many unchanged rounds.">
                <NumberField label="Rounds without change" value={prefs.noChangeRounds} min={1} max={10} onChange={(v) => update({ noChangeRounds: v })} />
              </Row>
              <Row title="Repeated rejections" hint="Similar proposals rejected in a row.">
                <NumberField label="Repeated rejections" value={prefs.repeatedRejections} min={2} max={10} onChange={(v) => update({ repeatedRejections: v })} />
              </Row>
              <Row title="Position repeat limit" hint="Times an agent may return to an earlier position.">
                <NumberField label="Position repeat limit" value={prefs.positionRepeatLimit} min={1} max={10} onChange={(v) => update({ positionRepeatLimit: v })} />
              </Row>
              <Row title="Mediator &amp; resolution steps" hint="Compromise → stance revision → final round.">
                <Toggle label="Resolution steps" checked={prefs.resolutionEnabled} onChange={(v) => update({ resolutionEnabled: v })} />
              </Row>
            </div>
          )}
        </Section>

        <Section id="arena" icon="▷" title="Negotiation Arena" description="What you see while a negotiation is running.">
          <Row title="Simulation speed" hint="Pause between turns in AI vs AI.">
            <Segmented label="Simulation speed" value={prefs.playbackSpeed} options={["Slow", "Normal", "Fast"]} onChange={(v) => update({ playbackSpeed: v })} />
          </Row>
          <Row title="Show agent reasoning" hint="Explain why each agent accepted, countered or rejected.">
            <Toggle label="Show agent reasoning" checked={prefs.showReasoning} onChange={(v) => update({ showReasoning: v })} />
          </Row>
          <Row title="Show live sentiment" hint="Sentiment tracker in the arena side panel.">
            <Toggle label="Show live sentiment" checked={prefs.showSentiment} onChange={(v) => update({ showSentiment: v })} />
          </Row>
        </Section>

        <Section id="data" icon="🗂" title="Data &amp; system" description="Saved reports, analytics history and server status.">
          <Row title="Reasoning engine" hint="Reported by the backend.">
            <span className={`st-chip ${engine.state}`}>
              {engine.state === "checking" && "Checking…"}
              {engine.state === "ok" && (engine.engine === "llm" ? "✦ LLM reasoning" : "⚙ Rule-based reasoning")}
              {engine.state === "down" && "Backend not reachable"}
            </span>
          </Row>
          <Row title="Saved reports" hint={`${reportCount} stored in this browser.`}>
            <button type="button" className="back-button" onClick={clearReports} disabled={!reportCount}>
              Delete reports
            </button>
          </Row>
          <Row title="Analytics history" hint="Completed negotiations used by the dashboard.">
            <button type="button" className="back-button" onClick={clearAnalytics}>
              Clear history
            </button>
          </Row>
          <Row title="Reset settings" hint="Restore every option above to its default.">
            <button type="button" className="back-button danger" onClick={reset}>
              Reset to defaults
            </button>
          </Row>
        </Section>
      </div>
    </div>
  );
}
