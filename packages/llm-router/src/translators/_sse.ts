export interface ParsedSseEvent {
  readonly event?: string | undefined;
  readonly data: string;
  readonly id?: string | undefined;
  readonly retry?: number | undefined;
}

export interface SseDecoder {
  readonly push: (chunk: string) => ReadonlyArray<ParsedSseEvent>;
  readonly flush: () => ReadonlyArray<ParsedSseEvent>;
}

export function createSseDecoder(): SseDecoder {
  let buffer = "";
  let currentEvent: string | undefined;
  let currentData: string[] = [];
  let currentId: string | undefined;
  let currentRetry: number | undefined;

  const dispatchEvent = (): ParsedSseEvent | null => {
    if (
      currentData.length === 0 &&
      currentEvent === undefined &&
      currentId === undefined &&
      currentRetry === undefined
    ) {
      return null;
    }
    const event: ParsedSseEvent = {
      ...(currentEvent !== undefined ? { event: currentEvent } : {}),
      data: currentData.join("\n"),
      ...(currentId !== undefined ? { id: currentId } : {}),
      ...(currentRetry !== undefined ? { retry: currentRetry } : {}),
    };
    currentEvent = undefined;
    currentData = [];
    currentId = undefined;
    currentRetry = undefined;
    return event;
  };

  const processLine = (rawLine: string, events: ParsedSseEvent[]): void => {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (line === "") {
      const emitted = dispatchEvent();
      if (emitted) events.push(emitted);
      return;
    }
    if (line.startsWith(":")) {
      return;
    }
    const colonIdx = line.indexOf(":");
    const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
    const rawValue = colonIdx === -1 ? "" : line.slice(colonIdx + 1);
    const value = rawValue.startsWith(" ") ? rawValue.slice(1) : rawValue;

    if (field === "event") {
      currentEvent = value;
    } else if (field === "data") {
      currentData.push(value);
    } else if (field === "id") {
      if (!value.includes("\0")) {
        currentId = value;
      }
    } else if (field === "retry") {
      const parsed = Number(value);
      if (Number.isInteger(parsed) && parsed >= 0) {
        currentRetry = parsed;
      }
    }
  };

  return {
    push(chunk) {
      buffer += chunk;
      const events: ParsedSseEvent[] = [];
      let start = 0;
      for (let i = 0; i < buffer.length; i += 1) {
        const code = buffer.charCodeAt(i);
        if (code === 10 || code === 13) {
          // Handle CRLF as a single line break.
          const line = buffer.slice(start, i);
          if (code === 13 && buffer.charCodeAt(i + 1) === 10) {
            i += 1;
          } else if (code === 13 && i + 1 === buffer.length) {
            // Wait for the next chunk in case `\r` is followed by `\n`.
            break;
          }
          processLine(line, events);
          start = i + 1;
        }
      }
      buffer = buffer.slice(start);
      return events;
    },
    flush() {
      const events: ParsedSseEvent[] = [];
      if (buffer.length > 0) {
        processLine(buffer, events);
        buffer = "";
      }
      const trailing = dispatchEvent();
      if (trailing) {
        events.push(trailing);
      }
      return events;
    },
  };
}

export function formatSseEvent(input: {
  readonly event?: string | undefined;
  readonly data: string;
}): string {
  const lines: string[] = [];
  if (input.event !== undefined) {
    lines.push(`event: ${input.event}`);
  }
  const dataLines = input.data.split("\n");
  for (const dataLine of dataLines) {
    lines.push(`data: ${dataLine}`);
  }
  return `${lines.join("\n")}\n\n`;
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function safeJsonParseRecord(raw: string): Record<string, unknown> | null {
  try {
    return asRecord(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function readString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" ? value : undefined;
}

export function readNumber(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function readBoolean(record: Record<string, unknown>, key: string): boolean | undefined {
  const value = record[key];
  return typeof value === "boolean" ? value : undefined;
}
