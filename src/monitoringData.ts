import type { CropRecord, FieldEvent, ObservationCategory, ObservationSource, ObservationStatus, PestScenario } from "./types";

const OBSERVATION_STORAGE_KEY = "ifas-observation-history-v1";

export const monitoredCrops: CropRecord[] = [
  {
    id: "maize",
    name: "Maize",
    fieldZone: "North Field · Zone A",
    growthStage: "Vegetative growth",
    baselineHealth: "healthy",
    recentObservation: "Sample record · routine visual check"
  },
  {
    id: "tomato",
    name: "Tomato",
    fieldZone: "East Field · Zone B",
    growthStage: "Flowering",
    baselineHealth: "monitor",
    recentObservation: "Sample record · check lower leaves"
  },
  {
    id: "cassava",
    name: "Cassava",
    fieldZone: "South Field · Zone C",
    growthStage: "Root development",
    baselineHealth: "healthy",
    recentObservation: "Sample record · no recent issue reported"
  },
  {
    id: "groundnuts",
    name: "Groundnuts",
    fieldZone: "West Field · Zone D",
    growthStage: "Flowering",
    baselineHealth: "healthy",
    recentObservation: "Sample record · routine visual check"
  }
];

export const pestScenarios: PestScenario[] = [
  {
    name: "Fall Armyworm",
    cropIds: ["maize"],
    threat: "high",
    inspection: "Inspect maize whorls and nearby leaves for feeding marks or larvae; confirm in person."
  },
  {
    name: "Locusts",
    cropIds: ["maize", "groundnuts"],
    threat: "high",
    inspection: "Check field edges and crop foliage for fresh feeding and moving insect groups."
  },
  {
    name: "Aphids",
    cropIds: ["tomato", "groundnuts"],
    threat: "medium",
    inspection: "Check the undersides of young leaves and stems for small clustered insects."
  },
  {
    name: "Caterpillars",
    cropIds: ["tomato", "cassava", "groundnuts"],
    threat: "medium",
    inspection: "Inspect both sides of leaves for larvae, frass, and fresh chewing damage."
  }
];

export const sampleObservations: FieldEvent[] = [
  {
    id: "sample-maize-check",
    type: "Routine crop check",
    severity: "low",
    crop: "Maize · North Field · Zone A",
    cropId: "maize",
    message: "Demonstration record only. Add a field observation or run a camera scan.",
    timestamp: new Date(Date.now() - 1000 * 60 * 45).toISOString(),
    status: "resolved",
    category: "routine",
    source: "sample"
  },
  {
    id: "sample-tomato-check",
    type: "Scouting note",
    severity: "low",
    crop: "Tomato · East Field · Zone B",
    cropId: "tomato",
    message: "Demonstration record only. Review lower leaves during the next field visit.",
    timestamp: new Date(Date.now() - 1000 * 60 * 60 * 3).toISOString(),
    status: "resolved",
    category: "routine",
    source: "sample"
  }
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSeverity(value: unknown): value is FieldEvent["severity"] {
  return value === "high" || value === "medium" || value === "low";
}

function isCategory(value: unknown): value is ObservationCategory {
  return value === "pest" || value === "plant-health" || value === "routine" || value === "rover";
}

function isSource(value: unknown): value is ObservationSource {
  return value === "sample" || value === "camera-demo" || value === "pest-demo" ||
    value === "rover-demo" || value === "qnx";
}

function isStatus(value: unknown): value is ObservationStatus {
  return value === "active" || value === "resolved";
}

function normalizeStoredEvent(value: unknown): FieldEvent | null {
  if (!isRecord(value) ||
      typeof value.id !== "string" ||
      typeof value.type !== "string" ||
      !isSeverity(value.severity) ||
      typeof value.crop !== "string" ||
      typeof value.message !== "string" ||
      typeof value.timestamp !== "string") {
    return null;
  }

  return {
    id: value.id,
    type: value.type,
    severity: value.severity,
    crop: value.crop,
    message: value.message,
    timestamp: value.timestamp,
    status: isStatus(value.status) ? value.status : "active",
    category: isCategory(value.category) ? value.category : "routine",
    source: isSource(value.source) ? value.source : "sample",
    ...(typeof value.cropId === "string" ? { cropId: value.cropId } : {}),
    ...(typeof value.pestName === "string" ? { pestName: value.pestName } : {})
  };
}

export function readObservationHistory(): { events: FieldEvent[]; warning: string | null } {
  try {
    const stored = localStorage.getItem(OBSERVATION_STORAGE_KEY);
    if (stored === null) return { events: sampleObservations, warning: null };
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) throw new Error("Saved observation history is not a list.");

    const normalized = parsed.map(normalizeStoredEvent);
    if (normalized.some((event) => event === null)) {
      throw new Error("Saved observation history contains an invalid entry.");
    }
    return { events: normalized.filter((event): event is FieldEvent => event !== null), warning: null };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Unknown storage error.";
    return { events: sampleObservations, warning: `Could not read saved observations: ${reason}` };
  }
}

export function writeObservationHistory(events: FieldEvent[]): string | null {
  try {
    localStorage.setItem(OBSERVATION_STORAGE_KEY, JSON.stringify(events));
    return null;
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Unknown storage error.";
    return `Could not save observations on this device: ${reason}`;
  }
}
