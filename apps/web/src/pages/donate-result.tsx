import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { ResultPanel, type DonateResultState } from "@/components/donate/result-panel";
import { PublicPage } from "@/components/public-page";
import { api } from "@/lib/api";

interface DonationStatus {
  status: "created" | "awaiting" | "succeeded" | "expired" | "failed" | "review";
  amountMinor: number;
  currency: string;
  providerId: string;
}

export function DonateResultPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const order = params.get("tradeNo") ?? params.get("order") ?? "";
  const [state, setState] = useState<DonateResultState>(order === "" ? "missing" : "loading");
  const [amountMinor, setAmountMinor] = useState<number | undefined>();

  useEffect(() => {
    if (!/^[a-f0-9]{20}$/.test(order)) {
      setState("missing");
      return;
    }
    const controller = new AbortController();
    let timer = 0;
    let attempts = 0;

    const poll = () => {
      api<DonationStatus>(`/api/donations/${order}/status`, { signal: controller.signal })
        .then((body) => {
          setAmountMinor(body.amountMinor);
          if (body.status === "succeeded") {
            setState("thanks");
            return;
          }
          if (body.status === "failed") {
            setState("failed");
            return;
          }
          if (body.status === "expired") {
            setState("expired");
            return;
          }
          if (body.status === "review") {
            setState("review");
            return;
          }
          if (body.status === "awaiting") {
            navigate(`/donate/pay?order=${order}`, { replace: true });
            return;
          }
          setState("pending");
          attempts += 1;
          if (attempts < 8) timer = window.setTimeout(poll, 2000);
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setState("missing");
        });
    };

    poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [navigate, order]);

  return (
    <PublicPage kicker="贊助">
      <ResultPanel state={state} {...(amountMinor !== undefined ? { amountMinor } : {})} />
    </PublicPage>
  );
}

export function DonateCancelledPage() {
  return (
    <PublicPage kicker="贊助">
      <ResultPanel state="cancelled" />
    </PublicPage>
  );
}
