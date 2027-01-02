"use client";

import { X } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { cn } from "@/lib/utils";

interface FloatingAIProps {
  onVoice?: () => void;
  onChat?: () => void;
}

export function FloatingAI({ onVoice, onChat }: FloatingAIProps) {
  const { language } = useRegional();
  const labels = ["AANKH AI"]; void language;
  const [open, setOpen] = useState(false);

  return (
    <div className="fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom))] end-6 z-30 flex flex-col items-end gap-3">
      <button
        onClick={() => { onChat?.(); setOpen(false); }}
        aria-label={labels[0]}
        aria-expanded={open}
        className={cn(
          "size-14 rounded-full flex items-center justify-center shadow-lg transition-all duration-200",
          "hover:scale-105 active:scale-95",
          open
            ? "bg-destructive text-destructive-foreground"
            : "bg-primary text-primary-foreground hover:bg-primary-hover",
        )}
      >
        {open ? <X className="size-6" /> : <Image src="/aankh-app-eye.png" alt="" width={36} height={36} unoptimized className="rounded-full" />}
        <span className="dock-label">{labels[0]}</span>
      </button>
    </div>
  );
}
