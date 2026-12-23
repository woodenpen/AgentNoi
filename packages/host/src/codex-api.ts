// Local desktop API. Content never travels in a broadcast host event.
export type SessionStatus = "working" | "completed" | "interrupted" | "failed" | "unknown";
export type SessionWatch = "off" | "desktop" | "paired";
export interface CodexThread {
  id: string;
  title: string;
  updated: number;
  project: string;
}
export interface CodexPage {
  items: CodexThread[];
  cursor?: string;
}
export interface SessionTurn {
  id: string;
  request: string;
  reply: string;
  progress: string[];
  files: string[];
}
export interface CodexContext extends CodexThread {
  status: SessionStatus;
  version: string;
  turns: SessionTurn[];
  limited: boolean;
  next?: string;
  historical?: boolean;
  handoff: string;
}
export interface CodexView {
  id?: string;
  watch: SessionWatch;
  context?: CodexContext;
  unavailable?: boolean;
  model?: string;
}
export type CodexAction =
  | { op: "get" | "refresh" }
  | { op: "select"; id: string }
  | { op: "earlier"; id: string; version: string }
  | { op: "watch"; id: string; watch: SessionWatch }
  | { op: "detach"; id: string };
export interface CodexRequest {
  id: string;
  version: string;
  question: string;
}
export interface CodexQuestion extends CodexRequest {
  model: string;
  summarize?: boolean;
  prior?: { question: string; reply: string }[];
}
