"use client";

import { useSyncExternalStore } from "react";
import { formatDate } from "@/lib/backlog/format";

const subscribe = () => () => {};

// The server and the first client render need the same calendar day.
// Use the device's calendar after hydration, including on client navigation.
export function LocalDate({ date }: { date: Date | string | null | undefined }) {
  return useSyncExternalStore(subscribe, () => formatDate(date), () => formatDate(date, "UTC"));
}
