import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Lightbulb,
  Plus,
  Receipt,
  Wallet as WalletIcon,
} from "lucide-react";

import { useAuth } from "@/contexts/AuthContext";
import { useApi } from "@/contexts/ApiContext";
import { formatNaira } from "@/utils/formatNaira";
import { cn } from "@/utils/cn";
import QuickActionsGrid from "./QuickActionsGrid";

const statusClasses = {
  completed: "bg-emerald-500/10 text-emerald-500",
  pending: "bg-amber-500/10 text-amber-500",
  failed: "bg-rose-500/10 text-rose-500",
  refunded: "bg-amber-500/10 text-amber-500",
};

const formatTransactionTitle = (tx) => {
  if (tx.title) return tx.title;
  const reasonMap = {
    wallet_funding: "Wallet funding",
    service_purchase: "Service purchase",
    refund: "Automatic refund",
    test_funding: "Test funding",
  };
  if (tx.reason && reasonMap[tx.reason]) return reasonMap[tx.reason];
  if (tx.reason) return String(tx.reason).replace(/_/g, " ");
  if (tx.type === "credit") return "Wallet credit";
  if (tx.type === "debit") return "Wallet debit";
  return tx.reference || tx.paymentId || "Transaction";
};

const DashboardPage = () => {
  const { currentUser, mockMode } = useAuth();
  const { get, apiConfigured } = useApi();
  const [wallet, setWallet] = useState({ balance: 0, currency: "NGN" });
  const [transactions, setTransactions] = useState([]);

  useEffect(() => {
    let cancelled = false;

    if (!mockMode && !apiConfigured) {
      setWallet({ balance: 0, currency: "NGN" });
      setTransactions([]);
      return undefined;
    }

    const loadDashboardData = async () => {
      try {
        const walletData = await get("/wallet");
        if (!cancelled && walletData) {
          setWallet(walletData);
        }
      } catch (error) {
        if (!cancelled) console.error("Failed to load wallet:", error);
      }

      try {
        const txData = await get("/wallet/transactions?limit=5");
        if (!cancelled) {
          setTransactions(
            Array.isArray(txData) ? txData : txData?.transactions || [],
          );
        }
      } catch (error) {
        if (!cancelled) console.error("Failed to load transactions:", error);
      }
    };

    loadDashboardData();

    return () => {
      cancelled = true;
    };
  }, [apiConfigured, get, mockMode]);

  const firstName = currentUser?.name?.split(/\s+/)[0];

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="title">Dashboard</h1>
        <p className="text-sm text-muted">
          Welcome back{firstName ? `, ${firstName}` : ""}. Here is a quick
          overview of your workspace.
        </p>
      </div>

      <Link
        to="/feedback"
        className="card-interactive group flex items-center gap-4 rounded-2xl border border-line bg-surface p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-app sm:p-5"
      >
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
          <Lightbulb size={22} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-ink">
            Suggestions &amp; Complaints
          </span>
          <span className="block truncate text-sm text-muted">
            Tell us what to improve or report an issue.
          </span>
        </span>
        <ArrowRight className="size-5 shrink-0 text-muted transition-transform group-hover:translate-x-1 group-hover:text-accent" />
      </Link>

      <section className="card-interactive flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex items-center gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
            <WalletIcon size={22} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
              Wallet balance
            </p>
            <p className="mt-1 text-2xl font-bold text-ink sm:text-3xl">
              {formatNaira(wallet.balance)}
            </p>
            {mockMode && (
              <p className="mt-1 text-xs text-muted">
                Mock data — not a real balance.
              </p>
            )}
          </div>
        </div>

        <Link
          to="/wallet"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-white transition-colors hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-app"
        >
          <Plus size={18} />
          Fund wallet
        </Link>
      </section>

      <QuickActionsGrid user={currentUser} />

      <section className="card-interactive rounded-2xl border border-line bg-surface">
        <div className="flex items-center justify-between gap-3 border-b border-line p-4 sm:p-5">
          <h2 className="font-semibold text-ink">Recent transactions</h2>
          <Link
            to="/wallet"
            className="text-sm font-medium text-accent transition-colors hover:text-accent/80"
          >
            View all →
          </Link>
        </div>

        {transactions.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted">
            No transactions yet.
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {transactions.map((transaction) => {
              const status = String(
                transaction.status || "pending",
              ).toLowerCase();
              const isCredit = transaction.type === "credit";
              const isDebit = transaction.type === "debit";

              return (
                <li
                  key={
                    transaction.id ||
                    transaction._id ||
                    transaction.reference ||
                    transaction.paymentId
                  }
                  className="flex items-center justify-between gap-4 p-4 sm:px-5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted">
                      <Receipt size={18} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">
                        {formatTransactionTitle(transaction)}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {transaction.reference ? `${transaction.reference} · ` : ""}
                        {transaction.createdAt
                          ? new Date(transaction.createdAt).toLocaleString()
                          : ""}
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <p
                      className={cn(
                        "text-sm font-semibold tabular-nums",
                        isCredit
                          ? "text-emerald-500"
                          : isDebit
                            ? "text-ink"
                            : "text-ink",
                      )}
                    >
                      {isCredit ? "+" : isDebit ? "-" : ""}
                      {formatNaira(transaction.amount)}
                    </p>
                    <span
                      className={cn(
                        "mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium capitalize",
                        statusClasses[status] ||
                          "bg-surface-2 text-muted",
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
    </div>
  );
};

export default DashboardPage;
