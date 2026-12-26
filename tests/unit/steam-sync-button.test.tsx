// @vitest-environment jsdom
import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast }));

import { SteamSyncButton } from "@/components/dashboard/steam-sync-button";

describe("dashboard Steam checks", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ refreshed: 1, added: 1 })));
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("leaves a fresh library alone until a player asks to check now", async () => {
    render(<SteamSyncButton due={false} />);
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /sync now/i }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(fetch).toHaveBeenCalledWith("/api/import/steam/refresh", {
      method: "POST", headers: { "x-steam-refresh": "manual" },
    });
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("1 new game"));
  });

  it("only adds achievement feedback when the player asks", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      refreshed: 1, added: 0, achievements: { checked: 12, synced: 9 },
    })));
    render(<SteamSyncButton due />);
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(toast.success).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /sync now/i }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("9 of 12 games")));
  });

  it("runs one due-only check when opening an overdue dashboard", async () => {
    render(<StrictMode><SteamSyncButton due /></StrictMode>);
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("/api/import/steam/refresh", {
      method: "POST", headers: { "x-steam-refresh": "due" },
    });
  });
});
