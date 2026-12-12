export type EventSeverity = "high" | "medium" | "low";

export interface FieldEvent {
  id: string;
  type: string;
  severity: EventSeverity;
  crop: string;
  message: string;
  timestamp: string;
}

export interface DeviceHealth {
  status: "online";
  service: string;
  version: string;
  eventCount: number;
}
