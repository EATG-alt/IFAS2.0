export type EventSeverity = "high" | "medium" | "low";

export type ObservationStatus = "active" | "resolved";
export type ObservationCategory = "pest" | "plant-health" | "routine" | "rover";
export type ObservationSource = "sample" | "camera-demo" | "pest-demo" | "rover-demo" | "qnx";

export interface FieldEvent {
  id: string;
  type: string;
  severity: EventSeverity;
  crop: string;
  message: string;
  timestamp: string;
  status?: ObservationStatus;
  category?: ObservationCategory;
  source?: ObservationSource;
  cropId?: string;
  pestName?: string;
}

export interface DeviceHealth {
  status: "online";
  service: string;
  version: string;
  eventCount: number;
}

export interface CropRecord {
  id: string;
  name: string;
  fieldZone: string;
  growthStage: string;
  baselineHealth: "healthy" | "monitor";
  recentObservation: string;
}

export interface PestScenario {
  name: string;
  cropIds: string[];
  threat: EventSeverity;
  inspection: string;
}
