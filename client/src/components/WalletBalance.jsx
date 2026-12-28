import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Wallet } from "lucide-react";

import { useAuth } from "@/contexts/AuthContext";
import { useApi } from "@/contexts/ApiContext";
import { formatNaira } from "@/utils/formatNaira";

const POLL_INTERVAL_MS = 30000;
export const WALLET_UPDATED_EVENT = "dosaclick:wallet-updated";

const WalletBalance = () => {
  const { currentUser } = useAuth();
  const { get, mockMode, apiConfigured } = useApi();
  const [balance, setBalance] = useState(0);
  const [loading, setLoading] = useState(true);
  const userId = currentUser?.id || currentUser?._id;

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    let intervalId = null;

    const loadWallet = async () => {
      if (document.hidden) return;

      if (!mockMode && !apiConfigured) {
        if (!cancelled) setLoading(false);
        return;
      }

      try {
        const data = await get("/wallet");
        if (!cancelled) {
          setBalance(Number(data?.balance) || 0);
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Error fetching header wallet balance:", error);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadWallet();
    intervalId = window.setInterval(loadWallet, POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (!document.hidden) loadWallet();
    };
    const handleWalletUpdated = () => {
      loadWallet();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener(WALLET_UPDATED_EVENT, handleWalletUpdated);

    return () => {
      cancelled = true;
      if (intervalId) window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener(WALLET_UPDATED_EVENT, handleWalletUpdated);
    };
  }, [apiConfigured, get, mockMode, userId]);

  if (!currentUser) return null;

  return (
    <Link
      to="/wallet"
      title="View wallet"
      aria-label={`Wallet balance ${loading ? "loading" : formatNaira(balance)}`}
      className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl border border-line bg-surface-2/60 px-2.5 text-xs font-semibold text-ink transition-colors hover:border-accent/50 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:gap-2 sm:px-3 sm:text-sm"
    >
      <Wallet
        size={16}
        className="shrink-0 text-accent"
      />
      <span className="tabular-nums">{loading ? "…" : formatNaira(balance)}</span>
    </Link>
  );
};

export default WalletBalance;
