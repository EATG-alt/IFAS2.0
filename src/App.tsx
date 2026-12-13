import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { knowledgeBase } from "./knowledge";
import type { CropRecord, DeviceHealth, EventSeverity, FieldEvent, ObservationStatus, PestScenario } from "./types";
import { analyzePlantImage } from "./plantScan";
import type { PlantScanResult } from "./plantScan";
import { monitoredCrops, pestScenarios, readObservationHistory, writeObservationHistory } from "./monitoringData";

const simulatedObservations: Omit<FieldEvent, "id" | "timestamp">[] = [
  {
    type: "Possible pest activity",
    severity: "high",
    crop: "North field · Row 08",
    cropId: "maize",
    message: "Rover simulation: possible leaf feeding marks flagged for a closer inspection."
  },
  {
    type: "Possible leaf stress",
    severity: "medium",
    crop: "East field · Row 03",
    cropId: "tomato",
    message: "Rover simulation: possible leaf stress flagged. Confirm the symptoms in person."
  },
  {
    type: "Scouting observation",
    severity: "low",
    crop: "South field · Row 11",
    cropId: "cassava",
    message: "Rover simulation: an observation was recorded for this location."
  }
];

const symptomGuidance = {
  "yellowing leaves": {
    possibleCauses: "Water stress, nutrient issues, natural leaf aging, or lighting differences are all possible; this image cannot distinguish them.",
    recommendation: "Compare several plants, check soil moisture, and record the affected leaves before deciding on next steps."
  },
  "brown spots": {
    possibleCauses: "Environmental stress, physical damage, or biological causes may look similar in a color scan.",
    recommendation: "Inspect both sides of several leaves and seek local agronomy advice before any treatment."
  },
  "possible leaf damage or shadow": {
    possibleCauses: "Dark areas can be shadows, image contrast, or damaged tissue; the color heuristic cannot tell which.",
    recommendation: "Retake the image in even light and inspect the leaf and nearby plants in person."
  }
} as const;

function prepareImage(source: CanvasImageSource, width: number, height: number): { preview: string; imageData: ImageData } {
  const maxDimension = 960;
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser could not prepare the image for analysis.");
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return {
    preview: canvas.toDataURL("image/jpeg", 0.86),
    imageData: context.getImageData(0, 0, canvas.width, canvas.height)
  };
}

