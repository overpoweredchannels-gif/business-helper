"use client";
import { Eye } from "lucide-react";
import { cn } from "@/lib/utils";
interface FloatingAIProps { onVoice?: () => void; onChat?: () => void; }
export function FloatingAI({ onChat }: FloatingAIProps) {
return (<div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-3">
<button type="button" onClick={() => onChat?.()} aria-label="AANKH AI" title="AANKH AI" className={cn("size-14 rounded-full flex items-center justify-center shadow-lg transition-all duration-200","hover:scale-105 active:scale-95","bg-primary text-primary-foreground hover:bg-primary-hover")}>
<Eye className="size-7" aria-hidden="true" />
<span className="dock-label">AANKH AI</span></button></div>); }
