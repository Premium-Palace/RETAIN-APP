import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "./lib/api";
import type { Agent, PublicConfig } from "./types";

type AuthState = {
  agent: Agent | null;
  config: PublicConfig | null;
  loading: boolean;
  refresh: () => Promise<void>;
  setAgent: (agent: Agent | null) => void;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [agent, setAgent] = useState<Agent | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    const [nextConfig, me] = await Promise.all([
      api<PublicConfig>("/api/config"),
      api<{ agent: Agent | null }>("/api/me"),
    ]);
    setConfig(nextConfig);
    setAgent(me.agent);
  }

  useEffect(() => {
    refresh()
      .catch(() => setAgent(null))
      .finally(() => setLoading(false));
  }, []);

  return <AuthContext.Provider value={{ agent, config, loading, refresh, setAgent }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
