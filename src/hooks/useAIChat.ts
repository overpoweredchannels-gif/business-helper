"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import type { ChatResponse } from "@/lib/conversation";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
  provider?: string;
  model?: string;
  error?: string;
}

export interface ChatContext {
  sessionId: string;
  conversationId?: string;
  // Recent turns (oldest first, current message excluded) so the server
  // route can answer follow-ups. Built from the messages already on screen.
  history?: Array<{ role: "user" | "assistant"; text: string }>;
}

export interface UseAIChatReturn {
  messages: ChatMessage[];
  isWaiting: boolean;
  sendMessage: (text: string) => Promise<void>;
  retry: (messageId: string) => Promise<void>;
  clearHistory: () => void;
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
}

const storageKey=(scope:string)=>`tradeos_ai_chat_v2:${encodeURIComponent(scope)}`;
const MAX_MESSAGES = 100;

function loadMessages(scope:string): ChatMessage[] {
  try {
    const raw = localStorage.getItem(storageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed;
  } catch {
    return [];
  }
}

function saveMessages(scope:string,messages: ChatMessage[]): void {
  try {
    const trimmed = messages.slice(-MAX_MESSAGES);
    localStorage.setItem(storageKey(scope), JSON.stringify(trimmed));
  } catch {
    // localStorage full or unavailable — silently ignore
  }
}

function generateSessionId(): string {
  return `sess_web_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function loadSessionId(scope:string): string {
  try {
    const stored = localStorage.getItem(`tradeos_ai_session_id:${encodeURIComponent(scope)}`);
    if (stored) return stored;
  } catch {}
  const id = generateSessionId();
  try {
    localStorage.setItem(`tradeos_ai_session_id:${encodeURIComponent(scope)}`, id);
  } catch {}
  return id;
}

let messageCounter = 0;
function nextId(): string {
  messageCounter++;
  return `msg_${Date.now()}_${messageCounter}`;
}

export function buildAIChatHistory(messages: readonly ChatMessage[]): NonNullable<ChatContext["history"]> {
  return messages.filter((message, index) => {
    if (!message.text.trim() || message.error) return false;
    const next = messages[index + 1];
    // A failed answer is visible in the UI, but its unanswered request
    // must not become a stray turn when the user manually resends it.
    return message.role !== "user" || next?.role !== "assistant" || !next.error;
  }).slice(-10).map(({ role, text }) => ({ role, text }));
}

export function useAIChat(
  onChat: (message: string, context?: ChatContext) => Promise<ChatResponse>,
  historyScope = "unscoped",
): UseAIChatReturn {
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadMessages(historyScope));
  const [isWaiting, setIsWaiting] = useState(false);
  const pendingRef = useRef(false);
  const conversationIdRef = useRef<string | undefined>(undefined);
  const sessionIdRef = useRef<string>(loadSessionId(historyScope));
  // Mirrors `messages` after each commit, so buildContext() inside a send
  // handler sees the turns already on screen — not the message that was
  // just appended (that one travels as the request message itself).
  const messagesRef = useRef<ChatMessage[]>(messages);

  // Persist messages whenever they change
  useEffect(() => {
    saveMessages(historyScope,messages);
    messagesRef.current = messages;
  }, [messages, historyScope]);

  const buildContext = useCallback((messagesOverride?: ChatMessage[]): ChatContext => {
    // By default the history comes from messagesRef, which mirrors the
    // on-screen messages after each commit. Callers that have just sliced
    // the list (retry) must pass the sliced list explicitly: the ref is
    // only synced by the effect above, so reading it synchronously after
    // setMessages would still see the pre-slice turns — including the
    // failed assistant reply the retry is meant to drop.
    const source = messagesOverride ?? messagesRef.current;
    const history = buildAIChatHistory(source);
    return {
      sessionId: sessionIdRef.current,
      conversationId: conversationIdRef.current,
      history,
    };
  }, []);

  const updateFromResponse = useCallback((response: ChatResponse) => {
    if (response.conversationId) {
      conversationIdRef.current = response.conversationId;
    }
  }, []);

  const sendMessage = useCallback(async (text: string) => {
    if (pendingRef.current) return;
    const trimmed = text.trim();
    if (!trimmed) return;

    pendingRef.current = true;
    setIsWaiting(true);

    const userMsg: ChatMessage = {
      id: nextId(),
      role: "user",
      text: trimmed,
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMsg]);

    try {
      const ctx = buildContext();
      const result = await onChat(trimmed, ctx);
      updateFromResponse(result);
      const assistantMsg: ChatMessage = {
        id: nextId(),
        role: "assistant",
        text: result.ok ? result.message : "",
        timestamp: Date.now(),
        provider: result.provider,
        model: result.model,
        error: result.ok ? undefined : result.error,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const assistantMsg: ChatMessage = {
        id: nextId(),
        role: "assistant",
        text: "",
        timestamp: Date.now(),
        error: err instanceof Error ? err.message : "An unexpected error occurred",
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } finally {
      pendingRef.current = false;
      setIsWaiting(false);
    }
  }, [onChat, buildContext, updateFromResponse]);

  const retry = useCallback(async (messageId: string) => {
    const msgIndex = messages.findIndex((m) => m.id === messageId);
    if (msgIndex < 0 || msgIndex === 0) return;

    const userMsg = messages[msgIndex - 1];
    if (userMsg.role !== "user") return;

    // History for the retry: everything BEFORE the user message being
    // retried. The failed assistant reply (and the user message itself,
    // which travels as the request message) must not be sent as history —
    // build it from this sliced list, not from messagesRef, which still
    // holds the pre-slice turns until the effect below syncs it.
    const retryHistory = messages.slice(0, msgIndex - 1);

    setMessages((prev) => prev.slice(0, msgIndex));

    const trimmed = userMsg.text.trim();
    if (!trimmed) return;

    pendingRef.current = true;
    setIsWaiting(true);

    try {
      const ctx = buildContext(retryHistory);
      const result = await onChat(trimmed, ctx);
      updateFromResponse(result);
      const assistantMsg: ChatMessage = {
        id: nextId(),
        role: "assistant",
        text: result.ok ? result.message : "",
        timestamp: Date.now(),
        provider: result.provider,
        model: result.model,
        error: result.ok ? undefined : result.error,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const assistantMsg: ChatMessage = {
        id: nextId(),
        role: "assistant",
        text: "",
        timestamp: Date.now(),
        error: err instanceof Error ? err.message : "An unexpected error occurred",
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } finally {
      pendingRef.current = false;
      setIsWaiting(false);
    }
  }, [messages, onChat, buildContext, updateFromResponse]);

  const clearHistory = useCallback(() => {
    setMessages([]);
    saveMessages(historyScope,[]);
    conversationIdRef.current = undefined;
  }, [historyScope]);

  return { messages, isWaiting, sendMessage, retry, clearHistory, setMessages };
}