function makeEventId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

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
  const imageInput = useRef<HTMLInputElement | null>(null);
  const capturedImage = useRef<ImageData | null>(null);
  const toastTimeout = useRef<number | null>(null);
  const [initialHistory] = useState(readObservationHistory);
  const [gateway, setGateway] = useState(localStorage.getItem("ifas-gateway") ?? "http://192.168.4.1:8080");
  const [cameraUrl, setCameraUrl] = useState(localStorage.getItem("ifas-camera") ?? "http://192.168.4.20:8081/stream");
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectionMessage, setConnectionMessage] = useState("");
  const [health, setHealth] = useState<DeviceHealth | null>(null);
  const [events, setEvents] = useState<FieldEvent[]>(initialHistory.events);
  const [historyStorageMessage, setHistoryStorageMessage] = useState(initialHistory.warning ?? "");
  const [query, setQuery] = useState("");
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraMode, setCameraMode] = useState<"device" | "ip">("device");
  const [phoneCameraOn, setPhoneCameraOn] = useState(false);
  const [cameraMessage, setCameraMessage] = useState("");
  const [scanMessage, setScanMessage] = useState("");
  const [imagePreview, setImagePreview] = useState("");
  const [analysisResult, setAnalysisResult] = useState<PlantScanResult | null>(null);
  const [cameraExpanded, setCameraExpanded] = useState(false);
  const [selectedTab, setSelectedTab] = useState<"overview" | "camera" | "guide" | "crops" | "pests" | "history">("overview");
  const [selectedCropId, setSelectedCropId] = useState(monitoredCrops[0].id);
  const [pestCropSelections, setPestCropSelections] = useState<Record<string, string>>(() =>
    Object.fromEntries(pestScenarios.map((scenario) => [scenario.name, scenario.cropIds[0] ?? ""]))
  );
  const [historyFilter, setHistoryFilter] = useState<"all" | ObservationStatus>("all");
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission
  );
  const [notificationMessage, setNotificationMessage] = useState("");
  const [alertToast, setAlertToast] = useState<FieldEvent | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [roverSimulationRunning, setRoverSimulationRunning] = useState(false);
  const [alertSoundEnabled, setAlertSoundEnabled] = useState(true);
  const [simulationMessage, setSimulationMessage] = useState("Demo only · no rover data is being generated.");
  const [audioMessage, setAudioMessage] = useState("");

  const articles = useMemo(() => {
    const term = query.trim().toLowerCase();
    return knowledgeBase.filter((article) => !term || `${article.title} ${article.category} ${article.summary} ${article.advice}`.toLowerCase().includes(term));
  }, [query]);
  const recentEvents = useMemo(
    () => [...events].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)),
    [events]
  );
  const activeAlerts = recentEvents.filter((event) => (event.status ?? "active") === "active" && event.category !== "routine").length;
  const pestDetections = recentEvents.filter((event) => event.category === "pest").length;
  const healthyCrops = monitoredCrops.filter((crop) =>
    crop.baselineHealth === "healthy" &&
    !recentEvents.some((event) => event.cropId === crop.id && (event.status ?? "active") === "active" && event.category !== "routine")
  ).length;

  useEffect(() => {
    const warning = writeObservationHistory(events);
    if (warning) setHistoryStorageMessage(warning);
  }, [events]);

  useEffect(() => () => {
    if (toastTimeout.current !== null) window.clearTimeout(toastTimeout.current);
  }, []);

  useEffect(() => {
    if (!phoneCameraOn || (selectedTab !== "overview" && selectedTab !== "camera")) return;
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

  function showEventNotification(event: FieldEvent) {
    setAlertToast(event);
    if (toastTimeout.current !== null) window.clearTimeout(toastTimeout.current);
    toastTimeout.current = window.setTimeout(() => setAlertToast(null), 7000);
    if (notificationPermission === "granted" && typeof Notification !== "undefined") {
      try {
        new Notification(event.type, { body: event.message });
      } catch {
        setNotificationMessage("The browser could not display a system notification; the in-app alert is still available.");
      }
    }
  }

  function registerLocalEvent(event: FieldEvent) {
    setEvents((currentEvents) => [event, ...currentEvents].slice(0, 200));
    setNow(new Date());
    if ((event.status ?? "active") === "active") showEventNotification(event);
  }

  function mergeQnxEvents(deviceEvents: FieldEvent[]) {
    setEvents((currentEvents) => {
      const previousQnxStatus = new Map(
        currentEvents.filter((event) => event.source === "qnx").map((event) => [event.id, event.status])
      );
      const normalized = deviceEvents.map((event) => ({
        ...event,
        status: event.status ?? previousQnxStatus.get(event.id) ?? "active",
        category: event.category ?? "rover",
        source: "qnx" as const
      }));
      return [
        ...currentEvents.filter((event) => event.source !== "qnx"),
        ...normalized
      ].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, 200);
    });
  }

  function resolveEvent(eventId: string) {
    setEvents((currentEvents) => currentEvents.map((event) =>
      event.id === eventId ? { ...event, status: "resolved" } : event
    ));
  }

  async function enableBrowserNotifications() {
    if (typeof Notification === "undefined") {
      setNotificationPermission("unsupported");
      setNotificationMessage("This browser does not support system notifications. In-app alerts still work.");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
      setNotificationMessage(permission === "granted"
        ? "System notifications are enabled while this app is open."
        : "System notifications were not enabled. In-app alerts still work.");
    } catch (error) {
      setNotificationMessage(error instanceof Error
        ? `Could not request notification permission: ${error.message}`
        : "Could not request notification permission.");
    }
  }

  function cropHealthStatus(crop: CropRecord): string {
    const hasActiveAlert = events.some((event) =>
      event.cropId === crop.id &&
      (event.status ?? "active") === "active" &&
      event.category !== "routine"
    );
    if (hasActiveAlert) return "Needs inspection";
    return crop.baselineHealth === "healthy" ? "Healthy" : "Monitor";
  }

  function navigateTo(tab: typeof selectedTab) {
    if (tab !== "overview" && tab !== "camera") setPhoneCameraOn(false);
    setSelectedTab(tab);
  }

  async function emitSimulatedObservation() {
    const sample = simulatedObservations[Math.floor(Math.random() * simulatedObservations.length)];
    const event: FieldEvent = {
      ...sample,
      id: makeEventId("rover-demo"),
      timestamp: new Date().toISOString(),
      status: "active",
      category: "rover",
      source: "rover-demo"
    };
    void playAlertSound();
    registerLocalEvent(event);
    setSimulationMessage("Local simulation alert · no physical rover or QNX event was generated.");
  }

  useEffect(() => {
    if (!roverSimulationRunning) return;
    const interval = window.setInterval(() => {
      void emitSimulatedObservation();
    }, 15000);
    return () => window.clearInterval(interval);
  }, [roverSimulationRunning, alertSoundEnabled, notificationPermission]);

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
      mergeQnxEvents(deviceEvents);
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
      mergeQnxEvents(data);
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

  function captureCameraImage() {
    const video = phoneCameraVideo.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setScanMessage("Start the camera and wait for the live preview before capturing.");
      return;
    }
    try {
      const prepared = prepareImage(video, video.videoWidth, video.videoHeight);
      capturedImage.current = prepared.imageData;
      setImagePreview(prepared.preview);
      setAnalysisResult(null);
      setScanMessage("Image captured locally. Select Analyze image to run the color-only demo check.");
    } catch (error) {
      setScanMessage(error instanceof Error ? error.message : "Could not capture an image from the camera.");
    }
  }

  function handleImageUpload(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setScanMessage("Choose an image file to analyze.");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setScanMessage("Choose an image smaller than 12 MB for reliable processing on a phone.");
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      try {
        const prepared = prepareImage(image, image.naturalWidth, image.naturalHeight);
        capturedImage.current = prepared.imageData;
        setImagePreview(prepared.preview);
        setAnalysisResult(null);
        setScanMessage("Image loaded locally. Select Analyze image to run the color-only demo check.");
      } catch (error) {
        setScanMessage(error instanceof Error ? error.message : "Could not prepare the uploaded image.");
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setScanMessage("The selected image could not be opened.");
    };
    image.src = objectUrl;
  }

  function analyzeCapturedImage() {
    const imageData = capturedImage.current;
    if (!imageData) {
      setScanMessage("Capture or upload a plant image first.");
      return;
    }
    const result = analyzePlantImage(imageData);
    setAnalysisResult(result);
    const crop = monitoredCrops.find((item) => item.id === selectedCropId) ?? monitoredCrops[0];
    const hasSymptoms = result.symptoms.length > 0;
    const symptomText = result.symptoms.length > 0 ? result.symptoms.join(", ") : "";
    const message = result.status === "not-enough-leaf-color"
      ? "Not enough leaf-like color was available to assess this image. This is not evidence that the crop is healthy."
      : hasSymptoms
        ? `Color-only demo flag: possible ${symptomText}. No cause or diagnosis is confirmed.`
        : `No strong color symptom was flagged by this simple scan. This does not rule out a plant problem.`;
    const event: FieldEvent = {
      id: makeEventId("camera-demo"),
      type: hasSymptoms ? "Possible visual plant symptom" : "Camera image observation",
      severity: hasSymptoms ? "medium" : "low",
      crop: `${crop.name} · ${crop.fieldZone}`,
      cropId: crop.id,
      message: `${message} Camera Demo Mode; no AI model was used.`,
      timestamp: new Date().toISOString(),
      status: hasSymptoms ? "active" : "resolved",
      category: hasSymptoms ? "plant-health" : "routine",
      source: "camera-demo"
    };
    registerLocalEvent(event);
    if (hasSymptoms) {
      void playAlertSound();
      setScanMessage(`Possible ${symptomText} flagged. Review the image and inspect the plant; no diagnosis was made.`);
    } else {
      setScanMessage(result.status === "not-enough-leaf-color"
        ? "Image saved to observation history; try a closer, well-lit leaf image."
        : "No strong color symptom flagged. The observation was saved; this does not prove the plant is healthy.");
    }
  }

  function registerPestDemo(scenario: PestScenario) {
    const cropId = pestCropSelections[scenario.name] ?? scenario.cropIds[0];
    const crop = monitoredCrops.find((item) => item.id === cropId);
    if (!crop) {
      setNotificationMessage("Choose a supported crop before running this pest demonstration.");
      return;
    }
    const event: FieldEvent = {
      id: makeEventId("pest-demo"),
      type: `Simulated pest detection · ${scenario.name}`,
      severity: scenario.threat,
      crop: `${crop.name} · ${crop.fieldZone}`,
      cropId: crop.id,
      message: `DEMO ONLY. No pest was identified by AI. ${scenario.inspection}`,
      timestamp: new Date().toISOString(),
      status: "active",
      category: "pest",
      source: "pest-demo",
      pestName: scenario.name
    };
    registerLocalEvent(event);
    void playAlertSound();
  }

  function currentCropStatus(crop: CropRecord): string {
    return cropHealthStatus(crop);
  }

  function currentCropObservation(crop: CropRecord): string {
    const latest = recentEvents.find((event) => event.cropId === crop.id);
    return latest?.message ?? crop.recentObservation;
  }

  function lastPestResult(scenario: PestScenario, cropId: string): FieldEvent | undefined {
    return recentEvents.find((event) =>
      event.category === "pest" &&
      event.source === "pest-demo" &&
      event.pestName === scenario.name &&
      event.cropId === cropId
    );
  }

  function visibleHistoryEvents() {
    return recentEvents.filter((event) => historyFilter === "all" || (event.status ?? "active") === historyFilter);
  }

  function getSeverityLabel(severity: EventSeverity): string {
    return severity === "high" ? "High" : severity === "medium" ? "Moderate" : "Low";
  }

  function renderCropsPage(): ReactNode {
    return (
      <section className="feature-page" aria-labelledby="crops-title">
        <div className="section-heading feature-heading">
          <div>
            <p className="eyebrow">CROP MONITORING · DEMO FIELD RECORDS</p>
            <h2 id="crops-title">Monitored crops</h2>
            <p className="feature-description">Sample field records for the four supported crops. Update them with verified field data before operational use.</p>
          </div>
        </div>
        <div className="crop-grid">
          {monitoredCrops.map((crop) => (
            <article className="crop-card" key={crop.id}>
              <div className="crop-card-top">
                <span className="crop-icon"><Icon name="leaf" /></span>
                <span className={`crop-health ${currentCropStatus(crop).toLowerCase().replaceAll(" ", "-")}`}>{currentCropStatus(crop)}</span>
              </div>
              <h3>{crop.name}</h3>
              <dl className="crop-details">
                <div><dt>Field zone</dt><dd>{crop.fieldZone}</dd></div>
                <div><dt>Growth stage</dt><dd>{crop.growthStage}</dd></div>
              </dl>
              <div className="crop-observation">
                <span>RECENT OBSERVATION</span>
                <p>{currentCropObservation(crop)}</p>
              </div>
              <button
                className="small-dark-button"
                type="button"
                onClick={() => {
                  setSelectedCropId(crop.id);
                  setCameraMode("device");
                  navigateTo("camera");
                }}
              >
                Analyze an image
              </button>
            </article>
          ))}
        </div>
      </section>
    );
  }

  function renderPestDemoPage(): ReactNode {
    return (
      <section className="feature-page" aria-labelledby="pests-title">
        <div className="section-heading feature-heading">
          <div>
            <p className="eyebrow">PEST MONITORING · SIMULATION ONLY</p>
            <h2 id="pests-title">Pest detection demo</h2>
            <p className="feature-description">These controls create fictional demo observations. No AI model or camera pest detector is running.</p>
          </div>
        </div>
        <div className="pest-grid">
          {pestScenarios.map((scenario) => {
            const cropId = pestCropSelections[scenario.name] ?? scenario.cropIds[0] ?? "";
            const result = lastPestResult(scenario, cropId);
            return (
              <article className="pest-card" key={scenario.name}>
                <div className="pest-card-top">
                  <span className="pest-icon"><Icon name="alert" /></span>
                  <span className={`severity-label ${scenario.threat}`}>{getSeverityLabel(scenario.threat)} threat · demo</span>
                </div>
                <h3>{scenario.name}</h3>
                <label className="form-label" htmlFor={`pest-crop-${scenario.name.replaceAll(" ", "-")}`}>Affected crop</label>
                <select
                  id={`pest-crop-${scenario.name.replaceAll(" ", "-")}`}
                  value={cropId}
                  onChange={(event) => setPestCropSelections((current) => ({ ...current, [scenario.name]: event.target.value }))}
                >
                  {scenario.cropIds.map((id) => {
                    const crop = monitoredCrops.find((item) => item.id === id);
                    return crop ? <option value={crop.id} key={crop.id}>{crop.name} · {crop.fieldZone}</option> : null;
                  })}
                </select>
                <p className="pest-status"><strong>Detection status:</strong> {result
                  ? (result.status ?? "active") === "resolved" ? "Demo alert resolved" : "Simulated detection registered"
                  : "Not run · no detection made"}</p>
                <div className="crop-observation">
                  <span>RECOMMENDED INSPECTION</span>
                  <p>{scenario.inspection}</p>
                </div>
                <button className="small-dark-button" type="button" onClick={() => registerPestDemo(scenario)}>
                  Simulate {scenario.name} alert
                </button>
              </article>
            );
          })}
        </div>
        <p className="disclaimer">Demo detections are fictional and are not evidence of pests in a field. Confirm any suspected pest in person.</p>
      </section>
    );
  }

  function renderHistoryPage(): ReactNode {
    const historyEvents = visibleHistoryEvents();
    return (
      <section className="feature-page" aria-labelledby="history-title">
        <div className="section-heading feature-heading history-heading">
          <div>
            <p className="eyebrow">LOCAL OBSERVATION HISTORY</p>
            <h2 id="history-title">Observations and alerts</h2>
            <p className="feature-description">Demo and camera observations are saved in this browser on this device.</p>
          </div>
          <button
            className="secondary-button"
            type="button"
            onClick={() => void enableBrowserNotifications()}
            disabled={notificationPermission === "unsupported"}
          >
            {notificationPermission === "granted" ? "Browser notifications enabled" : "Enable browser notifications"}
          </button>
        </div>
        {notificationMessage && <p className="inline-notice" role="status">{notificationMessage}</p>}
        {historyStorageMessage && <p className="inline-notice warning" role="status">{historyStorageMessage}</p>}
        <div className="history-filters" aria-label="Filter observations">
          {(["all", "active", "resolved"] as const).map((filter) => (
            <button
              type="button"
              key={filter}
              className={historyFilter === filter ? "selected" : ""}
              aria-pressed={historyFilter === filter}
              onClick={() => setHistoryFilter(filter)}
            >
              {filter === "all" ? "All observations" : filter === "active" ? "Active alerts" : "Resolved"}
            </button>
          ))}
        </div>
        <div className="history-list">
          {historyEvents.length === 0 && <p className="empty-state">No observations match this filter.</p>}
          {historyEvents.map((event) => (
            <article className="history-item" key={event.id}>
              <span className={`severity-mark ${event.severity}`}><Icon name={event.category === "pest" ? "alert" : "leaf"} size={16} /></span>
              <div className="history-item-content">
                <div className="event-title-row">
                  <h3>{event.type}</h3>
                  <span className={`severity-label ${event.severity}`}>{getSeverityLabel(event.severity)}</span>
                  <span className={`history-status ${(event.status ?? "active")}`}>{(event.status ?? "active") === "active" ? "Active" : "Resolved"}</span>
                </div>
                <p>{event.message}</p>
                <div className="event-meta">
                  <span><Icon name="pin" size={13} />{event.crop}</span>
                  <span><Icon name="clock" size={13} />{formatTime(event.timestamp)}</span>
                  <span>{event.source === "pest-demo" ? "Pest demo" : event.source === "camera-demo" ? "Camera demo" : event.source === "qnx" ? "QNX service" : event.source === "rover-demo" ? "Rover simulator" : "Sample"}</span>
                </div>
              </div>
              {(event.status ?? "active") === "active" && (
                <button className="resolve-button" type="button" onClick={() => resolveEvent(event.id)}>Mark resolved</button>
              )}
            </article>
          ))}
        </div>
      </section>
    );
  }

  const formatTime = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Time unavailable" : date.toLocaleString([], { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" });
  };
  const pageLabels = {
    overview: "Overview",
    camera: "Live camera",
    guide: "Field guide",
    crops: "Crops",
    pests: "Pest demo",
    history: "Observation history"
  } as const;
  const pageTitles = {
    overview: "Good morning, grower",
    camera: "Field camera",
    guide: "Field guide",
    crops: "Crop monitoring",
    pests: "Pest detection demo",
    history: "Observation history"
  } as const;
  const pageDescriptions = {
    overview: "A clearer view of your crops starts right here.",
    camera: "Use the device camera or upload an image for a local demo scan.",
    guide: "Practical crop notes, ready when your connection isn't.",
    crops: "Review crop zones, growth stages, and recent observations.",
    pests: "Run clearly labeled pest scenarios without claiming AI detection.",
    history: "Review and resolve observations saved on this device."
  } as const;
  const selectedCrop = monitoredCrops.find((crop) => crop.id === selectedCropId) ?? monitoredCrops[0];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="IFAS home">
          <span className="brand-mark"><img src="icons/ifas-mark.png" alt="" /></span>
          <span className="brand-name">IFAS<span>.</span></span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          <button className={`nav-link ${selectedTab === "overview" ? "active" : ""}`} onClick={() => navigateTo("overview")}><Icon name="grid" /> Overview</button>
          <button className={`nav-link ${selectedTab === "crops" ? "active" : ""}`} onClick={() => navigateTo("crops")}><Icon name="leaf" /> Crops</button>
          <button className={`nav-link ${selectedTab === "pests" ? "active" : ""}`} onClick={() => navigateTo("pests")}><Icon name="alert" /> Pest demo</button>
          <button className={`nav-link ${selectedTab === "history" ? "active" : ""}`} onClick={() => navigateTo("history")}><Icon name="clock" /> History</button>
          <button className={`nav-link ${selectedTab === "camera" ? "active" : ""}`} onClick={() => { navigateTo("camera"); setCameraExpanded(true); }}><Icon name="camera" /> Live camera</button>
          <button className={`nav-link ${selectedTab === "guide" ? "active" : ""}`} onClick={() => navigateTo("guide")}><Icon name="book" /> Field guide</button>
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
          <div className="breadcrumb">Workspace <span>/</span> <strong>{pageLabels[selectedTab]}</strong></div>
          <div className="topbar-right">
            <span className={`network-pill ${connected ? "online" : ""}`}><span className="tiny-dot" />{connected ? "Physical Rover · Connected" : "Physical Rover · Disconnected"}</span>
            <button className="mobile-menu" aria-label="Open overview" onClick={() => navigateTo("overview")}><Icon name="grid" /></button>
          </div>
        </header>

        <section className="page">
          <div className="page-heading">
            <div>
              <p className="eyebrow"><span className="eyebrow-line" /> YOUR FIELD AT A GLANCE</p>
              <h1>{pageTitles[selectedTab]}<span className="heading-period">.</span></h1>
              <p className="page-subtitle">{pageDescriptions[selectedTab]}</p>
            </div>
            <div className="date-display"><span className="date-icon"><Icon name="clock" size={17} /></span><span>{now.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}</span></div>
          </div>

          <section className="connect-card" aria-labelledby="connect-title">
            <div className="connect-copy">
              <div className="connect-icon"><Icon name="drone" size={22} /></div>
              <div><h2 id="connect-title">Physical Rover</h2><p>{connected ? "Connected after a successful response from the QNX health endpoint." : "Disconnected · no physical rover data is being shown."}</p></div>
            </div>
            <form className="connect-form" onSubmit={connectDevice}>
              <label className="sr-only" htmlFor="gateway-address">QNX service address</label>
              <span className="input-prefix">http://</span>
              <input id="gateway-address" value={gateway.replace(/^https?:\/\//, "")} onChange={(event) => setGateway(`http://${event.target.value}`)} onFocus={(event) => { if (!event.currentTarget.value) setGateway(""); }} placeholder="192.168.4.1:8080" autoComplete="url" />
              <button type="submit" className="connect-button" disabled={connecting}>{connecting ? "Connecting…" : connected ? "Reconnect" : "Connect"} <Icon name="arrow" size={16} /></button>
            </form>
            <div className={`connection-feedback ${connected ? "success" : ""}`} role="status" aria-live="polite">
              <span className="connection-indicator" />
              {connectionMessage || (connected ? `${health?.service ?? "IFAS service"} · ${health?.eventCount ?? 0} rover events` : "Physical Rover: Disconnected · Camera Demo Mode: Available")}
              {connected && <button className="text-button" onClick={refreshEvents} type="button" aria-label="Refresh field events"><Icon name="refresh" size={15} /> Refresh</button>}
            </div>
          </section>

          {(selectedTab === "overview" || selectedTab === "camera") && (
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
          ) : selectedTab === "crops" ? renderCropsPage()
            : selectedTab === "pests" ? renderPestDemoPage()
              : selectedTab === "history" ? renderHistoryPage()
                : (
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
                <article className="metric-card"><div className="metric-top"><span className="metric-icon green"><Icon name="leaf" /></span><span className="metric-label">MONITORED CROPS</span></div><div className="metric-value">{monitoredCrops.length}</div><div className="metric-foot">Demo field records · four crop types</div></article>
                <article className="metric-card"><div className="metric-top"><span className="metric-icon green"><Icon name="leaf" /></span><span className="metric-label">HEALTHY CROPS</span></div><div className="metric-value">{healthyCrops}<span className="metric-unit"> / {monitoredCrops.length}</span></div><div className="metric-foot">Based on sample records and active local alerts</div></article>
                <article className="metric-card"><div className="metric-top"><span className="metric-icon amber"><Icon name="alert" /></span><span className="metric-label">PEST DETECTIONS</span></div><div className="metric-value">{pestDetections}</div><div className="metric-foot">Demo detections are clearly marked</div></article>
                <article className="metric-card"><div className="metric-top"><span className="metric-icon amber"><Icon name="alert" /></span><span className="metric-label">ACTIVE ALERTS</span></div><div className="metric-value">{activeAlerts}</div><div className="metric-foot">Resolve alerts from Observation history</div></article>
                <article className="metric-card"><div className="metric-top"><span className="metric-icon blue"><Icon name="signal" /></span><span className="metric-label">PHYSICAL ROVER</span></div><div className="metric-value metric-status-value">{connected ? "Connected" : "Disconnected"}</div><div className="metric-foot">{connected ? `QNX service v${health?.version ?? "—"}` : "No physical rover data loaded"}</div></article>
                <article className="metric-card"><div className="metric-top"><span className="metric-icon green"><Icon name="camera" /></span><span className="metric-label">CAMERA DEMO MODE</span></div><div className="metric-value metric-status-value">Available</div><div className="metric-foot">Device camera or image upload · local demo</div></article>
              </div>

              <div className="content-grid">
                <section className={`panel camera-panel ${cameraExpanded ? "camera-expanded" : ""}`} aria-labelledby="camera-title">
                  <div className="panel-heading"><div><div className="panel-overline"><span className={`live-dot ${cameraReady || phoneCameraOn ? "is-live" : ""}`} /> CAMERA DEMO MODE · NO AI MODEL</div><h2 id="camera-title">Field view <span className="muted-title">/ live</span></h2></div><button className="icon-button" onClick={() => setCameraExpanded(!cameraExpanded)} aria-label={cameraExpanded ? "Collapse camera feed" : "Expand camera feed"}><Icon name={cameraExpanded ? "close" : "arrow"} size={17} /></button></div>
                  <div className="camera-screen">
                    {cameraMode === "device" && phoneCameraOn
                      ? <video ref={phoneCameraVideo} autoPlay muted playsInline aria-label="Live phone or computer camera" />
                      : cameraMode === "ip" && cameraReady
                        ? <img src={cameraUrl} alt="Live field camera stream" onError={() => { setCameraReady(false); setConnectionMessage("Camera stream could not be loaded. Check its URL and local network access."); }} />
                        : <div className="camera-empty"><div className="camera-crosshair"><Icon name="camera" size={23} /></div><p className="camera-empty-title">{cameraMode === "device" ? "Use this device's camera." : "Your field, in view."}</p><p>{cameraMode === "device" ? "Start the phone camera or computer webcam to scan a centered leaf." : "Connect to the rover's local network and add a compatible camera stream."}</p><button className="camera-action" onClick={() => { if (cameraMode === "device") setPhoneCameraOn(true); else { setSelectedTab("camera"); setCameraExpanded(true); } }}><Icon name="camera" size={15} /> {cameraMode === "device" ? "Start camera" : "Set up IP camera"}</button></div>}
                    <div className="camera-overlay"><span><span className="camera-status-dot" />{cameraReady || phoneCameraOn ? "CAMERA CONNECTED" : "AWAITING CAMERA"}</span><span>LOCAL FEED</span></div>
                  </div>
                  {cameraMode === "device" ? (
                    <>
                      <div className="camera-device-actions">
                        <button className="small-dark-button" onClick={() => { setPhoneCameraOn((active) => !active); setCameraMessage(""); }} type="button">{phoneCameraOn ? "Stop camera" : "Start camera"}</button>
                        <button className="secondary-button" onClick={captureCameraImage} disabled={!phoneCameraOn} type="button">Capture image</button>
                        <button className="secondary-button" onClick={() => imageInput.current?.click()} type="button">Upload image</button>
                        <button className="scan-button" onClick={analyzeCapturedImage} disabled={!imagePreview} type="button"><Icon name="leaf" size={14} /> Analyze image</button>
                        <input
                          ref={imageInput}
                          className="sr-only"
                          type="file"
                          accept="image/*"
                          capture="environment"
                          aria-label="Upload a plant image"
                          onChange={(event) => {
                            handleImageUpload(event.currentTarget.files?.[0]);
                            event.currentTarget.value = "";
                          }}
                        />
                      </div>
                      <div className="camera-crop-select">
                        <label htmlFor="analysis-crop">Crop being inspected</label>
                        <select id="analysis-crop" value={selectedCropId} onChange={(event) => setSelectedCropId(event.target.value)}>
                          {monitoredCrops.map((crop) => <option value={crop.id} key={crop.id}>{crop.name} · {crop.fieldZone}</option>)}
                        </select>
                      </div>
                      {imagePreview && (
                        <div className="image-review">
                          <img src={imagePreview} alt={`Captured or uploaded leaf image for ${selectedCrop.name}`} />
                          <div>
                            <span>IMAGE PREVIEW · NOT SENT TO A SERVER</span>
                            <button
                              className="text-button"
                              type="button"
                              onClick={() => {
                                capturedImage.current = null;
                                setImagePreview("");
                                setAnalysisResult(null);
                                setScanMessage("");
                              }}
                            >
                              Remove image
                            </button>
                          </div>
                        </div>
                      )}
                      {analysisResult && (
                        <section className="analysis-result" aria-live="polite">
                          <div className="analysis-result-heading">
                            <div>
                              <span>COLOR-ONLY DEMO · NOT A DIAGNOSIS</span>
                              <h3>{analysisResult.symptoms.length ? "Possible visible symptoms" : "No strong color symptom flagged"}</h3>
                            </div>
                            <span>{analysisResult.discolorationPercent}% color flags</span>
                          </div>
                          {analysisResult.status === "not-enough-leaf-color" && <p>Not enough leaf-like color was found. Try a closer leaf image in even light.</p>}
                          {analysisResult.symptoms.length === 0 && analysisResult.status !== "not-enough-leaf-color" && <p>This simple scan can miss problems. A no-flag result does not prove the plant is healthy.</p>}
                          {analysisResult.symptoms.map((symptom) => (
                            <article className="symptom-advice" key={symptom}>
                              <h4>{symptom}</h4>
                              <p><strong>Possible causes:</strong> {symptomGuidance[symptom].possibleCauses}</p>
                              <p><strong>Recommended check:</strong> {symptomGuidance[symptom].recommendation}</p>
                            </article>
                          ))}
                        </section>
                      )}
                    </>
                  ) : (
                    <form className="camera-inline-form" onSubmit={(event) => { saveCamera(event); setCameraReady(true); }}><label className="sr-only" htmlFor="quick-camera">Camera stream URL</label><input id="quick-camera" type="url" value={cameraUrl} onChange={(event) => setCameraUrl(event.target.value)} placeholder="Camera stream URL" /><button type="submit" aria-label="Connect camera"><Icon name="arrow" size={16} /></button></form>
                  )}
                  {cameraMessage && <p className="camera-message" role="status">{cameraMessage}</p>}
                  {scanMessage && <p className="scan-message" role="status" aria-live="polite">{scanMessage}</p>}
                  <p className="camera-note">{cameraMode === "device" ? "Images are analyzed locally with a color heuristic; no AI model analyzes this feed. Possible causes are not confirmed diagnoses." : "The IP camera must be reachable over the rover's Wi-Fi and expose a browser-compatible stream."}</p>
                </section>

                <section className="panel events-panel" aria-labelledby="events-title">
                  <div className="panel-heading"><div><div className="panel-overline">FIELD ACTIVITY</div><h2 id="events-title">Recent observations</h2></div><span className="event-count">{events.length.toString().padStart(2, "0")}</span></div>
                  <div className="event-list">
                    {recentEvents.slice(0, 4).map((event) => <article className="event-item" key={event.id}><span className={`severity-mark ${event.severity}`} aria-label={`${event.severity} priority`}><Icon name={event.category === "pest" ? "alert" : "leaf"} size={16} /></span><div className="event-content"><div className="event-title-row"><h3>{event.type}</h3><span className={`severity-label ${event.severity}`}>{getSeverityLabel(event.severity)}</span></div><p>{event.message}</p><div className="event-meta"><span><Icon name="pin" size={13} />{event.crop}</span><span><Icon name="clock" size={13} />{formatTime(event.timestamp)}</span></div></div></article>)}
                    {events.length === 0 && <div className="empty-events"><Icon name="leaf" size={22} /><p>No events from the device yet.</p><span>New rover observations will appear here.</span></div>}
                  </div>
                  <div className="events-footer"><span>{connected ? "QNX events merged with local demo history" : "Demo observations · no rover connected"}</span><button onClick={() => navigateTo("history")} title="Open complete observation history">View all</button></div>
                </section>
              </div>
              <section className="guide-strip">
                <div className="guide-strip-icon"><Icon name="book" size={20} /></div><div className="guide-strip-copy"><span>ALWAYS AT HAND</span><h2>Good decisions start with good observations.</h2><p>Your field guide stays on this device, even when the signal doesn't.</p></div><button className="guide-link" onClick={() => navigateTo("guide")}>Explore field guide <Icon name="arrow" size={16} /></button>
                <div className="guide-leaf-art" aria-hidden="true"><Icon name="leaf" size={92} /></div>
              </section>
              <p className="disclaimer dashboard-disclaimer">Visual alerts indicate possible symptoms only; they are not confirmed diagnoses. IFAS does not make treatment decisions.</p>
            </>
          )}
          <footer className="page-footer"><span>IFAS <span className="footer-dot">·</span> Field monitoring, made practical.</span><span>Designed for the field, connected locally.</span></footer>
        </section>
        {alertToast && (
          <div className="alert-toast" role="alert">
            <span className="toast-icon"><Icon name="alert" size={18} /></span>
            <span><strong>New field alert</strong><span>{alertToast.type} · {alertToast.crop}</span></span>
            <button type="button" aria-label="Dismiss alert notification" onClick={() => setAlertToast(null)}>×</button>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
