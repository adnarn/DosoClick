import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CreditCard,
  Loader2,
  RefreshCw,
  Wallet as WalletIcon,
} from "lucide-react";

import { useApi } from "@/contexts/ApiContext";
import { cn } from "@/utils/cn";
import { formatNaira } from "@/utils/formatNaira";

const REASON_LABELS = {
  wallet_funding: "Wallet funding",
  service_purchase: "Service purchase",
  refund: "Automatic refund",
  test_funding: "Test funding",
};

const statusClasses = {
  completed: "bg-emerald-500/10 text-emerald-500",
  pending: "bg-amber-500/10 text-amber-500",
  failed: "bg-rose-500/10 text-rose-500",
  refunded: "bg-amber-500/10 text-amber-500",
};

const formatReason = (tx) => {
  if (tx.reason && REASON_LABELS[tx.reason]) return REASON_LABELS[tx.reason];
  if (tx.reason) return String(tx.reason).replace(/_/g, " ");
  if (tx.type === "credit") return "Wallet credit";
  if (tx.type === "debit") return "Wallet debit";
  return "Transaction";
};

const WalletPage = () => {
  const { get, mockMode, apiConfigured } = useApi();
  const [wallet, setWallet] = useState({
    balance: null,
    currency: "NGN",
    updatedAt: null,
  });
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadWalletData = useCallback(
    async ({ silent = false } = {}) => {
      if (!mockMode && !apiConfigured) {
        setError(
          "API is not configured. Set VITE_API_URL in client/.env to load your wallet.",
        );
        setLoading(false);
        setRefreshing(false);
        return;
      }

      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError("");

      try {
        const [walletRes, txRes] = await Promise.all([
          get("/wallet"),
          get("/wallet/transactions?limit=50"),
        ]);

        const walletData = walletRes?.wallet || walletRes || {};
        setWallet({
          balance:
            walletData.balance !== undefined ? Number(walletData.balance) : 0,
          currency: walletData.currency || walletRes?.currency || "NGN",
          updatedAt: walletData.updatedAt || walletRes?.updatedAt || null,
        });

        setTransactions(
          Array.isArray(txRes) ? txRes : txRes?.transactions || [],
        );
      } catch (loadError) {
        setError(loadError?.message || "Failed to load wallet details.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [apiConfigured, get, mockMode],
  );

  useEffect(() => {
    loadWalletData();
  }, [loadWalletData]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
            Account
          </span>
          <h1 className="title">Wallet</h1>
          <p className="text-sm text-muted">
            Your server-verified wallet balance and ledger transactions.
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadWalletData({ silent: true })}
          disabled={loading || refreshing}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw
            className={cn("size-4", refreshing && "animate-spin")}
          />
          Refresh
        </button>
      </div>

      {mockMode && (
        <div
          role="status"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300"
        >
          Mock mode is on. The balance and transactions below are demo data only.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400"
        >
          {error}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
              <WalletIcon size={24} />
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
                Available balance
              </p>
              <p className="mt-1 text-3xl font-bold tabular-nums text-ink sm:text-4xl">
                {loading && wallet.balance === null
                  ? "…"
                  : formatNaira(wallet.balance ?? 0)}
              </p>
              <p className="mt-2 text-xs text-muted">
                Currency: {wallet.currency}
                {wallet.updatedAt
                  ? ` · Updated ${new Date(wallet.updatedAt).toLocaleString()}`
                  : ""}
              </p>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="fund-wallet-heading"
          className="rounded-2xl border border-line bg-surface p-5 sm:p-6"
        >
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted">
              <CreditCard size={20} />
            </span>
            <div className="min-w-0">
              <h2
                id="fund-wallet-heading"
                className="text-base font-semibold text-ink"
              >
                Fund wallet
              </h2>
              <p className="mt-1 text-sm text-muted">
                Online wallet funding is coming soon. A payment provider has not
                been selected yet, so deposits cannot be initiated from this
                screen.
              </p>
              <button
                type="button"
                disabled
                className="mt-4 inline-flex h-10 w-full cursor-not-allowed items-center justify-center rounded-xl border border-line bg-surface-2 px-4 text-sm font-medium text-muted opacity-70"
              >
                Payment provider coming soon
              </button>
            </div>
          </div>
        </section>
      </div>

      <section
        aria-labelledby="wallet-transactions-heading"
        className="rounded-2xl border border-line bg-surface"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line p-4 sm:px-5">
          <h2
            id="wallet-transactions-heading"
            className="font-semibold text-ink"
          >
            Transactions
          </h2>
          <span className="text-xs text-muted">
            {transactions.length}{" "}
            {transactions.length === 1 ? "entry" : "entries"}
          </span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-8 text-sm text-muted">
            <Loader2 className="size-4 animate-spin" />
            Loading transactions...
          </div>
        ) : transactions.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted">
            No wallet transactions yet.
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {transactions.map((tx) => {
              const isCredit = tx.type === "credit";
              const status = String(tx.status || "completed").toLowerCase();

              return (
                <li
                  key={tx.id || tx._id || tx.reference}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      className={cn(
                        "grid size-10 shrink-0 place-items-center rounded-xl",
                        isCredit
                          ? "bg-emerald-500/10 text-emerald-500"
                          : "bg-surface-2 text-muted",
                      )}
                    >
                      {isCredit ? (
                        <ArrowDownLeft size={18} />
                      ) : (
                        <ArrowUpRight size={18} />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium capitalize text-ink">
                        {formatReason(tx)}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-muted">
                        {tx.reference ? `${tx.reference} · ` : ""}
                        {tx.createdAt
                          ? new Date(tx.createdAt).toLocaleString()
                          : ""}
                      </p>
                      {tx.balanceBefore !== undefined &&
                        tx.balanceAfter !== undefined && (
                          <p className="mt-0.5 text-[11px] text-muted tabular-nums">
                            Balance: {formatNaira(tx.balanceBefore)} →{" "}
                            {formatNaira(tx.balanceAfter)}
                          </p>
                        )}
                    </div>
                  </div>

                  <div className="text-right">
                    <p
                      className={cn(
                        "text-sm font-semibold tabular-nums",
                        isCredit ? "text-emerald-500" : "text-ink",
                      )}
                    >
                      {isCredit ? "+" : "-"}
                      {formatNaira(tx.amount)}
                    </p>
                    <span
                      className={cn(
                        "mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium capitalize",
                        statusClasses[status] || "bg-surface-2 text-muted",
                      )}
                    >
                      {status}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Link
        to="/"
        className="inline-flex w-fit items-center gap-2 text-sm font-medium text-accent transition-colors hover:text-accent/80"
      >
        <ArrowLeft size={16} />
        Back to dashboard
      </Link>
    </div>
  );
};

export default WalletPage;
