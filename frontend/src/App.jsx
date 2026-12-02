
import { useState, useEffect } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { auth } from "./firebase";
import "./App.css";
import Login from "./Login";
import Register from "./Register";
import Arena from "./Arena";
import { api, DEV_BYPASS_AUTH } from "./api";
import Analytics from "./Analytics";
import Reports, { readReports } from "./Reports";
import Settings from "./Settings";
import { advancedFromPreferences, loadPreferences, savePreferences } from "./preferences";

const navigation = [
  { label: "Home", icon: "⌂" },
  { label: "Select Scenario", icon: "▦" },
  { label: "Configure Agents", icon: "⚙" },
  { label: "Review & Start", icon: "✓" },
  { label: "Negotiation Arena", icon: "▷" },
  { label: "Reports", icon: "▤" },
  { label: "Analytics", icon: "▥" },
  { label: "Settings", icon: "⚙" },
];

const personalities = ["Aggressive", "Collaborative", "Risk-Averse"];

function readPreferences() {
  const { responseStyle, responseLength } = loadPreferences();
  return { responseStyle, responseLength };
}

function App() {
  const [activeNav, setActiveNav] = useState("Select Scenario");
  const [preferences, setPreferences] = useState(() => loadPreferences());
  const [reports, setReports] = useState(() => readReports());
  const [executionMode, setExecutionMode] = useState(() => loadPreferences().defaultMode);
  const [selectedId, setSelectedId] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [catalogError, setCatalogError] = useState("");
  const [settings, setSettings] = useState({});
  const [humanRole, setHumanRole] = useState({});
  const [advanced, setAdvanced] = useState(() => advancedFromPreferences());
  const [arenaConfig, setArenaConfig] = useState(null);
  const [arenaKey, setArenaKey] = useState(0);
  const [currentUser, setCurrentUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authView, setAuthView] = useState("login");

  const scenarios = catalog?.scenarios || [];

  async function loadCatalog() {
    setCatalogError("");
    try {
      const data = await api.scenarios();
      setCatalog(data);
      // Every agent starts with the default personality defined by its scenario template.
      setSettings((previous) => {
        const initial = { ...previous };
        data.scenarios.forEach((sc) =>
          sc.agents.forEach((agent) => {
            if (!initial[agent.id]) initial[agent.id] = agent.defaultPersonality;
          })
        );
        return initial;
      });
    } catch (error) {
      setCatalogError(error.message);
    }
  }

  useEffect(() => {
    loadCatalog();
  }, []);

  useEffect(() => {
    if (DEV_BYPASS_AUTH) {
      setCurrentUser({ email: "dev@local (login bypassed)" });
      setAuthLoading(false);
      return undefined;
    }
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthLoading(false);
    });

    return unsubscribe;
  }, []);

  const scenario = scenarios.find((item) => item.id === selectedId);

  function chooseScenario(id) {
    setSelectedId(id);
  }

  function updatePersonality(agentId, value) {
    setSettings((previous) => ({
      ...previous,
      [agentId]: value,
    }));
  }

  function navigate(page) {
    setActiveNav(page);
  }

  function buildConfig() {
    const toInt = (value, fallback) => (Number.isFinite(Number(value)) && value !== "" ? Math.trunc(Number(value)) : fallback);
    return {
      scenarioId: scenario.id,
      mode: executionMode === "ai" ? "ai-vs-ai" : "practice",
      humanAgentId: executionMode === "ai" ? undefined : humanRole[scenario.id] || scenario.agents[0].id,
      personalities: Object.fromEntries(scenario.agents.map((agent) => [agent.id, settings[agent.id] || agent.defaultPersonality])),
      settings: {
        maxRounds: toInt(advanced.maxRounds, scenario.maxRounds),
        deadlock: {
          enabled: advanced.deadlockEnabled !== false,
          noChangeRounds: toInt(advanced.noChangeRounds, 3),
          repeatedRejections: toInt(advanced.repeatedRejections, 3),
          positionRepeatLimit: toInt(advanced.positionRepeatLimit, 2),
        },
        resolution: { enabled: advanced.resolutionEnabled },
        preferences: readPreferences(),
      },
    };
  }

  /** Validate on the server, then hand the configuration to the Arena. */
  async function startNegotiation() {
    const config = buildConfig();
    const result = await api.validate(config);
    if (!result.valid) return result;
    setArenaConfig(config);
    setArenaKey((key) => key + 1);
    setActiveNav("Negotiation Arena");
    return result;
  }

  function handlePreferencesChange(next) {
    if (next.defaultMode !== preferences.defaultMode) setExecutionMode(next.defaultMode);
    setPreferences(next);
    savePreferences(next);
    setAdvanced(advancedFromPreferences(next));
  }

  const displayName =
    currentUser?.displayName ||
    (currentUser?.email ? currentUser.email.split("@")[0].replace(/^./, (c) => c.toUpperCase()) : "Ruksar");

  async function handleSignOut() {
    try {
      await signOut(auth);
      setAuthView("login");
    } catch (error) {
      console.error("Unable to sign out:", error);
      window.alert("Unable to sign out. Please try again.");
    }
  }
  if (authLoading) {
    return <p>Checking your login...</p>;
  }

  if (!currentUser) {
    if (authView === "register") {
      return <Register onShowLogin={() => setAuthView("login")} />;
    }

    return <Login onShowRegister={() => setAuthView("register")} />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button className="brand" onClick={() => navigate("Home")}>
          <span className="brand-icon">✧</span>
          <span className="brand-copy">
            <strong>Multi-Agent</strong>
            <small>Negotiation Simulator</small>
          </span>
        </button>

        <div className="nav-label">WORKSPACE</div>

        <nav className="navigation">
          {navigation.map((item) => (
            <button
              key={item.label}
              className={`nav-item ${
                activeNav === item.label ? "active" : ""
              }`}
              onClick={() => navigate(item.label)}
            >
              <span className="nav-icon">{item.icon}</span>
              <span>{item.label}</span>
              {activeNav === item.label && (
                <span className="nav-dot" />
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-promo">
          <div className="promo-icon">✦</div>
          <strong>Better Negotiation</strong>
          <p>
            Bring different perspectives together to discover better
            decisions.
          </p>
          <span>AI WORKSPACE · V1.0</span>
        </div>

        <div className="sidebar-profile">
          <div className="avatar">{displayName[0].toUpperCase()}</div>
          <div>
            <strong>{displayName}</strong>
            <small>Workspace member</small>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <span className="breadcrumb-separator">/</span>
            <strong>{activeNav}</strong>
          </div>

          <div className="topbar-actions">
            <div className="status-pill">
              <span />
              Workspace ready
            </div>

            <button
              className="notification-button"
              aria-label="Notifications"
            >
              ♧<i />
            </button>

            <div className="profile">
              <div className="avatar">{displayName[0].toUpperCase()}</div>
              <div className="profile-info">
                <strong>Welcome, {displayName}!</strong>
                <small>{currentUser?.email || "Project workspace"}</small>
              </div>
            </div>

            <button
              type="button"
              className="back-button"
              onClick={handleSignOut}
            >
              Sign out
            </button>
          </div>
        </header>

        <section className="content">
          
{activeNav === "Select Mode" && (
  <div className="placeholder-page">
    <div className="large-page-icon">🤝</div>
    <h1>Choose Negotiation Mode</h1>
    <p>Select how you want to negotiate.</p>

    <div className="feature-content">
      <div className="feature-card">
        <h3>AI vs AI Simulation</h3>
        <p>Watch two AI agents negotiate automatically.</p>
        <button
          className="continue-button"
          onClick={() => {
            setExecutionMode("ai");
            navigate("Select Scenario");
          }}
        >
          AI vs AI
        </button>
      </div>

      <div className="feature-card">
        <h3>Human vs AI Practice</h3>
        <p>Negotiate directly with an AI agent.</p>
        <button
          className="continue-button"
          onClick={() => {
            setExecutionMode("human");
            navigate("Select Scenario");
          }}
        >
          Human vs AI
        </button>
      </div>
    </div>
  </div>
)}

          {["Home", "Select Scenario"].includes(activeNav) && (
            <ScenarioPage
            scenarios={scenarios}
            selectedId={selectedId}
            onChoose={chooseScenario}
            onConfigure={() => navigate("Configure Agents")}
            setExecutionMode={setExecutionMode}
            navigate={navigate}
          />
          )}

          {catalogError && (
            <div className="setup-errors" role="alert">
              <strong>Could not load the scenarios.</strong> {catalogError}{" "}
              <button className="back-button" onClick={loadCatalog}>Retry</button>
            </div>
          )}

          {["Configure Agents", "Review & Start"].includes(activeNav) && !scenario && (
            <div className="placeholder-page">
              <div className="large-page-icon">▦</div>
              <h1>Select a scenario first</h1>
              <p>Choose one of the three negotiation scenarios to configure its agents.</p>
              <button className="continue-button" onClick={() => navigate("Select Scenario")}>
                Choose a scenario →
              </button>
            </div>
          )}

          {activeNav === "Configure Agents" && scenario && (
            <AgentPage
              scenario={scenario}
              settings={settings}
              onPersonalityChange={updatePersonality}
              onBack={() => navigate("Select Scenario")}
              onContinue={() => navigate("Review & Start")}
            />
          )}

          {activeNav === "Review & Start" && scenario && (
            <ReviewPage
              scenario={scenario}
              settings={settings}
              mode={executionMode}
              onModeChange={setExecutionMode}
              humanRole={humanRole[scenario.id]}
              onHumanRole={(agentId) => setHumanRole((previous) => ({ ...previous, [scenario.id]: agentId }))}
              advanced={advanced}
              onAdvanced={setAdvanced}
              onBack={() => navigate("Configure Agents")}
              onStart={startNegotiation}
            />
          )}

          {arenaConfig && (
            <div style={{ display: activeNav === "Negotiation Arena" ? "block" : "none" }}>
              <Arena
                key={arenaKey}
                config={arenaConfig}
                preferences={preferences}
                onReportSaved={() => setReports(readReports())}
                onSetup={() => navigate("Review & Start")}
                onNew={() => {
                  setArenaConfig(null);
                  navigate("Select Scenario");
                }}
              />
            </div>
          )}

          {activeNav === "Negotiation Arena" && !arenaConfig && (
            <div className="placeholder-page">
              <div className="large-page-icon">▷</div>
              <h1>No negotiation running</h1>
              <p>Select a scenario, configure the agents and press “Start Negotiation” on the review page.</p>
              <button className="continue-button" onClick={() => navigate("Select Scenario")}>
                Choose a scenario →
              </button>
            </div>
          )}

          {activeNav === "Reports" && (
            <Reports reports={reports} onChange={setReports} onNew={() => navigate("Select Scenario")} />
          )}

          {activeNav === "Analytics" && <Analytics scenarios={catalog?.scenarios || []} />}

          {activeNav === "Settings" && (
            <Settings
              prefs={preferences}
              onChange={handlePreferencesChange}
              user={currentUser ? { displayName, email: currentUser.email } : null}
              onSignOut={DEV_BYPASS_AUTH ? null : handleSignOut}
              reportCount={reports.length}
              onReportsCleared={() => setReports([])}
            />
          )}

          <footer className="page-footer">
            <span>Multi-Agent Negotiation Simulator</span>
            <span>Intelligent collaboration. Better decisions.</span>
          </footer>
        </section>
      </main>
    </div>
  );
}

function PageIntro({ eyebrow, title, description }) {
  return (
    <div className="page-intro">
      <div className="eyebrow">
        <span className="eyebrow-dot" />
        {eyebrow}
      </div>
      <h1>{title}</h1>
      <p className="subtitle">{description}</p>
    </div>
  );
}

function ProgressSteps({ active = 1 }) {
  const steps = [
    ["01", "Select scenario", "Choose your challenge"],
    ["02", "Configure agents", "Set goals and personalities"],
    ["03", "Review & start", "Prepare negotiation"],
  ];

  return (
    <div className="steps">
      {steps.map((step, index) => (
        <div className="progress-part" key={step[0]}>
          <div
            className={`step ${
              active >= index + 1 ? "step-reached" : ""
            } ${active === index + 1 ? "active-step" : ""}`}
          >
            <span>{step[0]}</span>
            <div>
              <strong>{step[1]}</strong>
              <small>{step[2]}</small>
            </div>
          </div>

          {index < steps.length - 1 && (
            <div className="step-line" />
          )}
        </div>
      ))}
    </div>
  );
}

function ScenarioPage({
  scenarios,
  selectedId,
  onChoose,
  onConfigure,
  setExecutionMode,
  navigate,
}) {
  const current = scenarios.find((item) => item.id === selectedId);

  return (
    <>
      <div className="welcome-row">
        <PageIntro
          eyebrow="YOUR NEGOTIATION WORKSPACE"
          title="Make every negotiation count."
          description="Choose a scenario, configure your AI agents, and discover better outcomes together."
        />

        <div className="session-card">
          <div className="session-icon">✧</div>
          <div>
            <span>YOUR WORKSPACE</span>
            <strong>Negotiation Studio</strong>
            <small>Ready to get started</small>
          </div>
        </div>
      </div>

      <section className="ai-hero">
        <div className="ai-hero-content">
          <span className="ai-hero-badge">
            <span className="hero-pulse" />
            INTELLIGENCE MEETS COLLABORATION
          </span>

          <h2>
            Better negotiations.
            <br />
            <span>Smarter decisions.</span>
          </h2>

          <p>
            Bring AI agents together, explore different perspectives,
            and discover smarter outcomes through intelligent
            negotiation.
          </p>

          <div className="ai-hero-features">
            <span>✦ AI-powered agents</span>
            <span>↗ Goal-driven decisions</span>
          </div>

          
          <button
            className="hero-cta"
            onClick={() => {
              if (selectedId) {
                onConfigure();
              }
            }}
            disabled={!selectedId}
            title={
              selectedId
                ? "Configure your agents"
                : "Please select a scenario first"
            }
          >
            Configure your agents <span>→</span>
          </button>

          {!selectedId && (
            <p className="selection-hint">
              Please select a negotiation scenario below to continue.
            </p>
          )}

        </div>
        <div className="ai-hero-art">
          <div className="hero-orbit orbit-one" />
          <div className="hero-orbit orbit-two" />

          <div className="hero-art-label">
            <span className="hero-art-dot" />
            Your AI team is ready
          </div>

          <img
            src="/images/hero-ai.png"
            alt="Professional collaborating with an AI robot"
          />

          <div className="hero-floating-card">
            <span className="floating-check">✓</span>
            <div>
              <strong>Smart collaboration</strong>
              <small>Better outcomes, together</small>
            </div>
          </div>
        </div>
      </section>
      
<div className="feature-content" style={{ marginTop: 30 }}>
  <h2>Choose Your Negotiation Mode</h2>
  <p>Select how you want the negotiation to happen.</p>

  <div
    style={{
      display: "grid",
      gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
      gap: 20,
      marginTop: 20,
    }}
  >
    <div className="feature-card">
      <h3>🤖 AI vs AI Simulation</h3>
      <p>Watch two AI agents negotiate automatically.</p>
      
      <button
        className="continue-button"
        onClick={() => {
        setExecutionMode("ai");
        if (selectedId) {
          onConfigure();
        } else {
          alert("Please select a negotiation scenario first.");
        }
      }}
      >
        Start AI vs AI
      </button>
    </div>

    <div className="feature-card">
      <h3>🤝 Human vs AI Practice</h3>
      <p>Negotiate directly with an AI agent.</p>
      <button
        className="continue-button"
        onClick={() => {
        setExecutionMode("human");
        if (selectedId) {
          onConfigure();
        } else {
          alert("Please select a negotiation scenario first.");
        }
      }}
      >
        Start Practice
      </button>
    </div>
  </div>
</div>


      <ProgressSteps active={1} />

      <div className="section-heading">
        <div>
          <h2>Choose your scenario</h2>
          <p>
            Every challenge has its own goals, constraints, and
            opportunities.
          </p>
        </div>
        <span className="scenario-count">03 SCENARIOS</span>
      </div>

      <div className="scenario-grid">
        {scenarios.map((item) => (
          <article
            key={item.id}
            className={`scenario-card ${item.color} ${
              selectedId === item.id ? "selected-card" : ""
            }`}
          >
            <div className="scenario-image">
              <img
                src={item.image}
                alt={item.title}
                loading="lazy"
              />

              <span className="scenario-image-icon">
                {item.icon}
              </span>

              {selectedId === item.id && (
                <span className="selected-badge">✓ Selected</span>
              )}
            </div>

            <div className="scenario-card-body">
              <span className="scenario-number">
                SCENARIO {item.number}
              </span>

              <h3>{item.title}</h3>
              <p className="scenario-description">
                {item.description}
              </p>

              <div className="card-divider" />

              <div className="detail-label">
                PARTICIPATING AGENTS
              </div>

              <div className="agent-list">
                {item.agents.map((agent, index) => (
                  <div className="agent-row" key={agent.id}>
                    <span className={`agent-dot agent-${index}`}>
                      {agent.name.charAt(0)}
                    </span>
                    <span>
                      {agent.name}
                      <small> · {agent.role}</small>
                    </span>
                  </div>
                ))}
              </div>

              <div className="goal-panel">
                <div className="detail-label">KEY OBJECTIVES</div>
                {item.agents.map((agent) => (
                  <div className="goal-row" key={agent.id}>
                    <span>✓</span>
                    {agent.goal}
                  </div>
                ))}
              </div>

              <button
                className="select-button"
                onClick={() => onChoose(item.id)}
              >
                {selectedId === item.id
                  ? "Selected scenario"
                  : "Select scenario"}
                <span>→</span>
              </button>
            </div>
          </article>
        ))}
      </div>

      
      <section className="selection-summary">
        <div className="summary-icon">
          {selectedId ? "✓" : "!"}
        </div>

        <div className="summary-text">
          <strong>
            {selectedId
              ? current.title
              : "No scenario selected"}
          </strong>
          <p>
            {selectedId
              ? "Your scenario is selected. Configure the participating agents to continue."
              : "Please select one of the three scenarios above before configuring agents."}
          </p>
        </div>

        <button
          className="continue-button"
          disabled={!selectedId}
          onClick={() => {
            if (selectedId) {
              onConfigure();
            }
          }}
        >
          Configure agents <span>→</span>
        </button>
      </section>


      <div className="feature-strip">
        <div>
          <span>✧</span>
          <strong>AI-powered agents</strong>
          <small>Intelligent negotiation</small>
        </div>
        <div>
          <span>◈</span>
          <strong>Custom personalities</strong>
          <small>Flexible strategies</small>
        </div>
        <div>
          <span>◎</span>
          <strong>Real-world scenarios</strong>
          <small>Practical challenges</small>
        </div>
        <div>
          <span>↗</span>
          <strong>Better decisions</strong>
          <small>Outcome-focused</small>
        </div>
      </div>
    </>
  );
}

function AgentPage({
  scenario,
  settings,
  onPersonalityChange,
  onBack,
  onContinue,
}) {
  return (
    <>
      <PageIntro
        eyebrow="STEP 02 · AGENT PERSONALIZATION"
        title="Configure your agents."
        description="Review each agent's role, objectives and constraints. Choose a personality for each participant."
      />

      <div className="agent-page-heading">
        <span className={`scenario-tag ${scenario.color}`}>
          {scenario.icon} {scenario.title}
        </span>
        <span className="scenario-count">
          {scenario.agents.length} AGENTS
        </span>
      </div>

      <ProgressSteps active={2} />

      <section className="agent-information" style={{ background: "#f6f5ff", borderRadius: 14, padding: "12px 18px", margin: "10px 0 18px" }}>
        <span className="detail-label">SCENARIO</span>
        <p style={{ margin: "4px 0" }}>{scenario.context}</p>
        <ul className="objective-list">
          {scenario.constraints.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </section>

      <div className="section-heading">
        <div>
          <h2>Meet your negotiation team</h2>
          <p>
            Each agent has an independent goal and negotiation style.
          </p>
        </div>
      </div>

      <div className="configured-agent-grid">
        {scenario.agents.map((agent, index) => (
          <article className="configured-agent-card" key={agent.id}>
            <div className="configured-agent-top">
              <div className={`configured-agent-avatar avatar-${index}`}>
                {agent.name.charAt(0)}
              </div>

              <div className="configured-agent-identity">
                <h3>{agent.name}</h3>
                <span>{agent.role}</span>
              </div>

              <span className="agent-status">Active</span>
            </div>

            <p className="agent-description">{agent.description}</p>

            <div className="agent-information">
              <span className="detail-label">PRIMARY GOAL</span>
              <p>{agent.goal}</p>
            </div>

            <div className="agent-information">
              <span className="detail-label">KEY CONSTRAINTS</span>
              <ul>
                {agent.constraints.map((constraint) => (
                  <li key={constraint}>{constraint}</li>
                ))}
              </ul>
            </div>
            <div className="agent-information">
              <span className="detail-label">OBJECTIVES</span>
              <ul className="objective-list">
                {agent.objectives.map((objective) => (
                  <li key={objective}>{objective}</li>
                ))}
              </ul>
            </div>
            {agent.walkAwayLimits?.length > 0 && (
              <div className="agent-information">
                <span className="detail-label">WALK-AWAY LIMITS</span>
                <ul className="objective-list limit-list">
                  {agent.walkAwayLimits.map((limit) => (
                    <li key={limit}>{limit}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="personality-section">
              <label htmlFor={`personality-${agent.id}`}>
                Negotiation personality
              </label>

              <select
                id={`personality-${agent.id}`}
                value={settings[agent.id]}
                onChange={(event) =>
                  onPersonalityChange(agent.id, event.target.value)
                }
              >
                {personalities.map((personality) => (
                  <option key={personality} value={personality}>
                    {personality}
                  </option>
                ))}
              </select>

              <p className="personality-help">
                {settings[agent.id] !== agent.defaultPersonality && (
                  <button type="button" className="back-button" style={{ marginRight: 8 }} onClick={() => onPersonalityChange(agent.id, agent.defaultPersonality)}>
                    Reset to {agent.defaultPersonality}
                  </button>
                )}
                {settings[agent.id] === "Aggressive" &&
                  "Assertive and firm, with a strong focus on achieving objectives."}
                {settings[agent.id] === "Collaborative" &&
                  "Seeks mutually beneficial solutions and shared value."}
                {settings[agent.id] === "Risk-Averse" &&
                  "Prioritizes predictable outcomes and minimizes risk."}
              </p>
            </div>
          </article>
        ))}
      </div>

      <section className="selection-summary">
        <div className="summary-icon">✓</div>
        <div className="summary-text">
          <strong>Agent configuration ready to review</strong>
          <p>Your choices are saved in the current browser session.</p>
        </div>
        <div className="agent-actions">
          <button className="back-button" onClick={onBack}>
            ← Back
          </button>
          <button className="continue-button" onClick={onContinue}>
            Review configuration →
          </button>
        </div>
      </section>
    </>
  );
}

function ReviewPage({ scenario, settings, mode, onModeChange, humanRole, onHumanRole, advanced, onAdvanced, onBack, onStart }) {
  const [errors, setErrors] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [starting, setStarting] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const practice = mode !== "ai";
  const roleId = humanRole || scenario.agents[0].id;

  const localProblems = scenario.agents.filter((agent) => !settings[agent.id]).map((agent) => `${agent.name} needs a personality.`);

  async function handleStart() {
    setErrors([]);
    setWarnings([]);
    if (localProblems.length) {
      setErrors(localProblems);
      return;
    }
    setStarting(true);
    try {
      const result = await onStart();
      if (!result.valid) setErrors(result.errors.map((item) => item.message));
      else setWarnings(result.warnings || []);
    } catch (error) {
      setErrors([error.message]);
    } finally {
      setStarting(false);
    }
  }

  function setField(name, value) {
    onAdvanced({ ...advanced, [name]: value });
  }

  return (
    <>
      <PageIntro
        eyebrow="STEP 03 · FINAL CHECK"
        title="Review your configuration."
        description="Confirm the scenario, agent goals, constraints and personalities. When everything looks right, start the negotiation."
      />

      <ProgressSteps active={3} />

      <section className="review-scenario-card">
        <span className={`scenario-tag ${scenario.color}`}>
          {scenario.icon} {scenario.title}
        </span>
        <p style={{ margin: "10px 0 4px" }}>{scenario.context}</p>
        <small>{scenario.constraints.join(" · ")}</small>

        <h2>Negotiation participants</h2>

        {scenario.agents.map((agent, index) => (
          <div className="review-agent-row" key={agent.id}>
            <div className={`configured-agent-avatar avatar-${index}`}>{agent.name.charAt(0)}</div>
            <div className="summary-text">
              <strong>
                {agent.name} — {agent.role}
              </strong>
              <p>{agent.goal}</p>
              <small>Objectives: {agent.objectives.join(" · ")}</small>
              <br />
              <small>Constraints: {agent.constraints.join(" · ")}</small>
              {agent.walkAwayLimits?.length > 0 && (
                <>
                  <br />
                  <small>Walk-away limits: {agent.walkAwayLimits.join(" · ")}</small>
                </>
              )}
            </div>
            <span className="personality-pill">{settings[agent.id]}</span>
          </div>
        ))}
      </section>

      <div className="setup-extra">
        <div className="feature-card">
          <h3>Negotiation mode</h3>
          <div className="setup-roles">
            <button type="button" className={`setup-role ${!practice ? "chosen" : ""}`} onClick={() => onModeChange("ai")}>
              <strong>🤖 AI vs AI simulation</strong>
              <small>Watch the agents negotiate live in the arena.</small>
            </button>
            <button type="button" className={`setup-role ${practice ? "chosen" : ""}`} onClick={() => onModeChange("human")}>
              <strong>🤝 Human vs AI practice</strong>
              <small>You negotiate against an AI agent.</small>
            </button>
          </div>
          {practice && (
            <>
              <p style={{ marginTop: 14, marginBottom: 4 }}><strong>Which role do you want to play?</strong></p>
              <div className="setup-roles">
                {scenario.agents.map((agent) => (
                  <button type="button" key={agent.id} className={`setup-role ${roleId === agent.id ? "chosen" : ""}`} onClick={() => onHumanRole(agent.id)}>
                    <strong>{agent.name}</strong>
                    <small>{agent.role} — the AI plays {scenario.agents.filter((a) => a.id !== agent.id).map((a) => a.name).join(", ")}</small>
                  </button>
                ))}
              </div>
              <small style={{ color: "#64708a" }}>The AI opponent's private limits stay hidden during the negotiation.</small>
            </>
          )}
        </div>

        <div className="feature-card">
          <button type="button" className="back-button" onClick={() => setShowAdvanced(!showAdvanced)}>
            {showAdvanced ? "▾" : "▸"} Advanced settings (rounds &amp; deadlock detection)
          </button>
          {showAdvanced && (
            <div className="setup-settings">
              <label>
                Maximum rounds
                <input type="number" min="2" max="30" value={advanced.maxRounds} onChange={(e) => setField("maxRounds", e.target.value)} />
                <small>Template default: {scenario.maxRounds}</small>
              </label>
              <label>
                Deadlock: rounds without change
                <input type="number" min="1" max="10" value={advanced.noChangeRounds} onChange={(e) => setField("noChangeRounds", e.target.value)} />
              </label>
              <label>
                Deadlock: repeated rejections
                <input type="number" min="2" max="10" value={advanced.repeatedRejections} onChange={(e) => setField("repeatedRejections", e.target.value)} />
              </label>
              <label>
                Deadlock: repeated positions
                <input type="number" min="1" max="10" value={advanced.positionRepeatLimit} onChange={(e) => setField("positionRepeatLimit", e.target.value)} />
              </label>
              <label style={{ gridColumn: "1 / -1", display: "flex", gap: 8, alignItems: "center" }}>
                <input type="checkbox" checked={advanced.resolutionEnabled} onChange={(e) => setField("resolutionEnabled", e.target.checked)} />
                Let the mediator try to resolve deadlocks automatically
              </label>
            </div>
          )}
        </div>
      </div>

      {errors.length > 0 && (
        <div className="setup-errors" role="alert">
          <strong>Please fix the following before starting:</strong>
          <ul>{errors.map((message) => <li key={message}>{message}</li>)}</ul>
        </div>
      )}
      {warnings.length > 0 && <div className="setup-warn">{warnings.join(" ")}</div>}

      <section className="selection-summary">
        <div className="summary-icon">✓</div>
        <div className="summary-text">
          <strong>Ready to negotiate</strong>
          <p>Your configuration is validated by the server and passed to the Orchestrator Agent.</p>
        </div>
        <div className="agent-actions">
          <button className="back-button" onClick={onBack}>
            ← Edit agents
          </button>
          <button className="continue-button" onClick={handleStart} disabled={starting}>
            {starting ? "Validating…" : "Start Negotiation →"}
          </button>
        </div>
      </section>
    </>
  );
}

export default App;

