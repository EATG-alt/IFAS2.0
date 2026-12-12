import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { knowledgeBase } from "./knowledge";
import type { DeviceHealth, FieldEvent } from "./types";
import { analyzePlantImage } from "./plantScan";

const demoEvents: FieldEvent[] = [
  {
    id: "demo-1",
    type: "Possible leaf stress",
    severity: "medium",
    crop: "North field · Row 08",
    message: "Visual symptom flagged for a closer field inspection.",
    timestamp: new Date(Date.now() - 1000 * 60 * 18).toISOString()
  },
  {
    id: "demo-2",
    type: "Scouting note",
    severity: "low",
    crop: "East field · Row 03",
    message: "Review this location and compare with neighbouring plants.",
    timestamp: new Date(Date.now() - 1000 * 60 * 95).toISOString()
  },
  {
    id: "demo-3",
    type: "Possible pest activity",
    severity: "high",
    crop: "South field · Row 11",
    message: "Possible feeding damage detected. Confirm symptoms in person.",
    timestamp: new Date(Date.now() - 1000 * 60 * 60 * 4).toISOString()
  }
];

const simulatedObservations: Omit<FieldEvent, "id" | "timestamp">[] = [
  {
    type: "Possible pest activity",
    severity: "high",
    crop: "North field · Row 08",
    message: "Rover simulation: possible leaf feeding marks flagged for a closer inspection."
  },
  {
    type: "Possible leaf stress",
    severity: "medium",
    crop: "East field · Row 03",
    message: "Rover simulation: possible leaf stress flagged. Confirm the symptoms in person."
  },
  {
    type: "Scouting observation",
    severity: "low",
    crop: "South field · Row 11",
    message: "Rover simulation: an observation was recorded for this location."
  }
];

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    leaf: <><path d="M20 4c-8 0-14 4-14 11a5 5 0 0 0 5 5c7 0 11-6 9-16Z"/><path d="M4 21c3-6 7-9 13-12"/></>,
    grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    camera: <><path d="M14 4h-4L8 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-4l-2-3Z"/><circle cx="12" cy="13" r="3"/></>,
    book: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/></>,
    signal: <><path d="M2 8.8a15 15 0 0 1 20 0"/><path d="M5 12a10 10 0 0 1 14 0"/><path d="M8.5 15.5a5 5 0 0 1 7 0"/><path d="M12 19h.01"/></>,
    alert: <><path d="m10.3 3.9-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3l-8-14a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></>,
    arrow: <><path d="M7 17 17 7"/><path d="M7 7h10v10"/></>,
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    wifi: <><path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><path d="M12 20h.01"/></>,
    refresh: <><path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2"/></>,
    pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></>,
    clock: <><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></>,
    close: <><path d="m18 6-12 12M6 6l12 12"/></>,
    drone: <><path d="m8 8 8 8M16 8l-8 8"/><path d="M5 5h4v4H5zM15 5h4v4h-4zM5 15h4v4H5zM15 15h4v4h-4z"/></>
  };
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name] ?? paths.leaf}</svg>;
}

