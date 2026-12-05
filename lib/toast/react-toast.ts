"use client";

import { useSyncExternalStore } from "react";
import {
  toast,
  dismissToast,
  getToasts,
  subscribeToasts,
  type ToastItem,
  type ToastTone,
} from "@/lib/toast";

export function useToast() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  return { toasts, toast, dismiss: dismissToast };
}

export function showToast(message: string, tone: ToastTone = "info", durationMs = 4500): number {
  return toast(message, tone, durationMs);
}
