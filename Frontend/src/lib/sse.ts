import { authorizedFetchRaw } from "@/lib/api";

export interface SseEvent {
  event: string;
  data: Record<string, unknown>;
}

export async function streamSseGet(
  path: string,
  onEvent: (evt: SseEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const res = await authorizedFetchRaw(path, {
    method: "GET",
    headers: { Accept: "text/event-stream" },
    signal,
  });

  if (!res.ok) {
    let msg = res.statusText || "Streaming failed";
    try {
      const errJson = (await res.json()) as { detail?: string };
      if (errJson.detail) msg = errJson.detail;
    } catch {
      // ignore non-json
    }
    throw new Error(msg);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error("Response stream unavailable.");

  const decoder = new TextDecoder();
  let buffer = "";

  const processFrame = (frame: string) => {
    const lines = frame.split(/\r?\n/);
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const rawData = dataLines.join("\n");
    try {
      onEvent({ event: eventName, data: JSON.parse(rawData) as Record<string, unknown> });
    } catch {
      onEvent({ event: eventName, data: { raw: rawData } });
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary).trim();
      buffer = buffer.slice(boundary + 2);
      if (frame) processFrame(frame);
      boundary = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) {
    processFrame(buffer.trim());
  }
}

export async function streamSsePost(
  path: string,
  body: unknown,
  onEvent: (evt: SseEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const res = await authorizedFetchRaw(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    let msg = res.statusText || "Streaming failed";
    try {
      const errJson = (await res.json()) as { detail?: string };
      if (errJson.detail) msg = errJson.detail;
    } catch {
      // ignore non-json
    }
    throw new Error(msg);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error("Response stream unavailable.");

  const decoder = new TextDecoder();
  let buffer = "";

  const processFrame = (frame: string) => {
    const lines = frame.split(/\r?\n/);
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const rawData = dataLines.join("\n");
    try {
      onEvent({ event: eventName, data: JSON.parse(rawData) as Record<string, unknown> });
    } catch {
      onEvent({ event: eventName, data: { raw: rawData } });
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary).trim();
      buffer = buffer.slice(boundary + 2);
      if (frame) processFrame(frame);
      boundary = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) {
    processFrame(buffer.trim());
  }
}
