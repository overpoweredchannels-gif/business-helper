"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  User,
  Send,
  RotateCcw,
  Copy,
  Check,
  Trash2,
  Sparkles,
  ChevronDown,
  AlertCircle,
  Loader2,
  Mic,
  MicOff,
} from "lucide-react";
import Image from "next/image";
import { useAIChat, type ChatMessage, type ChatContext } from "@/hooks/useAIChat";
import { useRegional } from "@/components/regional/RegionalProvider";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { SuggestedQuestions } from "./SuggestedQuestions";
import { aiPromptKeys } from "./AiPage";
import { extractBusinessCards, BusinessCard } from "./BusinessCard";
import type { ChatResponse } from "@/lib/conversation";

interface AIAssistantProps {
  onChat: (message: string, context?: ChatContext) => Promise<ChatResponse>;
  brainAvailable: boolean;
  workspaceLayout?: boolean;
  historyScope?: string;
}

function ChatBubble({ message, onRetry }: { message: ChatMessage; onRetry: () => void }) {
  const { t } = useRegional();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const isUser = message.role === "user";
  const hasError = !!message.error;
  const hasContent = message.text.length > 0;

  const handleCopy = () => {
    navigator.clipboard.writeText(message.text);
    setCopiedId(message.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const { cards, cleanText } = !isUser ? extractBusinessCards(message.text) : { cards: [] as any[], cleanText: message.text };

  return (
    <div className={`flex gap-3 ${isUser ? "flex-row-reverse" : "flex-row"} animate-in fade-in slide-in-from-bottom-2 duration-200`}>
      <div className={`flex size-8 shrink-0 items-center justify-center rounded-full ${isUser ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"} shadow-sm`}>
        {isUser ? <User className="size-4" /> : <Image src="/aankh-app-eye.png" alt="" width={20} height={20} unoptimized className="rounded-full" />}
      </div>

      <div className={`group max-w-[85%] space-y-1 ${isUser ? "items-end" : "items-start"}`}>
        {!isUser && message.provider && (
          <span className="text-[10px] text-muted-foreground/60 px-1">{message.provider}{message.model ? ` · ${message.model}` : ""}</span>
        )}

        <div className={`rounded-2xl px-4 py-2.5 ${
          isUser
            ? "bg-primary text-primary-foreground rounded-tr-md"
            : hasError
              ? "bg-red-500/10 border border-red-500/20 text-foreground rounded-tl-md"
              : "bg-card border border-border/60 text-foreground rounded-tl-md shadow-sm"
        }`}>
          {isUser ? (
            <p className="text-sm whitespace-pre-wrap">{message.text}</p>
          ) : hasError ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-red-600">
                <AlertCircle className="size-4 shrink-0" />
                <span className="text-sm font-medium">{t('ai.assistant.errorLabel')}</span>
              </div>
              <p className="text-sm text-muted-foreground">{message.error}</p>
            </div>
          ) : hasContent ? (
            <div className="space-y-1">
              {cards.map((card, i) => (
                <BusinessCard key={i} {...card} />
              ))}
              <MarkdownRenderer content={cleanText} />
            </div>
          ) : null}
        </div>

        {!isUser && hasContent && (
          <div className="hover-reveal flex items-center gap-0.5 px-1">
            <button onClick={handleCopy} className="flex min-h-6 items-center gap-1 rounded px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title={copiedId === message.id ? t('ai.assistant.copied') : t('ai.assistant.copyResponse')}>
              {copiedId === message.id ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
              <span>{copiedId === message.id ? t('ai.assistant.copied') : t('ai.assistant.copy')}</span>
            </button>
            <button onClick={onRetry} className="flex min-h-6 items-center gap-1 rounded px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title={t('ai.assistant.retry')}>
              <RotateCcw className="size-3" />
              <span>{t('ai.assistant.retry')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function WaitingBubble() {
  const { t } = useRegional();
  return (
    <div className="flex gap-3 animate-in fade-in slide-in-from-bottom-2 duration-200">
      <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground shadow-sm">
        <Image src="/aankh-app-eye.png" alt="" width={20} height={20} unoptimized className="rounded-full" />
      </div>
      <div className="rounded-2xl rounded-tl-md bg-card border border-border/60 px-4 py-3 shadow-sm">
        <div className="flex items-center gap-2">
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
          <span className="text-sm text-muted-foreground animate-pulse">{t('ai.assistant.thinking')}</span>
        </div>
      </div>
    </div>
  );
}

function EmptyState({ onSelectQuestion, workspaceLayout }: { onSelectQuestion: (q: string) => void; workspaceLayout: boolean }) {
  const { t } = useRegional();
  return (
    <div className="flex flex-col items-center justify-center flex-1 px-4 py-16 text-center">
      <div className="mb-6 flex size-20 items-center justify-center rounded-full bg-primary/10">
        <Image src="/aankh-app-eye.png" alt="AANKH AI" width={64} height={64} unoptimized className="rounded-full" />
      </div>
      <h2 className="text-xl font-semibold text-foreground mb-2">{t('ai.assistant.emptyTitle')}</h2>
      <p className="text-sm text-muted-foreground max-w-md mb-8">
        {t('ai.assistant.emptyHelp')}
      </p>
      {workspaceLayout ? (
        <div className="flex flex-wrap justify-center gap-2">
          {aiPromptKeys.map((key) => (
            <button key={key} type="button" className="workspace-button-secondary" onClick={() => onSelectQuestion(t(key))}>{t(key)}</button>
          ))}
          {["Which customer owes the most and what should I do?","What should I reorder or stop buying?","Market mein kya chal raha hai, mujhe kya karna chahiye?","Check business security risks and unusual activity","Draft a task/action plan for me (read-only)"].map(q=><button key={q} type="button" className="workspace-button-secondary" onClick={()=>onSelectQuestion(q)}>{q}</button>)}
        </div>
      ) : <SuggestedQuestions onSelect={onSelectQuestion} visible={true} />}
    </div>
  );
}

export function AIAssistant({ onChat, brainAvailable, workspaceLayout = false, historyScope = "unscoped" }: AIAssistantProps) {
  const { t } = useRegional();
  const { messages, isWaiting, sendMessage, retry, clearHistory } = useAIChat(onChat, historyScope);
  const [input, setInput] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [showQuestions, setShowQuestions] = useState(true);
  const [isListening,setIsListening]=useState(false); const [voiceError,setVoiceError]=useState<string|null>(null); const recognitionRef=useRef<any>(null);
  const [interimTranscript,setInterimTranscript]=useState(""); const [voiceLang,setVoiceLang]=useState<"ur-PK"|"en-PK">("ur-PK"); const [recordSeconds,setRecordSeconds]=useState(0);
  const wantListeningRef=useRef(false); const voiceLangRef=useRef<"ur-PK"|"en-PK">("ur-PK"); const finalTranscriptRef=useRef("");
  useEffect(()=>{voiceLangRef.current=voiceLang},[voiceLang]);
  useEffect(()=>{if(!isListening)return; const id=setInterval(()=>setRecordSeconds(v=>v+1),1000); return ()=>clearInterval(id)},[isListening]);
  useEffect(()=>()=>{wantListeningRef.current=false; try{recognitionRef.current?.abort?.()}catch{}},[]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isWaiting]);

  useEffect(() => {
    if (messages.length > 0) setShowQuestions(false);
  }, [messages.length]);

  const handleSend = useCallback(() => {
    const trimmed = input.trim();
    if (!trimmed || isWaiting) return;
    wantListeningRef.current=false; try{recognitionRef.current?.stop?.()}catch{} setIsListening(false); setInterimTranscript("");
    setInput("");
    setShowQuestions(false);
    sendMessage(trimmed);
  }, [input, isWaiting, sendMessage]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleSelectQuestion = (question: string) => {
    setInput("");
    setShowQuestions(false);
    sendMessage(question);
  };

  const startVoiceInput = () => {
    if(isListening){wantListeningRef.current=false; try{recognitionRef.current?.stop?.()}catch{} setIsListening(false); setInterimTranscript(""); inputRef.current?.focus(); return;}
    const Recognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Recognition) { setVoiceError("Voice input is not supported in this browser. Type your message instead."); inputRef.current?.focus(); return; }
    setVoiceError(null); setRecordSeconds(0); finalTranscriptRef.current=input.trim()?input.trim()+" ":""; wantListeningRef.current=true;
    const begin=(lang:string)=>{
      const recognition=new Recognition(); recognitionRef.current=recognition;
      // ChatGPT-style dictation: keep listening until the user taps stop.
      // ur-PK first so Urdu/Roman-Urdu + English code-switching is heard;
      // Chrome ends sessions after silence, so onend restarts while wanted.
      recognition.lang=lang; recognition.interimResults=true; recognition.continuous=true; recognition.maxAlternatives=1;
      recognition.onresult=(event:any)=>{let interim=""; for(let i=event.resultIndex;i<event.results.length;i++){const r=event.results[i]; if(r.isFinal){finalTranscriptRef.current=(finalTranscriptRef.current+" "+r[0].transcript).replace(/\s+/g," ").trim()+" ";}else interim+=r[0].transcript;} setInterimTranscript(interim.trim()); setInput((finalTranscriptRef.current+interim).trim());};
      recognition.onerror=(event:any)=>{const err=event?.error; if(err==="language-not-supported"&&lang!=="en-PK"){setVoiceLang("en-PK"); voiceLangRef.current="en-PK"; try{begin("en-PK")}catch{} return;} if(err==="not-allowed"||err==="service-not-allowed"){wantListeningRef.current=false; setIsListening(false); setVoiceError("Microphone permission was denied. Allow it or type instead.");} /* no-speech/network: onend restarts */};
      recognition.onend=()=>{if(wantListeningRef.current){setTimeout(()=>{if(wantListeningRef.current){try{begin(voiceLangRef.current)}catch{setTimeout(()=>{if(wantListeningRef.current)try{begin(voiceLangRef.current)}catch{}},600)}}},250);}else setIsListening(false);};
      try{setIsListening(true); recognition.start();}catch{/* already started / transient: onend restart handles */ }
    };
    begin(voiceLangRef.current);
  }; // intentional tap only; transcript is an editable draft, never auto-submitted
  const handleRetry = (messageId: string) => {
    retry(messageId);
  };

  const inputHeight = Math.min(Math.max(input.split("\n").length, 1), 5);

  if (!brainAvailable) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center px-6 py-12 max-w-md">
          <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-muted">
            <AlertCircle className="size-7 text-muted-foreground" />
          </div>
          <h3 className="text-base font-semibold text-foreground mb-2">{t('ai.assistant.brainNotReady')}</h3>
          <p className="text-sm text-muted-foreground">
            {t('ai.assistant.brainNotReadyHelp')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border/50 px-6 py-3">
        <div className="flex items-center gap-2">
          <Image src="/aankh-app-eye.png" alt="" width={24} height={24} unoptimized className="rounded-full" />
          <h2 className="text-sm font-semibold text-foreground">AANKH AI</h2>
          {isWaiting && (
            <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
              <span className="relative flex size-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary/40"></span>
                <span className="relative inline-flex size-2 rounded-full bg-primary"></span>
              </span>
              {t('products.active')}
            </span>
          )}
        </div>
        {messages.length > 0 && (
          <button onClick={clearHistory} className="flex min-h-6 items-center gap-1 rounded-md px-2.5 py-1 text-[11px] text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Trash2 className="size-3" />
            {t('ai.assistant.clearChat')}
          </button>
        )}
      </div>

      <div className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto px-4 py-6 space-y-6">
        {messages.length === 0 && !isWaiting ? (
          <EmptyState onSelectQuestion={handleSelectQuestion} workspaceLayout={workspaceLayout} />
        ) : (
          <>
            {messages.map((msg) => (
              <ChatBubble key={msg.id} message={msg} onRetry={() => handleRetry(msg.id)} />
            ))}
            {isWaiting && <WaitingBubble />}
          </>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="mx-auto w-full max-w-3xl px-4 pb-5 pt-2">
        <div className="flex items-end gap-2 rounded-3xl border border-border bg-card p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring">
          <div className="flex-1 relative">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={t('ai.assistant.inputPlaceholder')}
              rows={1}
              style={{ height: `${Math.min(inputHeight, 5) * 1.5 + 0.75}rem` }}
              className="w-full resize-none bg-transparent px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground/60 outline-none"
              disabled={isWaiting}
            />
          </div>
          <button type="button" onClick={startVoiceInput} aria-label={isListening?"Stop voice input":"Voice message"} title={isListening?"Stop voice input":"Voice message"} aria-pressed={isListening} className={`flex size-[42px] shrink-0 items-center justify-center rounded-full hover:bg-muted ${isListening?"bg-destructive/10 text-destructive animate-pulse":"text-foreground"}`}>{isListening?<span className="size-3 rounded-[3px] bg-destructive" />:<Mic className="size-4" />}</button>
          <button
            onClick={handleSend}
            aria-label={t('ai.voiceOperator.send')}
            disabled={!input.trim() || isWaiting}
            className="flex size-[42px] shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
          >
            {isWaiting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          </button>
        </div>
        {voiceError&&<p role="alert" className="mt-1.5 text-xs text-destructive">{voiceError}</p>}
        <div className="mt-1.5 flex items-center justify-center gap-2 text-[11px] text-muted-foreground"><span>Voice:</span>{(["ur-PK","en-PK"] as const).map(l=><button key={l} type="button" disabled={isListening} onClick={()=>setVoiceLang(l)} className={`rounded-full px-2 py-0.5 ${voiceLang===l?"bg-primary text-primary-foreground":"bg-muted"}`}>{l==="ur-PK"?"Urdu / Roman Urdu":"English"}</button>)}</div>
        {isListening&&<div className="mt-1.5 flex items-center gap-2 rounded-xl bg-destructive/5 px-3 py-2 text-xs text-foreground"><span className="relative flex size-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-destructive/50"/><span className="relative inline-flex size-2.5 rounded-full bg-destructive"/></span><span className="tabular-nums font-medium">{Math.floor(recordSeconds/60)}:{String(recordSeconds%60).padStart(2,"0")}</span><span className="flex-1 truncate text-muted-foreground">{interimTranscript||"Listening… bolde raho, rukna hove te stop dabao."}</span><button type="button" onClick={startVoiceInput} className="rounded-full bg-destructive px-3 py-1 font-medium text-destructive-foreground">Stop</button></div>}<p className="mt-1.5 text-[10px] text-muted-foreground/50 text-center">
          {t('ai.assistant.enterHint')}
        </p>
      </div>
    </div>
  );
}