function App() {
  const alertAudioContext = useRef<AudioContext | null>(null);
  const phoneCameraVideo = useRef<HTMLVideoElement | null>(null);
  const [gateway, setGateway] = useState(localStorage.getItem("ifas-gateway") ?? "http://192.168.4.1:8080");
  const [cameraUrl, setCameraUrl] = useState(localStorage.getItem("ifas-camera") ?? "http://192.168.4.20:8081/stream");
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectionMessage, setConnectionMessage] = useState("");
  const [health, setHealth] = useState<DeviceHealth | null>(null);
  const [events, setEvents] = useState<FieldEvent[]>(demoEvents);
  const [query, setQuery] = useState("");
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraMode, setCameraMode] = useState<"device" | "ip">("device");
  const [phoneCameraOn, setPhoneCameraOn] = useState(false);
  const [cameraMessage, setCameraMessage] = useState("");
  const [scanMessage, setScanMessage] = useState("");
  const [cameraExpanded, setCameraExpanded] = useState(false);
  const [selectedTab, setSelectedTab] = useState<"overview" | "camera" | "guide">("overview");
  const [now, setNow] = useState(() => new Date());
  const [roverSimulationRunning, setRoverSimulationRunning] = useState(false);
  const [alertSoundEnabled, setAlertSoundEnabled] = useState(true);
  const [simulationMessage, setSimulationMessage] = useState("Demo only · no rover data is being generated.");
  const [audioMessage, setAudioMessage] = useState("");

  const articles = useMemo(() => {
    const term = query.trim().toLowerCase();
    return knowledgeBase.filter((article) => !term || `${article.title} ${article.category} ${article.summary} ${article.advice}`.toLowerCase().includes(term));
  }, [query]);
  const highPriority = events.filter((event) => event.severity === "high").length;

  useEffect(() => {
    if (!phoneCameraOn || selectedTab === "guide") return;
    let active = true;
    let stream: MediaStream | null = null;

    async function openPhoneCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraMessage("Camera access requires HTTPS or localhost and a supported browser.");
        setPhoneCameraOn(false);
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false
        });
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const video = phoneCameraVideo.current;
        if (!video) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        video.srcObject = stream;
        await video.play();
        setCameraMessage("Camera is on. Center one leaf before scanning.");
      } catch (error) {
        setPhoneCameraOn(false);
        setCameraMessage(error instanceof DOMException && error.name === "NotAllowedError"
          ? "Camera permission was denied. Allow camera access in your browser or Android settings."
          : error instanceof Error ? `Could not open camera: ${error.message}` : "Could not open the camera.");
      }
    }

    void openPhoneCamera();
    return () => {
      active = false;
      stream?.getTracks().forEach((track) => track.stop());
      if (phoneCameraVideo.current) phoneCameraVideo.current.srcObject = null;
    };
  }, [phoneCameraOn, selectedTab]);

  async function prepareAlertAudio() {
    if (typeof window.AudioContext === "undefined") {
      setAudioMessage("This browser does not support alert audio.");
      return null;
    }
    const context = alertAudioContext.current ?? new window.AudioContext();
    alertAudioContext.current = context;
    if (context.state === "suspended") {
      try {
        await context.resume();
      } catch {
        setAudioMessage("Allow sound in your browser, then try the sound test again.");
        return null;
      }
    }
    setAudioMessage("Phone alert sound is ready while IFAS is open.");
    return context;
  }

  async function playAlertSound() {
    if (!alertSoundEnabled) return;
    const context = await prepareAlertAudio();
    if (!context) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime;
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(880, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.16, start + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
    gain.gain.setValueAtTime(0.0001, start + 0.32);
    gain.gain.exponentialRampToValueAtTime(0.16, start + 0.345);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.58);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.6);
  }

  async function publishFieldEvent(event: FieldEvent): Promise<"local" | "qnx" | "failed"> {
    if (!connected) {
      setEvents((currentEvents) => [event, ...currentEvents].slice(0, 4));
      setNow(new Date());
      return "local";
    }

    try {
      const response = await fetch(`${gateway}/api/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(event),
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) throw new Error(`QNX service returned HTTP ${response.status}`);
      const eventsResponse = await fetch(`${gateway}/api/events`, { signal: AbortSignal.timeout(5000) });
      if (!eventsResponse.ok) throw new Error(`Could not load QNX events (HTTP ${eventsResponse.status})`);
      const deviceEvents = (await eventsResponse.json()) as FieldEvent[];
      if (!Array.isArray(deviceEvents)) throw new Error("The QNX service returned an invalid events response.");
      setEvents(deviceEvents);
      setHealth((currentHealth) => currentHealth ? { ...currentHealth, eventCount: deviceEvents.length } : currentHealth);
      setNow(new Date());
      return "qnx";
    } catch (error) {
      setConnectionMessage(error instanceof Error ? error.message : "Could not send the event to QNX.");
      return "failed";
    }
  }

  async function emitSimulatedObservation() {
    const sample = simulatedObservations[Math.floor(Math.random() * simulatedObservations.length)];
    const event: FieldEvent = {
      ...sample,
      id: `sim-${Date.now()}`,
      timestamp: new Date().toISOString()
    };
    void playAlertSound();

    const destination = await publishFieldEvent(event);
    setSimulationMessage(destination === "local"
      ? "Local demo alert · not from a real rover or QNX service."
      : destination === "qnx"
        ? "Simulated observation sent through the connected QNX service."
        : "Simulation could not reach QNX. Check the service connection.");
  }

  useEffect(() => {
    if (!roverSimulationRunning) return;
    const interval = window.setInterval(() => {
      void emitSimulatedObservation();
    }, 15000);
    return () => window.clearInterval(interval);
  }, [roverSimulationRunning, connected, gateway, alertSoundEnabled]);

  async function toggleRoverSimulation() {
    if (roverSimulationRunning) {
      setRoverSimulationRunning(false);
      setSimulationMessage("Rover simulation stopped.");
      return;
    }
    if (alertSoundEnabled) await prepareAlertAudio();
    setRoverSimulationRunning(true);
    void emitSimulatedObservation();
  }

  async function connectDevice(event?: FormEvent) {
    event?.preventDefault();
    const normalized = gateway.trim().replace(/\/+$/, "");
    if (!normalized) {
      setConnectionMessage("Enter the QNX service address on your local network.");
      return;
    }
    setConnecting(true);
    setConnectionMessage("");
    try {
      const response = await fetch(`${normalized}/api/health`, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error(`Service returned HTTP ${response.status}`);
      const status = (await response.json()) as DeviceHealth;
      if (status.status !== "online") throw new Error("The address did not return an IFAS service.");
      const eventsResponse = await fetch(`${normalized}/api/events`, { signal: AbortSignal.timeout(5000) });
      if (!eventsResponse.ok) throw new Error(`Could not load events (HTTP ${eventsResponse.status})`);
      const deviceEvents = (await eventsResponse.json()) as FieldEvent[];
      if (!Array.isArray(deviceEvents)) throw new Error("The service returned an invalid events response.");
      setGateway(normalized);
      localStorage.setItem("ifas-gateway", normalized);
      setHealth(status);
      setEvents(deviceEvents);
      setConnected(true);
      setNow(new Date());
      setConnectionMessage("Connected to the local QNX event service.");
    } catch (error) {
      setConnected(false);
      setHealth(null);
      setConnectionMessage(error instanceof Error ? `${error.message}. Check the address and local Wi-Fi.` : "Could not connect to the local device.");
    } finally {
      setConnecting(false);
    }
  }

  async function refreshEvents() {
    if (!connected) return;
    try {
      const response = await fetch(`${gateway}/api/events`, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error(`Could not refresh events (HTTP ${response.status})`);
      const data = (await response.json()) as FieldEvent[];
      if (!Array.isArray(data)) throw new Error("The service returned an invalid events response.");
      setEvents(data);
      setNow(new Date());
      setConnectionMessage("");
    } catch (error) {
      setConnectionMessage(error instanceof Error ? error.message : "Could not refresh events.");
    }
  }

  function saveCamera(event: FormEvent) {
    event.preventDefault();
    const normalized = cameraUrl.trim();
    setCameraUrl(normalized);
    localStorage.setItem("ifas-camera", normalized);
    setCameraReady(false);
  }

  async function scanPhoneCamera() {
    const video = phoneCameraVideo.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setScanMessage("Start the camera and center a leaf before scanning.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      setScanMessage("This browser could not prepare the image for scanning.");
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const result = analyzePlantImage(context.getImageData(0, 0, canvas.width, canvas.height));

    if (result.status === "not-enough-leaf-color") {
      setScanMessage("No clear leaf-like area found. Center a leaf and try again in steady light.");
      return;
    }
    if (result.status === "no-strong-discoloration") {
      setScanMessage(`No strong yellow/brown color flag in this scan (${result.discolorationPercent}%). This does not rule out a plant problem.`);
      return;
    }

    const event: FieldEvent = {
      id: `scan-${Date.now()}`,
      type: "Possible leaf discoloration",
      severity: "medium",
      crop: "Camera scan · location not set",
      message: `A simple color check flagged ${result.discolorationPercent}% yellow/brown pixels near the image center. This is not a diagnosis.`,
      timestamp: new Date().toISOString()
    };
    void playAlertSound();
    const destination = await publishFieldEvent(event);
    setScanMessage(destination === "failed"
      ? `Possible discoloration flagged (${result.discolorationPercent}%), but the event could not be sent to QNX.`
      : `Possible discoloration flagged (${result.discolorationPercent}%). ${destination === "local" ? "Demo alert added on this device." : "Event sent to QNX."} Check the plant in person.`);
  }

  const formatTime = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Time unavailable" : date.toLocaleString([], { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" });
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="IFAS home">
          <span className="brand-mark"><img src="icons/ifas-mark.png" alt="" /></span>
          <span className="brand-name">IFAS<span>.</span></span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          <button className={`nav-link ${selectedTab === "overview" ? "active" : ""}`} onClick={() => setSelectedTab("overview")}><Icon name="grid" /> Overview</button>
          <button className={`nav-link ${selectedTab === "camera" ? "active" : ""}`} onClick={() => { setSelectedTab("camera"); setCameraExpanded(true); }}><Icon name="camera" /> Live camera</button>
          <button className={`nav-link ${selectedTab === "guide" ? "active" : ""}`} onClick={() => setSelectedTab("guide")}><Icon name="book" /> Field guide</button>
        </nav>
        <div className="sidebar-bottom">
          <div className="offline-card">
            <span className="offline-icon"><Icon name="wifi" size={17} /></span>
            <div><strong>Works offline</strong><p>Field guide is on this device</p></div>
            <span className="status-dot" aria-label="Offline-ready" />
          </div>
          <div className="profile">
            <div className="avatar">FG</div>
            <div><strong>Field grower</strong><span>Local workspace</span></div>
            <span className="profile-more" aria-hidden="true">···</span>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> <strong>{selectedTab === "overview" ? "Overview" : selectedTab === "camera" ? "Live camera" : "Field guide"}</strong></div>
          <div className="topbar-right">
            <span className={`network-pill ${connected ? "online" : ""}`}><span className="tiny-dot" />{connected ? "Device connected" : "Local mode"}</span>
            <button className="mobile-menu" aria-label="Open overview" onClick={() => setSelectedTab("overview")}><Icon name="grid" /></button>
          </div>
        </header>

        <section className="page">
          <div className="page-heading">
            <div>
              <p className="eyebrow"><span className="eyebrow-line" /> YOUR FIELD AT A GLANCE</p>
              <h1>{selectedTab === "guide" ? "Field guide" : selectedTab === "camera" ? "Field camera" : "Good morning, grower"}<span className="heading-period">.</span></h1>
              <p className="page-subtitle">{selectedTab === "guide" ? "Practical crop notes, ready when your connection isn't." : selectedTab === "camera" ? "Connect to a camera that's reachable on your rover's Wi-Fi." : "A clearer view of your crops starts right here."}</p>
            </div>
            <div className="date-display"><span className="date-icon"><Icon name="clock" size={17} /></span><span>{now.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}</span></div>
          </div>

          <section className="connect-card" aria-labelledby="connect-title">
            <div className="connect-copy">
              <div className="connect-icon"><Icon name="drone" size={22} /></div>
              <div><h2 id="connect-title">Your equipment, connected</h2><p>Join your rover's Wi-Fi, then connect to its local QNX service.</p></div>
            </div>
            <form className="connect-form" onSubmit={connectDevice}>
              <label className="sr-only" htmlFor="gateway-address">QNX service address</label>
              <span className="input-prefix">http://</span>
              <input id="gateway-address" value={gateway.replace(/^https?:\/\//, "")} onChange={(event) => setGateway(`http://${event.target.value}`)} onFocus={(event) => { if (!event.currentTarget.value) setGateway(""); }} placeholder="192.168.4.1:8080" autoComplete="url" />
              <button type="submit" className="connect-button" disabled={connecting}>{connecting ? "Connecting…" : connected ? "Reconnect" : "Connect"} <Icon name="arrow" size={16} /></button>
            </form>
            <div className={`connection-feedback ${connected ? "success" : ""}`} role="status" aria-live="polite">
              <span className="connection-indicator" />
              {connectionMessage || (connected ? `${health?.service ?? "IFAS service"} · ${health?.eventCount ?? events.length} field events` : "Not connected · Showing sample data")}
              {connected && <button className="text-button" onClick={refreshEvents} type="button" aria-label="Refresh field events"><Icon name="refresh" size={15} /> Refresh</button>}
            </div>
          </section>

          {selectedTab !== "guide" && (
            <section className="simulator-card" aria-labelledby="simulator-title">
              <div className="simulator-info">
                <span className="simulator-icon"><Icon name="drone" size={21} /></span>
                <div>
                  <div className="simulator-kicker"><span className={`simulator-dot ${roverSimulationRunning ? "running" : ""}`} /> ROVER SIMULATOR · TEST MODE</div>
                  <h2 id="simulator-title">Try a field alert without a rover</h2>
                  <p>Creates a fictional observation now and every 15 seconds while the simulation runs.</p>
                </div>
              </div>
              <div className="simulator-controls">
                <button className="simulator-start" onClick={() => void toggleRoverSimulation()} aria-pressed={roverSimulationRunning}>
                  <Icon name={roverSimulationRunning ? "close" : "drone"} size={15} />
                  {roverSimulationRunning ? "Stop simulation" : "Start patrol"}
                </button>
                <button className="simulator-sound" onClick={() => void playAlertSound()} disabled={!alertSoundEnabled} type="button">
                  Test sound
                </button>
                <button
                  className={`sound-toggle ${alertSoundEnabled ? "enabled" : ""}`}
                  onClick={() => {
                    setAlertSoundEnabled((enabled) => !enabled);
                    setAudioMessage(alertSoundEnabled ? "Phone alert sound muted." : "Phone alert sound enabled.");
                  }}
                  aria-pressed={alertSoundEnabled}
                  type="button"
                >
                  Sound {alertSoundEnabled ? "on" : "off"}
                </button>
              </div>
              <div className="simulator-feedback" role="status" aria-live="polite">
                <span>{simulationMessage}</span>
                {audioMessage && <span className="audio-feedback">{audioMessage}</span>}
              </div>
            </section>
          )}

          {selectedTab === "guide" ? (
            <section className="guide-page">
              <div className="section-heading guide-heading"><div><p className="eyebrow">LOCAL KNOWLEDGE</p><h2>Field notes <span>for the moments that matter.</span></h2></div><div className="search-field"><Icon name="search" size={17} /><label className="sr-only" htmlFor="guide-search">Search field guide</label><input id="guide-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search the guide" /></div></div>
              <div className="knowledge-grid">
                {articles.map((article) => <article className="knowledge-card" key={article.title}><span className="knowledge-category">{article.category}</span><h3>{article.title}</h3><p>{article.summary}</p><div className="advice"><strong>What to do</strong><p>{article.advice}</p></div></article>)}
                {articles.length === 0 && <p className="empty-state">No local notes match “{query}”. Try a crop symptom or topic.</p>}
              </div>
              <p className="disclaimer">General scouting information only. Confirm diagnoses with a qualified local agronomist and follow local regulations.</p>
            </section>
          ) : (
            <>
              {selectedTab === "camera" && (
                <section className="camera-address-card" aria-label="Choose camera source">
                  <div><h2>Choose a camera</h2><p>Use this device's camera now, or connect an IP camera on the rover network.</p></div>
                  <div className="camera-source-switch">
                    <button className={cameraMode === "device" ? "selected" : ""} onClick={() => { setCameraMode("device"); setCameraReady(false); }} type="button" aria-pressed={cameraMode === "device"}>Phone / webcam</button>
                    <button className={cameraMode === "ip" ? "selected" : ""} onClick={() => { setCameraMode("ip"); setPhoneCameraOn(false); }} type="button" aria-pressed={cameraMode === "ip"}>IP camera</button>
                  </div>
                  {cameraMode === "ip" && <form onSubmit={(event) => { saveCamera(event); setCameraReady(true); }}><label className="sr-only" htmlFor="camera-address">Camera stream URL</label><input id="camera-address" type="url" value={cameraUrl} onChange={(event) => setCameraUrl(event.target.value)} placeholder="http://192.168.4.20:8081/stream" /><button className="small-dark-button" type="submit">Use camera</button></form>}
                </section>
              )}
              <div className="metrics-grid">
                <article className="metric-card"><div className="metric-top"><span className="metric-icon green"><Icon name="leaf" /></span><span className="metric-label">FIELD STATUS</span><span className="metric-kicker">{connected ? "CONNECTED" : "LOCAL DEMO"}</span></div><div className="metric-value">{connected ? "Monitoring" : "Ready to connect"}</div><div className="metric-foot"><span className="metric-foot-dot" />{connected ? "QNX event service is reachable" : "Connect to your rover to load field events"}</div></article>
                <article className="metric-card"><div className="metric-top"><span className="metric-icon amber"><Icon name="alert" /></span><span className="metric-label">NEEDS A CLOSER LOOK</span><span className="metric-kicker">FIELD EVENTS</span></div><div className="metric-value">{highPriority.toString().padStart(2, "0")} <span className="metric-unit">priority</span></div><div className="metric-foot">{connected ? `${events.length} event${events.length === 1 ? "" : "s"} from your device` : "Sample events · connect to see your own"}</div></article>
                <article className="metric-card"><div className="metric-top"><span className="metric-icon blue"><Icon name="signal" /></span><span className="metric-label">CONNECTION</span><span className="metric-kicker">LOCAL NETWORK</span></div><div className="metric-value">{connected ? "Online" : "Offline-ready"}</div><div className="metric-foot">{connected ? `Service v${health?.version ?? "—"} · refreshed just now` : "Your field guide is available without internet"}</div></article>
              </div>

              <div className="content-grid">
                <section className={`panel camera-panel ${cameraExpanded ? "camera-expanded" : ""}`} aria-labelledby="camera-title">
                  <div className="panel-heading"><div><div className="panel-overline"><span className={`live-dot ${cameraReady || phoneCameraOn ? "is-live" : ""}`} /> CAMERA FEED</div><h2 id="camera-title">Field view <span className="muted-title">/ live</span></h2></div><button className="icon-button" onClick={() => setCameraExpanded(!cameraExpanded)} aria-label={cameraExpanded ? "Collapse camera feed" : "Expand camera feed"}><Icon name={cameraExpanded ? "close" : "arrow"} size={17} /></button></div>
                  <div className="camera-screen">
                    {cameraMode === "device" && phoneCameraOn
                      ? <video ref={phoneCameraVideo} autoPlay muted playsInline aria-label="Live phone or computer camera" />
                      : cameraMode === "ip" && cameraReady
                        ? <img src={cameraUrl} alt="Live field camera stream" onError={() => { setCameraReady(false); setConnectionMessage("Camera stream could not be loaded. Check its URL and local network access."); }} />
                        : <div className="camera-empty"><div className="camera-crosshair"><Icon name="camera" size={23} /></div><p className="camera-empty-title">{cameraMode === "device" ? "Use this device's camera." : "Your field, in view."}</p><p>{cameraMode === "device" ? "Start the phone camera or computer webcam to scan a centered leaf." : "Connect to the rover's local network and add a compatible camera stream."}</p><button className="camera-action" onClick={() => { if (cameraMode === "device") setPhoneCameraOn(true); else { setSelectedTab("camera"); setCameraExpanded(true); } }}><Icon name="camera" size={15} /> {cameraMode === "device" ? "Start camera" : "Set up IP camera"}</button></div>}
                    <div className="camera-overlay"><span><span className="camera-status-dot" />{cameraReady || phoneCameraOn ? "CAMERA CONNECTED" : "AWAITING CAMERA"}</span><span>LOCAL FEED</span></div>
                  </div>
                  {cameraMode === "device" ? (
                    <div className="camera-device-actions">
                      <button className="small-dark-button" onClick={() => { setPhoneCameraOn((active) => !active); setCameraMessage(""); }} type="button">{phoneCameraOn ? "Stop camera" : "Start phone / webcam"}</button>
                      <button className="scan-button" onClick={() => void scanPhoneCamera()} disabled={!phoneCameraOn} type="button"><Icon name="leaf" size={14} /> Scan plant colours</button>
                    </div>
                  ) : (
                    <form className="camera-inline-form" onSubmit={(event) => { saveCamera(event); setCameraReady(true); }}><label className="sr-only" htmlFor="quick-camera">Camera stream URL</label><input id="quick-camera" type="url" value={cameraUrl} onChange={(event) => setCameraUrl(event.target.value)} placeholder="Camera stream URL" /><button type="submit" aria-label="Connect camera"><Icon name="arrow" size={16} /></button></form>
                  )}
                  {cameraMessage && <p className="camera-message" role="status">{cameraMessage}</p>}
                  {scanMessage && <p className="scan-message" role="status" aria-live="polite">{scanMessage}</p>}
                  <p className="camera-note">{cameraMode === "device" ? "The scan checks image colours only. It does not identify a disease or pest." : "The IP camera must be reachable over the rover's Wi-Fi and expose a browser-compatible stream."}</p>
                </section>

                <section className="panel events-panel" aria-labelledby="events-title">
                  <div className="panel-heading"><div><div className="panel-overline">FIELD ACTIVITY</div><h2 id="events-title">Recent observations</h2></div><span className="event-count">{events.length.toString().padStart(2, "0")}</span></div>
                  <div className="event-list">
                    {events.slice(0, 4).map((event) => <article className="event-item" key={event.id}><span className={`severity-mark ${event.severity}`} aria-label={`${event.severity} priority`}><Icon name={event.severity === "high" ? "alert" : "leaf"} size={16} /></span><div className="event-content"><div className="event-title-row"><h3>{event.type}</h3><span className={`severity-label ${event.severity}`}>{event.severity}</span></div><p>{event.message}</p><div className="event-meta"><span><Icon name="pin" size={13} />{event.crop}</span><span><Icon name="clock" size={13} />{formatTime(event.timestamp)}</span></div></div></article>)}
                    {events.length === 0 && <div className="empty-events"><Icon name="leaf" size={22} /><p>No events from the device yet.</p><span>New rover observations will appear here.</span></div>}
                  </div>
                  <div className="events-footer"><span>{connected ? "Synced from local QNX service" : "Illustrative sample observations"}</span><button onClick={refreshEvents} disabled={!connected} title={connected ? "Refresh observations" : "Connect a device to refresh"}><Icon name="refresh" size={14} /> Refresh</button></div>
                </section>
              </div>
              <section className="guide-strip">
                <div className="guide-strip-icon"><Icon name="book" size={20} /></div><div className="guide-strip-copy"><span>ALWAYS AT HAND</span><h2>Good decisions start with good observations.</h2><p>Your field guide stays on this device, even when the signal doesn't.</p></div><button className="guide-link" onClick={() => setSelectedTab("guide")}>Explore field guide <Icon name="arrow" size={16} /></button>
                <div className="guide-leaf-art" aria-hidden="true"><Icon name="leaf" size={92} /></div>
              </section>
              <p className="disclaimer dashboard-disclaimer">Visual alerts indicate possible symptoms only; they are not confirmed diagnoses. IFAS does not make treatment decisions.</p>
            </>
          )}
          <footer className="page-footer"><span>IFAS <span className="footer-dot">·</span> Field monitoring, made practical.</span><span>Designed for the field, connected locally.</span></footer>
        </section>
      </main>
    </div>
  );
}

export default App;
